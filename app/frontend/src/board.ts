// What a person does to pages, from any menu or tile: each shows at once, and says how to take it back.
import { createContext, useContext } from 'react'
import { keepThumb, markWaiting, syncDevice, thumbOf } from './device'
import { visitShelf } from './folds'
import { freeName, pagesWord } from './names'
import { openKeyboard, startNaming } from './naming'
import {
  type Action,
  act,
  actAll,
  bookOf,
  COVERS,
  type Cover,
  childrenOf,
  coverOf,
  holds,
  inside,
  keysAfter,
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

/** A page he asked for with a button: it opens, and a small field takes its name (NewName.tsx). Call it in the tap. */
export function newPage(board: Board, parent: string | null, opened: () => void = () => {}): void {
  openKeyboard()
  void board.addPage(parent).then(id => {
    opened()
    startNaming('new', id)
  })
}

/** What they are, in words: “Plan”, 6 pages, 3 items. */
export const some = (ns: readonly PageNode[]): string =>
  ns.length === 1 ? `“${ns[0]?.name}”` : ns.every(n => n.kind === 'page') ? pagesWord(ns.length) : `${ns.length} items`

/** Delete at once; the page nearest to them takes the place on screen. */
export function removeNodes(board: Board, ns: readonly PageNode[]): void {
  const was = board.page
  const t = tree()
  const gone = (id: string) => ns.some(n => holds(t, n.id, id))
  const onScreen = was !== null && gone(was)
  if (onScreen) {
    const book = bookOf(t, was)
    const i = book.findIndex(x => x.id === was)
    const left = (x: PageNode) => x.kind === 'page' && !gone(x.id)
    const next = book.slice(i).find(left) ?? book.slice(0, i).findLast(left) ?? t.nodes.find(left)
    void (next ? board.openPage(next.id) : board.addPage(null))
  }
  actAll(ns.map(n => [n.id, { do: 'delete' }]))
  void syncDevice()
  say(`Deleted ${some(ns)}`, {
    Undo: () => {
      for (const n of ns) undoDelete(n.id)
      if (onScreen && was) void board.openPage(was)
    },
  })
}

/** Beside which one; with none, at the end. */
export type Spot = { before: PageNode } | { after: PageNode } | null
/** Put them there, side by side, in the order they had. `fresh`: into a notebook or a chapter that has no name of its own yet. */
export function placeNodes(ns: readonly PageNode[], parent: string | null, spot: Spot = null, fresh = false): void {
  const t = tree()
  const beside = childrenOf(t.nodes, parent)
  const moving = new Set(ns.map(n => n.id))
  const rest = beside.filter(n => !moving.has(n.id))
  const after = !spot
    ? rest.at(-1)
    : 'after' in spot
      ? spot.after
      : rest[rest.findIndex(n => n.id === spot.before.id) - 1]
  const keys = keysAfter(beside, after, moving, ns.length)
  actAll(
    ns.map((n, i) => {
      const order = keys[i] ?? n.order
      return [n.id, n.parent === parent ? { do: 'order', in: parent, order } : { do: 'move', parent, order }]
    }),
  )
  if (ns.every(n => n.parent === parent)) return // he sees it land
  const into = parent ? t.byId.get(parent) : undefined
  const to = fresh ? `a new ${into?.parent ? 'chapter' : 'notebook'}` : parent ? into?.name : 'your library'
  const landed = tree().byId
  say(`Moved ${ns.length > 1 ? `${some(ns)} ` : ''}to ${to}`, {
    Undo: () => actAll(ns.flatMap(n => back(n, parent, landed.get(n.id)?.name))),
    Open: () => visitShelf(parent),
  })
}
/** Back from this notebook to where it was. `landed`: the name it had there, a new one if its own was taken. */
const back = (n: PageNode, from: string | null, landed?: string): [string, Action][] => {
  const { id, parent, order, name } = n
  if (parent === from) return [[id, { do: 'order', in: parent, order }]]
  const renamed = landed !== name && tree().byId.get(id)?.name === landed
  return [[id, { do: 'move', parent, order }], ...(renamed ? [[id, { do: 'rename', name }] as [string, Action]] : [])]
}

/** One step along its row, by key. */
export function nudge(n: PageNode, by: -1 | 1): void {
  const row = childrenOf(tree().nodes, n.parent).filter(x => x.kind === n.kind)
  const next = row[row.findIndex(x => x.id === n.id) + by]
  if (next) placeNodes([n], n.parent, by < 0 ? { before: next } : { after: next })
}

export type By = 'created' | 'edited' | 'name'
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
// a page the Mac has not seen yet is the newest there is
export const lastEdit = (n: PageNode): number => n.rev || Number.MAX_SAFE_INTEGER
const editedIn = (n: PageNode): number =>
  n.kind === 'page' ? lastEdit(n) : Math.max(0, ...inside(tree(), n).map(lastEdit))
const ORDERS: Record<By, (a: PageNode, b: PageNode) => number> = {
  created: (a, b) => a.created - b.created,
  edited: (a, b) => editedIn(b) - editedIn(a),
  name: (a, b) => collator.compare(a.name, b.name),
}
/** Do they stand in this order now? Pages and chapters are shown apart, so each is asked alone. */
export const standsBy = (ns: readonly PageNode[], by: By): boolean =>
  (['page', 'notebook'] as const).every(kind => {
    const some = ns.filter(n => n.kind === kind)
    return some.every((n, i) => i === 0 || ORDERS[by](some[i - 1] as PageNode, n) <= 0)
  })
/** Put them in this order once. There is one order, and the hand can change it after: nothing moves by itself later. */
export function arrange(parent: string | null, by: By): void {
  const was = childrenOf(tree().nodes, parent)
  if (standsBy(was, by)) return
  const now = [...was].sort(ORDERS[by])
  const keys = keysAfter([], undefined, new Set(), now.length)
  actAll(now.map((n, i) => [n.id, { do: 'order', in: parent, order: keys[i] ?? n.order }]))
  say(`In order of ${{ created: 'date created', edited: 'last edit', name: 'name' }[by]}`, {
    Undo: () => actAll(was.map(n => [n.id, { do: 'order', in: parent, order: n.order }])),
  })
}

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
    parent ? 'New chapter' : 'Notebook',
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
