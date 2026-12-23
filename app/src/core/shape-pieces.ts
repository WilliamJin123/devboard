// Lines, arcs and the small pieces that the drawn shapes (shape-drawings.ts) are made of.

export type Pt = [number, number]
// `curve` runs smooth through its points. A corner is where two parts meet: a hand-drawn curve overshoots one.
type Form = { line: Pt[] } | { curve: Pt[] } | { ellipse: [x: number, y: number, w: number, h: number] } | { box: [x: number, y: number, w: number, h: number]; radius?: number }
export type Part = Form & { dashed?: true }

export const line = (...p: Pt[]): Part => ({ line: p })
export const curve = (p: Pt[]): Part => ({ curve: p })
export const box = (x: number, y: number, w: number, h: number, radius?: number): Part => ({
  box: [x, y, w, h],
  radius,
})
export const dot = (cx: number, cy: number, r: number): Part => ({ ellipse: [cx - r, cy - r, r * 2, r * 2] })
export const oval = (x: number, y: number, w: number, h: number): Part => ({ ellipse: [x, y, w, h] })
export const dashed = (p: Part): Part => ({ ...p, dashed: true })
/** Points on an ellipse from angle a to b, in degrees; 0 is right, 90 is down. */
export const arc = (cx: number, cy: number, rx: number, ry: number, a: number, b: number, steps = 6): Pt[] =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const t = ((a + ((b - a) * i) / steps) * Math.PI) / 180
    return [cx + rx * Math.cos(t), cy + ry * Math.sin(t)]
  })
export const end = (points: Pt[]) => points[points.length - 1] as Pt

/** An arrow from one point to another, with an open head. */
export const pointer = (x0: number, y0: number, x1: number, y1: number, head = 7): Part[] => {
  const t = Math.atan2(y1 - y0, x1 - x0)
  const side = (a: number): Pt => [x1 - head * Math.cos(t + a), y1 - head * Math.sin(t + a)]
  return [line([x0, y0], [x1, y1]), line(side(0.55), [x1, y1], side(-0.55))]
}
/** A line between two round nodes, from edge to edge. */
export const between = (a: Pt, ra: number, b: Pt, rb: number): Part => {
  const n = Math.hypot(b[0] - a[0], b[1] - a[1])
  const [ux, uy] = [(b[0] - a[0]) / n, (b[1] - a[1]) / n]
  return line([a[0] + ux * ra, a[1] + uy * ra], [b[0] - ux * rb, b[1] - uy * rb])
}

// Small marks, drawn in a square of side s at x,y: they say what a plain box does.
type Mark = (x: number, y: number, s: number) => Part[]
const at =
  (x: number, y: number, s: number) =>
  (...p: Pt[]): Pt[] =>
    p.map(([a, b]) => [x + a * s, y + b * s])
