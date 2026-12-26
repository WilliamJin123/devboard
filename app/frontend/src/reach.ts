// What is under a finger. A line or a stroke counts within REACH_PX of its path, not in the whole box around it; a
// clear shape counts inside too, where Excalidraw only takes its border.
import { getCommonBounds } from '@excalidraw/excalidraw'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { type P, spline, toSegment } from './fitShape'
import { REACH_PX } from './tune'
import type { Point } from './view'

type El = ExcalidrawElement
type Bounds = { x1: number; y1: number; x2: number; y2: number }

// Scene bounds of an element before its turn; a line, arrow or stroke spans its points.
export function bounds(el: El): Bounds {
  if (!('points' in el) || !el.points.length) return { x1: el.x, y1: el.y, x2: el.x + el.width, y2: el.y + el.height }
  let [x1, y1, x2, y2] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x, y] of el.points) {
    x1 = Math.min(x1, x)
    y1 = Math.min(y1, y)
    x2 = Math.max(x2, x)
    y2 = Math.max(y2, y)
  }
  return { x1: el.x + x1, y1: el.y + y1, x2: el.x + x2, y2: el.y + y2 }
}
const within = (b: Bounds, p: Point, pad: number) =>
  p.x >= b.x1 - pad && p.x <= b.x2 + pad && p.y >= b.y1 - pad && p.y <= b.y2 + pad

// The point as the element sees it, before the element was turned (`by` -1), or back (1).
export function turned(el: El, p: Point, by: 1 | -1): Point {
  if (!el.angle) return p
  const b = bounds(el)
  const [cx, cy] = [(b.x1 + b.x2) / 2, (b.y1 + b.y2) / 2]
  const [cos, sin] = [Math.cos(el.angle * by), Math.sin(el.angle * by)]
  const [dx, dy] = [p.x - cx, p.y - cy]
  return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos }
}

const SOLID = ['image', 'embeddable', 'iframe'] // whatever their background says
export const clear = (el: El) => el.opacity === 0 || (el.backgroundColor === 'transparent' && !SOLID.includes(el.type))
const isPath = (el: El): el is Extract<El, { points: unknown }> => 'points' in el && el.points.length > 0
const isFrame = (el: El) => el.type === 'frame' || el.type === 'magicframe'

const path = (el: Extract<El, { points: unknown }>): P[] => {
  const ps = el.points.map(([x, y]) => ({ x: el.x + x, y: el.y + y }))
  return el.type !== 'freedraw' && el.roundness ? spline(ps, 8) : ps
}
const fromPath = (ps: P[], p: Point) =>
  ps.length < 2
    ? Math.hypot(p.x - (ps[0]?.x ?? 0), p.y - (ps[0]?.y ?? 0))
    : Math.min(...ps.slice(1).map((b, i) => toSegment(p, ps[i] as P, b)))

function on(el: El, at: Point, reach: number): boolean {
  const p = turned(el, at, -1)
  const b = bounds(el)
  if (!within(b, p, reach)) return false
  if (isPath(el)) {
    const ps = path(el)
    const [a, z] = [ps[0] as P, ps.at(-1) as P]
    const filled = el.type === 'line' && !clear(el) && ps.length > 2 && Math.hypot(a.x - z.x, a.y - z.y) < 8
    return filled || fromPath(ps, p) <= reach + el.strokeWidth / 2
  }
  // a small thing is as easy to hit as a line
  const small = (size: number) => Math.max(0, reach - size / 2)
  return within(
    {
      x1: b.x1 - small(b.x2 - b.x1),
      x2: b.x2 + small(b.x2 - b.x1),
      y1: b.y1 - small(b.y2 - b.y1),
      y2: b.y2 + small(b.y2 - b.y1),
    },
    p,
    0,
  )
}
const onBorder = (el: El, at: Point, reach: number) => {
  const p = turned(el, at, -1)
  return within(bounds(el), p, reach) && !within(bounds(el), p, -reach)
}

const labelOf = (e: El) => (e.type === 'text' ? e.containerId : null)
/** Other things lie inside this shape: it is a backdrop as much as a thing. */
export function holds(all: readonly El[], el: El): boolean {
  if (isPath(el) || el.type === 'text') return false
  const b = bounds(el)
  const own = new Set(el.groupIds)
  return all.some(e => {
    if (e.id === el.id || labelOf(e) === el.id || e.groupIds.some(g => own.has(g))) return false
    const o = bounds(e)
    return o.x1 > b.x1 && o.y1 > b.y1 && o.x2 < b.x2 && o.y2 < b.y2
  })
}

