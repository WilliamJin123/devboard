// Where this page sits in its notebook: its chapter, 3 / 12, and a bar with a piece per chapter, filled up to this page,
// as on YouTube. It opens the strip of pages; past the last page the arrow is a plus. A swipe along it turns the page.
// In a long notebook a slider under the strip runs through all of it, as in Kindle: the strip follows the finger, the
// lift opens the page, and one tap goes back.
import { Popover } from '@base-ui/react/popover'
import { Slider } from '@base-ui/react/slider'
import { type RefObject, useEffect, useMemo, useRef, useState } from 'react'
import { newPage, useBoard } from './board'
import { fold } from './folds'
import { ChevronLeft, ChevronRight, Plus, Undo } from './icons'
import { ViewSwitch } from './Library'
import { FIRST, useRest } from './later'
import { stillness, useTileMotion } from './motion'
import { openKeyboard } from './naming'
import { Outline } from './Outline'
import { bookOf, chapterNumber, isChapter, type PageNode, rootOf, type Tree, usePages } from './pages'
import { keepInDrag, ShelfDrag } from './shelf-drag'
import { Tile } from './Tile'
import type { TurnHandle } from './Turn'
import { PIECES } from './tune'

export function Pager({ turner, history }: { turner: RefObject<TurnHandle | null>; history: (p: PageNode) => void }) {
  const board = useBoard()
  const t = usePages()
  const pages = useMemo(() => bookOf(t, board.page), [t, board.page])
  const runs = useMemo(() => runsOf(t, pages), [t, pages])
  const [open, setOpen] = useState(false)
  const swiped = useRef(false)
  const at = pages.findIndex(p => p.id === board.page)
  if (at < 0) return null
  const last = at === pages.length - 1
  const run = runs.findLast(r => r.at <= at)
  const parted = runs.some(r => r.chapter)
  const part = run?.chapter ? ` ${run.chapter.name}, page ${at - run.at + 1} of ${run.many}.` : ''
  return (
    <Popover.Root open={open} onOpenChange={keepInDrag(setOpen)}>
      <nav
        className="pager"
        aria-label="Pages"
        onPointerDown={e => {
          swiped.current = false
          const from = e.clientX
          const note = (m: PointerEvent) => {
            if (Math.abs(m.clientX - from) > 10) swiped.current = true
          }
          window.addEventListener('pointermove', note)
          window.addEventListener('pointerup', () => window.removeEventListener('pointermove', note), { once: true })
          turner.current?.pull(e.nativeEvent)
        }}
        onClickCapture={e => {
          if (swiped.current) e.stopPropagation() // the lift of a swipe is no tap
        }}
      >
        <button type="button" aria-label="Page before" disabled={at === 0} onClick={() => turner.current?.turn(-1)}>
          <ChevronLeft size={20} />
        </button>
        <Popover.Trigger
          className={`pager-count${parted ? ' has-chapters' : ''}`}
          aria-label={`Page ${at + 1} of ${pages.length}.${part} All pages`}
        >
          {parted && (
            <span className="pager-part" key={run?.chapter?.id ?? 'own'}>
              {(run?.chapter ?? rootOf(t, board.page))?.name}
            </span>
          )}
          <span className="pager-at">
            <b key={at}>{at + 1}</b>
            <i>/</i>
            <span key={`n${pages.length}`}>{pages.length}</span>
          </span>
          {pages.length > 1 && <Progress runs={runs} at={at} />}
        </Popover.Trigger>
        <button
          type="button"
          aria-label={last ? 'New page' : 'Page after'}
          onClick={() => {
            turner.current?.turn(1)
            if (last) openKeyboard() // after the turn began: it ends any typing on the page first
          }}
        >
          {last ? <Plus size={20} key="new" /> : <ChevronRight size={20} key="after" />}
        </button>
      </nav>
      <Popover.Portal>
        <Popover.Positioner className="over" side="top" sideOffset={10} collisionPadding={12}>
          <Popover.Popup className="strip" initialFocus={false} aria-label="Pages in this notebook">
            <Pages pages={pages} here={board.page} close={() => setOpen(false)} history={history} />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

const LONG = 8 // pages: more than this and the strip runs off an iPad screen
/** Pages in a row that share a chapter. The notebook's own pages have none. */
type Run = { at: number; many: number; chapter: PageNode | undefined }
const runsOf = (t: Tree, pages: readonly PageNode[]): Run[] => {
  const runs: Run[] = []
  pages.forEach((p, at) => {
    const up = t.byId.get(p.parent ?? '')
    const run = runs.at(-1)
    if (run && p.parent === pages[at - 1]?.parent) run.many++
    else runs.push({ at, many: 1, chapter: up && isChapter(up) ? up : undefined })
  })
  return runs
}

/** A piece per chapter, as wide as it has pages, filled up to this page. Too many: what is before, this one, what is after. */
function Progress({ runs, at }: { runs: readonly Run[]; at: number }) {
  const total = runs.reduce((n, r) => n + r.many, 0)
  const now = runs.findLast(r => r.at <= at) ?? { at: 0, many: total }
  const after = now.at + now.many
  const pieces =
    runs.length > PIECES
      ? [
          { key: 'before', at: 0, many: now.at },
          { key: 'here', at: now.at, many: now.many },
          { key: 'after', at: after, many: total - after },
        ].filter(p => p.many)
      : runs.map(r => ({ key: r.chapter?.id ?? 'own', at: r.at, many: r.many }))
  return (
    <span className="pager-bar">
      {pieces.map(p => (
        <span key={p.key} className={p.at === now.at ? 'here' : ''} style={{ flexGrow: p.many }}>
          <i
            style={{ transform: `translateX(${(Math.min(Math.max(0, at + 1 - p.at), p.many) / p.many - 1) * 100}%)` }}
          />
        </span>
      ))}
    </span>
  )
}

// the contents open at this page, or at the folded chapter it is in: none is marked then, and they open at the top
const toHere = (el: HTMLElement | null) => el?.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' })

/** What opens over the count: the strip and its slider, or the contents. */
function Pages(props: { pages: PageNode[]; here: string | null; close: () => void; history: (p: PageNode) => void }) {
  const { pages, here, close, history } = props
  const board = useBoard()
  const t = usePages()
  const [contents, setContents] = useState<boolean | null>(null) // null: as it opened, in pictures
  const [from, setFrom] = useState<string | null>(null) // where he was before he ran off with the slider
  const row = useRef<HTMLDivElement>(null)
  const starts = useMemo(
    () => new Map(runsOf(t, pages).flatMap(r => (r.chapter ? [[r.at, { chapter: r.chapter, many: r.many }]] : []))),
    [t, pages],
  )
  const root = rootOf(t, here)
  const at = pages.findIndex(p => p.id === here)
  const back = from === here ? -1 : pages.findIndex(p => p.id === from)
  const long = pages.length > LONG || starts.size > 0
  const jump = (p: PageNode | undefined) => {
    if (!p || p.id === here) return
    setFrom(f => f ?? here)
    void board.openPage(p.id)
  }
  return (
    <ShelfDrag reach={(id, on) => id && on.includes(':row>') && fold('contents', [id], false)}>
      {contents && root ? (
        <div className="strip-toc swapped" ref={toHere}>
          <Outline
            top={root}
            on="strip"
            here={here}
            numbers={new Map(pages.map((p, i) => [p.id, i + 1]))}
            open={p => {
              void board.openPage(p.id)
              close()
            }}
            menu={{ history }}
          />
        </div>
      ) : (
        <Strip
          pages={pages}
          starts={starts}
          here={here}
          close={close}
          history={history}
          row={row}
          swapped={contents === false}
        />
      )}
      {long && (
        <div className="strip-foot">
          {!contents && (
            <button
              type="button"
              className="chip"
              disabled={back < 0}
              aria-label={`Back to page ${(back < 0 ? at : back) + 1}`}
              onClick={() => {
                void board.openPage(pages[back]?.id ?? '')
                setFrom(null)
                glide(row.current, back)
              }}
            >
              <Undo size={16} /> {(back < 0 ? at : back) + 1}
            </button>
          )}
          {contents ? (
            <span className="fast" />
          ) : (
            <Fast at={at} pages={pages} starts={starts} row={row} go={n => jump(pages[n])} />
          )}
          {root && <ViewSwitch contents={!!contents} choose={setContents} />}
        </div>
      )}
    </ShelfDrag>
  )
}

/** Bring that tile to the middle. Asked again on the way, it goes on from where it is. */
const going = new WeakMap<HTMLElement, { to: number; frame: number }>()
function glide(row: HTMLElement | null, n: number): void {
  const tile = row?.children[n] as HTMLElement | undefined
  if (!row || !tile) return
  row.querySelector('[data-at]')?.removeAttribute('data-at')
  tile.dataset.at = ''
  const to = tile.offsetLeft - (row.clientWidth - tile.offsetWidth) / 2
  const run = going.get(row)
  if (run) {
    run.to = to
    return
  }
  if (stillness()) {
    row.scrollLeft = to
    return
  }
  const mine = { to, frame: 0 }
  going.set(row, mine)
  let x = row.scrollLeft // kept apart: the browser rounds what it is given
  let then = performance.now()
  const step = (now: number) => {
    x += (mine.to - x) * (1 - Math.exp((then - now) / 55)) // the same speed at 60 and 120 frames a second
    then = now
    const end = Math.min(Math.max(0, mine.to), row.scrollWidth - row.clientWidth)
    const there = Math.abs(end - x) < 0.6 || !row.isConnected
    row.scrollLeft = there ? end : x
    if (there) going.delete(row)
    else requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}

/** The slider. The strip follows the finger; the lift opens the page. */
function Fast(props: {
  at: number
  pages: PageNode[]
  starts: ReadonlyMap<number, unknown>
  row: RefObject<HTMLDivElement>
  go: (n: number) => void
}) {
  const { pages, row } = props
  const [held, setHeld] = useState<number | null>(null) // under the finger; else it stands at the open page
  const n = Math.min(held ?? props.at, pages.length - 1)
  if (pages.length < 2) return <span className="fast" />
  return (
    <>
      <Slider.Root
        className="fast"
        value={n}
        min={0}
        max={pages.length - 1}
        thumbAlignment="edge"
        onValueChange={v => {
          setHeld(v)
          glide(row.current, v)
        }}
        onValueCommitted={v => {
          setHeld(null)
          props.go(v)
        }}
      >
        <Slider.Control className="fast-hold">
          <Slider.Track className="fast-track">
            <Slider.Indicator className="fast-done" />
            {(props.starts.size > PIECES ? [] : [...props.starts.keys()].filter(Boolean)).map(i => (
              <span
                key={i}
                className="fast-tick"
                style={{ '--at': (i - 0.5) / (pages.length - 1) } as React.CSSProperties}
              />
            ))}
            <Slider.Thumb
              className="fast-thumb"
              aria-label="Page"
              getAriaValueText={() => `Page ${n + 1}: ${pages[n]?.name}`}
            />
          </Slider.Track>
        </Slider.Control>
      </Slider.Root>
      <output className="fast-count">
        {n + 1} <i>/ {pages.length}</i>
      </output>
    </>
  )
}

function Strip(props: {
  pages: PageNode[]
  starts: ReadonlyMap<number, { chapter: PageNode; many: number }>
  here: string | null
  close: () => void
  history: (p: PageNode) => void
  row: RefObject<HTMLDivElement>
  /** It takes the place of the contents. */
  swapped: boolean
}) {
  const board = useBoard()
  const t = usePages()
  const { pages, here, starts } = props
  const at = pages.findIndex(p => p.id === here)
  const rest = useRest(pages.length)
  useTileMotion(rest, props.row)
  // biome-ignore lint/correctness/useExhaustiveDependencies: as it opens; after that he scrolls it himself
  useEffect(() => {
    props.row.current?.querySelector('[aria-current]')?.scrollIntoView({ inline: 'center', block: 'nearest' })
  }, [])
  return (
    <div className={`strip-row${starts.size ? ' has-chapters' : ''}${props.swapped ? ' swapped' : ''}`} ref={props.row}>
      {pages.map((p, i) => {
        const start = starts.get(i)
        return rest || Math.abs(i - at) < FIRST / 2 ? (
          <Tile
            key={p.id}
            n={p}
            on="strip"
            className="strip-tile"
            number={i + 1}
            here={p.id === here}
            ordered
            open={() => {
              void board.openPage(p.id)
              props.close()
            }}
            menu={{ history: props.history }}
          >
            {start && (
              <span className="strip-chapter" style={{ '--many': start.many } as React.CSSProperties}>
                <span>
                  <i>{chapterNumber(t, start.chapter)}</i> {start.chapter.name}
                </span>
              </span>
            )}
          </Tile>
        ) : (
          <div key={p.id} className="strip-tile" /> // holds the place, so the strip does not jump
        )
      })}
      <button
        type="button"
        className="strip-new"
        onClick={() => newPage(board, pages[at]?.parent ?? null, props.close)}
      >
        <span className="thumb">
          <Plus size={24} />
        </span>
        New page
      </button>
    </div>
  )
}
