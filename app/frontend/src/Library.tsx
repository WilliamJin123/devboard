// The library, after Apple Books and Kindle. Left: the shelves. Right: at the top, the pages used last, then the
// notebooks as books, then loose pages; in a notebook, what it holds. Hold a tile and drop it on a notebook to move it; the menu does the same. Works with no Mac: every
// action lands in pages.ts at once.
import { Dialog } from '@base-ui/react/dialog'
import { Menu } from '@base-ui/react/menu'
import {
  DndContext,
  type DragEndEvent,
  DragOverlay,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import { snapCenterToCursor } from '@dnd-kit/modifiers'
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { fetchJson } from './api'
import { Book, BookIcon } from './Book'
import { moveNode, newNotebook, useBoard } from './board'
import { useDevice } from './device'
import {
  Library as Books,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  File,
  Keyboard,
  NewPage,
  Notebook,
  NotebookPlus,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Star,
  Trash,
  X,
} from './icons'
import { FIRST, useRest } from './later'
import { catchUp, cross, settle, unsettle, useTileMotion } from './motion'
import { NodeMenu } from './NodeMenu'
import { DEVICE } from './names'
import { Name, startNaming, useIsNaming } from './naming'
import { act, childrenOf, inside, type PageNode, type Tree, usePages } from './pages'
import { Thumb } from './Thumb'
import { type Look, useTheme } from './theme'

/** What the right side shows. */
type Place = { kind: 'in'; id: string | null } | { kind: 'starred' } | { kind: 'trash' }
const TOP: Place = { kind: 'in', id: null }

const count = new Intl.PluralRules('en')
const pagesWord = (n: number) => `${n} ${count.select(n) === 'one' ? 'page' : 'pages'}`
const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
export const ago = (at: number): string => {
  const s = (Date.now() - at) / 1000
  if (s < 60) return 'just now'
  for (const [unit, n, max] of [
    ['minute', 60, 60],
    ['hour', 3600, 24],
    ['day', 86400, 7],
  ] as const)
    if (s < n * max) return rtf.format(-Math.floor(s / n), unit)
  const then = new Date(at)
  const old = then.getFullYear() !== new Date().getFullYear()
  return then.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(old && { year: 'numeric' }) })
}

type Dragged = { data: { current?: { node?: string } } } | null | undefined
const draggedId = (d: Dragged): string => d?.data.current?.node ?? ''
const canDrop = (t: Tree, d: Dragged, to: string | null): boolean => {
  const n = t.byId.get(draggedId(d))
  if (!n || n.parent === to) return false
  for (let at = to ? t.byId.get(to) : undefined; at; at = at.parent ? t.byId.get(at.parent) : undefined)
    if (at.id === n.id) return false
  return true
}
// a page the Mac has not seen yet is the newest there is
const RECENT = 12
const lastEdit = (n: PageNode) => n.rev || Number.MAX_SAFE_INTEGER

const cover = (id: string | null | undefined) =>
  id ? document.querySelector<HTMLElement>(`.tile[data-node="${id}"] .book`) : null
const titleCover = () => document.querySelector<HTMLElement>('.lib-cover')
/**
 * Change the view with one cover in motion: from its tile to the title when a book opens, back to its tile when he
 * leaves it. With nothing to fly, just change it. Exactly one element holds the name at a time, or nothing moves.
 */
function fly(from: string | undefined, to: string | null, change: () => void): void {
  catchUp()
  const opens = cover(to)
  const start = opens ?? (from ? titleCover() : null)
  if (!start) {
    unsettle()
    change()
    return
  }
  let end: HTMLElement | null = null
  start.style.viewTransitionName = 'book'
  cross(
    'book',
    () => {
      flushSync(change)
      start.style.viewTransitionName = ''
      end = opens ? titleCover() : cover(from)
      if (end) end.style.viewTransitionName = 'book'
    },
    () => {
      if (end) end.style.viewTransitionName = ''
    },
  )
}

/** A place a tile can be dropped on. */
function Drop({
  id,
  to,
  className,
  children,
}: {
  id: string
  to: string | null
  className: string
  children: ReactNode
}) {
  const t = usePages()
  const d = useDroppable({ id, data: { to } })
  const over = d.isOver && canDrop(t, d.active, to)
  return (
    <div ref={d.setNodeRef} className={`${className}${over ? ' over-me' : ''}`}>
      {children}
    </div>
  )
}

