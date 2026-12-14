import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { blobStore } from '../server/wedding-blob.mjs'

test('private Blob adapter with simulated storage', async () => {
  const objects = new Map()
  let now = Date.now()
  const client = {
    async list({ prefix }) {
      return { blobs: [...objects.keys()].filter(path => path.startsWith(prefix))
        .map(pathname => ({ pathname, uploadedAt: new Date(now) })) }
    },
    async put(path, data, options) {
      assert.equal(options.access, 'private')
      assert.equal(options.ttlDays, 7)
      assert.ok(!path.includes('Sample'))
      assert.ok(!data.includes('sample-photo'))
      objects.set(path, data)
    },
    async get(path, options) {
      assert.equal(options.access, 'private')
      return { stream: objects.get(path), statusCode: 200 }
    },
  }
  const opts = { client, secret: randomUUID(), expires: now + 604800000, now: () => now }
  const store = blobStore(opts)
  const party = randomUUID()
  const lead = { requestId: party, party, position: 1, partySize: 2, name: 'Sample',
    date: '2026-12-19', time: '10:15', idType: 'Passport',
    files: [Buffer.from('sample-photo'), Buffer.from('second')] }
  assert.ok(await store.save(lead))
  assert.ok(await store.save(lead))
  assert.ok(!await store.save({ ...lead, name: 'Changed' }))
  assert.ok(await store.save({ ...lead, requestId: randomUUID(), position: 2 }))
  assert.equal(objects.size, 2)
  const fresh = blobStore(opts)
  const entries = await fresh.entries()
  assert.equal(entries.length, 2)
  assert.ok(entries.every(e => e.party === party && e.name === 'Sample' && !e.pathname))
  assert.deepEqual(await fresh.document(party, 0), lead.files[0])
  assert.deepEqual(await fresh.document(party, 1), lead.files[1])
  await assert.rejects(blobStore({ ...opts, secret: randomUUID() }).entries())
  now = opts.expires
  assert.ok(fresh.isClosed())
})
