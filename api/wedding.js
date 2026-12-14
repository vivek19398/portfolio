import { createHash } from 'node:crypto'
import { createWeddingDemo } from '../server/wedding.mjs'
import { blobSecretSeed, blobStore } from '../server/wedding-blob.mjs'

export const config = {
  api: { bodyParser: false },
}

const DEFAULT_START = '2026-12-14T00:00:00+05:30'
const WINDOW_MS = 7 * 24 * 60 * 60 * 1000

let portal
let portalExpires

function getPortal(starts, expires) {
  if (portal && portalExpires === expires) return portal
  const env = process.env
  const secret = env.WEDDING_SECRET || createHash('sha256')
    .update('wedding-session-v1:' + (blobSecretSeed(env) || env.VERCEL_PROJECT_ID || 'atlas-wedding-2026'))
    .digest('hex')
  portal = createWeddingDemo({
    cloud: {
      secret,
      guest: env.WEDDING_GUEST_CODE,
      admin: env.WEDDING_ADMIN_CODE,
      host: env.WEDDING_HOST,
      starts,
      store: blobStore({ expires, env }),
    },
  })
  portalExpires = expires
  return portal
}

export default async function handler(req, res) {
  const starts = Date.parse(process.env.WEDDING_START || DEFAULT_START)
  const expires = starts + WINDOW_MS
  res.setHeader('Cache-Control', 'no-store')
  if (!(Date.now() >= starts && Date.now() < expires)) {
    res.writeHead(410, { 'Content-Type': 'application/json' })
    return res.end(JSON.stringify({ error: 'Registration is closed.' }))
  }
  return getPortal(starts, expires).middleware(req, res)
}
