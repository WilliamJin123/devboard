// Lists in a text: a line that starts with "• ", "1. " or a checkbox, four spaces in for each level. They are plain
// letters, so sync, history, search, agents and the pictures need nothing for them. Everything here takes a text and
// what is marked in it, and gives them back changed.
export type Kind = 'bullet' | 'number' | 'check'
export type Marked = { value: string; start: number; end: number }

const TAB = '    '
const [OPEN, TICKED] = ['☐', '☑']
// "-" and "*" are bullets he typed before there were any
const ITEM = /^( *)(?:([•*-])|(\d{1,4})([.)])|([☐☑])) /
type Item = { indent: string; kind: Kind; mark: string; number: number; dot: string; length: number }

function itemOf(line: string): Item | null {
  const m = ITEM.exec(line)
  if (!m) return null
  const [all, indent = '', bullet, number, dot = '', box] = m
  const kind = bullet ? 'bullet' : box ? 'check' : 'number'
  return { indent, kind, mark: bullet ?? box ?? '', number: Number(number ?? 0), dot, length: all.length }
}
const indentOf = (line: string) => /^ */.exec(line)?.[0].length ?? 0
const markOf = (kind: Kind, number: number, dot = '.') =>
  kind === 'bullet' ? '• ' : kind === 'check' ? `${OPEN} ` : `${number}${dot} `

export const listed = (text: string): boolean => /^ *(?:[•☐☑]|\d{1,4}[.)]) /m.test(text)

/** The first and last line that are marked. */
function linesAt({ value, start, end }: Marked): [number, number] {
  const row = (at: number) => value.slice(0, at).split('\n').length - 1
  const [a, b] = [row(start), row(end)]
  // marked up to the start of a line: that line is not in it
  return [a, b > a && value[end - 1] === '\n' ? b - 1 : b]
}
const startOf = (lines: string[], row: number) => lines.slice(0, row).reduce((n, l) => n + l.length + 1, 0)

/** The numbers of the list around these lines, one after another at each level. The first keeps its own number, unless it
 *  is one of `moved`: an item that came to a new place starts at 1. */
function renumbered(lines: string[], [from, to]: [number, number], moved: ReadonlySet<number> = new Set()): string[] {
  const inList = (i: number) => !!lines[i]?.trim() && (!!itemOf(lines[i] as string) || indentOf(lines[i] as string) > 0)
  let [a, b] = [from, to]
  while (inList(a - 1)) a--
  while (inList(b + 1)) b++
  const last = new Map<number, number>() // by indent, the number before this one
  return lines.map((line, i) => {
    if (i < a || i > b || !line.trim()) return line
    const item = itemOf(line)
    const depth = indentOf(line)
    for (const d of last.keys()) if (d > depth || (d === depth && item?.kind !== 'number')) last.delete(d)
    if (item?.kind !== 'number') return line
    const was = last.get(depth)
    const number = was !== undefined ? was + 1 : moved.has(i) ? 1 : item.number
    last.set(depth, number)
    return `${item.indent}${markOf('number', number, item.dot)}${line.slice(item.length)}`
  })
}

/** These lines instead of the old ones, one for one; what was marked stays marked. */
function swapped(was: Marked, next: string[]): Marked {
  const old = was.value.split('\n')
  const at = (offset: number) => {
    const row = was.value.slice(0, offset).split('\n').length - 1
    const [a, b] = [old[row] ?? '', next[row] ?? '']
    // counted from the end of the line: the start is what changes
    const back = a.length - (offset - startOf(old, row))
    return startOf(next, row) + Math.max(0, b.length - back)
  }
  return { value: next.join('\n'), start: at(was.start), end: at(was.end) }
}

/** The kind all these lines have; null when they differ or are no list. */
export function kindOf(it: Marked): Kind | null {
  const [a, b] = linesAt(it)
  const kinds = it.value
    .split('\n')
    .slice(a, b + 1)
    .filter((l, _, all) => l.trim() || all.length === 1)
    .map(l => itemOf(l)?.kind ?? null)
  return kinds.length && kinds.every(k => k === kinds[0]) ? (kinds[0] ?? null) : null
}

/** These lines as a list of this kind; plain again when they are one. */
export function toggled(it: Marked, kind: Kind): Marked {
  const lines = it.value.split('\n')
  const [a, b] = linesAt(it)
  const off = kindOf(it) === kind
  const moved = new Set<number>()
  const next = lines.map((line, i) => {
    if (i < a || i > b || (a !== b && !line.trim())) return line
    const item = itemOf(line)
    const indent = item?.indent ?? line.slice(0, indentOf(line))
    const said = line.slice(item?.length ?? indent.length)
    if (off) return indent + said
    if (item?.kind === kind) return line
    moved.add(i)
    return indent + markOf(kind, 1) + said
  })
  return swapped(it, renumbered(next, [a, b], moved))
}

