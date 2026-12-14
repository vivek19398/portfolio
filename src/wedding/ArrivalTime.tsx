import { useRef, useState } from 'react'
import { Icon } from './Details'

// Work in IST wall-clock minutes, independent of the guest's device timezone.
const span = 3 * 60
const ranges = ['moon', 'moon', 'sunrise', 'sun', 'sun', 'sun', 'sunset', 'moon'] as const
const pad = (n: number) => String(n).padStart(2, '0')
const value = (minutes: number) => pad(Math.floor(minutes / 60)) + ':' + pad(minutes % 60)

function label(minutes: number, withMinutes = false) {
  const hour = Math.floor(minutes / 60) % 24
  const suffix = hour < 12 ? 'AM' : 'PM'
  return (hour % 12 || 12) + (withMinutes ? ':' + pad(minutes % 60) : '') + ' ' + suffix
}

function rangeLabel(start: number) {
  return label(start) + ' – ' + label(start + span)
}

export function ArrivalTime({ missing, onChoose }: { missing: boolean; onChoose: () => void }) {
  const [start, setStart] = useState<number | null>(null)
  const [custom, setCustom] = useState(false)
  const [selected, setSelected] = useState('')
  const picker = useRef<HTMLDivElement>(null)

  function chooseRange(next: number | null) {
    const previous = start
    onChoose()
    setStart(next)
    setCustom(false)
    setSelected('')
    requestAnimationFrame(() => {
      const target = next === null ? '[data-start="' + previous + '"]' : 'input'
      picker.current?.querySelector<HTMLElement>(target)?.focus({ preventScroll: true })
      picker.current?.scrollIntoView({ block: 'nearest' })
    })
  }

  return (
    <div ref={picker} className="time-picker" role="group" aria-labelledby="time-label">
      <div className="time-top">
        <span id="time-label">Arrival time (IST)</span>
        {start === null ? <span>Choose a range</span> :
          <button type="button" className="text-button" onClick={() => chooseRange(null)}>
            Change range
          </button>}
      </div>
      {missing && <p role="alert">Choose an arrival range, then select a time.</p>}
      {start === null ? (
        <div className="time-grid ranges">
          {ranges.map((icon, i) => <button key={i} type="button" data-start={i * span}
            onClick={() => chooseRange(i * span)}>
            <Icon name={icon} size={17} />{rangeLabel(i * span)}
          </button>)}
        </div>
      ) : (
        <div className="time-detail">
          <p id="time-range" aria-live="polite">
            <Icon name={ranges[start / span]} size={17} />{rangeLabel(start)}
          </p>
          {custom ? (
            <label>Exact arrival time (IST)
              <input type="time" required autoFocus name="time" min={value(start)} max={value(start + span - 1)}
                value={selected} onChange={event => setSelected(event.target.value)} />
            </label>
          ) : (
            <div className="time-grid slots" role="radiogroup" aria-labelledby="time-range">
              {Array.from({ length: span / 15 }, (_, i) => {
                const minutes = start + i * 15
                const time = value(minutes)
                return <label key={time}>
                  <input type="radio" required name="time" value={time} checked={selected === time}
                    onChange={() => setSelected(time)} />
                  <span>{label(minutes, true)}</span>
                </label>
              })}
            </div>
          )}
          <button type="button" className="text-button" onClick={() => {
            setSelected('')
            setCustom(!custom)
          }}>{custom ? 'Show 15-minute options' : 'Enter a different time'}</button>
        </div>
      )}
    </div>
  )
}
