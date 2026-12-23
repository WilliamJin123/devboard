// The page tree on this device: what the Mac last sent, plus this device's own actions it has not run yet.
// An action shows at once, waits in the outbox (IndexedDB) and goes to the Mac when it answers. Each has an
// op id, so one sent twice runs once. Design: designs/2026-12-22-ipad-notebooks.md (2).
import { generateKeyBetween } from 'fractional-indexing'
import { useSyncExternalStore } from 'react'
import { fetchJson, post } from './api'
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
  rev: number
  thumb: number
}
type Action =
  | {
      do: 'create'
      kind: PageNode['kind']
      name: string
      parent: string | null
      order: string
      paper?: Paper
      cover?: Cover
    }
  | { do: 'rename'; name: string }
  | { do: 'move'; parent: string | null; order: string }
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

function apply(nodes: PageNode[], op: Op): PageNode[] {
  const at = nodes.find(n => n.id === op.id)
  const change = (patch: Partial<PageNode>) => nodes.map(n => (n.id === op.id ? { ...n, ...patch } : n))
  const names = (parent: string | null) => childrenOf(nodes, parent).flatMap(n => (n.id === op.id ? [] : [n.name]))
  const live = (parent: string | null) => (nodes.some(n => n.id === parent && n.kind === 'notebook') ? parent : null)
  switch (op.do) {
    case 'create': {
      if (at) return nodes
      const parent = live(op.parent)
      const { id, kind, order, paper = 'plain', cover } = op
      const name = freeName(op.name, names(parent))
      return [...nodes, { id, kind, name, path: name, parent, order, paper, cover, star: false, rev: 0, thumb: 0 }]
    }
    case 'rename':
      return at ? change({ name: freeName(op.name, names(at.parent)) }) : nodes
    case 'move': {
      const parent = live(op.parent)
      if (!at || branch(nodes, op.id).some(n => n.id === parent)) return nodes
      return change({ parent, order: op.order, name: freeName(at.name, names(parent)) })
    }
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
    case 'undelete':
      return at ? nodes : [...nodes, ...(deleted.get(op.id) ?? [])]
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

/** Every page in a notebook, the ones in notebooks inside it too. */
export const inside = (t: Tree, n: PageNode): PageNode[] =>
  childrenOf(t.nodes, n.id).flatMap(c => (c.kind === 'page' ? [c] : inside(t, c)))
/** The notebook's cloth: its own choice, or one its id always gives. */
export const coverOf = (n: PageNode): Cover =>
  n.cover ?? COVERS[Number.parseInt(n.id.slice(0, 4), 16) % COVERS.length] ?? 'plum'

/** The pages beside this one, in order: its notebook. */
export const notebookOf = (t: Tree, id: string | null): PageNode[] => {
  const n = id ? t.byId.get(id) : undefined
  return n ? childrenOf(t.nodes, n.parent).filter(x => x.kind === 'page') : []
}
export const orderAfter = (list: readonly PageNode[], after: PageNode | undefined, moving?: string): string => {
  const rest = list.filter(n => n.id !== moving)
  const i = after ? rest.findIndex(n => n.id === after.id) : -1
  const low = i >= 0 ? (rest[i]?.order ?? null) : null
  // two that share a key (made offline on two devices) leave no room between: step past both
  const high = rest.slice(i + 1).find(n => low === null || n.order > low)?.order ?? null
  return generateKeyBetween(low, high)
}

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

/** Do it now, on this device; the Mac hears of it when it can. */
export function act(id: string, action: Action): void {
  outbox = [...outbox, { op: crypto.randomUUID(), id, ...action } as Op]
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
        const r = await post<{ results: { op: string; ok: boolean; error?: string }[]; nodes: PageNode[] }>(
          '/api/tree/ops',
          { ops: batch },
        )
        if (!r.ok) return
        done = true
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
  const r = await fetchJson<{ nodes: PageNode[]; current: string }>('/api/tree')
  land(r.nodes)
  return r
}
