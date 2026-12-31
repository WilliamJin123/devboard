// The library, after Apple Books and Kindle. Left: the notebooks. Right: at the top, the pages used last, then the
// notebooks as books, then loose pages; in a notebook, its pages and chapters, as pictures or as contents. A tile
// is dragged beside another to change the order, or onto a notebook to go in; the menu and Alt with an arrow do the
// same. Works with no Mac: every action lands in pages.ts at once.
import { Dialog } from '@base-ui/react/dialog'
import { Menu } from '@base-ui/react/menu'
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Book, BookIcon } from './Book'
import { arrange, type By, lastEdit, newNotebook, newPage, removeNodes, some, standsBy, useBoard } from './board'
import { Deleted } from './Deleted'
import { useDevice } from './device'
import { fold, setShelfView, useFolded, useShelfView, useVisit, visitOver } from './folds'
import {
  Arranged,
  Library as Books,
  ChapterPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Contents,
  FoldAll,
  Keyboard,
  LayoutGrid,
  More,
  NewPage,
  NotebookMove,
  NotebookPlus,
  Search,
  Select,
  Star,
  Trash,
  UnfoldAll,
  X,
} from './icons'
import { FIRST, useRest } from './later'
import { catchUp, cross, settle, unsettle, useTileMotion } from './motion'
import { Places } from './NodeMenu'
import { DEVICE } from './names'
import { isNaming, Name, NameButton, openKeyboard, startNaming, useIsNaming } from './naming'
import { allChapters, Outline } from './Outline'
import {
  bookOf,
  chapterNumber,
  childrenOf,
  DEEPEST,
  depthOf,
  gather,
  isChapter,
  named,
  type PageNode,
  usePages,
} from './pages'
import { Shelves } from './Side'
import { Drop, keepInDrag, ShelfDrag } from './shelf-drag'
import { Tile } from './Tile'
import { type Look, useTheme } from './theme'

/** What the right side shows. */
type View = { kind: 'in'; id: string | null } | { kind: 'starred' } | { kind: 'trash' }
const TOP: View = { kind: 'in', id: null }
const RECENT = 12

