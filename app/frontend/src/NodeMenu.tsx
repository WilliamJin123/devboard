// What can be done to a page or a notebook. The same list everywhere: the header, a strip tile, a library tile.
import { Menu } from '@base-ui/react/menu'
import type { ReactElement } from 'react'
import { BookIcon, CoverPicks } from './Book'
import { duplicatePage, newNotebook, placeNodes, removeNodes, setCover, setPaper, useBoard } from './board'
import { fold } from './folds'
import {
  ChapterPlus,
  ChevronRight,
  Copy,
  Eraser,
  History,
  ImageDown,
  Library,
  NewPage,
  NotebookMove,
  NotebookPlus,
  Pencil,
  Search,
  Star,
  Trash,
} from './icons'
import { openKeyboard, startNaming } from './naming'
import { PaperPicks } from './Paper'
import { act, canGo, chaptersIn, coverOf, DEEPEST, depthOf, type PageNode, rootOf, usePages } from './pages'

const inLibrary = (place: string) => ['library', 'recent', 'contents', 'picked'].includes(place)
/** Open its name for edit once the menu is gone; the keyboard comes up in the tap itself. */
const rename = (place: string, id: string) => {
  openKeyboard()
  setTimeout(() => startNaming(place, id), 0)
}

export function NodeMenu(props: {
  node: PageNode
  /** Where its name is edited: the same `place` as its <Name>. */
  place: string
  trigger: ReactElement
  align?: 'start' | 'center' | 'end'
  history?: (page: PageNode) => void
  /** Make something inside this notebook. */
  add?: { page: (parent: string) => void; chapter: (parent: string) => void }
  clear?: () => void
  find?: () => void
  image?: () => void
}) {
  const { node, place } = props
  const board = useBoard()
  const t = usePages()
  const page = node.kind === 'page'
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger render={props.trigger} />
      <Menu.Portal>
        {/* beside a book, so its cover shows each colour as it is picked */}
        <Menu.Positioner
          className="over"
          side={page ? 'bottom' : 'right'}
          sideOffset={6}
          align={page ? (props.align ?? 'end') : 'end'}
          collisionPadding={10}
        >
          {/* a tile under the menu must not hear its taps */}
          <Menu.Popup className="menu" onClick={e => e.stopPropagation()} finalFocus={false}>
            {page ? (
              <PaperPicks paper={node.paper} pick={p => setPaper(node.id, p)} />
            ) : (
              <CoverPicks cover={coverOf(node)} pick={c => setCover(node.id, c)} />
            )}
            <Menu.Item className="menu-row" onClick={() => rename(place, node.id)}>
              <Pencil size={18} /> Rename
            </Menu.Item>
            <Menu.Item className="menu-row" onClick={() => act(node.id, { do: 'star', on: !node.star })}>
              <Star size={18} fill={node.star ? 'currentColor' : 'none'} /> {node.star ? 'Unstar' : 'Star'}
            </Menu.Item>
            {!page && props.add && (
              <>
                <Menu.Item className="menu-row" onClick={() => props.add?.page(node.id)}>
                  <NewPage size={18} /> New page
                </Menu.Item>
                {depthOf(t, node.id) < DEEPEST && (
                  <Menu.Item className="menu-row" onClick={() => props.add?.chapter(node.id)}>
                    <ChapterPlus size={18} /> New chapter
                  </Menu.Item>
                )}
              </>
            )}
            {page && (
              <Menu.Item
                className="menu-row"
                onClick={async () => {
                  const id = await duplicatePage(node)
                  if (id && !inLibrary(place)) void board.openPage(id)
                }}
              >
                <Copy size={18} /> Duplicate
              </Menu.Item>
            )}
            <Menu.SubmenuRoot>
              <Menu.SubmenuTrigger className="menu-row">
                <NotebookMove size={18} /> Move to
                <ChevronRight size={15} className="menu-more" />
              </Menu.SubmenuTrigger>
              <Menu.Portal>
                <Menu.Positioner className="over" sideOffset={4} collisionPadding={10}>
                  <Menu.Popup className="menu" onClick={e => e.stopPropagation()}>
                    <Places nodes={[node]} place={place} />
                  </Menu.Popup>
                </Menu.Positioner>
              </Menu.Portal>
            </Menu.SubmenuRoot>
            <Menu.Separator className="menu-gap" />
            {props.find && (
              <Menu.Item className="menu-row" onClick={props.find}>
                <Search size={18} /> Find on page
              </Menu.Item>
            )}
            {props.image && (
              <Menu.Item className="menu-row" onClick={props.image}>
                <ImageDown size={18} /> Save as image
              </Menu.Item>
            )}
            {page && props.history && (
              <Menu.Item className="menu-row" onClick={() => props.history?.(node)}>
                <History size={18} /> History
              </Menu.Item>
            )}
            {props.clear && (
              <Menu.Item className="menu-row" onClick={props.clear}>
                <Eraser size={18} /> Clear page
              </Menu.Item>
            )}
            <Menu.Item className="menu-row bad" onClick={() => removeNodes(board, [node])}>
              <Trash size={18} /> Delete
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  )
}

/** Everywhere these can go. `moved`: they went. */
export function Places(props: { nodes: readonly PageNode[]; place: string; moved?: () => void }) {
  const { nodes, place } = props
  const t = usePages()
  const board = useBoard()
  const go = (parent: string | null, fresh = false) => {
    placeNodes(nodes, parent, null, fresh)
    props.moved?.()
  }
  // made and moved at once; then its name is open for edit where the person looks
  const intoNew = (parent: string | null) => {
    const id = newNotebook(parent)
    go(id, true)
    if (parent) fold('side', [parent], false)
    const at = inLibrary(place) ? 'side' : nodes.some(n => n.id === board.page) ? 'book' : null
    if (at) rename(at, id)
  }
  const shut = (to: string | null) => nodes.every(n => n.parent === to) || !nodes.every(n => canGo(t, n, to))
  const roots = new Set(nodes.map(n => rootOf(t, n.id)))
  const root = roots.size === 1 ? [...roots][0] : undefined
  const chapterFor = root && nodes.every(n => n.kind === 'page') ? root : undefined
  const rows = (parent: string | null, deep: number): ReactElement[] =>
    chaptersIn(t, parent).flatMap(n =>
      nodes.some(m => m.id === n.id)
        ? []
        : [
            <Menu.Item
              key={n.id}
              className={`menu-row${deep ? ' inside' : ''}`}
              disabled={shut(n.id)}
              onClick={() => go(n.id)}
            >
              <BookIcon node={n} />
              <span>
                {n.name}
                {deep > 1 && <small>in {t.byId.get(parent ?? '')?.name}</small>}
              </span>
            </Menu.Item>,
            ...rows(n.id, deep + 1),
          ],
    )
  return (
    <>
      <Menu.Item className="menu-row" disabled={shut(null)} onClick={() => go(null)}>
        <Library size={18} /> Library
      </Menu.Item>
      {rows(null, 0)}
      {chapterFor && (
        <Menu.Item className="menu-row" onClick={() => intoNew(chapterFor.id)}>
          <ChapterPlus size={18} /> New chapter
        </Menu.Item>
      )}
      <Menu.Item className="menu-row" onClick={() => intoNew(null)}>
        <NotebookPlus size={18} /> New notebook
      </Menu.Item>
    </>
  )
}
