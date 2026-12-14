import { createWeddingDemo } from '../server/wedding.mjs'
import { blobStore } from '../server/wedding-blob.mjs'

let portal
export default function handler(req, res) {
  const { WEDDING_HOST: host, WEDDING_SECRET: secret, WEDDING_GUEST_CODE: guest,
    WEDDING_ADMIN_CODE: admin, WEDDING_START, BLOB_STORE_ID, BLOB_READ_WRITE_TOKEN_STORE_ID } = process.env
  const storeId = BLOB_STORE_ID || BLOB_READ_WRITE_TOKEN_STORE_ID
  const starts = Date.parse(WEDDING_START)
  if (!host || !storeId || !guest || !admin || guest === admin ||
      !secret || secret.length < 32 || !Number.isFinite(starts)) {
    res.setHeader('Cache-Control', 'no-store')
    res.writeHead(503, { 'Content-Type': 'application/json' })
    return res.end(JSON.stringify({ error: 'Registration is unavailable.' }))
  }
  portal ??= createWeddingDemo({ cloud: {
    secret, guest, admin, host, starts,
    store: blobStore({ secret, storeId, expires: starts + 7 * 86400000 }),
  } })
  return portal.middleware(req, res)
}
