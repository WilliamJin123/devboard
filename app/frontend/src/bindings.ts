// Which shape an arrow's end means, and where on that shape's edge the end goes. Excalidraw 0.18 ties an end inside a
// shape only when the shape is filled; here a clear one counts too. No canvas in here: elements in, changes out.
import { ROUNDNESS } from '@excalidraw/excalidraw'
import type { ExcalidrawArrowElement, ExcalidrawElement, PointBinding } from '@excalidraw/excalidraw/element/types'
import { bodyOf, isPart } from '../../src/core/shape-elements'
import type { ServerElement } from '../../src/types'
import { toSegment } from './fitShape'
import { clear, holds, turned } from './reach'
import type { Point } from './view'

const GAP = 4 // from the shape's edge to the arrow's end, as the server draws its arrows (expand-elements.ts)
const SHORTEST = 8 // an arrow that would be shorter than this between two edges stays as drawn, with no ties

type El = ExcalidrawElement
type Arrow = ExcalidrawArrowElement
export type End = 'start' | 'end'
export type Patch = Record<string, unknown>

const KINDS = ['rectangle', 'ellipse', 'diamond', 'image', 'iframe', 'embeddable', 'text']
const canTie = (el: El) =>
  KINDS.includes(el.type) && !el.isDeleted && !el.locked && !(el.type === 'text' && el.containerId)

const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x
const less = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y })
const far = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const middle = (el: El): Point => ({ x: el.x + el.width / 2, y: el.y + el.height / 2 })

const radius = (el: El, side: number) => {
  if (!el.roundness) return 0
  const round = side * 0.25
  return el.roundness.type === ROUNDNESS.ADAPTIVE_RADIUS ? Math.min(round, el.roundness.value ?? 32) : round
}
const bend = (a: Point, b: Point, c: Point, d: Point): Point[] =>
  Array.from({ length: 9 }, (_, i) => {
    const [t, u] = [i / 8, 1 - i / 8]
    const at = (k: 'x' | 'y') => u ** 3 * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t ** 3 * d[k]
    return { x: at('x'), y: at('y') }
  })

/** The shape's edge before its turn, or a line `off` px outside it, put where Excalidraw puts it: when the shape moves,
 *  Excalidraw sets the arrow's end again by its own sums, and the end must not jump. */
export function outline(el: El, off = 0): Point[] {
  const { x, y, width: w, height: h } = el
  const c = middle(el)
  if (el.type === 'ellipse')
    return Array.from({ length: 72 }, (_, i) => {
      const t = (i * Math.PI) / 36
      return { x: c.x + (w / 2 + off) * Math.cos(t), y: c.y + (h / 2 + off) * Math.sin(t) }
    })
  const pushed = (p: Point, way: Point) => {
    const l = Math.hypot(way.x, way.y) || 1
    return { x: p.x + (way.x / l) * off, y: p.y + (way.y / l) * off }
  }
  if (el.type === 'diamond') {
    const [mx, my] = [Math.floor(w / 2) + 1, Math.floor(h / 2) + 1]
    const [rx, ry] = [radius(el, mx), radius(el, my)]
    const tips: [Point, Point, Point][] = [
      [
        { x: x + mx, y },
        { x: -rx, y: ry },
        { x: rx, y: ry },
      ],
      [
        { x: x + w, y: y + my },
        { x: -rx, y: -ry },
        { x: -rx, y: ry },
      ],
      [
        { x: x + mx, y: y + h },
        { x: rx, y: -ry },
        { x: -rx, y: -ry },
      ],
      [
        { x, y: y + my },
        { x: rx, y: ry },
        { x: rx, y: -ry },
      ],
    ]
    return tips.flatMap(([tip, from, to]) => {
      const p = pushed(tip, less(tip, c))
      return rx ? bend({ x: p.x + from.x, y: p.y + from.y }, p, p, { x: p.x + to.x, y: p.y + to.y }) : [p]
    })
  }
  const r = radius(el, Math.min(w, h))
  const sides: [number, number][] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]
  return sides.flatMap(([sx, sy]) => {
    const corner = { x: c.x + (sx * w) / 2, y: c.y + (sy * h) / 2 }
    if (!r) return [{ x: corner.x + sx * off, y: corner.y + sy * off }]
    const way = { x: sx * (w / 2 + off), y: sy * (h / 2 + off) }
    const at = (dx: number, dy: number) => pushed({ x: corner.x - sx * dx, y: corner.y - sy * dy }, way)
    const round = bend(at(0, r), at(0, r / 3), at(r / 3, 0), at(r, 0))
    return sx === sy ? round : round.reverse()
  })
}

