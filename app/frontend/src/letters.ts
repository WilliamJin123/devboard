// The font and size of the words that are picked, or being typed. Excalidraw measures text only in its own panel, so
// here the text is measured again, a label is put back in its place and its shape grows when the words need it.
import { CaptureUpdateAction, FONT_FAMILY, restoreElements } from '@excalidraw/excalidraw'
import type { ExcalidrawElement, ExcalidrawTextElement } from '@excalidraw/excalidraw/element/types'
import type { AppState, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { lookOf, moved, plain, withLook } from '../../src/core/text-look'
import { edited } from './edits'
import { listed } from './lists'
import { fitted, follow } from './ShapeLabel'
import { SIZES, TEXT_MAX, TEXT_MIN } from './tune'
import { fontsFor } from './utils/fonts'

type El = ExcalidrawElement
export const FONTS = [
  [FONT_FAMILY.Excalifont, 'Handwritten'],
  [FONT_FAMILY.Nunito, 'Plain'],
  [FONT_FAMILY['Comic Shanns'], 'Code'],
] as const

export function wordsPicked(api: ExcalidrawImperativeAPI): ExcalidrawTextElement[] {
  const { selectedElementIds: ids, editingTextElement: typing } = api.getAppState()
  const all: readonly El[] = api.getSceneElements()
  const chosen = (e: ExcalidrawTextElement) =>
    typing ? e.id === typing.id : !!ids[e.id] || (!!e.containerId && !!ids[e.containerId])
  return all.filter((e): e is ExcalidrawTextElement => e.type === 'text' && chosen(e))
}

/** One up or down. */
export const nextSize = (now: number, by: 1 | -1): number =>
  Math.min(TEXT_MAX, Math.max(TEXT_MIN, Math.round(now) + by))

export const nearestSize = (size: number): number =>
  SIZES.reduce((a, b) => (Math.abs(b - size) < Math.abs(a - size) ? b : a), SIZES[0] as number)

const PAD = 5 // Excalidraw's own, between a label and the sides
// How much of a shape's width and height its label may use
const room = (box: El) => (box.type === 'ellipse' ? Math.SQRT1_2 : box.type === 'diamond' ? 0.5 : 1)
const along = (align: string, from: number, space: number, size: number) =>
  align === 'left' || align === 'top'
    ? from
    : align === 'right' || align === 'bottom'
      ? from + space - size
      : from + (space - size) / 2

export type Align = 'left' | 'center' | 'right'
type Change =
  | { fontFamily: number }
  | { fontSize: number }
  | { by: 1 | -1 }
  | { textAlign: Align }
  | { originalText: string; textAlign?: Align }
function lettered(text: ExcalidrawTextElement, change: Change, box: El | undefined): ExcalidrawTextElement {
  const next = 'by' in change ? { fontSize: nextSize(text.fontSize, change.by) } : change
  // no line height and no height: restore then takes the font's own
  const originalText = 'originalText' in change ? change.originalText : text.originalText
  const bare = { ...text, ...next, text: originalText, lineHeight: undefined, height: 0 } as unknown as El
  const made = restoreElements(box ? [box, bare] : [bare], null, { refreshDimensions: true, repairBindings: true })
  const now = made.find(e => e.id === text.id) as ExcalidrawTextElement | undefined
  if (!now) return text
  const { fontFamily, fontSize, lineHeight, textAlign, width, height } = now
  const x = along(textAlign, text.x, text.width, width)
  const look = lookOf(text)
  const data = plain(look)
    ? {}
    : { customData: withLook(text.customData, moved(look, text.originalText, originalText)) }
  return edited(text, {
    fontFamily,
    fontSize,
    lineHeight,
    textAlign,
    width,
    height,
    text: now.text,
    originalText,
    x,
    ...data,
  })
}

/** The label in its place again; its shape too, when it had to grow. */
function settled(all: readonly El[], label: ExcalidrawTextElement, box: El): El[] {
  const list = all.map(e => (e.id === label.id ? label : e))
  const drawn = fitted(list, box)
  if (drawn) return [label, ...drawn.values()]
  if (box.type === 'arrow') {
    const old = all.find(e => e.id === label.id) ?? label
    const y = old.y + (old.height - label.height) / 2
    return [{ ...label, x: old.x + (old.width - label.width) / 2, y }]
  }
  const k = room(box)
  const height = Math.max(box.height, Math.ceil((label.height + 2 * PAD) / k))
  const [w, h] = [box.width * k - 2 * PAD, height * k - 2 * PAD]
  const x = along(label.textAlign, box.x + (box.width - w) / 2, w, label.width)
  const y = along(label.verticalAlign, box.y + (height - h) / 2, h, label.height)
  const placed = { ...label, x, y }
  if (height === box.height) return [placed]
  const grown = edited(box, { height } as Partial<El>)
  return [placed, grown, ...(box.angle ? [] : follow(all, box, grown))]
}

/** The text with these words, and what had to move or grow with it. */
export function reworded(all: readonly El[], text: ExcalidrawTextElement, originalText: string): El[] {
  const box = all.find(e => e.id === text.containerId)
  // a list in the middle of a shape has a ragged left side: when it becomes one, its lines start at one edge
  const ragged = box && text.textAlign === 'center' && listed(originalText) && !listed(text.originalText)
  const now = lettered(text, { originalText, ...(ragged && { textAlign: 'left' }) }, box)
  return box ? settled(all, now, box) : [now]
}

/** The scene as it was when a slider began to move, and what the slider has changed since. */
export type Slide = { from: Map<string, El>; touched: Set<string> }
export const slideFrom = (api: ExcalidrawImperativeAPI): Slide => ({
  from: new Map(api.getSceneElements().map(e => [e.id, e])),
  touched: new Set(),
})

/** `slide`: every step counts from where the slider began, so a shape that grew for big words goes back with them.
    `live`: the slider still moves; nothing is an edit yet (edits.ts says why the version stays). */
export async function setLetters(
  api: ExcalidrawImperativeAPI,
  change: Change,
  { slide, live }: { slide?: Slide; live?: boolean } = {},
): Promise<void> {
  if ('fontFamily' in change) await fontsFor([{ type: 'text', ...change } as { type: string }])
  const back = (e: El) => (slide?.touched.has(e.id) && slide.from.get(e.id)) || e
  const texts = wordsPicked(api).map(t => back(t) as ExcalidrawTextElement)
  const [first] = texts
  // the text tool in hand: the next words get it
  if (!first) {
    if ('fontSize' in change) api.updateScene({ appState: { currentItemFontSize: change.fontSize } as AppState })
    return
  }
  const typing = !!api.getAppState().editingTextElement
  let all: readonly El[] = api.getSceneElements().map(back)
  const next = new Map<string, El>()
  for (const text of texts) {
    const box = all.find(e => e.id === text.containerId)
    const now = lettered(text, change, box)
    // while its words are typed, Excalidraw keeps the shape in step itself
    for (const e of box && !typing ? settled(all, now, box) : [now]) next.set(e.id, e)
    // an arrow between two shapes moves with both
    all = all.map(e => next.get(e.id) ?? e)
  }
  const to = next.get(first.id) as ExcalidrawTextElement
  const shown = (e: El): El => {
    const [was, now] = [back(e), next.get(e.id)]
    if (!now) return was
    slide?.touched.add(e.id)
    return live ? { ...now, version: was.version, versionNonce: was.versionNonce } : now
  }
  api.updateScene({
    elements: api.getSceneElementsIncludingDeleted().map(shown),
    // the next words start like these
    appState: { currentItemFontFamily: to.fontFamily, currentItemFontSize: to.fontSize } as AppState,
    captureUpdate: typing || live ? CaptureUpdateAction.EVENTUALLY : CaptureUpdateAction.IMMEDIATELY,
  })
}
