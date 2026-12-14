import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'node:crypto'
import * as sdk from '@vercel/blob'

// One private object per adult. The encrypted directory entry lets the desk
// list arrivals without fetching hundreds of ID files on each refresh.
export function blobStore({ secret, credentials = {}, expires, now = Date.now, client = sdk }) {
  const key = createHash('sha256').update('wedding-records-v1:' + secret).digest()
  const prefix = 'wedding-2026/' + expires + '/'
  function seal(data, context) {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', key, iv)
    cipher.setAAD(Buffer.from(context))
    const bytes = Buffer.concat([cipher.update(data), cipher.final()])
    return Buffer.concat([iv, cipher.getAuthTag(), bytes])
  }
  function open(data, context) {
    const decoder = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12))
    decoder.setAAD(Buffer.from(context))
    decoder.setAuthTag(data.subarray(12, 28))
    return Buffer.concat([decoder.update(data.subarray(28)), decoder.final()])
  }
  const paths = new Map()
  async function index(id = '') {
    const records = new Map()
    let cursor
    do {
      const result = await client.list({ ...credentials, prefix: prefix + id, cursor, limit: 1000 })
      for (const { pathname, uploadedAt } of result.blobs) {
        const [guestId, encoded] = pathname.slice(prefix.length).split('/')
        const row = JSON.parse(open(Buffer.from(encoded, 'base64url'), guestId).toString())
        if (!records.has(guestId)) records.set(guestId, {
          ...row, id: guestId, createdAt: new Date(uploadedAt).toISOString(), pathname,
        })
      }
      cursor = result.hasMore ? result.cursor : undefined
    } while (cursor)
    return [...records.values()]
  }
  return {
    expiresAt: new Date(expires).toISOString(),
    isClosed: () => now() >= expires,
    async entries() {
      const rows = await index()
      paths.clear()
      for (const row of rows) paths.set(row.id, row)
      return rows.map(({ pathname, digest, split, ...row }) => row)
    },
    async save({ requestId, files, ...fields }) {
      const bytes = Buffer.concat(files)
      const row = { ...fields, files: files.length, split: files[0].length }
      row.digest = createHash('sha256').update(JSON.stringify(row)).update(bytes).digest('hex')
      const [old] = await index(requestId + '/')
      if (old) return old.digest === row.digest
      if (fields.position > 1) {
        const [lead] = await index(fields.party + '/')
        if (!lead || lead.partySize !== fields.partySize || lead.position !== 1) return false
      }
      const path = prefix + requestId + '/' + seal(JSON.stringify(row), requestId).toString('base64url')
      await client.put(path, seal(bytes, path), {
        ...credentials, access: 'private', addRandomSuffix: false, contentType: 'application/octet-stream',
        ttlDays: Math.max(1, Math.ceil((expires - now()) / 86400000)),
      })
      return true
    },
    async document(id, page) {
      const row = paths.get(id) ?? (await index(id + '/'))[0]
      if (!row || page >= row.files) return
      const result = await client.get(row.pathname, { ...credentials, access: 'private', useCache: false })
      if (result?.statusCode !== 200) return
      const data = open(Buffer.from(await new Response(result.stream).arrayBuffer()), row.pathname)
      return page ? data.subarray(row.split) : data.subarray(0, row.split)
    },
  }
}
