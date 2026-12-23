// Earlier versions of a page, after Google Docs and Figma: by day, a line each, the page as it was beside them. The
// Mac keeps them (git), so this needs the Mac; this device draws them. A restore comes back as new edits: it reaches every
// device, and today's page stays in the list.
import { Dialog } from '@base-ui/react/dialog'
import { Fragment, useEffect, useState } from 'react'
import { fetchJson, postJson } from './api'
import { History, RotateCcw, X } from './icons'
import type { PageNode } from './pages'
import { drawVersion, shapesNow } from './thumbs'
import { say } from './toast'

type Version = { sha: string; at: string; note: string; by: string[] }
const NOW = 'now'
const whoOf = ({ note, by }: Version): string =>
  note.startsWith('restore the version')
    ? 'Restored'
    : [by.includes('tab') && 'You', by.includes('agent') && 'Claude'].filter(Boolean).join(' and ')

const dayOf = (at: string): string => {
  const then = new Date(at)
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000)
  if (days === 0) return 'Today'
  if (days === 1) return 'Yesterday'
  const old = then.getFullYear() !== new Date().getFullYear()
  return then.toLocaleDateString(undefined, {
    weekday: days < 7 ? 'long' : undefined,
    day: 'numeric',
    month: 'short',
    ...(old && { year: 'numeric' }),
  })
}
const timeOf = (at: string) => new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

export function PageHistory({ page, close }: { page: PageNode | null; close: () => void }) {
  return (
    <Dialog.Root open={!!page} onOpenChange={o => !o && close()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="scrim" />
        <Dialog.Popup className="past" initialFocus={false}>
          {page && <Versions page={page} close={close} />}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function Versions({ page, close }: { page: PageNode; close: () => void }) {
  const [list, setList] = useState<Version[] | null | 'away'>(null)
  const [sha, setSha] = useState(NOW)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    void fetchJson<{ versions: Version[] }>(`/api/history?page=${page.id}`).then(
      r => setList(r.versions),
      () => setList('away'),
    )
  }, [page.id])
  const versions = Array.isArray(list) ? list : []
  const at = versions.find(v => v.sha === sha)
  const restore = async () => {
    if (!at) return
    setBusy(true)
    try {
      await postJson('/api/history/restore', { page: page.id, sha: at.sha })
      say(`“${page.name}” is back to ${dayOf(at.at) === 'Today' ? '' : `${dayOf(at.at)}, `}${timeOf(at.at)}`)
      close()
    } catch (e) {
      say(`Not restored: ${e instanceof Error ? e.message : e}`)
      setBusy(false)
    }
  }
  const step = (by: number) => {
    const all = [NOW, ...versions.map(v => v.sha)]
    const next = all[all.indexOf(sha) + by]
    if (next) setSha(next)
  }
  return (
    <>
      <nav
        className="lib-side"
        aria-label="Versions"
        onKeyDown={e => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
          e.preventDefault()
          step(e.key === 'ArrowDown' ? 1 : -1)
        }}
      >
        <button
          type="button"
          className="lib-row"
          aria-current={sha === NOW ? 'true' : undefined}
          onClick={() => setSha(NOW)}
        >
          Now
        </button>
        {versions.map((v, i) => {
          const day = dayOf(v.at)
          return (
            <Fragment key={v.sha}>
              {(i === 0 || dayOf(versions[i - 1]?.at ?? '') !== day) && <h3 className="past-day">{day}</h3>}
              <button
                type="button"
                className="lib-row past-row"
                aria-current={v.sha === sha ? 'true' : undefined}
                onClick={() => setSha(v.sha)}
              >
                <span className="name">{timeOf(v.at)}</span> <i>{whoOf(v)}</i>
              </button>
            </Fragment>
          )
        })}
        {list === null && <p className="past-note">Asking the Mac…</p>}
        {list === 'away' && (
          <p className="past-note">The Mac keeps the earlier versions. They show here when it answers.</p>
        )}
        {Array.isArray(list) && !list.length && (
          <p className="past-note">A version is kept a few minutes after you stop drawing.</p>
        )}
      </nav>
      <section className="past-main">
        <header>
          <Dialog.Title>
            <span className="past-what">
              <History size={14} /> History
            </span>
            {page.name}
          </Dialog.Title>
          {at && (
            <button type="button" className="btn" onClick={restore} disabled={busy}>
              <RotateCcw size={17} /> Restore
            </button>
          )}
          <Dialog.Close className="lib-close" aria-label="Close">
            <X size={20} />
          </Dialog.Close>
        </header>
        <Picture page={page} sha={sha} />
      </section>
    </>
  )
}

/** The page at that time. The picture before stays, dimmed, until the next is ready: stepping never flashes. */
function Picture({ page, sha }: { page: PageNode; sha: string }) {
  const [shown, setShown] = useState<{ sha: string; url: string | null; failed?: boolean } | null>(null)
  useEffect(() => {
    let live = true
    const get = async () => {
      const now = await shapesNow(page.id)
      const then =
        sha === NOW
          ? now
          : (await fetchJson<{ elements: typeof now }>(`/api/history/version?page=${page.id}&sha=${sha}`)).elements
      return drawVersion(page.id, then, now)
    }
    void get().then(
      b => live && setShown({ sha, url: b && URL.createObjectURL(b) }),
      () => live && setShown({ sha, url: null, failed: true }),
    )
    return () => {
      live = false
    }
  }, [page.id, sha])
  // each picture's URL is freed when the next one takes its place
  const url = shown?.url
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url])
  const late = shown?.sha !== sha
  return (
    <div className={`past-look paper ${page.paper}`} data-late={late || undefined} aria-busy={late}>
      {url ? (
        <img key={shown?.sha} src={url} alt="The page at that time" draggable={false} />
      ) : (
        shown &&
        !late && (
          <span>{shown.failed ? 'This version did not load.' : `The page ${sha === NOW ? 'is' : 'was'} empty.`}</span>
        )
      )}
    </div>
  )
}
