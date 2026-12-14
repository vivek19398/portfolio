import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { openStore } from './wedding-store.mjs'
import arrivalDates from '../src/wedding/arrivalDates.json' with { type: 'json' }

const deriveKey = promisify(scrypt)
const localCodes = {
  guest: ['e83649598a67247c1c0795c1a8e05f4f', '7ff9cf59fba77ad7cef5627a61f3abda85c717dc331b290cddeaf88e73abcf7b'],
  admin: ['3ea6d62a4944bbef9de50ae8028bf945', '4bc4dd7ee9e5792e1706264832875f060d246c8e3beff0a039cd0107008cf9a0'],
}
const hour = 3600
const fileLimit = 4 * 1024 * 1024
const demoDirectory = join(tmpdir(), 'atlas-wedding-' + (process.getuid?.() ?? 'local'))
const allowedIDs = ['Passport', 'Aadhaar Card', 'Driving Licence']
const uuid = /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i

class RequestError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function ensure(condition, status, message) {
  if (!condition) throw new RequestError(status, message)
}

function checkOrigin(req) {
  const { host, origin } = req.headers
  const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
  const expected = (req.socket.encrypted ? 'https://' : 'http://') + host
  ensure(local && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host)
    && (!origin || origin === expected) && !req.headers['x-forwarded-for']
    && ['same-origin', 'none', undefined].includes(req.headers['sec-fetch-site']),
  403, 'This demo is available on this computer only.')
}

async function body(req, multipart = false) {
  const type = req.headers['content-type'] ?? ''
  const expected = multipart ? 'multipart/form-data' : 'application/json'
  ensure(type.split(';')[0].trim().toLowerCase() === expected, 400, 'Invalid request format.')
  if (!multipart && req.readableEnded && req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body
  }
  const limit = multipart ? 2 * fileLimit + 32768 : 2048
  const tooLarge = 'Request too large. Use files up to 4 MB each.'
  ensure(!(Number(req.headers['content-length']) > limit), 413, tooLarge)
  const chunks = []
  let length = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length
    ensure(length <= limit, 413, tooLarge)
    chunks.push(chunk)
  }
  const response = new Response(Buffer.concat(chunks), { headers: { 'content-type': type } })
  try {
    return multipart ? await response.formData() : await response.json()
  } catch {
    throw new RequestError(400, 'Could not read the submitted data. Please try again.')
  }
}

function mediaType(bytes) {
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
      && bytes.at(-2) === 255 && bytes.at(-1) === 217) return 'image/jpeg'
  if (bytes.subarray(0, 5).toString() === '%PDF-' && bytes.subarray(-1024).includes('%%EOF')) return 'application/pdf'
}

async function readEntry(req) {
  const form = await body(req, true)
  const [requestId, name, date, time, idType] = ['requestId', 'name', 'date', 'time', 'idType'].map(key => {
    const value = form.get(key)
    ensure(typeof value === 'string' && !/[\x00-\x1f\x7f]/.test(value), 400, 'Check all fields and try again.')
    return value.trim()
  })
  ensure(uuid.test(requestId), 400, 'Invalid submission identifier.')
  ensure(name.length && name.length <= 100, 400, 'Enter a name of up to 100 characters.')
  ensure(arrivalDates.includes(date), 400, 'Choose 18, 19 or 20 December 2026 as your arrival date.')
  ensure(/^([01]\d|2[0-3]):[0-5]\d$/.test(time), 400, 'Choose a valid arrival time.')
  ensure(allowedIDs.includes(idType), 400, 'Choose an accepted ID type.')
  const uploads = form.getAll('files')
  ensure(uploads.length === 1 || uploads.length === 2, 400, 'Attach one or two files.')
  const files = []
  for (const upload of uploads) {
    ensure(upload instanceof Blob && upload.size, 400, 'Choose a non-empty ID file.')
    ensure(upload.size <= fileLimit, 413, 'Each file must be 4 MB or smaller.')
    const bytes = Buffer.from(await upload.arrayBuffer())
    ensure(mediaType(bytes), 400, 'Choose a JPEG image or PDF file.')
    files.push(bytes)
  }
  const party = form.get('party') ?? requestId
  const partySize = Number(form.get('partySize') ?? 1)
  const position = Number(form.get('position') ?? 1)
  ensure(uuid.test(party) && (position === 1) === (party === requestId) &&
    Number.isInteger(partySize) && partySize >= 1 && partySize <= 400 &&
    Number.isInteger(position) && position >= 1 && position <= partySize, 400, 'Invalid group details.')
  return { requestId, name, date, time, idType, files, party, partySize, position }
}

