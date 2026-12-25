// Pen strokes sorted into pieces of writing (far apart: two texts) and each piece into its lines, top to bottom.
type P = readonly [number, number]
export type Stroke = readonly P[]
type Boxed = { s: Stroke; i: number; x1: number; x2: number; y1: number; y2: number }
type Line = { strokes: Stroke[]; top: number; bottom: number }
/** `letter`: how tall its letters are. `strokes`: places in the list that came in. */
export type Piece = { lines: Line[]; letter: number; strokes: number[]; x1: number; x2: number; y1: number; y2: number }

const APART_X = 2.5, // letters: a wider gap to the side starts another piece
  APART_Y = 1.6 // and a taller one below

const boxed = (s: Stroke, i: number): Boxed => {
  const [x, y] = [s.map(p => p[0]), s.map(p => p[1])]
  return { s, i, x1: Math.min(...x), x2: Math.max(...x), y1: Math.min(...y), y2: Math.max(...y) }
}
const tall = (b: Boxed) => b.y2 - b.y1
const mid = (b: { y1: number; y2: number }) => (b.y1 + b.y2) / 2
const median = (xs: number[]) => xs.sort((a, b) => a - b)[xs.length >> 1] ?? 0
// most strokes are letters; the dots, dashes and bars among them are the short quarter and more
const letterOf = (bs: Boxed[]) => bs.map(tall).sort((a, b) => a - b)[Math.floor(bs.length * 0.75)] || 1

function linesOf(bs: Boxed[], letter: number): Line[] {
  const whole = bs.filter(b => tall(b) > 0.4 * letter)
  const big = whole.length ? whole : bs
  const rows: { bs: Boxed[]; last: number }[] = []
  for (const b of [...big].sort((a, c) => mid(a) - mid(c))) {
    const row = rows.at(-1)
    if (row && mid(b) - row.last < 0.55 * letter) {
      row.bs.push(b)
      row.last = mid(b)
    } else rows.push({ bs: [b], last: mid(b) })
  }
  const lines = rows.map(r => ({ bs: r.bs, top: median(r.bs.map(b => b.y1)), bottom: median(r.bs.map(b => b.y2)) }))
  // a dot, a comma or a crossbar goes to the nearest line: rather the one below, as an i's dot does
  for (const b of bs.filter(b => !big.includes(b))) {
    const far = (l: { top: number; bottom: number }) =>
      mid(b) < l.top ? l.top - mid(b) : mid(b) > l.bottom ? (mid(b) - l.bottom) * 1.5 : 0
    lines.reduce((a, l) => (far(l) < far(a) ? l : a)).bs.push(b)
  }
  // the reader wants the strokes in the order they were made
  return lines.map(l => ({ strokes: l.bs.sort((a, b) => a.i - b.i).map(b => b.s), top: l.top, bottom: l.bottom }))
}

export function piecesOf(strokes: readonly Stroke[]): Piece[] {
  const all = strokes.map(boxed)
  const letter = letterOf(all)
  const near = (a: Boxed, b: Boxed) =>
    Math.max(a.x1, b.x1) - Math.min(a.x2, b.x2) < APART_X * letter &&
    Math.max(a.y1, b.y1) - Math.min(a.y2, b.y2) < APART_Y * letter
  const found: Boxed[][] = []
  for (const b of all) {
    const touching = found.filter(p => p.some(o => near(o, b)))
    for (const p of touching) found.splice(found.indexOf(p), 1)
    found.push([...touching.flat(), b])
  }
  for (const bs of found) bs.sort((a, b) => a.i - b.i)
  // in the order they were begun: a late dot does not put its word last
  found.sort((a, b) => (a[0]?.i ?? 0) - (b[0]?.i ?? 0))
  return found.map(bs => {
    const own = letterOf(bs)
    return {
      lines: linesOf(bs, own),
      letter: own,
      strokes: bs.map(b => b.i),
      x1: Math.min(...bs.map(b => b.x1)),
      x2: Math.max(...bs.map(b => b.x2)),
      y1: Math.min(...bs.map(b => b.y1)),
      y2: Math.max(...bs.map(b => b.y2)),
    }
  })
}

/** Only dots, dashes or an underline: no words in it, and the reader would make up a letter. px: one screen pixel. */
export const isMark = (piece: Piece, px: number): boolean =>
  piece.lines
    .flatMap(l => l.strokes)
    .map(boxed)
    .every(b => tall(b) < Math.max(6 * px, (b.x2 - b.x1) / 10))

const READ_AT = 100 // the height the reader does best at, whatever the zoom he wrote at
/** The line at one size and place, for the reader. */
export function forReader({ strokes }: Line): [number, number][][] {
  const all = strokes.flat()
  const [x, y] = [Math.min(...all.map(p => p[0])), Math.min(...all.map(p => p[1]))]
  const k = READ_AT / (Math.max(...all.map(p => p[1])) - y || READ_AT)
  const at = (n: number) => Math.round(n * k * 10) / 10
  return strokes.map(s => s.map(p => [at(p[0] - x), at(p[1] - y)]))
}
