// Over the page when the Mac asks who this is. The page under it stays: drawing goes on, on this device.
import { useEffect, useState } from 'react'
import { join, prepareSignIn, signIn, whoAmI } from './auth'
import { ScanFace } from './icons'
import { cross } from './motion'
import { DEVICE } from './names'

const codeInLink = (): string => /^#join=([\w-]{8,20})$/.exec(window.location.hash)?.[1] ?? ''

export function SignIn({ done, first }: { done: () => void; first: boolean }) {
  const [code, setCode] = useState(codeInLink)
  const [joining, setJoining] = useState(() => !!codeInLink())
  const [busy, setBusy] = useState(false)
  const [why, setWhy] = useState<string | null>(null)
  useEffect(() => {
    void whoAmI().then(me => {
      if (me?.in) done()
      else if (me && !me.joined) setJoining(true)
      else if (me && !codeInLink()) prepareSignIn()
    })
  }, [done])
  const go = async () => {
    setBusy(true)
    setWhy(null)
    const out = joining ? await join(code) : await signIn()
    setBusy(false)
    if (!out.ok) {
      setWhy(out.why)
      if (!joining) prepareSignIn()
      return
    }
    if (codeInLink()) window.history.replaceState(null, '', '/')
    cross('card', done)
  }
  return (
    <form
      className={`sign-in${first ? ' first' : ''}`}
      aria-label="Sign in"
      onSubmit={e => {
        e.preventDefault()
        void go()
      }}
    >
      <div>
        <h2>{joining ? `Set up this ${DEVICE}` : 'Sign in to sync'}</h2>
        <p>
          {joining
            ? 'You do this once. After that it is Face ID or Touch ID, about once a year.'
            : first
              ? 'Your pages are on the Mac.'
              : `Your edits stay on this ${DEVICE} until then.`}
        </p>
      </div>
      {joining && !codeInLink() && (
        <label>
          <span>
            Code from <code>draw invite</code> on the Mac
          </span>
          <input
            value={code}
            onChange={e => setCode(e.target.value)}
            autoComplete="one-time-code"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
          />
        </label>
      )}
      {why && (
        <p className="why" role="alert">
          {why}
        </p>
      )}
      <div className="sign-in-row">
        <button type="submit" className="btn" disabled={busy || (joining && code.replace(/\W/g, '').length < 11)}>
          <ScanFace size={19} /> {busy ? 'Waiting…' : joining ? 'Make a passkey' : 'Use passkey'}
        </button>
        <button
          type="button"
          className="quiet"
          onClick={() => {
            setWhy(null)
            setJoining(j => !j)
          }}
        >
          {joining ? 'I have a passkey' : 'I have a code'}
        </button>
      </div>
    </form>
  )
}
