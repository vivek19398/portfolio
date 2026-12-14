import { StrictMode, useCallback, useEffect, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { Desk } from './Desk'
import { GuestForm } from './GuestForm'
import { Flourish, Heading, Icon, Invitation } from './Details'
import { PortalError, weddingRequest, type Role } from './api'
import './wedding.css'

const role: Role = location.pathname.replace(/\/$/, '') === '/weddingportal' ? 'admin' : 'guest'
const admin = role === 'admin'
const title = admin ? 'Hospitality Desk' : 'Guest Check-in'
document.title = title + ' · Kritika & Palash'

function Login({ onLogin, message }: { onLogin: () => void; message: string }) {
  const [shown, setShown] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const password = String(new FormData(event.currentTarget).get('password') ?? '')
    setError('')
    setBusy(true)
    try {
      const session = await weddingRequest('login', { role, password })
      if (session.authenticated) onLogin()
    } catch (e) {
      setError(e instanceof PortalError && e.status !== 401 ? e.message : 'Incorrect password. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="paper login">
      <Flourish />
      <h2>{title}</h2>
      <p className="intro">{admin ? 'Sign in to manage guest arrivals.' : 'Enter the password shared with your invitation.'}</p>
      <form onSubmit={submit}>
        <div className="password">
          <Icon name="lock" size={19} />
          <input required name="password" type={shown ? 'text' : 'password'} placeholder="Enter password"
            aria-label={admin ? 'Management password' : 'Guest password'} autoComplete="current-password"
            onChange={() => setError('')} autoCapitalize="none" spellCheck={false} />
          <button type="button" onClick={() => setShown(!shown)} aria-label={shown ? 'Hide password' : 'Show password'}>
            <Icon name={shown ? 'hide' : 'show'} />
          </button>
        </div>
        {(error || message) && <p role="alert">{error || message}</p>}
        <button className="primary" disabled={busy}>
          {busy ? 'Signing in…' : admin ? 'Sign in' : 'Continue'}<Icon name="arrow" />
        </button>
      </form>
      {admin ? <a className="text-button invitation" href="/weddingentry">Go to guest check-in</a> : <Invitation />}
    </section>
  )
}

function Wedding() {
  const [state, setState] = useState<'loading' | 'login' | 'open' | 'closed' | 'offline'>('loading')
  const [message, setMessage] = useState('')
  const [offlineMessage, setOfflineMessage] = useState('')
  const expired = useCallback(() => {
    setMessage('Your session has ended. Please sign in again.')
    setState('login')
  }, [])

  useEffect(() => {
    if (state !== 'loading' && state !== 'open') return
    let disposed = false
    async function check() {
      if (document.hidden && state === 'open') return
      try {
        const session = await weddingRequest('session&role=' + role)
        if (disposed) return
        setOfflineMessage('')
        if (state === 'loading') setState(session.authenticated ? 'open' : 'login')
        else if (!session.authenticated) expired()
      } catch (error) {
        if (disposed) return
        if (error instanceof PortalError && error.status === 410) setState('closed')
        else if (state === 'loading' || admin) {
          setOfflineMessage(error instanceof PortalError ? error.message : '')
          setState('offline')
        }
      }
    }
    void check()
    const timer = window.setInterval(check, 60_000)
    document.addEventListener('visibilitychange', check)
    return () => {
      disposed = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [state, expired])

  async function signOut() {
    setMessage('')
    setState('login')
    try {
      await weddingRequest('logout', { role })
    } catch {
      setMessage('Couldn’t confirm sign-out. Reconnect and sign out again.')
    }
  }

  if (state === 'open' && admin) return <Desk onExpired={expired} onSignOut={signOut} />

  return (
    <main className={state === 'open' ? 'vineyard registering' : 'vineyard'}>
      <Heading />
      {state === 'login' && <Login message={message} onLogin={() => setState('open')} />}
      {state === 'open' && <GuestForm onExpired={expired} onSignOut={signOut} />}
      {state === 'loading' && <p role="status" className="loading">Opening…</p>}
      {state === 'closed' && <section className="paper"><Flourish /><h2>Check-in has closed</h2>
        <p className="intro">Please contact the hospitality desk for assistance.</p></section>}
      {state === 'offline' && <section className="paper"><Flourish /><h2>Portal unavailable</h2>
        <p className="intro">{offlineMessage || 'Please check your connection and try again.'}</p>
        <button className="primary" type="button" onClick={() => setState('loading')}>Try again</button></section>}
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><Wedding /></StrictMode>)
