// The page tree on this device: what the Mac last sent, plus this device's own actions it has not run yet.
// An action shows at once, waits in the outbox (IndexedDB) and goes to the Mac when it answers. Each has an
// op id, so one sent twice runs once. Design: designs/2026-12-22-ipad-notebooks.md (2).
import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing'
import { useSyncExternalStore } from 'react'
import { fetchJson, post } from './api'
import { macStore, meet, onOtherStore } from './macStore'
import { freeName } from './names'
import { keep, kept } from './store'

export type Paper = 'plain' | 'dots' | 'lines' | 'grid'
export const PAPERS: readonly Paper[] = ['plain', 'dots', 'lines', 'grid']
export type Cover = 'plum' | 'sky' | 'sage' | 'butter' | 'peach' | 'rose' | 'sand' | 'slate'
export const COVERS: readonly Cover[] = ['plum', 'sky', 'sage', 'butter', 'peach', 'rose', 'sand', 'slate']
export type PageNode = {
  id: string
  kind: 'page' | 'notebook'
  name: string
  path: string
  parent: string | null
  order: string
  paper: Paper
  cover?: Cover
  star: boolean
  created: number
  rev: number
  thumb: number
}
export type Action =
  | {
      do: 'create'
      kind: PageNode['kind']
      name: string
      parent: string | null
      order: string
      created?: number
      paper?: Paper
      cover?: Cover
    }
  | { do: 'rename'; name: string }
  | { do: 'move'; parent: string | null; order: string }
  /** Only its place among its neighbours, and only while it is still `in` there: another device may have moved it. */
  | { do: 'order'; in: string | null; order: string }
  | { do: 'star'; on: boolean }
  | { do: 'paper'; paper: Paper }
  | { do: 'cover'; cover: Cover }
  | { do: 'delete' }
  | { do: 'undelete' }
type Op = { op: string; id: string } & Action

let fromMac: PageNode[] = []
let outbox: Op[] = []
// Pages this device deleted, so Undo works before the Mac ever hears of the delete.
const deleted = new Map<string, PageNode[]>()

export type Tree = { nodes: readonly PageNode[]; byId: ReadonlyMap<string, PageNode>; waiting: number; known: boolean }
let view: Tree = { nodes: [], byId: new Map(), waiting: 0, known: false }
const listeners = new Set<() => void>()

const inOrder = (a: PageNode, b: PageNode) =>
  a.order < b.order ? -1 : a.order > b.order ? 1 : a.name.localeCompare(b.name)
export const childrenOf = (nodes: readonly PageNode[], parent: string | null) => nodes.filter(n => n.parent === parent)
/** The node and everything in it. */
const branch = (nodes: readonly PageNode[], id: string): PageNode[] => {
  const top = nodes.find(n => n.id === id)
  return top ? [top, ...childrenOf(nodes, id).flatMap(c => branch(nodes, c.id))] : []
}
/**
 * What his words name, in reading order: "careers tables" is the page Tables in Careers. Each word is in the path.
 * "careers" is the chapter, not each page in it.
 */
export function named(nodes: readonly PageNode[], find: string): PageNode[] {
  const words = find
    .toLowerCase()
    .split(/[\s/›]+/)
    .filter(Boolean)
  const all = (text: string) => words.every(w => text.toLowerCase().includes(w))
  return childrenOf(nodes, null)
    .flatMap(n => branch(nodes, n.id))
    .filter(n => all(n.name) || (all(n.path) && !all(n.path.slice(0, n.path.lastIndexOf('/') + 1))))
}

function apply(nodes: PageNode[], op: Op): PageNode[] {
  const at = nodes.find(n => n.id === op.id)
  const change = (patch: Partial<PageNode>) => nodes.map(n => (n.id === op.id ? { ...n, ...patch } : n))
  const names = (parent: string | null) => childrenOf(nodes, parent).flatMap(n => (n.id === op.id ? [] : [n.name]))
  const live = (parent: string | null) => (nodes.some(n => n.id === parent && n.kind === 'notebook') ? parent : null)
  switch (op.do) {
    case 'create': {
      if (at) return nodes
      const parent = live(op.parent)
      const { id, kind, order, created = 0, paper = 'plain', cover } = op
      const name = freeName(op.name, names(parent))
      const bare = { path: name, star: false, rev: 0, thumb: 0 }
      return [...nodes, { id, kind, name, parent, order, created, paper, cover, ...bare }]
    }
    case 'rename':
      return at ? change({ name: freeName(op.name, names(at.parent)) }) : nodes
    case 'move': {
      const parent = live(op.parent)
      if (!at || branch(nodes, op.id).some(n => n.id === parent)) return nodes
      return change({ parent, order: op.order, name: freeName(at.name, names(parent)) })
    }
    case 'order':
      return at?.parent === op.in ? change({ order: op.order }) : nodes
    case 'star':
      return change({ star: op.on })
    case 'paper':
      return change({ paper: op.paper })
    case 'cover':
      return change({ cover: op.cover })
    case 'delete': {
      const gone = branch(nodes, op.id)
      if (gone.length) deleted.set(op.id, gone)
      const ids = new Set(gone.map(n => n.id))
      return nodes.filter(n => !ids.has(n.id))
    }
    case 'undelete': {
      const [top, ...rest] = deleted.get(op.id) ?? []
      return at || !top ? nodes : [...nodes, { ...top, parent: live(top.parent) }, ...rest]
    }
  }
}

