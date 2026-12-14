import { useEffect, useRef, useState } from 'react'
import { Icon } from './Details'
import './desk.css'

type Entry = {
  party: string
  partySize: number
  position: number
  id: string
  name: string
  date: string
  time: string
  idType: 'Passport' | 'Aadhaar Card' | 'Driving Licence'
  createdAt: string
  files: number
}

type DeskProps = { onSignOut: () => void; onExpired: () => void }

const pageSize = 25
const day = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })
const clock = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' })
const byName = new Intl.Collator('en-IN', { sensitivity: 'base' })
const order = {
  'Arrival time': (a: Entry, b: Entry) =>
    a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || byName.compare(a.name, b.name),
  'Guest name': (a: Entry, b: Entry) => byName.compare(a.name, b.name),
  'Newest first': (a: Entry, b: Entry) => b.createdAt.localeCompare(a.createdAt),
}

function Documents({ entry, onExpired }: { entry: Entry; onExpired: () => void }) {
  const [pending, setPending] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)
  const [preview, setPreview] = useState<{ url: string; filename: string } | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => {
    if (!preview) return
    dialog.current?.showModal()
    return () => URL.revokeObjectURL(preview.url)
  }, [preview])

  async function viewFile(index: number) {
    const controller = new AbortController()
    request.current = controller
    setPending(index)
    setFailed(false)
    try {
      const params = new URLSearchParams({ action: 'document', id: entry.id, page: String(index) })
      const response = await fetch('/api/wedding?' + params, { signal: controller.signal, cache: 'no-store' })
      if (response.status === 401 || response.status === 410) return onExpired()
      if (!response.ok) throw new Error()
      const file = await response.blob()
      if (!file.size || !['image/jpeg', 'application/pdf'].includes(file.type)) throw new Error()
      // Avoid exposing a reusable URL, the guest's name or their original filename.
      if (controller.signal.aborted) return
      const url = URL.createObjectURL(file)
      const filename = `id-${entry.id.slice(0, 8)}-${index + 1}.${file.type === 'application/pdf' ? 'pdf' : 'jpg'}`
      setPreview({ url, filename })
    } catch {
      if (!controller.signal.aborted) setFailed(true)
    } finally {
      setPending(null)
    }
  }

  return (
    <div className="desk-files">
      {Array.from({ length: entry.files }, (_, i) => (
        <button key={i} type="button" disabled={pending !== null} onClick={() => viewFile(i)}
          aria-label={`View ${entry.name}’s ${entry.idType}, file ${i + 1} of ${entry.files}`}>
          <Icon name="show" size={17} />
          {pending === i ? 'Loading…' : entry.files === 1 ? 'View ID' : `File ${i + 1}`}
        </button>
      ))}
      {failed && <span role="alert">Couldn’t load the file. Please retry.</span>}
      {preview && <dialog ref={dialog} className="desk-preview" onClose={() => setPreview(null)}
        aria-label={entry.name + ' · ' + entry.idType}>
        <header>
          <strong>{entry.name} · {entry.idType}</strong>
          <button type="button" aria-label="Close document" onClick={() => dialog.current?.close()}><Icon name="close"/></button>
        </header>
        {preview.filename.endsWith('.jpg')
          ? <img src={preview.url} alt={entry.idType} />
          : <p>Download the PDF to view it.</p>}
        <a download={preview.filename} href={preview.url}><Icon name="download" size={18}/>Download ID</a>
      </dialog>}
    </div>
  )
}

