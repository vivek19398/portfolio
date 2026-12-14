import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { blobStore, resolveBlobOptions } from '../server/wedding-blob.mjs'
import { createWeddingDemo } from '../server/wedding.mjs'

test('resolveBlobOptions supports default and custom-prefixed Vercel Blob env vars', () => {
  assert.deepEqual(resolveBlobOptions({ BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_abc' }), {})
  assert.deepEqual(resolveBlobOptions({ BLOB_STORE_ID: 'store_abc' }), {})
  assert.deepEqual(
    resolveBlobOptions({ BLOB_READ_WRITE_TOKEN_READ_WRITE_TOKEN: 'vercel_blob_rw_custom' }),
    { token: 'vercel_blob_rw_custom' },
  )
  assert.deepEqual(
    resolveBlobOptions({ BLOB_READ_WRITE_TOKEN_STORE_ID: 'store_custom' }),
    { storeId: 'store_custom' },
  )
  assert.deepEqual(
    resolveBlobOptions({ WEDDING_READ_WRITE_TOKEN: 'vercel_blob_rw_wedding' }),
    { token: 'vercel_blob_rw_wedding' },
  )
  assert.deepEqual(
    resolveBlobOptions({ WEDDING_STORE_ID: 'store_wedding' }),
    { storeId: 'store_wedding' },
  )
})

test('private Blob adapter stores clean JSON entries and raw ID files', async () => {
  const objects = new Map()
  let now = Date.now()
  const client = {
    async list({ prefix }) {
      return {
        blobs: [...objects.keys()]
          .filter(path => path.startsWith(prefix))
          .map(pathname => ({ pathname, uploadedAt: new Date(now) })),
        hasMore: false,
      }
    },
    async put(path, data, options) {
      assert.equal(options.access, 'private')
      assert.equal(options.addRandomSuffix, false)
      assert.equal(options.ttlDays, 7)
      if (options.allowOverwrite === false && objects.has(path)) {
        throw new Error('Blob already exists')
      }
      objects.set(path, Buffer.isBuffer(data) ? data : Buffer.from(data))
    },
    async get(path, options) {
      assert.equal(options.access, 'private')
      const body = objects.get(path)
      if (!body) return null
      return { stream: body, statusCode: 200 }
    },
  }

  const expires = now + 604800000
  const opts = { client, expires, env: {}, now: () => now }
  const store = blobStore(opts)
  const party = randomUUID()
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9])
  const pdf = Buffer.from('%PDF-1.4\n%%EOF')
  const lead = {
    requestId: party,
    party,
    position: 1,
    partySize: 2,
    name: 'Sample Guest',
    date: '2026-12-19',
    time: '10:15',
    idType: 'Passport',
    files: [jpeg, pdf],
  }

  assert.ok(await store.save(lead))
  // Idempotent retry succeeds; conflicting update with same requestId fails
  assert.ok(await store.save(lead))
  assert.ok(!await store.save({ ...lead, name: 'Changed' }))
  // Party member 2 succeeds once lead exists
  const secondId = randomUUID()
  assert.ok(await store.save({ ...lead, requestId: secondId, position: 2, files: [jpeg] }))
  // Party member without valid lead fails
  assert.ok(!await store.save({ ...lead, requestId: randomUUID(), party: randomUUID(), position: 2 }))

  // Clean readable Blob layout: 2 entries + 3 files
  assert.ok(objects.has(`wedding-2026/${expires}/entries/${party}.json`))
  assert.ok(objects.has(`wedding-2026/${expires}/files/${party}-0`))
  assert.ok(objects.has(`wedding-2026/${expires}/files/${party}-1`))
  assert.ok(objects.has(`wedding-2026/${expires}/entries/${secondId}.json`))
  assert.ok(objects.has(`wedding-2026/${expires}/files/${secondId}-0`))
  assert.equal(objects.size, 5)

  // Cold-start instance reads entries and documents cleanly
  const fresh = blobStore(opts)
  const entries = await fresh.entries()
  assert.equal(entries.length, 2)
  assert.ok(entries.every(e => e.party === party && e.name === 'Sample Guest' && !e.digest))
  assert.deepEqual(await fresh.document(party, 0), jpeg)
  assert.deepEqual(await fresh.document(party, 1), pdf)
  assert.equal(await fresh.document(secondId, 1), undefined)

  now = expires
  assert.ok(fresh.isClosed())
})

test('cloud wedding middleware end-to-end with simplified Blob store', async t => {
  const objects = new Map()
  const now = Date.now()
  const expires = now + 604800000
  const client = {
    async list({ prefix }) {
      return {
        blobs: [...objects.keys()]
          .filter(path => path.startsWith(prefix))
          .map(pathname => ({ pathname, uploadedAt: new Date(now) })),
        hasMore: false,
      }
    },
    async put(path, data, options) {
      if (options.allowOverwrite === false && objects.has(path)) throw new Error('Blob already exists')
      objects.set(path, Buffer.isBuffer(data) ? data : Buffer.from(data))
    },
    async get(path) {
      const body = objects.get(path)
      return body ? { stream: body, statusCode: 200 } : null
    },
  }
  const app = createWeddingDemo({
    now: () => now,
    cloud: {
      secret: 'test-secret-0123456789abcdef0123456789',
      guest: 'guest-pass',
      admin: 'admin-pass',
      starts: now - 1000,
      store: blobStore({ expires, env: {}, now: () => now, client }),
    },
  })
  const server = createServer((req, res) => app.middleware(req, res))
  t.after(() => server.close())
  await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve))
  const origin = 'http://127.0.0.1:' + server.address().port

  // 1. Session check does not touch Blob storage at all
  const sessRes = await fetch(origin + '/api/wedding?action=session&role=guest')
  assert.equal(sessRes.status, 200)
  assert.deepEqual(await sessRes.json(), { authenticated: false, expiresAt: new Date(expires).toISOString() })
  assert.equal(objects.size, 0)

  // 2. Guest login + submit multipart entry
  const gLogin = await fetch(origin + '/api/wedding?action=login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ role: 'guest', password: 'guest-pass' }),
  })
  assert.equal(gLogin.status, 200)
  const guestCookie = gLogin.headers.get('set-cookie').split(';')[0]

  const id = randomUUID()
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9])
  const form = new FormData()
  form.set('requestId', id)
  form.set('name', 'Asha Verma')
  form.set('date', '2026-12-19')
  form.set('time', '11:30')
  form.set('idType', 'Passport')
  form.append('files', new Blob([jpeg], { type: 'image/jpeg' }), 'id.jpg')

  const subRes = await fetch(origin + '/api/wedding?action=submit', {
    method: 'POST',
    headers: { cookie: guestCookie, origin },
    body: form,
  })
  assert.equal(subRes.status, 200)
  assert.deepEqual(await subRes.json(), { id })

  // 3. Admin login + list entries + download ID document
  const aLogin = await fetch(origin + '/api/wedding?action=login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ role: 'admin', password: 'admin-pass' }),
  })
  assert.equal(aLogin.status, 200)
  const adminCookie = aLogin.headers.get('set-cookie').split(';')[0]

  const listRes = await fetch(origin + '/api/wedding?action=entries', { headers: { cookie: adminCookie } })
  assert.equal(listRes.status, 200)
  const { entries } = await listRes.json()
  assert.equal(entries.length, 1)
  assert.equal(entries[0].name, 'Asha Verma')

  const docRes = await fetch(origin + `/api/wedding?action=document&id=${id}&page=0`, {
    headers: { cookie: adminCookie },
  })
  assert.equal(docRes.status, 200)
  assert.equal(docRes.headers.get('content-type'), 'image/jpeg')
  assert.deepEqual(Buffer.from(await docRes.arrayBuffer()), jpeg)
})

