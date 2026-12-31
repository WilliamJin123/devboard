// Bold words and links in a text, and long list items whose lines start under their words. The words stay plain; which of
// them are bold or a link is beside them, in customData.look, as places in originalText. Bold is the same letters with a
// thicker line, so it is as wide as before: no line breaks elsewhere, and a text without any of this costs nothing.
// Excalidraw calls `textLook` where it breaks, measures and draws lines (scripts/text-look.mjs puts the calls in), in the
// page and in the Mac's pictures.

/** [from, to) in the text */
export type Span = [number, number]
export type LinkSpan = [number, number, string]
export type Look = { bold?: Span[]; links?: LinkSpan[] }
type Lettered = {
  text: string
  originalText?: string | undefined
  fontSize: number
  textAlign?: string | undefined
  width: number
  strokeColor: string
  customData?: Record<string, unknown> | null | undefined
}
export type Run = { text: string; x: number; width: number; bold: boolean; href: string | null }
type Measure = (text: string) => number

export const LINK_COLOR = '#1971c2' // the blue of the palette
export const BOLD = 0.045 // of the size: how much line a bold letter gets
const MARK = /^ *(?:[•*☐☑-]|\d{1,4}[.)]) /
/** In front of a line that goes on with a list item: it starts under the words. It has no width of its own. */
export const HUNG = '\u2060'
const LEAST = 0.4 // of the width must be left for the words
const URL = /https?:\/\/[^\s<>"]+/g

const isSpan = (s: unknown): s is Span =>
  Array.isArray(s) && Number.isInteger(s[0]) && Number.isInteger(s[1]) && s[0] >= 0 && s[0] < s[1]
/** What is on this element; whoever wrote it, only what makes sense. */
export function lookOf(el: { customData?: Record<string, unknown> | null | undefined }): Look {
  const look = el.customData?.look as Look | undefined
  if (!look || typeof look !== 'object') return {}
  const [bold, links] = [look.bold, look.links]
  return {
    ...(Array.isArray(bold) && { bold: bold.filter(isSpan) }),
    ...(Array.isArray(links) && { links: links.filter(l => isSpan(l) && typeof (l as LinkSpan)[2] === 'string') }),
  }
}
export const plain = (look: Look): boolean => !look.bold?.length && !look.links?.length
/** customData with this look in it, or without one. */
export function withLook(data: Record<string, unknown> | null | undefined, look: Look): Record<string, unknown> {
  const { look: _, ...rest } = data ?? {}
  if (plain(look)) return rest
  return {
    ...rest,
    look: { ...(look.bold?.length && { bold: look.bold }), ...(look.links?.length && { links: look.links }) },
  }
}

const tidy = (spans: Span[]): Span[] => {
  const out: Span[] = []
  for (const [a, b] of spans.filter(s => s[0] < s[1]).sort((x, y) => x[0] - y[0])) {
    const last = out.at(-1)
    if (last && a <= last[1]) last[1] = Math.max(last[1], b)
    else out.push([a, b])
  }
  return out
}
const without = <T extends Span | LinkSpan>(spans: T[], from: number, to: number): T[] =>
  spans.flatMap(s => {
    const [a, b, ...rest] = s
    return (
      [
        [a, Math.min(b, from)],
        [Math.max(a, to), b],
      ] as Span[]
    )
      .filter(([x, y]) => x < y)
      .map(([x, y]) => [x, y, ...rest] as unknown as T)
  })
export const setBold = (look: Look, [from, to]: Span, on: boolean): Look => ({
  ...look,
  bold: on ? tidy([...(look.bold ?? []), [from, to]]) : without(look.bold ?? [], from, to),
})
export const isBold = (look: Look, text: string, [from, to]: Span): boolean => {
  let any = false
  for (let i = from; i < to; i++) {
    if (/\s/.test(text[i] ?? ' ')) continue
    any = true
    if (!look.bold?.some(([a, b]) => i >= a && i < b)) return false
  }
  return any
}
/** href null: no link there any more. */
export const setLink = (look: Look, [from, to]: Span, href: string | null): Look => ({
  ...look,
  links: [...without(look.links ?? [], from, to), ...(href && from < to ? [[from, to, href] as LinkSpan] : [])].sort(
    (a, b) => a[0] - b[0],
  ),
})
/** The links of a text: his own, and each address written out in it. */
export function linksIn(text: string, look: Look): LinkSpan[] {
  const own = (look.links ?? []).filter(l => l[0] < text.length)
  if (!text.includes('://')) return own
  const found = [...text.matchAll(URL)].flatMap(m => {
    // the full stop of the sentence is not in the address, nor is a bracket around it
    let href = m[0].replace(/[.,;:!?'"]+$/, '')
    if (href.endsWith(')') && !href.includes('(')) href = href.slice(0, -1)
    const span: LinkSpan = [m.index, m.index + href.length, href]
    return own.some(l => l[0] < span[1] && l[1] > span[0]) ? [] : [span]
  })
  return [...own, ...found].sort((a, b) => a[0] - b[0])
}

type Change = { at: number; gone: number; put: string }
function changeOf(was: string, now: string): Change {
  let [a, z] = [0, 0]
  const short = Math.min(was.length, now.length)
  while (a < short && was[a] === now[a]) a++
  while (z < short - a && was[was.length - 1 - z] === now[now.length - 1 - z]) z++
  return { at: a, gone: was.length - a - z, put: now.slice(a, now.length - z) }
}
function shifted<T extends Span | LinkSpan>(spans: T[], { at, gone, put }: Change, grows: boolean): T[] {
  const [end, by] = [at + gone, put.length - gone]
  return spans.flatMap(s => {
    const [a, b, ...rest] = s
    let from = a
    let to = b
    // words over all of it, or in it, are like it; words before or after it are not, but bold goes on as he types
    if (gone ? a > at && a < end : a === at) from = at + put.length
    else if (a >= end && !(a === at && gone)) from = a + by
    if (b >= end && b > at) to = b + by
    else if (b > at) to = at
    else if (b === at && !gone && grows && !put.includes('\n')) to = b + put.length
    return from < to ? [[from, to, ...rest] as unknown as T] : []
  })
}
/** The look after its words changed: it stays on the same words. */
export function moved(look: Look, was: string, now: string): Look {
  if (plain(look) || was === now) return look
  const change = (l: Look, c: Change): Look => ({
    bold: tidy(shifted(l.bold ?? [], c, true)),
    links: shifted(l.links ?? [], c, false),
  })
  const [old, next] = [was.split('\n'), now.split('\n')]
  if (old.length !== next.length) return change(look, changeOf(was, now))
  // a list made of many lines changes each a little, at its start
  let out = look
  let start = 0
  next.forEach((line, i) => {
    const before = old[i] ?? ''
    if (line !== before) {
      const c = changeOf(before, line)
      out = change(out, { ...c, at: start + c.at })
    }
    start += line.length + 1
  })
  return out
}

/** Each letter of these lines as its place in the original: a line that was broken lost the space it broke at. */
function places(lines: string[], original: string): number[][] {
  let o = 0
  return lines.map(line => {
    const at: number[] = []
    for (let i = line.startsWith(HUNG) ? 1 : 0; i < line.length; i++) {
      // é may be two letters there and one here
      while (o < original.length && original[o] !== line[i] && /[\p{M}\s]/u.test(original[o] as string)) o++
      at.push(o++)
    }
    while (/[\p{M} \t]/u.test(original[o] ?? '')) o++
    if (original[o] === '\n') o++
    return at
  })
}
const markOver = (lines: string[], i: number): string => {
  let top = i
  while (top > 0 && lines[top]?.startsWith(HUNG)) top--
  return MARK.exec(lines[top] ?? '')?.[0] ?? ''
}
const RTL = /[\u0591-\u07ff\ufb1d-\ufdfd\ufe70-\ufefc]/

/** What to draw on each line, from the left edge of the text; null when Excalidraw draws it as well itself. */
export function runsOf(el: Lettered, lines: string[], measure: Measure): Run[][] | null {
  const look = lookOf(el)
  const hung = el.text.includes(HUNG)
  if ((plain(look) && !hung && !el.text.includes('://')) || RTL.test(el.text)) return null
  const original = el.originalText || lines.join('\n')
  const links = linksIn(original, look)
  if (plain(look) && !hung && !links.length) return null
  const at = places(lines, original)
  return lines.map((line, i) => {
    const words = line.startsWith(HUNG) ? line.slice(1) : line
    const left = el.textAlign !== 'center' && el.textAlign !== 'right'
    const start = left
      ? words === line
        ? 0
        : measure(markOver(lines, i))
      : (el.width - measure(words)) / (el.textAlign === 'center' ? 2 : 1)
    const runs: Run[] = []
    let from = 0
    const like = (k: number) => {
      const o = at[i]?.[k] ?? -1
      return {
        bold: !!look.bold?.some(([a, b]) => o >= a && o < b),
        href: links.find(([a, b]) => o >= a && o < b)?.[2] ?? null,
      }
    }
    for (let k = 1; k <= words.length; k++) {
      const [now, next] = [like(from), k < words.length ? like(k) : null]
      if (next && next.bold === now.bold && next.href === now.href) continue
      const x = measure(words.slice(0, from))
      runs.push({ text: words.slice(from, k), x: start + x, width: measure(words.slice(0, k)) - x, ...now })
      from = k
    }
    return runs
  })
}

export const textLook = {
  /** The lines of a list item too long for one; null when Excalidraw breaks it as it is. */
  hang(
    line: string,
    font: string,
    room: number,
    wide: (t: string, font: string) => number,
    wrap: Wrap,
  ): string[] | null {
    const mark = MARK.exec(line)?.[0]
    if (!mark || RTL.test(line) || wide(line, font) <= room) return null
    const left = room - wide(mark, font)
    if (left < room * LEAST) return null
    const [first = '', ...rest] = wrap(line.slice(mark.length), font, left)
    return [mark + first, ...rest.map(l => HUNG + l)]
  },
  wide(lines: string[], i: number, font: string, wide: (t: string, font: string) => number): number {
    const line = lines[i] ?? ''
    if (!line.startsWith(HUNG)) return wide(line, font)
    return wide(markOver(lines, i), font) + wide(line.slice(1), font)
  },
  /** On the canvas. False: nothing here is ours. */
  draw(pen: CanvasRenderingContext2D, el: Lettered, lines: string[], tall: number, base: number): boolean {
    const all = runsOf(el, lines, t => pen.measureText(t).width)
    if (!all) return false
    pen.textAlign = 'left'
    pen.lineJoin = 'round'
    all.forEach((runs, i) => {
      const y = i * tall + base
      for (const { text, x, width, bold, href } of runs) {
        pen.fillStyle = pen.strokeStyle = href ? LINK_COLOR : el.strokeColor
        pen.fillText(text, x, y)
        if (bold) {
          pen.lineWidth = el.fontSize * BOLD
          pen.strokeText(text, x, y)
        }
        if (href) pen.fillRect(x, y + el.fontSize * 0.1, width, Math.max(0.5, el.fontSize * 0.05))
      }
    })
    return true
  },
  /** The same in a picture made of shapes. */
  svg(
    into: Element,
    el: Lettered,
    lines: string[],
    tall: number,
    base: number,
    family: string,
    wide: (t: string, font: string) => number,
  ): boolean {
    const all = runsOf(el, lines, t => wide(t, `${el.fontSize}px ${family}`))
    if (!all) return false
    const add = (name: string, attributes: Record<string, string | number>, words = '') => {
      const node = into.ownerDocument.createElementNS('http://www.w3.org/2000/svg', name)
      for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, `${value}`)
      node.textContent = words
      into.appendChild(node)
    }
    all.forEach((runs, i) => {
      const y = i * tall + base
      for (const { text, x, width, bold, href } of runs) {
        const fill = href ? LINK_COLOR : el.strokeColor
        const thick = { stroke: fill, 'stroke-width': el.fontSize * BOLD, 'stroke-linejoin': 'round' }
        const face = { 'font-family': family, 'font-size': `${el.fontSize}px`, style: 'white-space: pre;' }
        add('text', { x, y, fill, ...face, 'dominant-baseline': 'alphabetic', ...(bold && thick) }, text)
        if (href) add('rect', { x, y: y + el.fontSize * 0.1, width, height: Math.max(0.5, el.fontSize * 0.05), fill })
      }
    })
    return true
  },
}
type Wrap = (line: string, font: string, room: number) => string[]
Object.assign(globalThis, { textLook })

/** Words that came back from an agent, as he wrote them: no breaks and marks of ours. */
export const unhung = (text: string): string => text.replaceAll(`\n${HUNG}`, ' ').replaceAll(HUNG, '')
