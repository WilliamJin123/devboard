// The box that asks where a link goes: an address, or a page by its name. It stands apart from the bar over the words,
// which goes when they close: a field here takes the keyboard from them.
import { Popover } from '@base-ui/react/popover'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useBoard } from './board'
import { wordsOpen } from './hand'
import { File, Trash } from './icons'
import { asLink, followLooks, linkParts, type Part, pageIn, putLink } from './looks'
import { usePages } from './pages'
import { say } from './toast'

const MOST = 5 // pages offered
type Asked = { parts: Part[]; href: string; at: DOMRect }
export const link: { ask: () => void; go: (href: string) => void } = { ask: () => {}, go: () => {} }

export function LinkBox({ api, flush }: { api: ExcalidrawImperativeAPI; flush: () => Promise<void> }) {
  const board = useBoard()
  const pages = usePages()
  const [asked, setAsked] = useState<Asked | null>(null)
  const [open, setOpen] = useState(false)
  const [said, setSaid] = useState('')
  const field = useRef<HTMLInputElement>(null)

  link.go = href => {
    const page = pageIn(href)
    const url = asLink(href)
    if (page) {
      if (pages.byId.has(page)) void board.openPage(page)
      else say('That page is gone')
    } else if (url) window.open(url, '_blank', 'noopener')
  }
  link.ask = () => {
    const { parts, href } = linkParts(api)
    if (!parts.length) return say('Pick the words for the link first')
    const bar = document.querySelector('.sel-bar')?.getBoundingClientRect()
    // words that close take the keyboard back to the canvas: they close first
    wordsOpen()?.blur()
    // drawn at once: the iPad shows its keyboard only for a field that is given it within the tap
    flushSync(() => {
      setAsked({ parts, href, at: bar ?? new DOMRect(window.innerWidth / 2, window.innerHeight / 3, 0, 0) })
      setSaid(href && !pageIn(href) ? href : '')
      setOpen(true)
    })
    field.current?.focus({ preventScroll: true })
  }
  useEffect(() => followLooks(api, { ask: () => link.ask(), go: href => link.go(href) }), [api])

  const done = (href: string | null) => {
    setOpen(false)
    if (!asked) return
    putLink(api, asked.parts, href)
    void flush()
  }
  const find = said.trim().toLowerCase()
  const url = asLink(said)
  const now = asked?.href ? pageIn(asked.href) : null
  const found = url
    ? []
    : pages.nodes
        .filter(
          p => p.kind === 'page' && p.id !== board.page && (find ? p.name.toLowerCase().includes(find) : p.id === now),
        )
        .slice(0, MOST)
  const [best] = found
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Portal>
        <Popover.Positioner
          className="over"
          side="bottom"
          sideOffset={10}
          collisionPadding={12}
          anchor={asked && { getBoundingClientRect: () => asked.at }}
        >
          <Popover.Popup className="menu link-box" initialFocus={field} finalFocus={false} aria-label="Link">
            <form
              onSubmit={e => {
                e.preventDefault()
                if (url) done(url)
                else if (best && find) done(`#page=${best.id}`)
                else say('Type an address, or the name of a page')
              }}
            >
              <input
                ref={field}
                value={said}
                onChange={e => setSaid(e.target.value)}
                placeholder="Address or page name"
                aria-label="Address or page name"
                inputMode="url"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="done"
              />
              {asked?.href ? (
                <button
                  type="button"
                  className="bar-btn"
                  aria-label="Remove link"
                  title="Remove link"
                  onClick={() => done(null)}
                >
                  <Trash size={19} />
                </button>
              ) : null}
              <button type="submit" className="link-set" disabled={!url && !(best && find)}>
                Link
              </button>
            </form>
            {found.map(p => (
              <button key={p.id} type="button" className="menu-row" onClick={() => done(`#page=${p.id}`)}>
                <File size={18} /> <span>{p.name}</span>
              </button>
            ))}
            {find && !url && !found.length ? <p>No page with that name</p> : null}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