function json(res, value) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(value))
}

function cookieName(role) {
  ensure(role === 'guest' || role === 'admin', 400, 'Unknown portal.')
  return 'wedding_' + role
}

// Keep password hashing and multipart decoding bounded during a burst.
// Waiters for an upload slot leave the request stream paused.
function limitConcurrent(limit) {
  let active = 0
  const queue = []
  return async task => {
    if (active >= limit) await new Promise(resolve => queue.push(resolve))
    else active++
    try {
      return await task()
    } finally {
      if (queue.length) queue.shift()()
      else active--
    }
  }
}

export function createWeddingDemo({ directory = demoDirectory, now = Date.now, cloud } = {}) {
  const sessions = new Map()
  const attempts = new Map()
  const verify = limitConcurrent(4)
  const upload = limitConcurrent(4)
  let store = cloud?.store
  const sign = input => createHmac('sha256', cloud.secret).update(input).digest('base64url')

  function checkWindow() {
    store ??= openStore(directory, now)
    ensure(!store.isClosed(), 410, 'The seven-day demo has ended.')
  }

  function authenticated(req, role) {
    const prefix = cookieName(role) + '='
    const token = req.headers.cookie?.split(/;\s*/).find(value => value.startsWith(prefix))?.slice(prefix.length)
    if (cloud && token) {
      const [until, nonce] = token.split('.')
      const unsigned = until + '.' + nonce
      return Number(until) > now() && token === unsigned + '.' + sign(role + unsigned) ? token : undefined
    }
    const session = sessions.get(token)
    return session?.role === role && session.until > now() ? token : undefined
  }

  async function changeSession(req, res, login) {
    const { role, password } = await body(req) ?? {}
    const cookie = cookieName(role)
    let token = ''
    if (login) {
      ensure(typeof password === 'string' && password.length <= 128, 400, 'Enter your password.')
      const key = (cloud ? req.headers['x-vercel-forwarded-for'] || req.socket.remoteAddress : req.socket.remoteAddress) + role
      for (const [id, bucket] of attempts) if (bucket.until <= now()) attempts.delete(id)
      await verify(async () => {
        const time = now()
        let bucket = attempts.get(key)
        if (!bucket || time >= bucket.until) {
          bucket = { failures: 0, until: time + 60_000 }
          attempts.set(key, bucket)
        }
        ensure(bucket.failures < 10, 429, 'Too many attempts. Please wait a minute and try again.')
        if (cloud?.[role]) {
          if (sign(password) !== sign(cloud[role])) {
            bucket.failures++
            throw new RequestError(401, 'Incorrect password. Please try again.')
          }
          return
        }
        const [salt, digest] = localCodes[role]
        const hash = await deriveKey(password, salt, 32)
        if (!timingSafeEqual(hash, Buffer.from(digest, 'hex'))) {
          bucket.failures++
          throw new RequestError(401, 'Incorrect password. Please try again.')
        }
      })
      checkWindow()
      const time = now()
      for (const [id, session] of sessions) if (session.until <= time) sessions.delete(id)
      token = randomBytes(32).toString('hex')
      if (cloud) {
        const unsigned = (time + hour * 1000) + '.' + token
        token = unsigned + '.' + sign(role + unsigned)
      } else sessions.set(token, { role, until: time + hour * 1000 })
    }
    sessions.delete(authenticated(req, role))
    const secure = Boolean(cloud && (req.headers['x-forwarded-proto'] ?? 'https') === 'https')
    res.setHeader('Set-Cookie', cookie + '=' + token + '; HttpOnly; SameSite=Strict; Path=/api/wedding; Max-Age=' + (login ? hour : 0) + (secure ? '; Secure' : ''))
    json(res, { authenticated: login, expiresAt: store.expiresAt })
  }

  async function submit(req, res) {
    const entry = await readEntry(req)
    checkWindow()
    ensure(authenticated(req, 'guest'), 401, 'Please sign in again.')
    if (cloud) ensure(entry.files.reduce((sum, f) => sum + f.length, 0) <= 2000000, 413, 'Use up to 2 MB per guest.')
    ensure(await store.save(entry), 409, 'This registration was already submitted with different details.')
    json(res, { id: entry.requestId })
  }

  async function handle(req, res) {
    if (cloud) {
      const reqHost = req.headers['x-forwarded-host'] || req.headers.host
      const proto = req.headers['x-forwarded-proto'] || (req.socket?.encrypted ? 'https' : 'http')
      ensure((!cloud.host || reqHost === cloud.host) && (!req.headers.origin || req.headers.origin === proto + '://' + reqHost),
        403, 'Invalid portal address.')
      ensure(now() >= cloud.starts, 403, 'Registration has not opened yet.')
    } else checkOrigin(req)
    checkWindow()
    const params = new URL(req.url, 'http://localhost').searchParams
    const action = params.get('action')
    const method = ['login', 'logout', 'submit'].includes(action) ? 'POST' : 'GET'
    ensure(req.method === method, 405, 'Unsupported request method.')
    if (action === 'session') {
      const valid = Boolean(authenticated(req, params.get('role')))
      return json(res, { authenticated: valid, expiresAt: store.expiresAt })
    }
    if (action === 'login' || action === 'logout') return changeSession(req, res, action === 'login')
    ensure(authenticated(req, action === 'submit' ? 'guest' : 'admin'), 401, 'Please sign in again.')
    if (action === 'submit') return upload(() => submit(req, res))
    if (action === 'entries') return json(res, { entries: await store.entries() })
    ensure(action === 'document', 404, 'Unknown action.')
    const id = params.get('id')
    const page = params.get('page')
    ensure(uuid.test(id) && ['0', '1'].includes(page), 400, 'Invalid file request.')
    const bytes = await store.document(id, Number(page))
    ensure(bytes, 404, 'ID file not found.')
    const type = mediaType(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength))
    res.setHeader('Content-Type', type)
    res.setHeader('Content-Disposition', 'attachment; filename="id.' + (type === 'image/jpeg' ? 'jpg' : 'pdf') + '"')
    res.end(bytes)
  }

  function middleware(req, res, next) {
    if (req.url.split('?')[0] !== '/api/wedding') {
      if (next) {
        req.url = req.url.replace(/^\/wedding(entry|portal)\/?(?=\?|$)/, '/wedding.html')
        return next()
      }
      res.writeHead(404).end()
      return
    }
    res.setHeader('Cache-Control', 'private, no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox")
    return handle(req, res).catch(error => {
      req.resume()
      if (res.destroyed || res.headersSent) return
      const expected = error instanceof RequestError
      if (!expected) console.error('[wedding]', error)
      const raw = String(error?.message || '')
      let status = expected ? error.status : 500
      let message = expected ? error.message : 'Could not complete this request. Please try again.'
      if (!expected && cloud) {
        if (/no token found|BLOB_READ_WRITE_TOKEN|BLOB_STORE_ID|No store/i.test(raw)) {
          status = 503
          message = 'Connect a private Vercel Blob store to this project in Production and redeploy.'
        } else if (/public store|private store|private access|access must be/i.test(raw)) {
          status = 503
          message = 'A private Vercel Blob store is required.'
        } else if (/unauthorized|forbidden|access denied|invalid token/i.test(raw)) {
          status = 503
          message = 'Private Vercel Blob authorization failed. Check the connected store in Vercel.'
        }
      }
      res.statusCode = status
      json(res, { error: message })
    })
  }

  return {
    middleware,
    close() {
      store?.close?.()
      store = undefined
    },
  }
}