export const MARKS = {
  bolt: (x, y, s) => [line(...at(x, y, s)([0.6, 0], [0.2, 0.55], [0.5, 0.55], [0.35, 1], [0.8, 0.4], [0.5, 0.4], [0.6, 0]))],
  clock: (x, y, s) => [dot(x + s / 2, y + s / 2, s / 2), line(...at(x, y, s)([0.5, 0.2], [0.5, 0.52], [0.72, 0.64]))],
  gear: (x, y, s) => [
    dot(x + s / 2, y + s / 2, s * 0.17),
    line(
      ...Array.from({ length: 33 }, (_, i): Pt => {
        const t = ((i - 0.5) * Math.PI) / 16
        const r = i % 4 < 2 ? 0.5 : 0.36
        return [x + s * (0.5 + r * Math.cos(t)), y + s * (0.5 + r * Math.sin(t))]
      }),
    ),
  ],
  lambda: (x, y, s) => [line(...at(x, y, s)([0.12, 0], [0.32, 0], [0.78, 1], [0.95, 1])), line(...at(x, y, s)([0.5, 0.42], [0.1, 1]))],
  lens: (x, y, s) => [dot(x + s * 0.42, y + s * 0.42, s * 0.38), line(...at(x, y, s)([0.7, 0.7], [1, 1]))],
  spark: (x, y, s) => [line(...at(x, y, s)([0.5, 0], [0.61, 0.39], [1, 0.5], [0.61, 0.61], [0.5, 1], [0.39, 0.61], [0, 0.5], [0.39, 0.39], [0.5, 0]))],
  play: (x, y, s) => [line(...at(x, y, s)([0.1, 0], [0.95, 0.5], [0.1, 1], [0.1, 0]))],
  braces: (x, y, s) => [
    line(...at(x, y, s)([0.32, 0], [0.16, 0.08], [0.16, 0.4], [0, 0.5], [0.16, 0.6], [0.16, 0.92], [0.32, 1])),
    line(...at(x, y, s)([0.68, 0], [0.84, 0.08], [0.84, 0.4], [1, 0.5], [0.84, 0.6], [0.84, 0.92], [0.68, 1])),
  ],
  shield: (x, y, s) => [line(...at(x, y, s)([0.5, 0], [0.92, 0.15], [0.9, 0.55], [0.75, 0.8], [0.5, 1], [0.25, 0.8], [0.1, 0.55], [0.08, 0.15], [0.5, 0]))],
  card: (x, y, s) => [box(x, y + s * 0.15, s, s * 0.7, 3), line(...at(x, y, s)([0, 0.4], [1, 0.4]))],
  chart: (x, y, s) => [line(...at(x, y, s)([0, 0], [0, 1], [1, 1])), line(...at(x, y, s)([0.18, 0.72], [0.42, 0.42], [0.62, 0.58], [0.95, 0.12]))],
  gauge: (x, y, s) => [curve(arc(x + s / 2, y + s * 0.62, s / 2, s / 2, 160, 380, 8)), line(...at(x, y, s)([0.5, 0.62], [0.76, 0.32]))],
  plug: (x, y, s) => [
    line(...at(x, y, s)([0.2, 0.3], [0.8, 0.3], [0.8, 0.52], [0.62, 0.72], [0.38, 0.72], [0.2, 0.52], [0.2, 0.3])),
    line(...at(x, y, s)([0.36, 0], [0.36, 0.3])),
    line(...at(x, y, s)([0.64, 0], [0.64, 0.3])),
    line(...at(x, y, s)([0.5, 0.72], [0.5, 1])),
  ],
  nodes: (x, y, s) => [
    dot(x + s * 0.12, y + s * 0.25, s * 0.14),
    dot(x + s * 0.8, y + s * 0.42, s * 0.14),
    dot(x + s * 0.36, y + s * 0.88, s * 0.14),
    line(...at(x, y, s)([0.26, 0.28], [0.66, 0.38])),
    line(...at(x, y, s)([0.16, 0.39], [0.31, 0.74])),
  ],
  gate: (x, y, s) => [line(...at(x, y, s)([0.5, 0], [0.5, 0.3])), line(...at(x, y, s)([0.5, 0.7], [0.5, 1])), ...pointer(x, y + s / 2, x + s, y + s / 2, 7)],
  twoWay: (x, y, s) => [...pointer(x, y + s * 0.34, x + s, y + s * 0.34, 6), ...pointer(x + s, y + s * 0.7, x, y + s * 0.7, 6)],
} satisfies Record<string, Mark>
// The pieces shapes share.
export const cylinder = (x: number, y: number, w: number, h: number, lid: number): Part[] => [
  oval(x, y, w, lid * 2),
  line([x, y + lid], [x, y + h - lid]),
  curve(arc(x + w / 2, y + h - lid, w / 2, lid, 180, 0)),
  line([x + w, y + h - lid], [x + w, y + lid]),
]
export const titleBar = (w: number): Part[] => [line([0, 28], [w, 28]), ...[16, 30, 44].map(x => oval(x, 11, 7, 7))]
export const sheet = (x: number, y: number, w: number, h: number, fold: number): Part[] => [
  line([x + w - fold, y], [x, y], [x, y + h], [x + w, y + h], [x + w, y + fold], [x + w - fold, y]),
  line([x + w - fold, y], [x + w - fold, y + fold], [x + w, y + fold]),
]
export const cloudAt = (w: number, h: number): Part[] => {
  const bump = (cx: number, cy: number, rx: number, ry: number, a: number, b: number) => arc(cx * w, cy * h, rx * w, ry * h, a, b)
  const left = bump(0.2, 0.66, 0.2, 0.34, 90, 262)
  const top = bump(0.45, 0.36, 0.25, 0.36, 188, 338)
  const right = bump(0.78, 0.62, 0.22, 0.38, 262, 450)
  return [curve(left), curve([end(left), ...top.slice(1)]), curve([end(top), ...right.slice(1)]), line(end(right), left[0] as Pt)]
}
export const globe = (w: number, h: number): Part[] => [
  oval(0, 0, w, h),
  oval(w * 0.28, 0, w * 0.44, h),
  line([0, h / 2], [w, h / 2]),
  line([w * 0.07, h * 0.25], [w * 0.93, h * 0.25]),
  line([w * 0.07, h * 0.75], [w * 0.93, h * 0.75]),
]
export const person = (x: number, y: number, w: number, h: number): Part[] => [
  oval(x + w / 2 - h * 0.21, y, h * 0.42, h * 0.42),
  curve(arc(x + w / 2, y + h, w / 2, h * 0.46, 180, 360, 8)),
  line([x + w, y + h], [x, y + h]),
]