/** One level in or out. */
export function shifted(it: Marked, by: 1 | -1): Marked {
  const lines = it.value.split('\n')
  const [a, b] = linesAt(it)
  const moved = new Set<number>()
  const next = lines.map((line, i) => {
    if (i < a || i > b || (a !== b && !line.trim())) return line
    const to = by > 0 ? TAB + line : line.replace(/^ {1,4}/, '')
    if (to !== line) moved.add(i)
    return to
  })
  return swapped(it, renumbered(next, [a, b], moved))
}

/** Enter in a list: the next item; in an empty one, one level out, and then out of the list. */
export function entered({ value, start, end }: Marked): Marked | null {
  const lines = value.split('\n')
  const [row] = linesAt({ value, start, end: start })
  const line = lines[row] ?? ''
  const item = itemOf(line)
  const col = start - startOf(lines, row)
  if (!item || col < item.length) return null
  if (start === end && line.length === item.length) {
    if (item.indent) return shifted({ value, start, end }, -1)
    const next = lines.map((l, i) => (i === row ? '' : l))
    return swapped({ value, start, end }, next)
  }
  const mark = item.kind === 'bullet' ? `${item.mark} ` : markOf(item.kind, item.number + 1, item.dot)
  const put = `\n${item.indent}${mark}`
  const at = start + put.length
  const next = (value.slice(0, start) + put + value.slice(end).replace(/^ +/, '')).split('\n')
  return swapped({ value: next.join('\n'), start: at, end: at }, renumbered(next, [row, row + 1]))
}

/** Backspace right after the mark takes the mark, not a letter of it. */
export function erased({ value, start, end }: Marked): Marked | null {
  if (start !== end) return null
  const lines = value.split('\n')
  const [row] = linesAt({ value, start, end })
  const item = itemOf(lines[row] ?? '')
  if (!item || start - startOf(lines, row) !== item.length) return null
  const next = lines.map((l, i) => (i === row ? item.indent + l.slice(item.length) : l))
  return swapped({ value, start, end }, next)
}

/** A space just typed after "-", "*" or "[]" at the start of a line: it is a list now. */
export function begun({ value, start, end }: Marked): Marked | null {
  if (start !== end) return null
  const from = value.lastIndexOf('\n', start - 1) + 1
  const m = /^( *)(?:([-*])|(?:[•*-] )?\[([ xX]?)\]) $/.exec(value.slice(from, start))
  if (!m) return null
  const mark = m[2] ? '•' : m[3]?.trim() ? TICKED : OPEN
  const line = `${m[1]}${mark} `
  return { value: value.slice(0, from) + line + value.slice(start), start: from + line.length, end: from + line.length }
}

/** Lines are gone since `was`: the numbers close up. The first number of the list stays what it was. */
export function closedUp(it: Marked, was: string): Marked | null {
  const [now, old] = [it.value.split('\n'), was.split('\n')]
  if (now.length >= old.length) return null
  const [row] = linesAt({ ...it, end: it.start })
  let first = row
  while (first > 0 && itemOf(now[first - 1] ?? '')) first--
  const [a, b] = [itemOf(now[first] ?? ''), itemOf(old[first] ?? '')]
  const next = now.map((l, i) =>
    i === first && a?.kind === 'number' && b?.kind === 'number' && a.indent === b.indent
      ? `${a.indent}${markOf('number', b.number, a.dot)}${l.slice(a.length)}`
      : l,
  )
  const to = swapped(it, renumbered(next, [row, row]))
  return to.value === it.value ? null : to
}

/** The checkbox at this letter ticked, or clear again. */
export function ticked(value: string, row: number): string | null {
  const lines = value.split('\n')
  const line = lines[row] ?? ''
  if (itemOf(line)?.kind !== 'check') return null
  return lines.map((l, i) => (i === row ? l.replace(/[☐☑]/, c => (c === OPEN ? TICKED : OPEN)) : l)).join('\n')
}
/** The line of the text this place in it is on, when the place is the line's checkbox. */
export function boxAt(value: string, at: number): number | null {
  const lines = value.split('\n')
  const [row] = linesAt({ value, start: at, end: at })
  const item = itemOf(lines[row] ?? '')
  const col = at - startOf(lines, row)
  return item?.kind === 'check' && col >= item.indent.length && col <= item.indent.length + 1 ? row : null
}

/** A line as the Pencil wrote it: a dash before the words is a bullet, and a bare stroke with a dot is a 1. */
export const fromInk = (line: string): string =>
  line
    .replace(/^[-–—•·*](?:\s+|(?=\p{L}))(?=\S)/u, '• ')
    .replace(/^[Il|]\. ?(?=\p{L}{2})/u, '1. ')
    .replace(/^(\d{1,3}[.)])(?=\p{L}{2})/u, '$1 ')