const sidesOf = (ring: Point[]) => ring.map((a, i) => [a, ring[(i + 1) % ring.length] as Point] as const)
export function inside(el: El, at: Point): boolean {
  const p = turned(el, at, -1)
  let odd = false
  for (const [a, b] of sidesOf(outline(el)))
    if (a.y > p.y !== b.y > p.y && p.x < a.x + ((p.y - a.y) * (b.x - a.x)) / (b.y - a.y)) odd = !odd
  return odd
}
const toEdge = (el: El, at: Point) => {
  const p = turned(el, at, -1)
  return Math.min(...sidesOf(outline(el)).map(([a, b]) => toSegment(p, a, b)))
}
/** Where the line first meets the shape, GAP before its edge. */
function meets(el: El, from: Point, to: Point): Point | null {
  const [a, z] = [turned(el, from, -1), turned(el, to, -1)]
  const way = less(z, a)
  let first = 2
  for (const [p, q] of sidesOf(outline(el, GAP))) {
    const side = less(q, p)
    const by = cross(way, side)
    if (!by) continue
    const t = cross(less(p, a), side) / by
    const u = cross(less(p, a), way) / by
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) first = Math.min(first, t)
  }
  return first > 1 ? null : turned(el, { x: a.x + way.x * first, y: a.y + way.y * first }, 1)
}

// The point a line from `a` aims at, for a focus: Excalidraw's own rule (determineFocusPoint), before the turn.
const cornersOf = (el: El): Point[] => {
  const { x, y, width: w, height: h } = el
  return el.type === 'diamond'
    ? [
        { x, y: y + h / 2 },
        { x: x + w / 2, y },
        { x: x + w, y: y + h / 2 },
        { x: x + w / 2, y: y + h },
      ]
    : [
        { x, y },
        { x: x + w, y },
        { x: x + w, y: y + h },
        { x, y: y + h },
      ]
}
function aimed(el: El, focus: number, a: Point): Point {
  const c = middle(el)
  const ring = cornersOf(el).map(p => ({
    x: c.x + (p.x - c.x) * Math.abs(focus),
    y: c.y + (p.y - c.y) * Math.abs(focus),
  }))
  const at = (i: number) => ring[i % 4] as Point
  const past = (i: number) => cross(less(a, at(i)), less(at(i + 1), at(i)))
  const side = [0, 1, 2].find(i => past(i) > 0 && past(focus > 0 ? i + 1 : i + 3) < 0) ?? 3
  return at(focus > 0 ? side + 1 : side)
}
/** Which way the line aims inside the shape, as Excalidraw keeps it: 0 is the middle, 1 or -1 a corner. */
function focusOf(el: El, from: Point, to: Point): number {
  const [a, z] = [turned(el, from, -1), turned(el, to, -1)]
  const way = less(z, a)
  const long = Math.hypot(way.x, way.y)
  if (!long) return 0
  const [c, corners] = [middle(el), cornersOf(el)]
  const off = (p: Point) => Math.abs(cross(less(p, a), way)) / long
  let [best, least] = [0, off(c)]
  for (const corner of corners.slice(0, 2)) {
    const by = cross(less(corner, c), way)
    if (!by) continue
    const size = Math.abs(cross(less(a, c), way) / by)
    for (const focus of [size, -size]) {
      const miss = off(aimed(el, focus, a))
      if (miss < least - 1e-6) [best, least] = [focus, miss]
    }
  }
  return best
}

/** The smallest shape under an end that can be tied. A clear shape around other things is an area, not a target;
 *  handwriting in a box does not make it one. `line`: a shape that has the whole arrow inside is no target. */
export function target(all: readonly El[], p: Point, line: readonly Point[] = []): El | null {
  const things = all.filter(e => e.type !== 'freedraw' && e.type !== 'arrow')
  let best: El | null = null
  for (const el of [...all].reverse()) {
    if (!canTie(el) || isPart(el as unknown as ServerElement) || !inside(el, p)) continue
    const seen = clear(el)
    if (!(seen && holds(things, el)) && !(line.length && line.every(q => inside(el, q))))
      if (!best || el.width * el.height < best.width * best.height) best = el
    if (!seen) break // what a filled shape covers is out of sight
  }
  return best
}

