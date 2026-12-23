// What a person does to pages, from any menu or tile: each shows at once, and says how to take it back.
import { createContext, useContext } from 'react'
import { keepThumb, markWaiting, syncDevice, thumbOf } from './device'
import { freeName } from './names'
import {
  act,
  COVERS,
  type Cover,
  childrenOf,
  coverOf,
  notebookOf,
  orderAfter,
  type PageNode,
  type Paper,
  tree,
  undoDelete,
} from './pages'
import { readReplica, writeReplica } from './store'
import { say } from './toast'

export type Board = {
  /** The page asked for, and the one on the canvas. */
  page: string | null
  openPage: (id: string) => Promise<void>
  addPage: (parent: string | null, name?: string, after?: string) => Promise<string>
}
export const BoardContext = createContext<Board | null>(null)
export const useBoard = (): Board => {
  const b = useContext(BoardContext)
  if (!b) throw new Error('no board')
  return b
}

const holds = (outer: string, id: string | null): boolean => {
  for (let at = id ? tree().byId.get(id) : undefined; at; at = at.parent ? tree().byId.get(at.parent) : undefined)
    if (at.id === outer) return true
  return false
}

/** Delete at once; the page beside it takes its place on screen. */
export function removeNode(board: Board, n: PageNode): void {
  const was = board.page
  const onScreen = holds(n.id, was)
  if (onScreen) {
    const beside = n.kind === 'page' ? notebookOf(tree(), n.id) : []
    const i = beside.findIndex(x => x.id === n.id)
    const next = beside[i + 1] ?? beside[i - 1] ?? tree().nodes.find(x => x.kind === 'page' && !holds(n.id, x.id))
    void (next ? board.openPage(next.id) : board.addPage(null))
  }
  act(n.id, { do: 'delete' })
  void syncDevice()
  say(`Deleted “${n.name}”`, {
    Undo: () => {
      undoDelete(n.id)
      if (onScreen && was) void board.openPage(was)
    },
  })
}

/** `fresh`: the notebook was made for this move and has no name of its own yet. */
export function moveNode(n: PageNode, parent: string | null, fresh = false): void {
  if (n.parent === parent || (parent && holds(n.id, parent))) return
  const from = { parent: n.parent, order: n.order }
  act(n.id, {
    do: 'move',
    parent,
    order: orderAfter(childrenOf(tree().nodes, parent), childrenOf(tree().nodes, parent).at(-1)),
  })
  const to = fresh ? 'a new notebook' : parent ? tree().byId.get(parent)?.name : 'your library'
  say(`Moved to ${to}`, { Undo: () => act(n.id, { do: 'move', ...from }) })
}

/** Put a page after another in the same notebook (null: first). */
export const placeNode = (n: PageNode, after: PageNode | null): void =>
  act(n.id, {
    do: 'move',
    parent: n.parent,
    order: orderAfter(childrenOf(tree().nodes, n.parent), after ?? undefined, n.id),
  })

export async function duplicatePage(n: PageNode): Promise<string | null> {
  const copy = await readReplica(n.id)
  if (!copy) {
    say('This page is still on the Mac, so it cannot be copied yet')
    return null
  }
  const id = crypto.randomUUID()
  const beside = childrenOf(tree().nodes, n.parent)
  await writeReplica(id, { ...copy, elements: copy.elements.filter(e => !e.isDeleted), acked: {}, rev: 0 })
  const thumb = await thumbOf(n.id)
  if (thumb) await keepThumb(id, thumb.blob)
  markWaiting(id, copy.elements.length > 0)
  act(id, {
    do: 'create',
    kind: 'page',
    name: `${n.name.slice(0, 42)} copy`,
    parent: n.parent,
    order: orderAfter(beside, n),
    paper: n.paper,
  })
  void syncDevice()
  return id
}

export function newNotebook(parent: string | null): string {
  const id = crypto.randomUUID()
  const beside = childrenOf(tree().nodes, parent)
  const name = freeName(
    'Notebook',
    beside.map(n => n.name),
  )
  // the cloth its neighbours use least, so two side by side never look the same
  const worn = beside.filter(n => n.kind === 'notebook').map(coverOf)
  const uses = (c: Cover) => worn.filter(w => w === c).length
  const cover = COVERS.reduce((a, b) => (uses(b) < uses(a) ? b : a))
  act(id, { do: 'create', kind: 'notebook', name, parent, order: orderAfter(beside, beside.at(-1)), cover })
  return id
}

export const setPaper = (id: string, paper: Paper): void => act(id, { do: 'paper', paper })
export const setCover = (id: string, cover: Cover): void => act(id, { do: 'cover', cover })