export function Desk({ onSignOut, onExpired }: DeskProps) {
  const [entries, setEntries] = useState<Entry[]>([])
  const [updated, setUpdated] = useState<Date | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [query, setQuery] = useState('')
  const [date, setDate] = useState('')
  const [sort, setSort] = useState<keyof typeof order>('Arrival time')
  const [page, setPage] = useState(0)
  const results = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const refreshVisible = () => { if (!document.hidden) setRefresh(n => n + 1) }
    document.addEventListener('visibilitychange', refreshVisible)
    return () => document.removeEventListener('visibilitychange', refreshVisible)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      setLoading(true)
      setError('')
      try {
        const response = await fetch('/api/wedding?action=entries', { signal: controller.signal, cache: 'no-store' })
        if (response.status === 401 || response.status === 410) return onExpired()
        const data = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(data.error || 'Couldn’t load the latest arrivals. Please refresh to try again.')
        if (!Array.isArray(data.entries)) throw new Error('Couldn’t load the latest arrivals. Please refresh to try again.')
        setEntries(data.entries)
        setUpdated(new Date())
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err instanceof Error && err.message ? err.message : 'Couldn’t load the latest arrivals. Please refresh to try again.')
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    load()
    return () => controller.abort()
  }, [refresh, onExpired])

  const dates = [...new Set(entries.map(entry => entry.date))].sort()
  const needle = query.trim().toLocaleLowerCase()
  const groups = new Map<string, Entry[]>()
  for (const entry of entries) {
    const group = groups.get(entry.party)
    if (group) group.push(entry)
    else groups.set(entry.party, [entry])
  }
  const matches = [...groups.values()].filter(group =>
    group.some(member => !date || member.date === date) &&
    group.some(member => member.name.toLocaleLowerCase().includes(needle)))
  for (const group of matches) group.sort(order[sort])
  matches.sort((a, b) => order[sort](a[0], b[0]))
  const count = matches.reduce((total, group) => total + group.length, 0)
  const pages = Math.ceil(matches.length / pageSize)
  const current = Math.max(0, Math.min(page, pages - 1))
  const start = current * pageSize
  const visible = matches.slice(start, start + pageSize)

  function changePage(next: number) {
    setPage(next)
    results.current?.focus({ preventScroll: true })
    results.current?.scrollIntoView({ block: 'start' })
  }

  return (
    <div className="wed-desk">
      <div className="desk-wrap">
        <header className="desk-top">
          <strong>Kritika <i>&amp;</i> Palash</strong>
          <button type="button" onClick={onSignOut}><Icon name="logout" />Sign out</button>
        </header>
        <div className="desk-intro">
          <div>
            <p className="desk-kicker">Hospitality desk</p>
            <h1>Guest arrivals</h1>
          </div>
          <div className="desk-actions">
            {updated && <span>Updated {clock.format(updated)} IST</span>}
            <button type="button" onClick={() => setRefresh(n => n + 1)} disabled={loading}>
              <Icon name="refresh" />{loading ? 'Updating…' : 'Refresh'}
            </button>
          </div>
        </div>
        <div className="desk-filters">
          <label className="desk-search">
            <Icon name="search" />
            <input type="search" value={query} autoComplete="off" spellCheck={false}
              placeholder="Search by guest name" aria-label="Search by guest name"
              onChange={event => { setQuery(event.target.value); setPage(0) }} />
          </label>
          <select aria-label="Arrival date" value={date} onChange={event => { setDate(event.target.value); setPage(0) }}>
            <option value="">All dates</option>
            {dates.map(d => <option key={d} value={d}>{day.format(new Date(d))}</option>)}
          </select>
          <select aria-label="Sort by" value={sort} onChange={event => {
            setSort(event.target.value as keyof typeof order)
            setPage(0)
          }}>
            {Object.keys(order).map(label => <option key={label}>{label}</option>)}
          </select>
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="desk-results" ref={results} tabIndex={-1}>
          <div className="desk-count" role="status">
            <span>{updated
              ? `${count === entries.length ? entries.length : count + ' of ' + entries.length} ${entries.length === 1 ? 'guest' : 'guests'}`
              : loading ? 'Loading arrivals…' : 'List unavailable'}</span>
            <span>All times in IST</span>
          </div>
          {updated && !visible.length && (
            <div className="desk-empty">
              {!entries.length ? 'No guests have registered yet.' : <>
                No guests match these filters.
                <button type="button" onClick={() => { setQuery(''); setDate(''); setPage(0) }}>Clear filters</button>
              </>}
            </div>
          )}
          {visible.map(group => {
            const lead = group.find(member => member.position === 1) ?? group[0]
            return <article className="desk-party" key={lead.party}>
            {lead.partySize > 1 && <header>
              <strong>{lead.name}’s group</strong>
              <span>{group.length === lead.partySize ? group.length + ' guests' : group.length + ' of ' + lead.partySize + ' registered'}</span>
            </header>}
            <table aria-label={'Arrivals for ' + lead.name}>
              <thead>
                <tr><th>Guest name</th><th>Arrival</th><th>Registered</th><th>ID type</th><th>Private files</th></tr>
              </thead>
              <tbody>
                {group.map(entry => (
                  <tr key={entry.id}>
                    <th scope="row">{needle && entry.name.toLocaleLowerCase().includes(needle) ? <mark>{entry.name}</mark> : entry.name}</th>
                    <td data-field="Arrival">{day.format(new Date(entry.date))} · {clock.format(new Date(`${entry.date}T${entry.time}:00+05:30`))}</td>
                    <td data-field="Registered">{day.format(new Date(entry.createdAt))} · {clock.format(new Date(entry.createdAt))}</td>
                    <td data-field="ID type">{entry.idType}</td>
                    <td><Documents entry={entry} onExpired={onExpired} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            </article>
          })}
          {pages > 1 && (
            <nav aria-label="Guest pages">
              <button type="button" disabled={!current} onClick={() => changePage(current - 1)}>Previous</button>
              <span>Page {current + 1} of {pages}</span>
              <button type="button" disabled={current === pages - 1} onClick={() => changePage(current + 1)}>Next</button>
            </nav>
          )}
        </div>
        <p className="desk-note">For hotel check-in only. Keep ID files private and remove downloaded copies after use.</p>
      </div>
    </div>
  )
}
