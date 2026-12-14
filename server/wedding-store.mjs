import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const week = 7 * 24 * 60 * 60 * 1000

// Keep the start of the seven-day window across local server restarts. Store
// the files with their entry, so a failed insert never leaves an orphan upload.
export function openStore(directory, now) {
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const stat = lstatSync(directory)
  if (!stat.isDirectory() || (process.getuid && (stat.uid !== process.getuid() || (stat.mode & 0o077)))) {
    throw new Error('The wedding demo requires a private storage directory.')
  }
  // Only a running local demo needs a Node version with SQLite support.
  const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite')
  const db = new DatabaseSync(join(directory, 'demo.sqlite'))
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA secure_delete = ON;
    CREATE TABLE IF NOT EXISTS demo (singleton INTEGER PRIMARY KEY CHECK (singleton = 1), expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS arrivals (
      id TEXT PRIMARY KEY, digest TEXT NOT NULL, createdAt TEXT NOT NULL,
      name TEXT NOT NULL, date TEXT NOT NULL, time TEXT NOT NULL, idType TEXT NOT NULL,
      files INTEGER NOT NULL, first BLOB NOT NULL, second BLOB
    );
  `)
  db.prepare('INSERT OR IGNORE INTO demo VALUES (1, ?)').run(now() + week)
  const { expires } = db.prepare('SELECT expires FROM demo').get()
  // Existing registrations stay independent single-person parties.
  if (!db.prepare('PRAGMA table_info(arrivals)').all().some(column => column.name === 'party')) {
    db.exec(`
      BEGIN;
      ALTER TABLE arrivals ADD COLUMN party TEXT;
      ALTER TABLE arrivals ADD COLUMN partySize INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE arrivals ADD COLUMN position INTEGER NOT NULL DEFAULT 1;
      UPDATE arrivals SET party = id;
      CREATE UNIQUE INDEX party_member ON arrivals(party, position);
      COMMIT;
    `)
  }
  const insert = db.prepare('INSERT INTO arrivals VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
  const previous = db.prepare('SELECT partySize FROM arrivals WHERE party = ? AND position = ?')
  const existing = db.prepare('SELECT digest FROM arrivals WHERE id = ?')
  const list = db.prepare('SELECT id, createdAt, name, date, time, idType, files, party, partySize, position FROM arrivals')
  const document = db.prepare('SELECT CASE ? WHEN 0 THEN first ELSE second END AS file FROM arrivals WHERE id = ?')
  let purged = false
  let timer

  function isClosed() {
    if (!purged && now() >= expires) {
      db.exec('DELETE FROM arrivals')
      purged = true
    }
    return purged
  }
  // Also check on every request, including after laptop sleep or a restart.
  function schedulePurge() {
    if (!isClosed()) timer = setTimeout(schedulePurge, Math.max(1, expires - now())).unref()
  }
  schedulePurge()

  return {
    isClosed,
    expiresAt: new Date(expires).toISOString(),
    entries: () => list.all(),
    document: (id, index) => document.get(index, id)?.file,
    save({ requestId, name, date, time, idType, files, party, partySize, position }) {
      if (position > 1 && previous.get(party, position - 1)?.partySize !== partySize) return false
      const fields = [name, date, time, idType]
      const hash = createHash('sha256').update(JSON.stringify([...fields, party, partySize, position]))
      for (const file of files) hash.update(String(file.length) + ':').update(file)
      const digest = hash.digest('hex')
      const result = insert.run(requestId, digest, new Date(now()).toISOString(), ...fields,
        files.length, files[0], files[1] ?? null, party, partySize, position)
      return result.changes === 1 || existing.get(requestId)?.digest === digest
    },
    close() {
      clearTimeout(timer)
      db.close()
    },
  }
}