function derive(): void {
  const nodes = outbox.reduce(apply, fromMac)
  const byId = new Map(nodes.map(n => [n.id, n]))
  const pathOf = (n: PageNode): string => {
    const up = n.parent ? byId.get(n.parent) : undefined
    return up ? `${pathOf(up)}/${n.name}` : n.name
  }
  const sorted = nodes.map(n => ({ ...n, path: pathOf(n) })).sort(inOrder)
  view = {
    nodes: sorted,
    byId: new Map(sorted.map(n => [n.id, n])),
    waiting: outbox.length,
    known: view.known || fromMac.length > 0,
  }
  for (const l of listeners) l()
}

export const tree = (): Tree => view
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}
export const usePages = (): Tree => useSyncExternalStore(subscribe, tree)

// A notebook in a notebook is a chapter; one in a chapter, a subchapter. Nothing else about them differs, so one
// dragged out to the library is a notebook again.
export const isChapter = (n: PageNode): boolean => n.kind === 'notebook' && n.parent !== null
/** A notebook is 1 deep, its chapters 2; the library itself 0. The Mac takes no page past 5 (server/tree.ts). */
export const DEEPEST = 4
export const depthOf = (t: Tree, id: string | null): number => (id ? (t.byId.get(id)?.path.split('/').length ?? 0) : 0)
const pagesIn = (t: Tree, id: string | null) => childrenOf(t.nodes, id).filter(n => n.kind === 'page')
export const chaptersIn = (t: Tree, id: string | null): PageNode[] =>
  childrenOf(t.nodes, id).filter(n => n.kind === 'notebook')
/** Every page in a notebook as it is read: its own first, then chapter by chapter. */
export const inside = (t: Tree, n: PageNode): PageNode[] => [
  ...pagesIn(t, n.id),
  ...chaptersIn(t, n.id).flatMap(c => inside(t, c)),
]
/** These, in reading order. One in a chapter that goes too is left out: it goes with the chapter. */
export const gather = (t: Tree, ids: ReadonlySet<string>, from: string | null = null): PageNode[] => [
  ...pagesIn(t, from).filter(p => ids.has(p.id)),
  ...chaptersIn(t, from).flatMap(c => (ids.has(c.id) ? [c] : gather(t, ids, c.id))),
]
export const holds = (t: Tree, outer: string, id: string | null): boolean => {
  for (let at = id ? t.byId.get(id) : undefined; at; at = at.parent ? t.byId.get(at.parent) : undefined)
    if (at.id === outer) return true
  return false
}
const tall = (t: Tree, n: PageNode): number =>
  n.kind === 'page' ? 1 : 1 + Math.max(1, ...childrenOf(t.nodes, n.id).map(c => tall(t, c)))
/** Can it go there? Not into itself, and not so deep that a page in it has no room. */
export const canGo = (t: Tree, n: PageNode, to: string | null): boolean =>
  !(to && holds(t, n.id, to)) && depthOf(t, to) + tall(t, n) <= DEEPEST + 1
/** Its number in the notebook: 2, and 2.1 for a subchapter. */
export const chapterNumber = (t: Tree, n: PageNode): string => {
  const up = n.parent ? t.byId.get(n.parent) : undefined
  const mine = String(chaptersIn(t, n.parent).findIndex(c => c.id === n.id) + 1)
  return up && isChapter(up) ? `${chapterNumber(t, up)}.${mine}` : mine
}
/** The notebook's cloth: its own choice, or one its id always gives. */
export const coverOf = (n: PageNode): Cover =>
  n.cover ?? COVERS[Number.parseInt(n.id.slice(0, 4), 16) % COVERS.length] ?? 'plum'

/** The whole notebook this is in, above any chapter; none for a loose page. */
export const rootOf = (t: Tree, id: string | null): PageNode | undefined => {
  let at = id ? t.byId.get(id) : undefined
  while (at?.parent) at = t.byId.get(at.parent)
  return at?.kind === 'notebook' ? at : undefined
}
/** The pages he turns through from this one: its notebook to the end, chapters too; or the loose pages. */
export const bookOf = (t: Tree, id: string | null): PageNode[] => {
  const root = rootOf(t, id)
  return root ? inside(t, root) : id && t.byId.has(id) ? pagesIn(t, null) : []
}
export const orderAfter = (list: readonly PageNode[], after: PageNode | undefined): string =>
  keysAfter(list, after, new Set(), 1)[0] ?? generateKeyBetween(null, null)

// Tells the app: an action was refused, or the tree moved on.
let notice: (text: string) => void = () => {}
export const onRefused = (f: (text: string) => void) => {
  notice = f
}