const cover = (id: string | null | undefined) =>
  id ? document.querySelector<HTMLElement>(`.tile[data-node="${id}"] :is(.book, .pile)`) : null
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
    <Dialog.Root open={props.open} onOpenChange={keepInDrag(props.setOpen)}>
      <Dialog.Portal>
        <Dialog.Backdrop className="scrim" />
        {/* a new page asks for its name as the library leaves: the focus is there already */}
        <Dialog.Popup className="lib" aria-label="Library" initialFocus={false} finalFocus={() => !isNaming('new')}>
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
  const shelfView = useShelfView()
  const visit = useVisit()
  const [asked, setView] = useState<View>(() => ({
    kind: 'in',
    id: visit ? visit.id : (t.byId.get(board.page ?? '')?.parent ?? null),
  }))
  const [find, setFind] = useState('')
  const [marks, setPicked] = useState<ReadonlySet<string> | null>(null)
  useLayoutEffect(settle, []) // the sheet carries its tiles in
  const book = asked.kind === 'in' && asked.id ? t.byId.get(asked.id) : undefined
  const view = asked.kind === 'in' && !book ? TOP : asked // its notebook was deleted, here or elsewhere
  const parent = book?.id ?? null
  const words = find.trim().toLowerCase()
  const inside = view.kind === 'in' && !words
  const home = inside && !book
  const shown = useMemo(() => {
    const some = words
      ? named(t.nodes, words)
      : view.kind === 'starred'
        ? t.nodes.filter(n => n.star)
        : view.kind === 'in'
          ? childrenOf(t.nodes, parent)
          : []
    return { books: some.filter(n => n.kind === 'notebook'), pages: some.filter(n => n.kind === 'page') }
  }, [t, words, view, parent])
  const all = [...shown.pages, ...shown.books]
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
  // a page's number is its place in the whole notebook, as on the pager
  const numbers = useMemo(() => new Map((book ? bookOf(t, book.id) : []).map((p, i) => [p.id, i + 1])), [t, book])
  const contents = !!book && inside && shelfView === 'contents'
  // one that was deleted elsewhere is picked no more
  const picked = useMemo(() => marks && new Set([...marks].filter(id => t.byId.has(id))), [marks, t])
  const pickedNodes = useMemo(() => (picked ? gather(t, picked) : []), [picked, t])

  // a book opened from the shelf flies to the title, and back to its place when he leaves it
  const show = (v: View) => {
    setFind('')
    setView(v)
    setPicked(null)
  }
  const go = (v: View) => fly(book?.id, v.kind === 'in' ? v.id : null, () => show(v))
  const goIn = (id: string | null) => go({ kind: 'in', id })
  const went = useRef(visit)
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when a place is asked for
  useEffect(() => {
    if (visit && visit !== went.current) goIn(visit.id)
    went.current = visit
  }, [visit])
  useEffect(() => visitOver, [])
  // held still over a folded notebook its chapters show; over any other it opens on the right
  const reach = (id: string | null, from: string) => {
    const [where, isRow] = from.startsWith('side>')
      ? ['side' as const, true]
      : ['contents' as const, from.includes(':row>')]
    if (isRow && id && folded.has(`${where}:${id}`)) fold(where, [id], false)
    else if (!from.includes(':row>')) {
      setFind('')
      setView({ kind: 'in', id })
    }
  }
  const folded = useFolded()
  const openPage = (id: string) => {
    void board.openPage(id)
    setOpen(false)
  }
  const pick = (n: PageNode) => {
    const next = new Set(picked)
    if (!next.delete(n.id)) next.add(n.id)
    setPicked(next)
  }
  const donePicking = () => cross('bar', () => setPicked(null))
  const add = {
    page: (to: string | null) => newPage(board, to, () => setOpen(false)),
    // made where he looks, with its name open for edit
    chapter: (to: string | null) => {
      openKeyboard()
      const id = newNotebook(to)
      setFind('')
      if (contents && to) fold('contents', [to], false)
      else if (to !== parent) setView({ kind: 'in', id: to })
      startNaming(to && shelfView === 'contents' ? 'contents' : 'library', id)
    },
  }
  const menu = { history, add }

  const up: PageNode[] = []
  for (let n = book; n; n = n.parent ? t.byId.get(n.parent) : undefined) up.unshift(n)
  // a long way down: the first and the last step show, the rest wait under "…"
  const between = up.length > 2 ? up.slice(0, -2) : []
  const tile = (on: 'recent' | 'library') => (n: PageNode) => (
    <Tile
      key={n.id}
      n={n}
      on={on}
      here={n.id === board.page}
      number={on !== 'library' || !inside ? undefined : isChapter(n) ? chapterNumber(t, n) : numbers.get(n.id)}
      ordered={on === 'library' && inside}
      where={on === 'recent' || !!words || view.kind === 'starred'}
      picked={picked && on === 'library' ? picked.has(n.id) : undefined}
      open={() => (picked && on === 'library' ? pick(n) : n.kind === 'notebook' ? goIn(n.id) : openPage(n.id))}
      menu={menu}
    />
  )
  const covers = shown.books.filter(n => !isChapter(n))
  const piles = shown.books.filter(isChapter)
  const books = !!covers.length && (
    <Grid className="lib-grid of-books" quiet={!!words} nodes={covers} tile={tile('library')} />
  )
  const chapters = !!piles.length && <Grid className="lib-grid" quiet={!!words} nodes={piles} tile={tile('library')} />
  const pages = !!shown.pages.length && (
    <Grid className="lib-grid" quiet={!!words} nodes={shown.pages} tile={tile('library')} />
  )
  const nothing = !all.length

  // each shelf stands where he left it while the library is open; a new one starts at its top
  const shelf = words ? `find ${words}` : view.kind === 'in' ? `${parent ?? 'top'}${contents}` : view.kind
  const main = useRef<HTMLElement>(null)
  const spots = useRef(new Map<string, number>())
  useLayoutEffect(() => {
    if (main.current) main.current.scrollTop = spots.current.get(shelf) ?? 0
  }, [shelf])

  return (
    <ShelfDrag picked={picked} reach={reach} went={donePicking}>
      <nav className="lib-side" aria-label="Notebooks">
        <Drop id="side:top" to={{ node: null }} className="lib-drop">
          <button type="button" className="lib-row" aria-current={home ? 'page' : undefined} onClick={() => go(TOP)}>
            <Books size={18} /> Library
          </button>
        </Drop>
        <button
          type="button"
          className="lib-row"
          aria-label="Starred"
          aria-current={!words && view.kind === 'starred' ? 'page' : undefined}
          onClick={() => go({ kind: 'starred' })}
        >
          <Star size={18} /> <span>Starred</span>
        </button>
        <button
          type="button"
          className="lib-row"
          aria-label="Deleted"
          aria-current={!words && view.kind === 'trash' ? 'page' : undefined}
          onClick={() => go({ kind: 'trash' })}
        >
          <Trash size={18} /> <span>Deleted</span>
        </button>
        <div className="lib-head">
          <h3>Notebooks</h3>
          <button
            type="button"
            className="kebab"
            aria-label="New notebook"
            title="New notebook"
            onClick={() => {
              openKeyboard()
              startNaming('side', newNotebook(null))
            }}
          >
            <NotebookPlus size={18} />
          </button>
        </div>
        <Shelves open={inside ? parent : null} go={goIn} />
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

      <section className="lib-main" ref={main} onScroll={e => spots.current.set(shelf, e.currentTarget.scrollTop)}>
        <Drop id="top:wall" to={{ node: null, above: true, blocks: true }} className="lib-top">
          <h2>
            {words ? (
              nothing ? (
                'Not found'
              ) : (
                'Found'
              )
            ) : view.kind === 'starred' ? (
              'Starred'
            ) : view.kind === 'trash' ? (
              'Recently deleted'
            ) : !book ? (
              'Library'
            ) : (
              <>
                <span className="lib-path">
                  <Drop id="up:top" to={{ node: null, above: true }} className="lib-crumb">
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
                                <Menu.Item key={n.id} className="menu-row" onClick={() => goIn(n.id)}>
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
                    <Drop key={n.id} id={`up>${n.id}`} to={{ node: n.id, above: true }} className="lib-crumb">
                      <button type="button" title={n.name} onClick={() => goIn(n.id)}>
                        <ChevronLeft size={14} className="back" /> <ChevronRight size={14} className="next" />{' '}
                        <span>{n.name}</span>
                      </button>
                    </Drop>
                  ))}
                </span>
                <span className="lib-title" key={book.id}>
                  <span className="lib-cover">
                    <Book node={book} bare />
                  </span>
                  <Title node={book} />
                </span>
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
                // the one thing found opens; with more, the keyboard goes and leaves them in view
                if (e.key === 'Enter' && words) {
                  const [n, more] = all
                  if (n && !more) n.kind === 'notebook' ? goIn(n.id) : openPage(n.id)
                  else e.currentTarget.blur()
                }
              }}
              placeholder="Find"
              aria-label="Find a page or notebook"
              enterKeyHint="search"
            />
          </label>
          {book && inside && !nothing && (
            <ViewSwitch
              contents={contents}
              choose={c => {
                unsettle()
                setShelfView(c ? 'contents' : 'pictures')
              }}
            />
          )}
          {!nothing && (
            <ShelfMenu
              off={!!picked}
              select={() => setPicked(new Set())}
              arrange={inside && all.length > 1 ? { by: by => arrange(parent, by), nodes: all } : undefined}
              chapters={contents && book ? allChapters(t, book.id).map(c => c.id) : []}
            />
          )}
          {inside && (
            <>
              {depthOf(t, parent) < DEEPEST && (
                <button
                  type="button"
                  className="kebab"
                  aria-label={book ? 'New chapter' : 'Add notebook'}
                  title={book ? 'New chapter' : 'New notebook'}
                  onClick={() => add.chapter(parent)}
                >
                  {book ? <ChapterPlus size={20} /> : <NotebookPlus size={20} />}
                </button>
              )}
              <button type="button" className="btn" onClick={() => add.page(parent)}>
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
        </Drop>

        {view.kind === 'trash' && !words ? (
          <Deleted />
        ) : (
          <Drop
            key={words ? 'find' : shelf}
            id="shelf:floor"
            to={{ node: parent, floor: true }}
            off={!inside} // what he finds or starred is not kept here
            className="lib-shelves"
          >
            {!!recent.length && !picked && (
              <>
                <h3>Recent</h3>
                <Drop id="recent:wall" to={{ node: null, blocks: true }} className="lib-row-of">
                  {recent.map(tile('recent'))}
                </Drop>
              </>
            )}
            {contents && book && !nothing ? (
              <Outline
                top={book}
                on="contents"
                here={board.page}
                numbers={numbers}
                picked={picked}
                pick={pick}
                open={p => openPage(p.id)}
                menu={menu}
              />
            ) : book && inside ? (
              <>
                {pages}
                {chapters && pages && <h3>Chapters</h3>}
                {chapters}
              </>
            ) : (
              <>
                {home && books && <h3>Notebooks</h3>}
                {books}
                {chapters}
                {home && books && pages && <h3>Pages</h3>}
                {pages}
              </>
            )}
            {nothing && (
              <div className="lib-empty">
                {words
                  ? `No page or notebook has “${find.trim()}” in its name.`
                  : view.kind === 'starred'
                    ? 'Star a page or a notebook from its menu. It shows here.'
                    : book && (
                        <>
                          <p>{`This ${isChapter(book) ? 'chapter' : 'notebook'} has no pages yet.`}</p>
                          <button type="button" className="btn q" onClick={() => add.page(book.id)}>
                            <NewPage size={18} /> First page
                          </button>
                        </>
                      )}
              </div>
            )}
          </Drop>
        )}
        {picked && (
          <PickedBar
            many={picked.size}
            nodes={pickedNodes}
            remove={() => removeNodes(board, pickedNodes)}
            done={donePicking}
          />
        )}
      </section>
    </ShelfDrag>
  )
}

