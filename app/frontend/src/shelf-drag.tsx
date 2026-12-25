// Where a held tile or row may land, in the library: into a notebook or a chapter, or beside one of its own kind. A line
// shows the place, as in Notion; held still over a closed notebook it opens, as folders do in Finder. The drop runs
// the very answer the line showed.
import {
  type CollisionDetection,
  DndContext,
  type DragEndEvent,
  type DragMoveEvent,
  DragOverlay,
  type DragStartEvent,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import { snapCenterToCursor } from '@dnd-kit/modifiers'
import { type ReactNode, type SyntheticEvent, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { BookIcon } from './Book'
import { placeNodes, type Spot, some } from './board'
import { canGo, childrenOf, gather, holds, type PageNode, type Tree, usePages } from './pages'
import { Thumb } from './Thumb'

/** What a drop place says of itself. */
export type Place = {
  /** The page or notebook it stands for; null is the library itself. */
  node: string | null
  /** Its neighbours stand in their own order along this axis, so one can land beside it. */
  along?: 'x' | 'y'
  /** Its chapters show right under it: "after it" would be a lie. */
  open?: boolean
  /** The open space behind the tiles. */
  floor?: boolean
  /** It floats over the tiles. `blocks`: and takes nothing itself, nor lets anything through. */
  above?: boolean
  blocks?: boolean
  /** The space after the last one. */
  tail?: boolean
}
type How = 'into' | 'before' | 'after'
type Landing = { how: How; parent: string | null; spot: Spot }

const EDGE = 0.28 // of a notebook's tile: this much at each side is "beside it", the middle is "into it"
const GAP = 8 // px a tile answers for past its own edge, so the space between two is never dead
const HOLD_MS = 700

export function landing(t: Tree, held: readonly PageNode[], to: Place, at: number): Landing | null {
  const n = to.node ? t.byId.get(to.node) : undefined
  if (to.blocks || !held.length || (to.node && !n) || held.some(h => h.id === to.node)) return null
  const fits = (parent: string | null) => held.every(h => canGo(t, h, parent))
  const moves = (parent: string | null) => held.some(h => h.parent !== parent) && fits(parent)
  if (to.tail) {
    const last = childrenOf(t.nodes, null).at(-1)
    const fit = held.every(h => h.kind === 'notebook') && last && last.id !== held[0]?.id && fits(null)
    return fit ? { how: 'before', parent: null, spot: null } : null
  }
  const into = (): Landing | null =>
    (!n || n.kind === 'notebook') && moves(to.node) ? { how: 'into', parent: to.node, spot: null } : null
  if (!n || !to.along || held.some(h => h.kind !== n.kind)) return into()
  const beside = (how: 'before' | 'after'): Landing | null => {
    if (!fits(n.parent) || (how === 'after' && to.open)) return null
    const row = childrenOf(t.nodes, n.parent).filter(x => x.kind === n.kind)
    const next = row[row.findIndex(x => x.id === n.id) + (how === 'before' ? -1 : 1)]
    if (held.length === 1 && next?.id === held[0]?.id) return null // it is there already
    return { how, parent: n.parent, spot: how === 'before' ? { before: n } : { after: n } }
  }
  if (n.kind === 'page') return beside(at < 0.5 ? 'before' : 'after')
  if (at < EDGE) return beside('before')
  if (at > 1 - EDGE && !to.open) return beside('after')
  return into() ?? beside(at < 0.5 ? 'before' : 'after')
}

let mark: { id: string; how: How } | null = null
const listeners = new Set<() => void>()
const setMark = (next: typeof mark) => {
  if (next?.id === mark?.id && next?.how === mark?.how) return
  mark = next
  for (const l of listeners) l()
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}
const CLASS: Record<How, string> = { into: ' over-me', before: ' line-before', after: ' line-after' }
/** The class a place wears while something would land there. */
export const useMark = (id: string): string =>
  useSyncExternalStore(subscribe, () => (mark?.id === id ? CLASS[mark.how] : ''))

let droppedAt = 0
let dragging = false
/** The lift that ends a drag is no tap. */
export const tap = (f: () => void) => () => {
  if (Date.now() - droppedAt > 300) f()
}
/** Escape in a drag lets go of what he holds and nothing more: the sheet around it stays open. */
export const keepInDrag =
  (set: (open: boolean) => void) =>
  (open: boolean, e: { reason: string; cancel: () => void; allowPropagation: () => void }) => {
    if (open || e.reason !== 'escape-key' || !(dragging || Date.now() - droppedAt < 50)) return set(open)
    e.cancel()
    e.allowPropagation() // the drag listens on the document
  }

/**
 * The tiles and rows in it can be dragged. `picked`: held one of these, all of them go. `reach`: open what he holds
 * still over; `from` is the drop place. `went`: the picked ones moved.
 */
export function ShelfDrag(props: {
  picked?: ReadonlySet<string> | null
  reach: (id: string | null, from: string) => void
  went?: () => void
  children: ReactNode
}) {
  const { picked, reach } = props
  const t = usePages()
  const [ids, setIds] = useState<readonly string[]>([])
  const now = useRef({ t, ids, reach })
  now.current = { t, ids, reach }
  const waiting = useRef<{ id: string; timer: number } | null>(null)
  const wait = (id: string | null, node: string | null = null) => {
    if ((waiting.current?.id ?? null) === id) return
    window.clearTimeout(waiting.current?.timer)
    waiting.current = id
      ? {
          id,
          timer: window.setTimeout(() => {
            setMark(null)
            now.current.reach(node, id)
          }, HOLD_MS),
        }
      : null
  }
  const end = () => {
    if (dragging) droppedAt = Date.now()
    dragging = false
    wait(null)
    setMark(null)
    setIds([])
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when the library closes
  useEffect(() => end, [])

  const held = () => now.current.ids.flatMap(id => now.current.t.byId.get(id) ?? [])
  const collisionDetection: CollisionDetection = ({ pointerCoordinates: p, droppableContainers, droppableRects }) => {
    if (!p) return []
    const found = droppableContainers.flatMap(c => {
      const r = droppableRects.get(c.id)
      const to = c.data.current as Place | undefined
      if (!r || !to || c.disabled) return []
      const [gx, gy] = to.along === 'x' ? [GAP / 2, GAP] : [0, 0]
      if (p.x < r.left - gx || p.x > r.right + gx || p.y < r.top - gy || p.y > r.bottom + gy) return []
      const far = to.floor ? 1e6 : Math.hypot(p.x - (r.left + r.right) / 2, p.y - (r.top + r.bottom) / 2)
      const at = to.along === 'y' ? (p.y - r.top) / r.height : (p.x - r.left) / r.width
      return [{ c, to, at, far: to.above ? -2 : to.blocks ? -1 : far }]
    })
    found.sort((a, b) => a.far - b.far)
    const wall = found.findIndex(f => f.to.blocks)
    if (wall >= 0) found.length = wall + 1
    if (found[0]?.to.floor) {
      // in the open space the nearest of its own kind answers; past the last one, the last
      const kin = droppableContainers.flatMap(c => {
        const r = droppableRects.get(c.id)
        const to = c.data.current as Place | undefined
        const n = to?.along === 'x' && !c.disabled && now.current.t.byId.get(to.node ?? '')
        if (!r || !to || !n || n.parent !== found[0]?.to.node || held().some(h => h.kind !== n.kind)) return []
        const dx = Math.max(r.left - p.x, 0, p.x - r.right)
        const dy = Math.max(r.top - p.y, 0, p.y - r.bottom)
        return [{ c, to, at: p.x < (r.left + r.right) / 2 ? 0 : 1, far: Math.hypot(dx, dy * 3), r }]
      })
      const last = kin.reduce<(typeof kin)[number] | undefined>(
        (m, k) => (!m || k.r.top > m.r.top + 4 || (k.r.top > m.r.top - 4 && k.r.left > m.r.left) ? k : m),
        undefined,
      )
      const near = last && p.y > last.r.bottom ? { ...last, at: 1 } : kin.sort((a, b) => a.far - b.far)[0]
      if (near) found.unshift(near)
    }
    const lands = found.map(f => ({ ...f, land: landing(now.current.t, held(), f.to, f.at) }))
    // over one that takes nothing, what lies behind it may; over itself, nothing does
    const own = held().some(h => holds(now.current.t, h.id, lands[0]?.to.node ?? null))
    const hit = own ? lands[0] : (lands.find(f => f.land) ?? lands[0])
    if (!hit) return []
    const middle = !hit.to.along || (hit.at > EDGE && hit.at < 1 - EDGE)
    const opens = !own && !hit.to.floor && !hit.to.tail && !hit.to.blocks && middle
    return [{ id: hit.c.id, data: { droppableContainer: hit.c, value: 1, land: hit.land, opens, to: hit.to } }]
  }
  const hitOf = (e: DragMoveEvent | DragEndEvent) =>
    e.collisions?.[0] as { id: string; data: { land: Landing | null; opens: boolean; to: Place } } | undefined

  const start = ({ active }: DragStartEvent) => {
    dragging = true
    const id = String(active.data.current?.node ?? '')
    setIds(picked?.has(id) ? gather(t, picked).map(n => n.id) : [id])
  }
  const over = (e: DragMoveEvent) => {
    const hit = hitOf(e)
    setMark(hit?.data.land ? { id: String(hit.id), how: hit.data.land.how } : null)
    const n = hit?.data.to.node
    const shut = hit?.data.opens && (n === null || now.current.t.byId.get(n ?? '')?.kind === 'notebook')
    const inHeld = held().some(h => holds(now.current.t, h.id, n ?? null))
    wait(shut && !inHeld ? String(hit?.id) : null, n ?? null)
  }
  const drop = (e: DragEndEvent) => {
    const land = hitOf(e)?.data.land
    const ns = held()
    end()
    if (!land || !ns.length) return
    placeNodes(ns, land.parent, land.spot)
    if (ns.some(n => picked?.has(n.id))) props.went?.()
  }
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 6 } }),
  )
  const top = t.byId.get(ids[0] ?? '')
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisionDetection}
      onDragStart={start}
      onDragMove={over}
      onDragEnd={drop}
      onDragCancel={end}
    >
      {props.children}
      {createPortal(
        <DragOverlay dropAnimation={null} modifiers={[snapCenterToCursor]}>
          {top && (
            <div className="lib-ghost">
              {top.kind === 'notebook' ? <BookIcon node={top} size={26} /> : <Thumb page={top} />}
              {ids.length > 1 ? some(held()) : top.name}
            </div>
          )}
        </DragOverlay>,
        document.body,
      )}
    </DndContext>
  )
}

/** A tile or a row: it can be held, and dropped on. `box` goes on its element, `look` in its class. */
export function useShelfItem(id: string, to: Place & { node: string }) {
  const drag = useDraggable({ id, data: { node: to.node } })
  const drop = useDroppable({ id, data: to })
  const mark = useMark(id)
  // React sends it the presses in its own open menu too, and a press in a name field picks text
  const hold = Object.entries(drag.listeners ?? {}).map(([on, start]) => [
    on,
    (e: SyntheticEvent) => {
      const at = e.target as HTMLElement
      if (e.currentTarget.contains(at) && !at.closest('input')) start(e)
    },
  ])
  const ref = (el: HTMLElement | null) => {
    drag.setNodeRef(el)
    drop.setNodeRef(el)
  }
  return { box: { ref, ...Object.fromEntries(hold) }, look: (drag.isDragging ? ' lifted' : '') + mark }
}

/** A place that takes what is dropped on it. `off`: not now. */
export function Drop(props: { id: string; to: Place; off?: boolean; className: string; children?: ReactNode }) {
  const d = useDroppable({ id: props.id, data: props.to, disabled: props.off })
  return (
    <div ref={d.setNodeRef} className={props.className + useMark(props.id)}>
      {props.children}
    </div>
  )
}
