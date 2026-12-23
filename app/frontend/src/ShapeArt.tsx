// A drawn shape as a small clean picture for the picker: its lines from the table, no wobble, one line width.

import { memo } from 'react'
import { type Part, type Pt, SHAPES, type ShapeName } from '../../src/core/shape-drawings'
import { MARKS } from '../../src/core/shape-pieces'

const at = ([x, y]: Pt) => `${x.toFixed(1)} ${y.toFixed(1)}`
/** Smooth through every point (Catmull-Rom), as the canvas draws a curve. */
const smooth = (p: Pt[]): string =>
  p.slice(1).reduce(
    (d, to, i) => {
      const from = p[i] as Pt
      const [before, after] = [p[i - 1] ?? from, p[i + 2] ?? to]
      const a: Pt = [from[0] + (to[0] - before[0]) / 6, from[1] + (to[1] - before[1]) / 6]
      const b: Pt = [to[0] - (after[0] - from[0]) / 6, to[1] - (after[1] - from[1]) / 6]
      return `${d}C${at(a)} ${at(b)} ${at(to)}`
    },
    `M${at(p[0] as Pt)}`,
  )

const dash = { strokeDasharray: '3.5 3' }
function Line({ part }: { part: Part }) {
  const look = { ...(part.dashed && dash), vectorEffect: 'non-scaling-stroke' as const }
  if ('ellipse' in part) {
    const [x, y, w, h] = part.ellipse
    return <ellipse cx={x + w / 2} cy={y + h / 2} rx={w / 2} ry={h / 2} {...look} />
  }
  if ('box' in part) {
    const [x, y, width, height] = part.box
    return <rect x={x} y={y} width={width} height={height} rx={part.radius ?? 10} {...look} />
  }
  return <path d={'curve' in part ? smooth(part.curve) : `M${part.line.map(at).join('L')}`} {...look} />
}

export const ShapeArt = memo(function ShapeArt({ name }: { name: ShapeName }) {
  const s = SHAPES[name]
  // large boxes shrink first, or their corners and lines would vanish at this size
  const k = s.picture ? 1 : Math.min(1, 190 / Math.max(s.w, s.h))
  const [w, h] = s.picture ?? [s.w * k, s.h * k]
  // the mark alone tells one service from another, so here it fills the box
  const parts = s.mark ? MARKS[s.mark](w / 2 - 24, h / 2 - 24, 48) : (s.parts?.(w, h) ?? [])
  const fill = s.fill === 'ink' ? 'currentColor' : s.fill
  const body = {
    fill,
    className: s.fill && s.fill !== 'ink' ? 'tinted' : undefined,
    ...(s.drawn === 'dashed' && dash),
    vectorEffect: 'non-scaling-stroke' as const,
  }
  const pad = s.text === 'corner' && s.parts ? 12 : 4
  const foot = name === 'desktop' ? 32 * k : 0
  return (
    <svg viewBox={`${-pad} ${-pad} ${w + 2 * pad} ${h + foot + 2 * pad}`} aria-hidden="true">
      {s.drawn &&
        (s.body === 'ellipse' ? (
          <ellipse cx={w / 2} cy={h / 2} rx={w / 2} ry={h / 2} {...body} />
        ) : s.body === 'diamond' ? (
          <path d={`M${w / 2} 0L${w} ${h / 2}L${w / 2} ${h}L0 ${h / 2}Z`} {...body} />
        ) : (
          <rect width={w} height={h} rx={Math.min(s.radius ?? 20, h / 4)} {...body} />
        ))}
      {parts.map((part, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a fixed drawing
        <Line key={i} part={part} />
      ))}
    </svg>
  )
})
