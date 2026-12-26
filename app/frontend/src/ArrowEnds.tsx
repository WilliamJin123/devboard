// Local patch: the arrow ends in the style panel. Excalidraw hides them in two small lists; here both ends show, six
// pairs take one tap, and every end is a picture.
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { HEADS, type Head, type Heads, PAIRS, setHeads, swapHeads } from './ends'
import { Swap } from './icons'
import { useSlots } from './slots'
import { useCanvas } from './useCanvas'

// An end drawn small: its tip at x 0, y 0, the line going right. `from` is where the line starts.
const bar = (x: number) => <path d={`M${x} -5V5`} />
const foot = <path d="M0 -5L10 0L0 5" />
const ring = (x: number) => <circle cx={x} cy={0} r={3.2} />
const PICTURES: Record<string, { from: number; art: React.ReactNode }> = {
  arrow: { from: 0, art: <path d="M7 -5L0 0L7 5" /> },
  triangle: { from: 9, art: <path className="full" d="M0 0L9 -5V5Z" /> },
  triangle_outline: { from: 9, art: <path d="M0 0L9 -5V5Z" /> },
  circle: { from: 8, art: <circle className="full" cx={4} cy={0} r={4} /> },
  circle_outline: { from: 8, art: <circle cx={4} cy={0} r={4} /> },
  diamond: { from: 12, art: <path className="full" d="M0 0L6 -4.500L12 0L6 4.500Z" /> },
  diamond_outline: { from: 12, art: <path d="M0 0L6 -4.500L12 0L6 4.500Z" /> },
  bar: { from: 0, art: bar(0) },
  cardinality_one: { from: 0, art: bar(5) },
  cardinality_exactly_one: { from: 0, art: [<g key="a">{bar(4)}</g>, <g key="b">{bar(8)}</g>] },
  cardinality_zero_or_one: { from: 11.4, art: [<g key="a">{bar(3.5)}</g>, <g key="b">{ring(8.2)}</g>] },
  cardinality_many: { from: 0, art: foot },
  cardinality_one_or_many: { from: 0, art: [<g key="a">{foot}</g>, <g key="b">{bar(12.5)}</g>] },
  cardinality_zero_or_many: { from: 16.4, art: [<g key="a">{foot}</g>, <g key="b">{ring(13.2)}</g>] },
}
// a ring stands on the line, so the line goes on between it and the tip
const INNER: Record<string, number> = { cardinality_zero_or_one: 5, cardinality_zero_or_many: 10 }

const End = ({ head, long }: { head: Head; long: number }) => {
  const p = head === null ? undefined : PICTURES[head]
  const inner = INNER[head ?? '']
  return (
    <>
      <path d={`M${p?.from ?? 0} 0H${long}${inner ? `M0 0H${inner}` : ''}`} />
      {p?.art}
    </>
  )
}

/** A line with its ends; one end only when the other is not given. */
function Line({ start, end, wide }: { start?: Head; end?: Head; wide: number }) {
  const both = start !== undefined && end !== undefined
  const long = both ? wide / 2 - 2 : wide - 4
  return (
    <svg className="end-art" width={wide} height={14} viewBox={`0 0 ${wide} 14`} aria-hidden="true">
      {start !== undefined && (
        <g transform="translate(2 7)">
          <End head={start} long={long} />
        </g>
      )}
      {end !== undefined && (
        <g transform={`translate(${wide - 2} 7) scale(-1 1)`}>
          <End head={end} long={long} />
        </g>
      )}
    </svg>
  )
}

export function ArrowEnds({ api }: { api: ExcalidrawImperativeAPI }) {
  const c = useCanvas(api)
  const [side, setSide] = useState<keyof Heads>('end')
  const slot = useSlots(
    ':is(.selected-shape-actions, .App-mobile-menu) fieldset:has(.iconSelectList [aria-label="arrowhead_start"])',
    'ae-slot',
  )[0]
  if (!slot || !c) return null
  return createPortal(
    <div className="ends">
      <div className="sw-presets">
        {PAIRS.map(([name, start, end]) => (
          <button
            key={name}
            type="button"
            aria-label={name}
            title={name}
            aria-pressed={c.start === start && c.end === end}
            onClick={() => setHeads(api, { start, end })}
          >
            <Line start={start} end={end} wide={50} />
          </button>
        ))}
      </div>
      <div className="end-sides">
        {(['start', 'end'] as const).map(s => (
          <button
            key={s}
            type="button"
            aria-label={s === 'start' ? 'Change the start' : 'Change the end'}
            aria-pressed={side === s}
            onClick={() => setSide(s)}
          >
            {s === 'start' ? 'Start' : 'End'}
            {c[s] === undefined ? <span className="differs">Mixed</span> : <Line {...{ [s]: c[s] }} wide={34} />}
          </button>
        ))}
        <button
          type="button"
          className="end-swap"
          aria-label="Swap the ends"
          title="Swap the ends"
          disabled={c.start === c.end && c.end !== undefined}
          onClick={() => swapHeads(api)}
        >
          <Swap size={18} />
        </button>
      </div>
      <div className="sw-presets five">
        {HEADS.map(([head, name]) => (
          <button
            key={name}
            type="button"
            aria-label={name}
            title={name}
            aria-pressed={c[side] === head}
            onClick={() => setHeads(api, { [side]: head })}
          >
            <Line {...{ [side]: head }} wide={30} />
          </button>
        ))}
      </div>
    </div>,
    slot,
  )
}