function Title({ node }: { node: PageNode }) {
  const naming = useIsNaming('title', node.id)
  return naming ? <Name node={node} place="title" /> : <NameButton node={node} place="title" />
}

/** Pictures, or contents. */
export function ViewSwitch({ contents, choose }: { contents: boolean; choose: (contents: boolean) => void }) {
  return (
    <div className="looks views" role="radiogroup" aria-label="Show as">
      {([false, true] as const).map(c => (
        // biome-ignore lint/a11y/useSemanticElements: a segment, not a dot in a form
        <button
          key={String(c)}
          type="button"
          role="radio"
          aria-checked={c === contents}
          aria-label={c ? 'Contents' : 'Pictures'}
          title={c ? 'Contents' : 'Pictures'}
          onClick={() => choose(c)}
        >
          {c ? <Contents size={18} /> : <LayoutGrid size={18} />}
        </button>
      ))}
    </div>
  )
}

const ORDERS: [By, string][] = [
  ['created', 'Date created'],
  ['edited', 'Last edit'],
  ['name', 'Name'],
]
/** What can be done to the whole shelf. */
function ShelfMenu(props: {
  /** He is picking already. */
  off: boolean
  select: () => void
  arrange: { by: (by: By) => void; nodes: PageNode[] } | undefined
  chapters: string[]
}) {
  const { chapters, arrange: sort } = props
  const folded = useFolded()
  const shut = chapters.every(id => folded.has(`contents:${id}`))
  // two orders can be the same one; the first says it
  const stands = sort && ORDERS.find(([by]) => standsBy(sort.nodes, by))?.[0]
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger className="kebab" disabled={props.off} aria-label="Select and arrange" title="Select and arrange">
        <More size={20} />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className="over" sideOffset={6} align="end" collisionPadding={10}>
          <Menu.Popup className="menu">
            <Menu.Item className="menu-row" onClick={props.select}>
              <Select size={18} /> Select
            </Menu.Item>
            {!!chapters.length && (
              <Menu.Item className="menu-row" onClick={() => fold('contents', chapters, !shut)}>
                {shut ? <UnfoldAll size={18} /> : <FoldAll size={18} />} {shut ? 'Unfold all' : 'Fold all'}
              </Menu.Item>
            )}
            {sort && (
              <Menu.Group>
                <Menu.Separator className="menu-gap" />
                <Menu.GroupLabel className="menu-label">
                  <Arranged size={15} /> Arrange by
                </Menu.GroupLabel>
                {ORDERS.map(([by, word]) => (
                  <Menu.Item key={by} className="menu-row" onClick={() => sort.by(by)}>
                    <span className="menu-check">{by === stands && <Check size={18} />}</span> {word}
                  </Menu.Item>
                ))}
              </Menu.Group>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  )
}

/** `many`: as he counts them; `nodes`: a page picked with its chapter goes with it. */
function PickedBar(props: { many: number; nodes: PageNode[]; remove: () => void; done: () => void }) {
  const { nodes, done } = props
  const none = !nodes.length
  return (
    <div className="picked-bar" role="toolbar" aria-label="Selected">
      <span role="status">{none ? 'Tap to select' : `${props.many} selected`}</span>
      <Menu.Root modal={false}>
        <Menu.Trigger
          className="bar-btn"
          disabled={none}
          aria-label={`Move ${none ? '' : some(nodes)}`}
          title="Move to"
        >
          <NotebookMove size={20} />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner className="over" side="top" sideOffset={10} collisionPadding={10}>
            <Menu.Popup className="menu" finalFocus={false}>
              <Places nodes={nodes} place="picked" moved={done} />
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      <button
        type="button"
        className="bar-btn bad"
        disabled={none}
        aria-label="Delete"
        title="Delete"
        onClick={() => {
          props.remove()
          done()
        }}
      >
        <Trash size={20} />
      </button>
      <button type="button" className="btn q" onClick={done}>
        Done
      </button>
    </div>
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
