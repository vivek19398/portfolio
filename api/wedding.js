import { randomBytes } from 'node:crypto'
import { get, put } from '@vercel/blob'
import { createWeddingDemo } from '../server/wedding.mjs'
import { blobStore } from '../server/wedding-blob.mjs'

// A private, write-once key keeps sessions and records readable across cold
// starts and token rotation. Never use a public store or an in-memory fallback.
async function signingKey(credentials, expires) {
  const path = 'wedding-2026/' + expires + '-key-v1'
  const options = { ...credentials, access: 'private' }
  const read = async () => {
    const file = await get(path, { ...options, useCache: false })
    if (!file) return null
    if (file.statusCode !== 200 || !file.blob.url.includes('.private.blob.vercel-storage.com/')) {
      throw new Error('Private storage required')
    }
    const key = await new Response(file.stream).text()
    if (!/^[a-f0-9]{64}$/.test(key)) throw new Error('Invalid storage key')
    return key
  }
  const existing = await read()
  if (existing) return existing
  const key = randomBytes(32).toString('hex')
  try {
    await put(path, key, { ...options, addRandomSuffix: false, allowOverwrite: false,
      ttlDays: Math.max(1, Math.ceil((expires - Date.now()) / 86400000)) })
    return key
  } catch (error) {
    // Another instance may have created the key first.
    const winner = await read()
    if (winner) return winner
    throw error
  }
}

async function initialize(starts, expires) {
  const env = process.env
  const storeId = env.BLOB_STORE_ID || env.BLOB_READ_WRITE_TOKEN_STORE_ID
  const token = env.BLOB_READ_WRITE_TOKEN_READ_WRITE_TOKEN
  if (!storeId && !token && !env.BLOB_READ_WRITE_TOKEN) throw new Error('No store connected')
  const credentials = {
    ...(storeId && { storeId }),
    ...(token && !env.BLOB_READ_WRITE_TOKEN && { token }),
  }
  const secret = env.WEDDING_SECRET || await signingKey(credentials, expires)
  return createWeddingDemo({ cloud: {
    secret, guest: env.WEDDING_GUEST_CODE, admin: env.WEDDING_ADMIN_CODE,
    host: env.WEDDING_HOST, starts,
    store: blobStore({ secret, credentials, expires }),
  } })
}

let portal
export default async function handler(req, res) {
  const starts = Date.parse(process.env.WEDDING_START || '2026-12-14T00:00:00+05:30')
  const expires = starts + 7 * 86400000
  res.setHeader('Cache-Control', 'no-store')
  if (!(Date.now() >= starts && Date.now() < expires)) {
    res.writeHead(410, { 'Content-Type': 'application/json' })
    return res.end(JSON.stringify({ error: 'Registration is closed.' }))
  }
  try {
    portal ??= initialize(starts, expires)
    const app = await portal
    return app.middleware(req, res)
  } catch (error) {
    const message = error.message === 'No store connected' ? 'Connect a private Blob store to this project in Production.'
      : /public store|private store|private storage required/i.test(error.message) ? 'A private Blob store is required.'
      : /token|unauthorized|forbidden|access denied/i.test(error.message) ? 'Private storage authorization failed.'
      : 'Private wedding storage is unavailable.'
    portal = undefined
    res.writeHead(503, { 'Content-Type': 'application/json' })
    return res.end(JSON.stringify({ error: message }))
  }
}
