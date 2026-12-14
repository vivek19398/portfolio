import { useRef } from 'react'
import rings from './rings.svg'

const paths = {
  calendar: 'M6 5h12a2 2 0 012 2v12a2 2 0 01-2 2H6a2 2 0 01-2-2V7a2 2 0 012-2ZM8 3v4m8-4v4M4 10h16M8 14h.3m3.7 0h.3m3.7 0h.3M8 17.5h.3m3.7 0h.3',
  moon: 'M20.5 14A9 9 0 0110 3.5 9 9 0 1020.5 14Z',
  sunrise: 'M2 17h20M5 21h14M7 17a5 5 0 0110 0M12 9V2m-3 3 3-3 3 3M4 10l2 2m14-2-2 2',
  sun: 'M17 12a5 5 0 11-10 0 5 5 0 0110 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  sunset: 'M2 17h20M5 21h14M7 17a5 5 0 0110 0M12 2v7m-3-3 3 3 3-3M4 10l2 2m14-2-2 2',
  pin: 'M20 10c0 5-6 10-8 12-2-2-8-7-8-12a8 8 0 1116 0Zm-5.2 0a2.8 2.8 0 11-5.6 0 2.8 2.8 0 015.6 0Z',
  external: 'M6 18 18 6M7 6h11v11',
  envelope: 'M4 5h16a2 2 0 012 2v10a2 2 0 01-2 2H4a2 2 0 01-2-2V7a2 2 0 012-2ZM3 6l9 7 9-7M3 18l6.5-7m11.5 7-6.5-7',
  lock: 'M6.5 10h11a2 2 0 012 2v8a2 2 0 01-2 2h-11a2 2 0 01-2-2v-8a2 2 0 012-2ZM7 10V7a5 5 0 0110 0v3M12 15v2.5',
  show: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Zm13 0a3 3 0 11-6 0 3 3 0 016 0Z',
  hide: 'M3 3l18 18M9 5.5a11 11 0 013-.5c6.5 0 10 7 10 7a19 19 0 01-3 4m-3 2c-1 .6-2.5 1-4 1C5.5 19 2 12 2 12s1-2.5 4-5m3.8 2.8a3.1 3.1 0 004.4 4.4',
  arrow: 'M2 12h19m-7-7 7 7-7 7',
  down: 'M6 9l6 6 6-6',
  close: 'M6 6l12 12M6 18 18 6',
  file: 'M14 2H5v20h14V7l-5-5v5h5M9 12h6m-6 4h6',
  upload: 'M12 16V3M6 9l6-6 6 6M4 14v6h16v-6',
  check: 'M4 12l5 5L20 6',
  logout: 'M10 4H4v16h6m-1-8h12m-5-5 5 5-5 5',
  search: 'M20 20l-5-5m2-5a7 7 0 1 1-14 0 7 7 0 1 1 14 0Z',
  refresh: 'M20 4v6h-6M4 20v-6h6M20 10a8.25 8.25 0 0 0-15-3m-1 7a8.25 8.25 0 0 0 15 3',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
}

export function Icon({ name, size = 20 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  )
}

const venueUrl = 'https://maps.app.goo.gl/CsuercYMMzNc7hrr7'

export function VenueMap() {
  return (
    <section className="venue-map" aria-label="Wedding venue">
      <h3><Icon name="pin" size={19} />Sula Vineyards, Nashik</h3>
      <iframe title="Map of Sula Vineyards, Nashik" loading="lazy" referrerPolicy="no-referrer"
        src="https://www.google.com/maps?q=Sula+Vineyards%2C+Nashik%2C+Maharashtra%2C+India&z=15&output=embed" />
      <a href={venueUrl} target="_blank" rel="noopener noreferrer" className="text-button">
        Open in Google Maps<Icon name="external" size={17} />
      </a>
    </section>
  )
}

export function Heading() {
  return (
    <header className="occasion">
      <p className="flanked">The wedding of</p>
      <h1>Kritika <i>&amp;</i> Palash</h1>
      <div className="occasion-info">
        <span><Icon name="calendar" size={18} />19 &amp; 20 December 2026</span>
        <a href={venueUrl} target="_blank" rel="noopener noreferrer">
          <Icon name="pin" size={19} />Sula Vineyards, Nashik<Icon name="external" size={15} />
        </a>
      </div>
    </header>
  )
}

export function Flourish() {
  return <div className="flanked flourish"><img src={rings} width="60" height="45" alt="" /></div>
}

export function Invitation() {
  const dialog = useRef<HTMLDialogElement>(null)
  return <>
    <button className="text-button invitation" type="button" onClick={() => dialog.current?.showModal()}>
      <Icon name="envelope" size={18} />View invitation
    </button>
    <dialog className="invitation-dialog" aria-label="Wedding invitation" ref={dialog} onClick={e => {
      if (e.target === e.currentTarget) dialog.current?.close()
    }}>
      <button type="button" aria-label="Close invitation" onClick={() => dialog.current?.close()}><Icon name="close"/></button>
      <img src="/wedding/invitation.jpg" alt="The wedding of Kritika and Palash, 19th and 20th December 2026 at Sula Vineyards"
        loading="lazy" width="864" height="1152" />
    </dialog>
  </>
}
