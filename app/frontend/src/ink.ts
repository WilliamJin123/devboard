// The pen, the highlighter and what the Pencil writes with while Text is in hand (its ink turns into text: Write.tsx).
// Excalidraw draws all with its one pen tool; each keeps its own color and width on this device. While one is in hand
// Excalidraw's state is the truth and this follows it, so a change made in the style panel counts too.
import { CaptureUpdateAction } from '@excalidraw/excalidraw'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { AppState, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { flushSync } from 'react-dom'
import { hand, inHand } from './hand'
import { DRAG_PX, MARKER_COLORS, MARKER_OPACITY, MARKER_WIDTH, PEN_COLORS, PEN_WIDTH } from './tune'

export type Pen = 'pen' | 'marker' | 'write'
type Ink = { color: string; width: number }
type Inks = { now: Pen } & Record<Pen, Ink>
const KEY = 'canvas-ink'

const kept = (): Inks => {
  const start: Inks = {
    now: 'pen',
    pen: { color: PEN_COLORS[0], width: PEN_WIDTH },
    marker: { color: MARKER_COLORS[0], width: MARKER_WIDTH },
    write: { color: PEN_COLORS[0], width: PEN_WIDTH },
  }
  try {
    return { ...start, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Inks>), now: 'pen' }
  } catch {
    return start
  }
}
let inks = kept()
const keep = (next: Inks) => {
  inks = next
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    /* private mode */
  }
}

export const penNow = (): Pen => inks.now
/** What Excalidraw draws with. */
export const inkState = (pen: Pen = inks.now) => ({
  currentItemStrokeColor: inks[pen].color,
  currentItemStrokeWidth: inks[pen].width,
  currentItemOpacity: pen === 'marker' ? MARKER_OPACITY : 100,
})
export const isMarker = (e: { type: string; opacity: number }) => e.type === 'freedraw' && e.opacity < 70

/** Pick up a pen, and maybe dip it in another color. */
export function takeUp(api: ExcalidrawImperativeAPI, pen: Pen, color?: string): void {
  keep({ ...inks, now: pen, ...(color && { [pen]: { ...inks[pen], color } }) })
  api.updateScene({ appState: inkState() as AppState })
  hand.held = null
  api.setActiveTool({ type: 'freedraw' })
}

/** Text in hand draws ink only while the Pencil writes: then it is the text tool again, and the next pen is the pen. */
export function endWriting(api: ExcalidrawImperativeAPI): void {
  if (inks.now !== 'write') return
  if (api.getAppState().activeTool.type === 'freedraw') flushSync(() => api.setActiveTool({ type: 'text' }))
  keep({ ...inks, now: 'pen' }) // after the tool: followInk would give the pen this ink's color
}

/** The stroke under way is only a dot so far. Not from where the pen is: an o ends where it began. */
export function dabbed(api: ExcalidrawImperativeAPI): boolean {
  const { newElement: e, zoom } = api.getAppState()
  return e?.type === 'freedraw' && Math.max(e.width, e.height) * zoom.value < DRAG_PX
}

/** The stroke under way goes, as if the pen had never landed. */
export function undraw(api: ExcalidrawImperativeAPI): void {
  const drawn = api.getAppState().newElement
  if (!drawn) return
  api.updateScene({
    elements: api.getSceneElementsIncludingDeleted().filter(e => e.id !== drawn.id),
    appState: { newElement: null } as never,
    captureUpdate: CaptureUpdateAction.NEVER,
  })
}

const SHAPES = new Set(['rectangle', 'diamond', 'ellipse', 'arrow', 'line', 'text', 'frame'])
let marked: string | null = null // the highlighter stroke being drawn

/** Each change on the canvas passes here. */
export function followInk(api: ExcalidrawImperativeAPI): void {
  const s = api.getAppState()
  const tool = inHand(s.activeTool.type)
  if (tool === 'freedraw' && !Object.keys(s.selectedElementIds).length) {
    const { color, width } = inks[inks.now]
    if (s.currentItemStrokeColor !== color || s.currentItemStrokeWidth !== width)
      keep({ ...inks, [inks.now]: { color: s.currentItemStrokeColor, width: s.currentItemStrokeWidth } })
  }
  // a shape or a text is drawn with the pen's ink, never the highlighter's
  if (inks.now === 'marker' && SHAPES.has(tool)) {
    keep({ ...inks, now: 'pen' })
    api.updateScene({ appState: inkState() as AppState })
  }
  if (s.newElement && isMarker(s.newElement)) marked = s.newElement.id
  else if (marked) {
    const id = marked
    marked = null
    queueMicrotask(() => tuckUnder(api, id))
  }
}

// A highlight goes under the words it marks, so they stay black; over a filled box, so it still shows.
function tuckUnder(api: ExcalidrawImperativeAPI, id: string): void {
  const all = api.getSceneElementsIncludingDeleted()
  const mark = all.find(e => e.id === id)
  if (!mark || mark.isDeleted) return
  const over = (e: ExcalidrawElement) =>
    e.x < mark.x + mark.width && e.x + e.width > mark.x && e.y < mark.y + mark.height && e.y + e.height > mark.y
  const words = all.findIndex(
    e => !e.isDeleted && (e.type === 'text' || (e.type === 'freedraw' && !isMarker(e))) && over(e),
  )
  if (words < 0 || words > all.indexOf(mark)) return
  // Excalidraw renumbers what the mark goes under. On copies: renumbered in place, that ink reads as newer than the last
  // undo step, and an undo step that bins it would leave it out.
  const at = all.indexOf(mark)
  api.updateScene({
    elements: [...all.slice(0, words), mark, ...all.slice(words, at).map(e => ({ ...e })), ...all.slice(at + 1)],
    captureUpdate: CaptureUpdateAction.NEVER,
  })
}
