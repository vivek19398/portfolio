import { createHash } from 'node:crypto'

// Match the simple private Vercel Blob connection pattern used in Bhabhi / Tulla:
// let @vercel/blob use standard BLOB_READ_WRITE_TOKEN / BLOB_STORE_ID automatically,
// and transparently support custom-prefixed Vercel Blob env vars when present.
export function resolveBlobOptions(env = process.env) {
  if (env.BLOB_READ_WRITE_TOKEN || env.BLOB_STORE_ID) return {}
  if (env.BLOB_READ_WRITE_TOKEN_READ_WRITE_TOKEN) {
    return { token: env.BLOB_READ_WRITE_TOKEN_READ_WRITE_TOKEN }
  }
  if (env.BLOB_READ_WRITE_TOKEN_STORE_ID) {
    return { storeId: env.BLOB_READ_WRITE_TOKEN_STORE_ID }
  }
  const entries = Object.entries(env).filter(([, value]) => typeof value === 'string' && value.trim())
  const tokenMatch =
    entries.find(([key, value]) => key.endsWith('_READ_WRITE_TOKEN') && value.startsWith('vercel_blob_rw_')) ||
    entries.find(([key]) => /(WEDDING|BLOB).*_READ_WRITE_TOKEN$/i.test(key)) ||
    entries.find(([key]) => key.endsWith('_READ_WRITE_TOKEN'))
  if (tokenMatch) return { token: tokenMatch[1].trim() }
  const storeMatch =
    entries.find(([key, value]) => key.endsWith('_STORE_ID') && value.startsWith('store_')) ||
    entries.find(([key]) => /(WEDDING|BLOB).*_STORE_ID$/i.test(key))
  if (storeMatch) return { storeId: storeMatch[1].trim() }
  return {}
}

export function blobSecretSeed(env = process.env) {
  const resolved = resolveBlobOptions(env)
  return resolved.token || resolved.storeId || env.BLOB_READ_WRITE_TOKEN || env.BLOB_STORE_ID || ''
}

function fileContentType(bytes) {
  return bytes[0] === 0xff && bytes[1] === 0xd8 ? 'image/jpeg' : 'application/pdf'
}

function computeDigest(fields, files) {
  const hash = createHash('sha256').update(JSON.stringify([
    fields.name, fields.date, fields.time, fields.idType,
    fields.party, fields.partySize, fields.position,
  ]))
  for (const file of files) hash.update(String(file.length) + ':').update(file)
  return hash.digest('hex')
}

// Simple private Vercel Blob store:
// - Guest metadata JSON:  wedding-2026/<expires>/entries/<id>.json
// - Guest ID documents:   wedding-2026/<expires>/files/<id>-0 (and -1)
export function blobStore({ expires, env = process.env, now = Date.now, client, load = () => import('@vercel/blob') }) {
  const getClient = () => (client ? Promise.resolve(client) : load())
  const prefix = 'wedding-2026/' + expires + '/'
  const entryPath = id => prefix + 'entries/' + id + '.json'
  const filePath = (id, page) => prefix + 'files/' + id + '-' + page
  const options = () => resolveBlobOptions(env)
  const ttl = () => Math.max(1, Math.ceil((expires - now()) / 86400000))
  const entryCache = new Map()

  async function readEntryByPath(pathname) {
    const cached = entryCache.get(pathname)
    if (cached) return cached
    const sdk = await getClient()
    const result = await sdk.get(pathname, { ...options(), access: 'private', useCache: false })
    if (!result || result.statusCode !== 200) return null
    const row = await new Response(result.stream).json()
    entryCache.set(pathname, row)
    return row
  }

  async function readEntry(id) {
    return readEntryByPath(entryPath(id))
  }

  return {
    expiresAt: new Date(expires).toISOString(),
    isClosed: () => now() >= expires,

    async entries() {
      const sdk = await getClient()
      const pathnames = []
      let cursor
      do {
        const result = await sdk.list({
          ...options(),
          prefix: prefix + 'entries/',
          limit: 1000,
          ...(cursor ? { cursor } : {}),
        })
        for (const blob of result.blobs) {
          if (blob.pathname.endsWith('.json')) pathnames.push(blob.pathname)
        }
        cursor = result.hasMore ? result.cursor : undefined
      } while (cursor)

      const rows = []
      const batchSize = 12
      for (let i = 0; i < pathnames.length; i += batchSize) {
        const loaded = await Promise.all(pathnames.slice(i, i + batchSize).map(readEntryByPath))
        for (const row of loaded) {
          if (row) {
            const { digest, ...publicRow } = row
            rows.push(publicRow)
          }
        }
      }
      return rows
    },

    async save({ requestId, files, ...fields }) {
      const sdk = await getClient()
      const digest = computeDigest(fields, files)
      const existing = await readEntry(requestId)
      if (existing) return existing.digest === digest

      if (fields.position > 1) {
        const lead = await readEntry(fields.party)
        if (!lead || lead.partySize !== fields.partySize || lead.position !== 1) return false
      }

      const ttlDays = ttl()
      await Promise.all(files.map((file, page) => sdk.put(filePath(requestId, page), file, {
        ...options(),
        access: 'private',
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: fileContentType(file),
        ttlDays,
      })))

      const record = {
        id: requestId,
        createdAt: new Date(now()).toISOString(),
        ...fields,
        files: files.length,
        digest,
      }
      const pathname = entryPath(requestId)
      try {
        await sdk.put(pathname, JSON.stringify(record), {
          ...options(),
          access: 'private',
          addRandomSuffix: false,
          allowOverwrite: false,
          contentType: 'application/json',
          ttlDays,
        })
      } catch (error) {
        const winner = await readEntry(requestId)
        if (winner) return winner.digest === digest
        throw error
      }
      entryCache.set(pathname, record)
      return true
    },

    async document(id, page) {
      const sdk = await getClient()
      const result = await sdk.get(filePath(id, page), {
        ...options(),
        access: 'private',
        useCache: false,
      })
      if (!result || result.statusCode !== 200) return undefined
      return Buffer.from(await new Response(result.stream).arrayBuffer())
    },
  }
}
