import { useState, type FormEvent } from 'react'
import { Flourish, Icon, VenueMap } from './Details'
import { ArrivalTime } from './ArrivalTime'
import arrivalDates from './arrivalDates.json'
import { prepareDocument } from './prepareDocument'
import { PortalError, weddingRequest } from './api'

type Props = { onExpired: () => void; onSignOut: () => void }
type Attachment = { file: File; label: string }
const weekday = new Intl.DateTimeFormat('en-IN', { weekday: 'short', timeZone: 'Asia/Kolkata' })
const dayMonth = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })
const indianTime = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', hour12: true,
})

function sampleFile() {
  const canvas = document.createElement('canvas')
  canvas.width = 800
  canvas.height = 480
  const context = canvas.getContext('2d')!
  context.fillStyle = '#fff9ef'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.strokeStyle = '#ba8b52'
  context.strokeRect(20, 20, 760, 440)
  context.textAlign = 'center'
  context.fillStyle = '#692335'
  context.font = '56px Georgia'
  context.fillText('Kritika & Palash', 400, 205)
  context.font = '24px sans-serif'
  context.fillText('SAMPLE FILE  ·  NO PERSONAL DATA', 400, 290)
  return new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.9))
}

export function GuestForm({ onExpired, onSignOut }: Props) {
  const [files, setFiles] = useState<Attachment[]>([])
  const [error, setError] = useState('')
  const [missingRange, setMissingRange] = useState(false)
  const [preparing, setPreparing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [receipt, setReceipt] = useState<{ name: string; arrival: string } | null>(null)
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const [size, setSize] = useState(1)
  const [party, setParty] = useState('')
  const [saved, setSaved] = useState<{name: string; date: string; time: string; arrival: string}[]>([])
  const [same, setSame] = useState(true)
  const first = saved[0]
  const position = saved.length + 1
  const disabled = busy || preparing

  async function attach(selection: File[] | 'sample') {
    if (disabled) return
    setError('')
    setPreparing(true)
    try {
      if (selection === 'sample') {
        const sample = await sampleFile()
        if (!sample) throw new Error('Couldn’t create a sample. Try uploading a sample photo.')
        const file = new File([sample], 'sample.jpg', { type: 'image/jpeg' })
        setFiles([{ file, label: file.name }])
        return
      }
      if (files.length + selection.length > 2) throw new Error('Choose up to two files for one ID.')
      const added: Attachment[] = []
      for (const file of selection) added.push({ label: file.name, file: await prepareDocument(file) })
      setFiles([...files, ...added])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t add the file. Try another one.')
    } finally {
      setPreparing(false)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (disabled) return
    const form = new FormData(event.currentTarget)
    const name = String(form.get('name')).trim()
    if (!name) return setError('Please enter your full name.')
    if (!form.get('time')) {
      event.currentTarget.querySelector<HTMLButtonElement>('[data-start]')?.focus()
      return setMissingRange(true)
    }
    if (!files.length) return setError('Attach a file or choose the sample file.')
    form.set('requestId', requestId)
    form.set('party', party || requestId)
    form.set('partySize', String(size))
    form.set('position', String(position))
    for (const { file } of files) form.append('files', file, file.type === 'application/pdf' ? 'document.pdf' : 'photo.jpg')
    setError('')
    setBusy(true)
    try {
      const result = await weddingRequest('submit', form)
      if (result.id !== requestId) throw new Error()
      const arrival = new Date(form.get('date') + 'T' + form.get('time') + ':00+05:30')
      const member = { name, date: String(form.get('date')), time: String(form.get('time')), arrival: indianTime.format(arrival) }
      setSaved([...saved, member])
      if (position === size) setReceipt(member)
      else {
        setParty(party || requestId)
        setRequestId(crypto.randomUUID())
        setSame(true)
      }
      setFiles([])
      window.scrollTo(0, 0)
    } catch (e) {
      if (e instanceof PortalError && [401, 410].includes(e.status)) return onExpired()
      setError(e instanceof PortalError ? e.message : 'We couldn’t confirm your registration. Please retry.')
    } finally {
      setBusy(false)
    }
  }

  const signOut = <button type="button" className="text-button" onClick={onSignOut} disabled={busy}>
    <Icon name="logout" size={16} />Sign out
  </button>

  if (receipt) return (
    <section className="paper confirmation">
      <Flourish />
      <h2 role="status">You’re all set!</h2>
      {size > 1 ? <>
        <p className="intro">All {size} guests are registered.</p>
        <div className="saved-members">{saved.map((guest, i) => <p key={i}>{guest.name} · {guest.arrival} IST</p>)}</div>
      </> : <><p className="intro">Thank you, {receipt.name}. The hospitality desk has received your details.</p>
      <p className="receipt"><Icon name="calendar" />{receipt.arrival} IST</p></>}
      <VenueMap />
      <button className="primary" type="button" onClick={() => {
        setReceipt(null)
        setSaved([])
        setSize(1)
        setParty('')
        setSame(true)
        setRequestId(crypto.randomUUID())
      }}>Register another guest<Icon name="arrow" /></button>
      {signOut}
    </section>
  )

  return (
    <section className="paper guest-form">
      <div className="form-top">
        <h2>Guest details</h2>
        {signOut}
      </div>
      <p className="intro">Register one adult at a time. Each guest needs their own ID.</p>
      <form key={requestId} onSubmit={submit}>
        <fieldset disabled={disabled}>
          {!first && <label>Number of adults
            <span className="select">
              <select value={size} onChange={event => setSize(Number(event.target.value))}>
                {Array.from({ length: 400 }, (_, i) => <option key={i} value={i+1}>{i+1} {i ? 'adults' : 'adult'}</option>)}
              </select>
              <Icon name="down" size={18} />
            </span>
          </label>}
          {size > 1 && <div className="party-progress" role="status">
            <strong>Guest {position} of {size}</strong>
            <progress value={position} max={size} />
            {first && <p>Saved · {saved.map(member => member.name).join(', ')}</p>}
          </div>}
          <label>Full name
            <input name="name" required maxLength={100} placeholder="As shown on your ID" autoComplete="name" />
          </label>
          {first && <button className="same-arrival" type="button" aria-pressed={same} onClick={() => {
            setSame(!same)
            setMissingRange(false)
          }}>
            <span>{same && <Icon name="check" size={16}/>}</span>
            <div>Same arrival as {first.name}<small>{first.arrival} IST</small></div>
          </button>}
          {first && same ? <>
            <input type="hidden" name="date" value={first.date} />
            <input type="hidden" name="time" value={first.time} />
          </> : <>
          <div role="radiogroup" aria-labelledby="date-label">
            <div className="time-top"><span id="date-label">Arrival date</span><span>December 2026</span></div>
            <div className="time-grid arrival-dates">
              {arrivalDates.map(date => (
                <label key={date}>
                  <input type="radio" name="date" required value={date} />
                  <span><small>{weekday.format(new Date(date))}</small>{dayMonth.format(new Date(date))}</span>
                </label>
              ))}
            </div>
          </div>
          <ArrivalTime missing={missingRange} onChoose={() => setMissingRange(false)} />
          </>}
          <label>Photo ID with address
            <span className="select">
              <select required name="idType" defaultValue="">
                <option value="" disabled>Select ID type</option>
                <option>Passport</option>
                <option>Aadhaar Card</option>
                <option>Driving Licence</option>
              </select>
              <Icon name="down" size={18} />
            </span>
          </label>
          <div className="attachments">
            <p className="demo-notice"><strong>Demo only.</strong> Please don’t upload a real ID.</p>
            {files.map(({ label }, i) => <div className="attachment" key={i}>
              <Icon name="file" size={18} /><span>{label}</span>
              <button type="button" aria-label={'Remove ' + label} onClick={() => {
                setFiles(files.filter((_, n) => n !== i))
                setError('')
              }}><Icon name="close"/></button>
            </div>)}
            {files.length < 2 && <div className="upload">
              <label>
                <input type="file" multiple={!files.length} aria-label="Upload ID"
                  accept="image/jpeg,image/png,image/webp,image/heif,image/heic,.heic,.heif,application/pdf"
                  onChange={event => {
                    const chosen = Array.from(event.target.files ?? [])
                    event.target.value = ''
                    if (chosen.length) void attach(chosen)
                  }}/>
                <Icon name="upload" size={18} />
                {preparing ? 'Preparing…' : files.length ? 'Add reverse side (optional)' : 'Upload file'}
              </label>
              {!files.length && <><span>or</span><button type="button" onClick={() => attach('sample')}>Use sample file</button></>}
            </div>}
            {files.length < 2 && <p className="hint">Up to 2 files · Photos up to 12 MB compressed to 1 MB each · PDFs up to 1 MB each</p>}
          </div>
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={disabled}>
          {busy ? 'Saving…' : position < size ? 'Save & add next guest' : size > 1 ? 'Finish registration' : 'Submit details'}<Icon name="arrow" />
        </button>
      </form>
    </section>
  )
}
