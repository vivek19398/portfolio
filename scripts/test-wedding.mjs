// Run with Node 24, WEDDING_GUEST_CODE and WEDDING_ADMIN_CODE. Uses only test storage.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { fetchWithRetry } from '../src/wedding/fetchWithRetry.ts'
import { createWeddingDemo } from '../server/wedding.mjs'

test('wedding portals · 400 registrations, role checks and expiry', async t => {
  const guestLogin = { role: 'guest', password: process.env.WEDDING_GUEST_CODE }
  const adminLogin = { role: 'admin', password: process.env.WEDDING_ADMIN_CODE }
  assert.ok(guestLogin.password && adminLogin.password, 'Set WEDDING_GUEST_CODE and WEDDING_ADMIN_CODE')
  const directory = mkdtempSync(join(tmpdir(), 'wedding-test-'))
  const start = Date.now()
  let now = start
  const options = { directory, now: () => now }
  let demo = createWeddingDemo(options)
  const server = createServer((req, res) => demo.middleware(req, res))
  t.after(() => {
    server.close()
    demo.close()
    rmSync(directory, { recursive: true, force: true })
  })
  await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve))
  const origin = 'http://127.0.0.1:' + server.address().port

  let retries = 0
  async function call(action, { body, cookie = '', status = 200, site = origin } = {}) {
    const headers = { cookie, origin: site }
    if (body && !(body instanceof FormData)) {
      headers['content-type'] = 'application/json'
      body = JSON.stringify(body)
    }
    const response = await fetchWithRetry(origin + '/api/wedding?action=' + action, {
      method: body ? 'POST' : 'GET', headers, body,
      signal: AbortSignal.timeout(action === 'submit' ? 90_000 : 15_000),
    }, () => { retries++ })
    assert.equal(response.status, status, action + ' returned ' + response.status)
    assert.match(response.headers.get('cache-control'), /no-store/)
    const result = response.headers.get('content-type').includes('application/json')
      ? await response.json() : Buffer.from(await response.arrayBuffer())
    return { result, cookie: response.headers.get('set-cookie')?.split(';')[0] }
  }

  const jpeg = readFileSync(new URL('../public/wedding/invitation.jpg', import.meta.url))
  const photo = new Blob([jpeg], { type: 'image/jpeg' })
  const burst = process.env.WEDDING_BURST === '1'
  const ids = Array.from({ length: 400 }, () => randomUUID())
  function record(index) {
    const form = new FormData()
    form.set('requestId', ids[index])
    form.set('name', 'Sample ' + index)
    form.set('date', '2026-12-' + (18 + index % 3))
    form.set('time', ['00:00', '10:07', '12:00', '23:59'][index % 4])
    form.set('idType', 'Passport')
    form.append('files', photo, 'sample.jpg')
    if (index === 0) form.append('files', photo, 'reverse.jpg')
    if (!burst && index < 3) {
      form.set('party', ids[0])
      form.set('partySize', '3')
      form.set('position', String(index + 1))
    }
    return form
  }

  await call('login', { body: guestLogin, site: 'https://other.invalid', status: 403 })
  await call('login', { body: { ...adminLogin, password: guestLogin.password }, status: 401 })
  await call('entries', { status: 401 })
  const { cookie: admin } = await call('login', { body: adminLogin })
  async function runPhase(label, work) {
    retries = 0
    const elapsed = []
    const started = performance.now()
    const width = burst ? ids.length : 40
    for (let n = 0; n < ids.length; n += width) {
      const results = await Promise.allSettled(ids.slice(n, n + width).map(async (_, i) => {
        const before = performance.now()
        if (burst && label === 'Logins' && process.env.COLD !== '1') await new Promise(resolve => setTimeout(resolve, Math.floor(i / 40) * 25))
        await work(n + i)
        elapsed.push(performance.now() - before)
      }))
      const failures = results.filter(r => r.status === 'rejected')
      assert.equal(failures.length, 0, label + ' errors: ' + failures.length + ' ' + failures[0]?.reason + ' ' + failures[0]?.reason.cause)
    }
    elapsed.sort((a,b) => a - b)
    const percentile = p => Math.round(elapsed[Math.ceil(p * elapsed.length) - 1])
    t.diagnostic(label + ' · ' + elapsed.length + ' requests, concurrency ' + width +
      ', total ' + Math.round(performance.now() - started) + ' ms, p50 ' + percentile(.5) +
      ' ms, p95 ' + percentile(.95) + ' ms, max ' + percentile(1) + ' ms, retries ' + retries)
  }
  const sessions = []
  await runPhase('Logins', async i => {
    sessions[i] = (await call('login', { body: guestLogin })).cookie
  })
  assert.equal(new Set(sessions).size, ids.length)
  const [guest] = sessions
  // Family members must be saved in order. Burst mode uses 400 independent guests.
  const submit = async i => {
    const { result } = await call('submit', { body: record(i), cookie: sessions[i] })
    assert.equal(result.id, ids[i])
  }
  if (!burst) {
    await submit(0)
    await submit(1)
  }
  await runPhase('Uploads (' + jpeg.length + ' bytes/photo)', submit)
  await Promise.all(Array.from({ length: 20 }, () => submit(0)))
  const document = 'document&id=' + ids[0] + '&page='
  await call('entries', { cookie: guest, status: 401 })
  await call(document + '0', { cookie: guest, status: 401 })
  await call('submit', { cookie: admin, body: record(0), status: 401 })
  for (const date of ['2026-12-17', '2026-12-21', '2027-12-19']) {
    const invalid = record(0)
    invalid.set('date', date)
    await call('submit', { cookie: guest, body: invalid, status: 400 })
  }
  const retry = record(0)
  await call('submit', { cookie: guest, body: retry })
  retry.set('name', 'Conflict')
  await call('submit', { cookie: guest, body: retry, status: 409 })
  retry.delete('files')
  await call('submit', { cookie: guest, body: retry, status: 400 })
  retry.append('files', new Blob(['not a photo'], { type: 'image/jpeg' }), 'invalid.jpg')
  await call('submit', { cookie: guest, body: retry, status: 400 })
  for (const page of ['0', '1']) {
    assert.deepEqual((await call(document + page, { cookie: admin })).result, jpeg)
  }
  const { result: { entries } } = await call('entries', { cookie: admin })
  assert.equal(entries.length, ids.length)
  const family = entries.filter(row => row.party === ids[0]).sort((a,b) => a.position - b.position)
  assert.deepEqual(family.map(row => row.id), ids.slice(0, burst ? 1 : 3))
  assert.equal(new Set(entries.map(row => row.party)).size, burst ? 400 : 398)
  assert.deepEqual(new Set(entries.map(e => e.id)), new Set(ids))
  assert.deepEqual(new Set(entries.map(e => e.date)), new Set(['2026-12-18', '2026-12-19', '2026-12-20']))
  assert.deepEqual(new Set(entries.map(e => e.time)), new Set(['00:00', '10:07', '12:00', '23:59']))
  await call('logout', { body: { role: 'guest' }, cookie: guest })
  await call('submit', { cookie: guest, body: record(0), status: 401 })
  now += 60 * 60 * 1000
  await call('entries', { cookie: admin, status: 401 })

  demo.close()
  demo = createWeddingDemo(options)
  const again = await call('login', { body: adminLogin })
  assert.equal((await call('entries', { cookie: again.cookie })).result.entries.length, 400)
  now = start + 7 * 86400 * 1000
  await call('session&role=guest', { status: 410 })
  await call('login', { body: adminLogin, status: 410 })
  demo.close()
  const db = new DatabaseSync(join(directory, 'demo.sqlite'), { readOnly: true })
  try {
    assert.equal(db.prepare('SELECT count(*) AS n FROM arrivals').get().n, 0)
  } finally {
    db.close()
  }
})