export const pointsOf = (arrow: Arrow): Point[] => arrow.points.map(([x, y]) => ({ x: arrow.x + x, y: arrow.y + y }))

/** What to change, by id, so these ends of the arrow are tied to what they lie on. The arrow has Excalidraw's own ties
 *  already; those near an edge stay. `was`: the ties of the ends that were not dragged. */
export function tie(
  all: readonly El[],
  arrow: Arrow,
  ends: readonly End[],
  was: Partial<Record<End, PointBinding | null>> = {},
): Map<string, Patch> {
  const line = pointsOf(arrow)
  const last = line.length - 1
  const found = new Map<string, Patch>()
  if (last < 1 || arrow.angle) return found
  const byId = (id?: string) => all.find(e => e.id === id && !e.isDeleted) ?? null
  const make = (end: End) => {
    const [i, next] = end === 'start' ? [0, 1] : [last, last - 1]
    const p = line[i] as Point
    const own = arrow[`${end}Binding`]
    let el: El | null
    if (!ends.includes(end)) el = byId(was[end]?.elementId)
    else {
      el = target(all, p, line)
      const near = el ? null : byId(own?.elementId)
      // a drawn line of one of our shapes stands for the shape
      const whole = near && (bodyOf(near as unknown as ServerElement, all as never) as unknown as El | null)
      if (near && !line.every(q => inside(near, q))) el = whole ?? near
    }
    const within = !!el && KINDS.includes(el.type) && inside(el, p)
    return { i, next, p, own, el, within, to: el && within ? meets(el, line[next] as Point, p) : null }
  }
  const [a, z] = [make('start'), make('end')]
  // a straight arrow has one tie to a shape; an end put into the shape of the other end leaves none
  if (last === 1 && a.el && a.el.id === z.el?.id) {
    if (ends.length === 1) a.el = z.el = null
    else (z.within && !a.within ? a : z).el = null
  }
  for (const e of [a, z]) if (!e.el) e.to = null
  const [from, to] = [a.to ?? a.p, z.to ?? z.p]
  const same = (to.x - from.x) * (z.p.x - a.p.x) + (to.y - from.y) * (z.p.y - a.p.y) > 0
  if (last === 1 && (a.to || z.to) && (!same || far(from, to) < SHORTEST)) a.to = z.to = null
  // Between touching shapes there is no room for an arrow. Tied, Excalidraw would shrink it to a stub at the first move
  // or undo, and what was drawn would be lost.
  for (const e of [a, z]) if (e.within && !e.to) e.el = null
  const now = line.map((p, i) => (i === 0 ? a.to : i === last ? z.to : null) ?? p)

  const patch: Patch = {}
  for (const [end, e] of [['start', a] as const, ['end', z] as const]) {
    if (e.el && !e.to && e.own?.elementId === e.el.id) continue // Excalidraw's tie holds
    const [tip, next] = [now[e.i] as Point, now[e.next] as Point]
    if (!e.el && !e.own) continue
    patch[`${end}Binding`] = e.el && {
      elementId: e.el.id,
      focus: focusOf(e.el, next, tip),
      gap: e.to ? GAP : Math.max(1, toEdge(e.el, tip)),
    }
  }
  if (a.to || z.to) {
    const [o] = now as [Point]
    const points = now.map(p => [p.x - o.x, p.y - o.y])
    const [xs, ys] = [points.map(p => p[0] as number), points.map(p => p[1] as number)]
    Object.assign(patch, {
      x: o.x,
      y: o.y,
      points,
      width: Math.max(...xs) - Math.min(...xs),
      height: Math.max(...ys) - Math.min(...ys),
    })
    const words = all.find(e => e.type === 'text' && e.containerId === arrow.id)
    if (words && last === 1)
      found.set(words.id, {
        x: words.x + (from.x + to.x - a.p.x - z.p.x) / 2,
        y: words.y + (from.y + to.y - a.p.y - z.p.y) / 2,
      })
  }
  if (Object.keys(patch).length) found.set(arrow.id, patch)
  const tied = new Set([a.el?.id, z.el?.id])
  for (const el of all) {
    const has = !!el.boundElements?.some(b => b.id === arrow.id)
    if (has === tied.has(el.id)) continue
    const rest = el.boundElements?.filter(b => b.id !== arrow.id) ?? []
    found.set(el.id, { boundElements: has ? rest : [...rest, { type: 'arrow', id: arrow.id }] })
  }
  return found
}
