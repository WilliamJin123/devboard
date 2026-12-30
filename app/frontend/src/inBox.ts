// The Pencil in words that are open: it writes over them, and once it rests the writing is typed at the caret. A tap moves
// the caret. Words closed before their ink was read give it to the canvas (Write.tsx), which reads it into the same text.
import type { ExcalidrawElement, ExcalidrawTextElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { wordsOpen } from './hand'
import { inkState } from './ink'
import { isMark, type Piece, piecesOf, type Stroke } from './inkLines'
import { inkOver, type Over } from './inkOver'
import { tickIn } from './listing'
import { fromInk, listed } from './lists'
import { say } from './toast'
import { DRAG_PX, WRITE_REST_MS } from './tune'
import { type Point, scenePoint, toScreen } from './view'

type P = [number, number]
type Written = { points: P[]; draw: () => void; remove: () => void }
type Rect = { x1: number; y1: number; x2: number; y2: number }

const NEAR_PX = 60 // from ink not read yet: writing goes on, and a tap is the dot of an i
const RIGHT_PX = 160 // beside the words, where the next one goes

const within = (r: Rect, p: Point) => p.x > r.x1 && p.x < r.x2 && p.y > r.y1 && p.y < r.y2
/** Is this scene point next to one of these strokes? */
export function nearInk(strokes: readonly Stroke[], p: Point, zoom: number): boolean {
  const pad = NEAR_PX / zoom
  return strokes.some(s => {
    const [x, y] = [s.map(q => q[0]), s.map(q => q[1])]
    const r = { x1: Math.min(...x), y1: Math.min(...y), x2: Math.max(...x), y2: Math.max(...y) }
    return within({ x1: r.x1 - pad, y1: r.y1 - pad, x2: r.x2 + pad, y2: r.y2 + pad }, p)
  })
}

/** Which letter of the field is here. A field does not tell; the same words in a plain element do. */
function letterAt(field: HTMLTextAreaElement, p: Point): number {
  const twin = document.createElement('div')
  twin.className = field.className
  twin.style.cssText = `${field.style.cssText};z-index:9999;pointer-events:auto;user-select:text;-webkit-user-select:text`
  twin.textContent = `${field.value}\n`
  field.after(twin)
  const at = document.caretRangeFromPoint?.(p.x, p.y)
  const [node, offset] = [at?.startContainer, at?.startOffset ?? 0]
  const inside = node?.parentNode === twin
  twin.remove()
  return inside ? Math.min(offset, field.value.length) : field.value.length
}

/** Typed as by the keyboard, so Undo in the field takes it back. */
function type(field: HTMLTextAreaElement, words: string): void {
  field.focus({ preventScroll: true })
  if (document.execCommand('insertText', false, words)) return
  field.setRangeText(words, field.selectionStart, field.selectionEnd, 'end')
  field.dispatchEvent(new Event('input', { bubbles: true }))
}

export function inBox(
  api: ExcalidrawImperativeAPI,
  {
    reads,
    read,
    give,
  }: {
    reads: () => boolean
    read: (pieces: Piece[]) => Promise<string[] | null>
    /** The words are closed: this ink belongs to the text with this id. */
    give: (id: string, ink: Stroke[]) => void
  },
): { take: (e: PointerEvent) => boolean; stop: () => void } {
  let ink: Written[] = []
  let pen: { id: number; from: Point; far: boolean; stroke: Written } | null = null
  let over: Over | null = null
  let text = '' // the words the ink is for
  let timer = 0
  let round = 0 // new ink makes an answer under way too old

  const words = (id = api.getAppState().editingTextElement?.id) => {
    const all: readonly ExcalidrawElement[] = api.getSceneElements()
    return all.find((e): e is ExcalidrawTextElement => e.type === 'text' && e.id === id)
  }
  const later = () => {
    window.clearTimeout(timer)
    timer = window.setTimeout(() => void turn(), WRITE_REST_MS)
  }

  /** On the words, beside or just below them, in their shape, or next to ink that waits. */
  function here(field: HTMLTextAreaElement, at: Point): boolean {
    const now = words()
    if (!now) return false
    const zoom = api.getAppState().zoom.value
    if (
      nearInk(
        ink.map(s => s.points),
        pointAt(at),
        zoom,
      )
    )
      return true
    const box = api.getSceneElements().find(e => e.id === now.containerId)
    if (box && box.type !== 'arrow') {
      const b = toScreen(api, { x: box.x, y: box.y, w: box.width, h: box.height })
      if (within({ x1: b.x, y1: b.y, x2: b.x + b.w, y2: b.y + b.h }, at)) return true
    }
    const [r, em] = [field.getBoundingClientRect(), Math.max(24, now.fontSize * zoom)]
    const pad = box ? 0 : em
    return within(
      { x1: r.left - pad, y1: r.top - pad, x2: r.right + (box ? 0 : RIGHT_PX), y2: r.bottom + 1.5 * pad },
      at,
    )
  }
  const pointAt = (p: Point) => scenePoint(api, p)
  const point = (e: PointerEvent): P => {
    const p = pointAt({ x: e.clientX, y: e.clientY })
    return [p.x, p.y]
  }

  function wipe(gone: Written[]): void {
    ink = ink.filter(s => !gone.includes(s))
    if (ink.length || pen) for (const s of gone) s.remove()
    else {
      over?.fade()
      over = null
    }
  }

  async function turn(): Promise<void> {
    if (!ink.length || pen) return
    const [mine, batch] = [round, ink]
    const px = 1 / api.getAppState().zoom.value
    const pieces = piecesOf(batch.map(s => s.points)).filter(p => !isMark(p, px))
    const lines = pieces.length ? await read(pieces) : []
    const field = wordsOpen()
    if (mine !== round || !field) return
    if (!lines) return say('The Mac did not answer. Your ink stays.', { 'Try again': () => void turn() })
    const said = lines.map(l => l.trim()).filter(Boolean)
    wipe(batch)
    if (!said.length) return say('No words found in this ink')
    const now = words(text)
    const { value, selectionStart: start, selectionEnd: end } = field
    const [before, after] = [value.slice(0, start), value.slice(end)]
    const alone = !now?.containerId
    const first = pieces[0]?.lines[0]
    const below = !!now && !!first && (first.top + first.bottom) / 2 > now.y + now.height * 1.05
    // an item starts a line of its own; a dash after words on their line is a dash
    const items = said.map(fromInk)
    const top = !before || before.endsWith('\n')
    const item = listed(items[0] ?? '') && (top || (below && !after))
    if (!item) items[0] = said[0] ?? ''
    // the list has put the mark there already
    if (/(^|\n) *([•☐☑]|\d+[.)]) $/.test(before)) items[0] = fromInk(items[0] ?? '').replace(/^(•|\d+[.)]) /, '')
    const all = items.join(alone || listed(items.join('\n')) ? '\n' : ' ')
    const gap = item
      ? top
        ? ''
        : '\n'
      : !before || /\s$/.test(before) || /^[.,;:!?)]/.test(all)
        ? ''
        : alone && !after && below
          ? '\n'
          : ' '
    type(field, `${gap}${all}${after && !/^[\s.,;:!?)]/.test(after) ? ' ' : ''}`)
  }

  const off = api.onChange(() => {
    over?.place()
    if (!over || api.getAppState().editingTextElement?.id === text) return
    window.clearTimeout(timer)
    round++
    const left = ink.map(s => s.points)
    for (const s of ink) s.remove()
    pen?.stroke.remove()
    over.fade()
    ink = []
    pen = over = null
    if (left.length) give(text, left)
  })

  const down = (e: PointerEvent): boolean => {
    const field = wordsOpen()
    const now = words()
    if (!field || !now || e.button || !reads()) return false
    if (e.target !== field && !(e.target instanceof HTMLCanvasElement)) return false
    const from = { x: e.clientX, y: e.clientY }
    if (!here(field, from)) return false
    over ??= inkOver(api)
    if (!over) return false
    window.clearTimeout(timer)
    round++
    text = now.id
    const points = [point(e)]
    pen = {
      id: e.pointerId,
      from,
      far: false,
      stroke: { points, ...over.add(points, now.strokeColor, inkState('write').currentItemStrokeWidth) },
    }
    return true
  }
  const move = (e: PointerEvent): boolean => {
    if (pen?.id !== e.pointerId) return false
    const steps = e.getCoalescedEvents?.() ?? []
    for (const step of steps.length ? steps : [e]) pen.stroke.points.push(point(step))
    if (Math.hypot(e.clientX - pen.from.x, e.clientY - pen.from.y) >= DRAG_PX) pen.far = true
    pen.stroke.draw()
    return true
  }
  const lift = (e: PointerEvent): boolean => {
    if (pen?.id !== e.pointerId) return false
    const { stroke, from, far } = pen
    pen = null
    const dot = nearInk(
      ink.map(s => s.points),
      pointAt(from),
      api.getAppState().zoom.value,
    )
    if (e.type === 'pointerup' && (far || dot)) {
      const [x, y] = point(e)
      stroke.points.push([x, y + (far ? 0 : 0.01)]) // a dot is a line too short to see, with a round end
      stroke.draw()
      ink = [...ink, stroke]
    } else {
      wipe([stroke])
      const field = wordsOpen()
      if (e.type === 'pointerup' && field) {
        field.focus({ preventScroll: true })
        const at = letterAt(field, from)
        if (!tickIn(field, at)) field.setSelectionRange(at, at)
      }
    }
    if (ink.length) later()
    return true
  }
  return {
    take: e => (e.type === 'pointerdown' ? down(e) : e.type === 'pointermove' ? move(e) : lift(e)),
    stop: () => {
      off()
      window.clearTimeout(timer)
      over?.fade()
    },
  }
}