export type Hit = { el: El; backdrop: boolean } // backdrop: a drag from here draws a box around what it holds

/** The top thing a finger means at a point. What a clear shape holds comes before the shape. px: how near counts. */
export function hitAt(api: ExcalidrawImperativeAPI, p: Point, px = REACH_PX): Hit | null {
  const all = api.getSceneElements()
  const reach = px / api.getAppState().zoom.value
  let behind: Hit | null = null
  for (let i = all.length - 1; i >= 0; i--) {
    const el = all[i]
    if (!el || el.locked || !on(el, p, reach)) continue
    if (isFrame(el)) {
      if (onBorder(el, p, reach)) behind ??= { el, backdrop: false }
      continue
    }
    if (onBorder(el, p, reach) || !holds(all, el)) return { el, backdrop: false }
    behind ??= { el, backdrop: true }
    if (!clear(el)) return behind
  }
  return behind
}

/** What a tap on this element picks: its container for a label, and all of its group. Inside an opened group, the
 *  part, or the smaller group it is in. */
export function wholeOf(api: ExcalidrawImperativeAPI, hit: El) {
  const all = api.getSceneElements()
  const el = all.find(e => e.id === labelOf(hit)) ?? hit
  const { editingGroupId } = api.getAppState()
  const depth = editingGroupId ? el.groupIds.indexOf(editingGroupId) : -1
  const inside = depth >= 0
  const group = inside ? el.groupIds[depth - 1] : el.groupIds.at(-1)
  const picked = group ? all.filter(e => e.groupIds.includes(group) && !labelOf(e)) : [el]
  return {
    selectedElementIds: Object.fromEntries(picked.map(e => [e.id, true] as const)),
    selectedGroupIds: group ? { [group]: true } : {},
    editingGroupId: inside ? editingGroupId : null,
  }
}

export function onSelection(api: ExcalidrawImperativeAPI, p: Point, pad: number): boolean {
  const ids = api.getAppState().selectedElementIds
  const picked = api.getSceneElements().filter(el => ids[el.id])
  const [only] = picked
  if (!only) return false
  if (picked.length > 1) {
    const [x1, y1, x2, y2] = getCommonBounds(picked)
    return within({ x1, y1, x2, y2 }, p, pad)
  }
  // a straight line has no box around it, only its ends
  return isPath(only) && only.points.length === 2 ? on(only, p, pad) : within(bounds(only), turned(only, p, -1), pad)
}

const clamp = (v: number, a: number, b: number) => (a > b ? (a + b) / 2 : Math.min(b, Math.max(a, v)))
/** The nearest point to `p` where Excalidraw is sure to take hold of what is picked, and not of a handle. */
export function holdPoint(api: ExcalidrawImperativeAPI, p: Point): Point {
  const s = api.getAppState()
  const picked = api.getSceneElements().filter(el => s.selectedElementIds[el.id])
  const [only] = picked
  if (!only) return p
  const inset = 10 / s.zoom.value
  const into = (b: Bounds, q: Point) => ({
    x: clamp(q.x, b.x1 + inset, b.x2 - inset),
    y: clamp(q.y, b.y1 + inset, b.y2 - inset),
  })
  if (picked.length > 1) {
    const [x1, y1, x2, y2] = getCommonBounds(picked)
    return into({ x1, y1, x2, y2 }, p)
  }
  const q = turned(only, p, -1)
  if (isPath(only) && (only.points.length === 2 || ('elbowed' in only && only.elbowed))) {
    const ps = path(only)
    let [near, best] = [Infinity, q]
    for (let i = 1; i < ps.length; i++) {
      const [a, b] = [ps[i - 1] as P, ps[i] as P]
      const [dx, dy] = [b.x - a.x, b.y - a.y]
      const t = clamp(((q.x - a.x) * dx + (q.y - a.y) * dy) / (dx * dx + dy * dy || 1), 0.1, 0.9)
      const at = { x: a.x + t * dx, y: a.y + t * dy }
      const far = Math.hypot(q.x - at.x, q.y - at.y)
      if (far < near) [near, best] = [far, at]
    }
    return turned(only, best, 1)
  }
  return turned(only, into(bounds(only), q), 1)
}