let saving: Promise<unknown> = Promise.resolve()
const save = () => {
  const state = { fromMac, outbox }
  saving = saving.then(() => keep('tree', state)).catch(() => {})
  return saving
}
export async function loadPages(): Promise<void> {
  const saved = await kept<{ fromMac: PageNode[]; outbox: Op[] }>('tree')
  if (saved && !fromMac.length) {
    fromMac = saved.fromMac
    outbox = [...saved.outbox, ...outbox]
  }
  derive()
}

/** `many` keys in a row: after this one, or with none before the first. `moving`: they leave their old place. */
export const keysAfter = (
  list: readonly PageNode[],
  after: PageNode | undefined,
  moving: ReadonlySet<string>,
  many: number,
): string[] => {
  const rest = list.filter(n => !moving.has(n.id))
  const i = after ? rest.findIndex(n => n.id === after.id) : -1
  const low = i >= 0 ? (rest[i]?.order ?? null) : null
  // two that share a key (made offline on two devices) leave no room between: step past both
  const high = rest.slice(i + 1).find(n => low === null || n.order > low)?.order ?? null
  return generateNKeysBetween(low, high, many)
}

/** Do it now, on this device; the Mac hears of it when it can. */
export const act = (id: string, action: Action): void => actAll([[id, action]])
export function actAll(list: readonly (readonly [string, Action])[]): void {
  const now = Date.now()
  const ops = list.map(([id, action]) => {
    const made = action.do === 'create' ? { created: now } : {}
    return { op: crypto.randomUUID(), id, ...made, ...action } as Op
  })
  outbox = [...outbox, ...ops]
  derive()
  void save()
  void flush()
}
// A delete waits until the page's own edits are on the Mac: the trash must hold them (device.ts sends them).
let unsentIn: (page: string) => boolean = () => false
export const setUnsentIn = (f: (page: string) => boolean): void => {
  unsentIn = f
}
const heldBack = (o: Op) => o.do === 'delete' && !!deleted.get(o.id)?.some(n => unsentIn(n.id))
/** Pages this device deleted whose edits must go up first. */
export const unsentDeleted = (): string[] =>
  outbox.filter(heldBack).flatMap(o => (deleted.get(o.id) ?? []).filter(n => unsentIn(n.id)).map(n => n.id))
export const undoDelete = (id: string): void => {
  // never sent: the delete just goes away
  const last = outbox.findLastIndex(o => o.id === id && o.do === 'delete')
  if (last >= 0 && !sending.has(outbox[last]?.op ?? '')) {
    outbox = outbox.filter((_, i) => i !== last)
    derive()
    void save()
  } else act(id, { do: 'undelete' })
}

const land = (nodes: PageNode[]) => {
  fromMac = nodes
  view = { ...view, known: true }
  derive()
  void save()
}
/** The Mac saved this page: its new number, without asking for the tree. */
export const noteRev = (page: string, rev: number): void => {
  if (!fromMac.some(n => n.id === page && n.rev !== rev)) return
  fromMac = fromMac.map(n => (n.id === page ? { ...n, rev } : n))
  derive()
}
// Another store: the Mac may lack pages, and a push to a page that was never there gets 404. So each one is made
// first, notebooks before what is in them; one the Mac has stays as it is there.
onOtherStore(() => {
  const deep = (n: PageNode) => n.path.split('/').length
  const again = [...fromMac]
    .sort((a, b) => deep(a) - deep(b))
    .flatMap(({ id, kind, name, parent, order, created, paper, cover, star }): Op[] => [
      { op: crypto.randomUUID(), id, do: 'create', kind, name, parent, order, created, paper, cover },
      ...(star ? [{ op: crypto.randomUUID(), id, do: 'star' as const, on: true }] : []),
    ])
  outbox = [...again, ...outbox]
  derive()
  return save()
})

let sending = new Set<string>()
let flushing: Promise<void> | null = null
/** Send the waiting actions. False: the Mac does not answer, they keep. */
export async function flush(): Promise<boolean> {
  while (outbox.length) {
    if (flushing) {
      await flushing
      continue
    }
    const held = outbox.findIndex(heldBack)
    const batch = outbox.slice(0, held < 0 ? 200 : Math.min(200, held))
    if (!batch.length) return true
    sending = new Set(batch.map(o => o.op))
    let done = false
    flushing = (async () => {
      try {
        await saving // on this device first: an app killed now sends them again
        const r = await post<{
          results: { op: string; ok: boolean; error?: string }[]
          nodes: PageNode[]
          store?: string
        }>('/api/tree/ops', { ops: batch, store: macStore() })
        await meet(r.data.store)
        done = r.ok || r.status === 409 // 409, another store: it ran none, and they go again after the pages it lacks
        if (!r.ok) return
        outbox = outbox.filter(o => !sending.has(o.op))
        land(r.data.nodes)
        for (const x of r.data.results) if (!x.ok && x.error) notice(x.error)
      } catch {
        /* away: they keep */
      } finally {
        sending = new Set()
        flushing = null
      }
    })()
    await flushing
    if (!done) return false
  }
  return true
}
export async function pullPages(): Promise<{ current: string }> {
  const r = await fetchJson<{ nodes: PageNode[]; current: string; store?: string }>('/api/tree')
  await meet(r.store) // first: it needs the pages this device knew until now
  land(r.nodes)
  return r
}
