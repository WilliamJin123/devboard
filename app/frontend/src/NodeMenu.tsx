// What can be done to a page or a notebook. The same list everywhere: the header, a strip tile, a library tile.
import { Menu } from '@base-ui/react/menu'
import type { ReactElement } from 'react'
import { BookIcon, CoverPicks } from './Book'
import { duplicatePage, moveNode, newNotebook, removeNode, setCover, setPaper, useBoard } from './board'
import {
  ChevronRight,
  Copy,
  Eraser,
  History,
  ImageDown,
  Library,
  NotebookMove,
  NotebookPlus,
  Pencil,
  Search,
  Star,
  Trash,
} from './icons'
import { startNaming } from './naming'
import { PaperPicks } from './Paper'
import { act, childrenOf, coverOf, type PageNode, usePages } from './pages'

const inLibrary = (place: string) => place === 'library' || place === 'recent'

export function NodeMenu(props: {
  node: PageNode
  /** Where its name is edited: the same `place` as its <Name>. */
  place: string
  trigger: ReactElement
  align?: 'start' | 'center' | 'end'
  history?: (page: PageNode) => void
  clear?: () => void
  find?: () => void
  image?: () => void
}) {
  const { node, place } = props
  const board = useBoard()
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
            <Menu.Item className="menu-row" onClick={() => setTimeout(() => startNaming(place, node.id), 0)}>
              <Pencil size={18} /> Rename
            </Menu.Item>
            <Menu.Item className="menu-row" onClick={() => act(node.id, { do: 'star', on: !node.star })}>
              <Star size={18} fill={node.star ? 'currentColor' : 'none'} /> {node.star ? 'Unstar' : 'Star'}
            </Menu.Item>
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
                    <Places node={node} place={place} />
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
            <Menu.Item className="menu-row bad" onClick={() => removeNode(board, node)}>
              <Trash size={18} /> Delete
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  )
}

function Places({ node, place }: { node: PageNode; place: string }) {
  const { nodes } = usePages()
  const board = useBoard()
  // made and moved at once; then its name is open for edit where the person looks
  const intoNew = () => {
    const id = newNotebook(null)
    moveNode(node, id, true)
    const at = inLibrary(place) ? 'side' : board.page === node.id ? 'book' : null
    if (at) setTimeout(() => startNaming(at, id), 0)
  }
  const rows = (parent: string | null, inside: boolean): ReactElement[] =>
    childrenOf(nodes, parent).flatMap(n =>
      n.kind !== 'notebook'
        ? []
        : [
            <Menu.Item
              key={n.id}
              className={`menu-row${inside ? ' inside' : ''}`}
              disabled={n.id === node.id || n.id === node.parent}
              onClick={() => moveNode(node, n.id)}
            >
              <BookIcon node={n} /> {n.name}
            </Menu.Item>,
            ...(n.id === node.id ? [] : rows(n.id, true)),
          ],
    )
  return (
    <>
      <Menu.Item className="menu-row" disabled={node.parent === null} onClick={() => moveNode(node, null)}>
        <Library size={18} /> Library
      </Menu.Item>
      {rows(null, false)}
      <Menu.Item className="menu-row" onClick={intoNew}>
        <NotebookPlus size={18} /> New notebook
      </Menu.Item>
    </>
  )
}