// quiet: the list follows what he types, so it changes at once
function Grid(props: { nodes: PageNode[]; tile: (n: PageNode) => ReactNode; className: string; quiet: boolean }) {
  const { nodes, tile, className, quiet } = props
  const rest = useRest(nodes.length)
  const ref = useTileMotion<HTMLDivElement>(rest && !quiet)
  return (
    <div ref={ref} className={className}>
      {(rest ? nodes : nodes.slice(0, FIRST)).map(tile)}
    </div>
  )
}

type Props = { setOpen: (o: boolean) => void; history: (p: PageNode) => void; shortcuts: () => void }
export function Library(props: Props & { open: boolean }) {
  return (
    <Dialog.Root open={props.open} onOpenChange={props.setOpen}>
      <Dialog.Portal>
        <Dialog.Backdrop className="scrim" />
        <Dialog.Popup className="lib" aria-label="Library" initialFocus={false}>
          <Inside {...props} />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function Inside({ setOpen, history, shortcuts }: Props) {
  const board = useBoard()
  const t = usePages()
  const device = useDevice()
  const [place, setPlace] = useState<Place>(() => ({ kind: 'in', id: t.byId.get(board.page ?? '')?.parent ?? null }))
  const [find, setFind] = useState('')
  useLayoutEffect(settle, []) // the sheet carries its tiles in
  const [lifted, setLifted] = useState<string | null>(null)
  const droppedAt = useRef(0)
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 6 } }),
  )
  const book = place.kind === 'in' && place.id ? t.byId.get(place.id) : undefined
  const parent = book?.id ?? null
  const words = find.trim().toLowerCase()
  const home = place.kind === 'in' && !place.id && !words
  const shown = useMemo(() => {
    const some = words
      ? t.nodes.filter(n => n.name.toLowerCase().includes(words))
      : place.kind === 'starred'
        ? t.nodes.filter(n => n.star)
        : place.kind === 'in'
          ? childrenOf(t.nodes, parent)
          : []
    return { books: some.filter(n => n.kind === 'notebook'), pages: some.filter(n => n.kind === 'page') }
  }, [t, words, place, parent])
  // the way back in; with nothing on a shelf it would only say the loose pages twice
  const recent = useMemo(
    () =>
      home && shown.books.length
        ? t.nodes
            .filter(n => n.kind === 'page')
            .sort((a, b) => lastEdit(b) - lastEdit(a))
            .slice(0, RECENT)
        : [],
    [t, home, shown],
  )
  const scattered = !!words || place.kind === 'starred' // tiles from many notebooks: say which

  // the lift that ends a drag is no tap
  const tap = (f: () => void) => () => {
    if (Date.now() - droppedAt.current > 300) f()
  }
  // a book opened from the shelf flies to the title, and back to its place when he leaves it
  const go = (p: Place) => {
    const to = p.kind === 'in' ? p.id : null
    fly(book?.id, to, () => {
      setFind('')
      setPlace(p)
    })
  }
  const openTile = (n: PageNode) =>
    tap(() => {
      if (n.kind === 'notebook') return go({ kind: 'in', id: n.id })
      void board.openPage(n.id)
      setOpen(false)
    })
  const drop = ({ active, over }: DragEndEvent) => {
    droppedAt.current = Date.now()
    setLifted(null)
    const to = over?.data.current?.to as string | null | undefined
    const n = t.byId.get(draggedId(active))
    if (n && to !== undefined && canDrop(t, active, to)) moveNode(n, to)
  }
  const up: PageNode[] = []
  for (let n = book; n; n = n.parent ? t.byId.get(n.parent) : undefined) up.unshift(n)
  // a long way down: the first and the last step show, the rest wait under "…"
  const between = up.length > 2 ? up.slice(0, -2) : []
  const lift = lifted ? t.byId.get(lifted) : undefined

  const tile = (n: PageNode, on: 'recent' | 'library') => (
    <Tile
      key={n.id}
      t={t}
      n={n}
      on={on}
      here={n.id === board.page}
      where={scattered || on === 'recent'}
      open={openTile(n)}
      history={history}
    />
  )

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={({ active }) => setLifted(draggedId(active))}
      onDragEnd={drop}
      onDragCancel={() => {
        droppedAt.current = Date.now()
        setLifted(null)
      }}
    >
      <nav className="lib-side" aria-label="Notebooks">
        <Drop id="side>top" to={null} className="lib-drop">
          <button
            type="button"
            className="lib-row"
            aria-current={!words && place.kind === 'in' && !place.id ? 'page' : undefined}
            onClick={() => go(TOP)}
          >
            <Books size={18} /> Library
          </button>
        </Drop>
        <button
          type="button"
          className="lib-row"
          aria-current={!words && place.kind === 'starred' ? 'page' : undefined}
          onClick={() => go({ kind: 'starred' })}
        >
          <Star size={18} /> Starred
        </button>
        <button
          type="button"
          className="lib-row"
          aria-current={!words && place.kind === 'trash' ? 'page' : undefined}
          onClick={() => go({ kind: 'trash' })}
        >
          <Trash size={18} /> Deleted
        </button>
        <div className="lib-head">
          <h3>Notebooks</h3>
          <button
            type="button"
            className="kebab"
            aria-label="New notebook"
            onClick={() => startNaming('side', newNotebook(null))}
          >
            <NotebookPlus size={18} />
          </button>
        </div>
        <Shelves t={t} parent={null} place={place} go={go} level={1} searching={!!words} />
        <footer className="lib-foot">
          <Looks />
          <button
            type="button"
            className="kebab keys"
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts"
            onClick={() => {
              setOpen(false)
              shortcuts()
            }}
          >
            <Keyboard size={18} />
          </button>
        </footer>
      </nav>

      <section className="lib-main">
        <header className="lib-top">
          {book && !words && (
            <span className="lib-cover" key={book.id}>
              <Book node={book} />
            </span>
          )}
          <h2>
            {words ? (
              shown.books.length || shown.pages.length ? (
                'Found'
              ) : (
                'Not found'
              )
            ) : place.kind === 'starred' ? (
              'Starred'
            ) : place.kind === 'trash' ? (
              'Recently deleted'
            ) : !book ? (
              'Library'
            ) : (
              <>
                <span className="lib-path">
                  <Drop id="up>top" to={null} className="lib-crumb">
                    <button type="button" onClick={() => go(TOP)}>
                      <ChevronLeft size={14} className="back" /> <span>Library</span>
                    </button>
                  </Drop>
                  {between.length > 0 && (
                    <span className="lib-crumb more">
                      <Menu.Root modal={false}>
                        <Menu.Trigger aria-label="Notebooks in between">
                          <ChevronRight size={14} className="next" /> …
                        </Menu.Trigger>
                        <Menu.Portal>
                          <Menu.Positioner className="over" sideOffset={6} align="start" collisionPadding={10}>
                            <Menu.Popup className="menu">
                              {between.map(n => (
                                <Menu.Item key={n.id} className="menu-row" onClick={() => go({ kind: 'in', id: n.id })}>
                                  <BookIcon node={n} /> <span className="name">{n.name}</span>
                                </Menu.Item>
                              ))}
                            </Menu.Popup>
                          </Menu.Positioner>
                        </Menu.Portal>
                      </Menu.Root>
                    </span>
                  )}
                  {up.slice(between.length, -1).map(n => (
                    <Drop key={n.id} id={`up>${n.id}`} to={n.id} className="lib-crumb">
                      <button type="button" title={n.name} onClick={() => go({ kind: 'in', id: n.id })}>
                        <ChevronLeft size={14} className="back" /> <ChevronRight size={14} className="next" />{' '}
                        <span>{n.name}</span>
                      </button>
                    </Drop>
                  ))}
                </span>
                <Name node={book} place="title" />
              </>
            )}
          </h2>
          <label className="lib-find">
            <Search size={18} />
            <input
              type="search"
              value={find}
              onChange={e => setFind(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Escape' && find) {
                  e.stopPropagation()
                  setFind('')
                }
              }}
              placeholder="Find"
              aria-label="Find a page or notebook"
              enterKeyHint="search"
            />
          </label>
          {place.kind === 'in' && !words && (
            <>
              <button type="button" className="btn q" onClick={() => startNaming('library', newNotebook(parent))}>
                <NotebookPlus size={18} /> <span>New notebook</span>
              </button>
              <button
                type="button"
                className={`btn${shown.pages.length || shown.books.length ? '' : ' q'}`} // an empty notebook asks for its first page below
                onClick={() => {
                  void board.addPage(parent)
                  setOpen(false)
                }}
              >
                <NewPage size={18} /> <span>New page</span>
              </button>
            </>
          )}
          <Dialog.Close className="lib-close" aria-label="Close">
            <X size={20} />
          </Dialog.Close>
          {home && device.total > device.kept && (
            <p className="lib-note" role="status">
              {device.kept} of {device.total} pages are on this {DEVICE}
            </p>
          )}
        </header>

        {place.kind === 'trash' && !words ? (
          <Deleted />
        ) : (
          <div className="lib-shelves" key={words ? 'find' : place.kind === 'in' ? (place.id ?? 'top') : place.kind}>
            {!!recent.length && (
              <>
                <h3>Recent</h3>
                <div className="lib-row-of">{recent.map(n => tile(n, 'recent'))}</div>
              </>
            )}
            {home && !!shown.books.length && <h3>Notebooks</h3>}
            {!!shown.books.length && (
              <Grid className="lib-grid of-books" quiet={!!words} nodes={shown.books} tile={n => tile(n, 'library')} />
            )}
            {home && !!shown.books.length && !!shown.pages.length && <h3>Pages</h3>}
            {!!shown.pages.length && (
              <Grid className="lib-grid" quiet={!!words} nodes={shown.pages} tile={n => tile(n, 'library')} />
            )}
            {!shown.books.length && !shown.pages.length && (
              <div className="lib-empty">
                {words ? (
                  `No page or notebook has “${find.trim()}” in its name.`
                ) : place.kind === 'starred' ? (
                  'Star a page or a notebook from its menu. It shows here.'
                ) : (
                  <>
                    <p>This notebook has no pages yet.</p>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        void board.addPage(parent)
                        setOpen(false)
                      }}
                    >
                      <Plus size={18} /> First page
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </section>
      <DragOverlay dropAnimation={null} modifiers={[snapCenterToCursor]}>
        {lift && (
          <div className="lib-ghost">
            {lift.kind === 'notebook' ? <BookIcon node={lift} size={26} /> : <Thumb page={lift} />}
            {lift.name}
          </div>
        )}
      </DragOverlay>
    </DndContext>
  )
}

/** Two levels; a deeper notebook opens on the right, and its shown parent keeps the tint (FS-3, FS-42). */
function Shelves(props: {
  t: Tree
  parent: string | null
  place: Place
  go: (p: Place) => void
  level: number
  searching: boolean
}) {
  const { t, place } = props
  const open = place.kind === 'in' && !props.searching ? place.id : null
  const under = (n: PageNode): boolean => {
    for (let at = open ? t.byId.get(open) : undefined; at; at = at.parent ? t.byId.get(at.parent) : undefined)
      if (at.id === n.id) return true
    return false
  }
  return childrenOf(t.nodes, props.parent)
    .filter(n => n.kind === 'notebook')
    .map(n => {
      const on = open === n.id || (props.level === 2 && under(n))
      return (
        <div key={n.id}>
          <Drop id={`side>${n.id}`} to={n.id} className={`lib-drop${props.level === 2 ? ' level-2' : ''}`}>
            <button
              type="button"
              className="lib-row"
              title={n.name}
              aria-current={on ? 'page' : undefined}
              onClick={() => props.go({ kind: 'in', id: n.id })}
            >
              <BookIcon node={n} /> <Name node={n} place="side" />
              <i>{inside(t, n).length}</i>
            </button>
          </Drop>
          {props.level === 1 && <Shelves {...props} parent={n.id} level={2} />}
        </div>
      )
    })
}

function Tile(props: {
  t: Tree
  n: PageNode
  on: 'recent' | 'library'
  here: boolean
  where: boolean
  open: () => void
  history: (p: PageNode) => void
}) {
  const { t, n, on } = props
  const { touched, waiting } = useDevice()
  const drag = useDraggable({ id: `${on}>${n.id}`, data: { node: n.id } })
  const drop = useDroppable({ id: `tile>${n.id}`, data: { to: n.id }, disabled: n.kind === 'page' })
  const over = drop.isOver && canDrop(t, drop.active, n.id)
  const pages = n.kind === 'notebook' ? inside(t, n) : []
  const naming = useIsNaming(on, n.id)
  const home = props.where && n.parent ? t.byId.get(n.parent) : undefined
  const book = n.kind === 'notebook'
  const meta = props.here ? 'Open now' : waiting.has(n.id) || !n.rev ? `On this ${DEVICE}` : ago(n.rev)
  const news = touched.has(n.id) || pages.some(p => touched.has(p.id))
  const line =
    home && !props.here ? (
      <span className="tile-home" title={home.path.replaceAll('/', ' › ')}>
        <BookIcon node={home} size={14} /> <span>{home.name}</span>
      </span>
    ) : book ? null : (
      <span>{meta}</span>
    )
  const about = (n.star || news || line) && (
    <small>
      {n.star && <Star size={12} fill="currentColor" className="starred" aria-label="Starred" />}
      {news ? (
        <span className="touched">
          <Pencil size={12} /> New from Claude
        </span>
      ) : (
        line
      )}
    </small>
  )
  return (
    <article
      ref={el => {
        drag.setNodeRef(el)
        drop.setNodeRef(el)
      }}
      {...drag.listeners}
      data-node={on === 'library' ? n.id : undefined}
      className={['tile', n.kind, over && 'over-me', drag.isDragging && 'lifted'].filter(Boolean).join(' ')}
      aria-current={props.here ? 'page' : undefined}
    >
      {book && naming ? (
        // the name is written on the cover itself
        <div className="tile-open">
          <Book node={n}>
            <Name node={n} place={on} />
          </Book>
        </div>
      ) : (
        <button type="button" className="tile-open" onClick={props.open} aria-label={`Open ${n.name}`}>
          {book ? <Book node={n}>{n.name}</Book> : <Thumb page={n} />}
        </button>
      )}
      {!book && naming ? (
        <div className="tile-foot">
          <Name node={n} place={on} />
          {about}
        </div>
      ) : (
        <NodeMenu
          node={n}
          place={on}
          align="center"
          history={props.history}
          trigger={
            <button type="button" className="tile-foot" aria-label={`Menu for ${n.name}`}>
              <b>
                <span className="name">{book ? (pages.length ? pagesWord(pages.length) : 'Empty') : n.name}</span>{' '}
                <ChevronDown size={14} />
              </b>
              {about}
            </button>
          }
        />
      )}
    </article>
  )
}

type Gone = { id: string; kind: PageNode['kind']; name: string; path: string; at: string }
function Deleted() {
  const { waiting } = usePages()
  const [items, setItems] = useState<Gone[] | null | 'away'>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: `waiting` drops when the Mac has run a restore: ask again
  useEffect(() => {
    void fetchJson<{ items: Gone[] }>('/api/tree/trash').then(
      r => setItems(r.items),
      () => setItems(i => (Array.isArray(i) ? i : 'away')),
    )
  }, [waiting])
  if (items === null) return <div className="lib-empty">Asking the Mac for deleted pages…</div>
  if (items === 'away')
    return <div className="lib-empty">Deleted pages are on the Mac. They show here when it answers.</div>
  if (!items.length) return <div className="lib-empty">Pages you delete go here. Nothing has been deleted.</div>
  return (
    <ul className="gone">
      {items.map(g => (
        <li key={g.id}>
          {g.kind === 'notebook' ? <Notebook size={18} /> : <File size={18} />}
          <div>
            <b>{g.name}</b>
            <small>{ago(Date.parse(g.at))}</small>
          </div>
          <button
            type="button"
            className="btn q"
            onClick={() => {
              act(g.id, { do: 'undelete' })
              setItems(items.filter(x => x.id !== g.id))
            }}
          >
            <RotateCcw size={16} /> Restore
          </button>
        </li>
      ))}
    </ul>
  )
}

const LOOKS: [Look, string][] = [
  ['auto', 'Auto'],
  ['light', 'Light'],
  ['dark', 'Dark'],
]
function Looks() {
  const { look, choose } = useTheme()
  return (
    <div className="looks" role="radiogroup" aria-label="Look">
      {LOOKS.map(([l, word]) => (
        // biome-ignore lint/a11y/useSemanticElements: a segment, not a dot in a form
        <button key={l} type="button" role="radio" aria-checked={l === look} onClick={() => choose(l)}>
          {word}
        </button>
      ))}
    </div>
  )
}
