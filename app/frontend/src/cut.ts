// Cuts a stroke where a round eraser passed: its points and pressures in, the pieces that stay out. Pure.
import type { P } from './fitShape'

type Pt = readonly [number, number]
export type Ink = {
  x: number
  y: number
  width: number
  height: number
  angle: number
  strokeWidth: number
  points: readonly Pt[]
  pressures: readonly number[]
}
export type Piece = Pick<Ink, 'x' | 'y' | 'width' | 'height' | 'points' | 'pressures'>
type Span = [number, number]

// Half the drawn width of a stroke, as Excalidraw draws it (size, thinning and easing in its getFreeDrawSvgPath).
function halfWidth({ strokeWidth, pressures }: Ink): number {
  const p = pressures.length ? pressures.reduce((a, b) => a + b, 0) / pressures.length : 0.5
  return strokeWidth * 4.25 * Math.sin(((0.5 - 0.6 * (0.5 - p)) * Math.PI) / 2)
}

const turned = (p: P, c: P, angle: number): P => {
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)]
  return { x: c.x + (p.x - c.x) * cos - (p.y - c.y) * sin, y: c.y + (p.x - c.x) * sin + (p.y - c.y) * cos }
}

const box = (ps: readonly P[]) => {
  let [x1, y1, x2, y2] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const p of ps) {
    x1 = Math.min(x1, p.x)
    y1 = Math.min(y1, p.y)
    x2 = Math.max(x2, p.x)
    y2 = Math.max(y2, p.y)
  }
  return { x1, y1, x2, y2 }
}
const apart = (a: ReturnType<typeof box>, b: ReturnType<typeof box>, by: number) =>
  a.x1 > b.x2 + by || a.x2 < b.x1 - by || a.y1 > b.y2 + by || a.y2 < b.y1 - by

// Where on a→b (0 to 1) it lies within r of c.
function inCircle(a: P, b: P, c: P, r: number): Span | null {
  const [dx, dy, fx, fy] = [b.x - a.x, b.y - a.y, a.x - c.x, a.y - c.y]
  const [A, B, C] = [dx * dx + dy * dy, fx * dx + fy * dy, fx * fx + fy * fy - r * r]
  if (A === 0) return C <= 0 ? [0, 1] : null
  const D = B * B - A * C
  if (D < 0) return null
  const [from, to] = [Math.max(0, (-B - Math.sqrt(D)) / A), Math.min(1, (-B + Math.sqrt(D)) / A)]
  return from <= to ? [from, to] : null
}
// The same for the band beside c→d. With the circles at its ends that is all the eraser covered from c to d.
function inBand(a: P, b: P, c: P, d: P, r: number): Span | null {
  const long = Math.hypot(d.x - c.x, d.y - c.y)
  if (long === 0) return null
  const [ux, uy] = [(d.x - c.x) / long, (d.y - c.y) / long]
  let [from, to] = [0, 1]
  const keep = (at: number, by: number, low: number, high: number) => {
    if (by === 0) {
      if (at < low || at > high) to = -1
      return
    }
    const [s, e] = [(low - at) / by, (high - at) / by]
    from = Math.max(from, Math.min(s, e))
    to = Math.min(to, Math.max(s, e))
  }
  keep((a.x - c.x) * ux + (a.y - c.y) * uy, (b.x - a.x) * ux + (b.y - a.y) * uy, 0, long)
  keep((a.y - c.y) * ux - (a.x - c.x) * uy, (b.y - a.y) * ux - (b.x - a.x) * uy, -r, r)
  return from <= to ? [from, to] : null
}

/** null: the eraser left the stroke as it is. Else what stays of it, [] when all of it goes. `trail` and `radius` in
 *  scene units; a piece shorter than `crumb` goes too. */
export function cut(ink: Ink, trail: readonly P[], radius: number, crumb: number): Piece[] | null {
  const half = halfWidth(ink)
  const reach = radius + half
  const middle = { x: ink.x + ink.width / 2, y: ink.y + ink.height / 2 }
  // a turned stroke keeps its own points straight: the eraser is turned back instead
  const path = trail.map(p => turned(p, middle, -ink.angle))
  const line = ink.points.map(([x, y]) => ({ x: ink.x + x, y: ink.y + y }))
  const [first] = line
  if (!first || !path.length || apart(box(line), box(path), reach)) return null
  if (line.length === 1) line.push(first) // a dot
  const whole = box(line)
  const legs = path
    .map((c, i) => ({ c, d: path[i + 1] ?? c, box: box([c, path[i + 1] ?? c]) }))
    .filter(leg => !apart(leg.box, whole, reach))

  // how far along the stroke each point lies, and the spans of it that go
  const along = [0]
  const gone: Span[] = []
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1] as P, line[i] as P]
    const at = along[i - 1] as number
    const long = Math.hypot(b.x - a.x, b.y - a.y)
    along.push(at + long)
    const near = box([a, b])
    for (const leg of legs) {
      if (apart(near, leg.box, reach)) continue
      for (const span of [
        inCircle(a, b, leg.c, reach),
        inCircle(a, b, leg.d, reach),
        inBand(a, b, leg.c, leg.d, reach),
      ])
        if (span) gone.push([at + span[0] * long, at + span[1] * long])
    }
  }
  const end = along[along.length - 1] as number
  const holes: Span[] = []
  for (const [from, to] of gone.sort((a, b) => a[0] - b[0])) {
    const last = holes[holes.length - 1]
    if (last && from <= last[1] + crumb) last[1] = Math.max(last[1], to)
    else holes.push([from, to])
  }
  // the round ends of the pieces would close a hole this short again: the eraser only grazed the edge
  const real = holes.filter(([from, to]) => from <= crumb || to >= end - crumb || to - from > 2 * half)
  if (!real.length) return null

  const kept: Span[] = []
  let from = 0
  for (const [a, b] of real) {
    if (a - from >= crumb) kept.push([from, a])
    from = b
  }
  if (end - from >= crumb) kept.push([from, end])

  const pressed = ink.pressures.length > 0
  const at = (d: number, i: number) => {
    const [a, b] = [line[i - 1] as P, line[i] as P]
    const [s, e] = [along[i - 1] as number, along[i] as number]
    const t = e > s ? (d - s) / (e - s) : 0
    const [p, q] = [ink.pressures[i - 1] ?? 0.5, ink.pressures[i] ?? 0.5]
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, p: p + (q - p) * t }
  }
  return kept.map(([s, e]) => {
    const first = Math.max(
      1,
      along.findIndex(d => d > s),
    )
    let last = along.findIndex(d => d >= e)
    if (last < 0) last = along.length - 1
    const inner = line.slice(first, last).map((p, i) => ({ ...p, p: ink.pressures[first + i] ?? 0.5 }))
    const ps = [at(s, first), ...inner, at(e, last)]
    const b = box(ps)
    const [width, height] = [b.x2 - b.x1, b.y2 - b.y1]
    // it turns about its own middle now, so that is put where the whole stroke had it
    const own = turned({ x: b.x1 + width / 2, y: b.y1 + height / 2 }, middle, ink.angle)
    return {
      x: own.x - width / 2,
      y: own.y - height / 2,
      width,
      height,
      points: ps.map(p => [p.x - b.x1, p.y - b.y1] as const),
      pressures: pressed ? ps.map(p => p.p) : [],
    }
  })
}
