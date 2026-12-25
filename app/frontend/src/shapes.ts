// The drawn shapes in the browser: made from the same table the agents use (app/src/core/shape-drawings.ts), so
// a shape a person taps and one Claude draws are the same thing.
import type { ExcalidrawElement, ExcalidrawTextElement } from '@excalidraw/excalidraw/element/types'
import {
  GROUPS,
  type Group,
  SHAPE_NAMES,
  SHAPES,
  type ShapeName,
  titleOf,
  wordsOf,
} from '../../src/core/shape-drawings'
import { drawShapeAt, FONT_SIZE, sizeFor } from '../../src/core/shape-elements'
import type { ServerElement } from '../../src/types'
import { fontName } from './utils/fonts'
import { prepareServerScene } from './utils/scene'

export { GROUPS, type Group, SHAPE_NAMES, SHAPES, type ShapeName, titleOf }

const FAMILY = '"Comic Shanns"'
const LINE = 1.25
export type Letters = Partial<Pick<ExcalidrawTextElement, 'fontSize' | 'fontFamily' | 'lineHeight'>>
let pencil: CanvasRenderingContext2D | null = null
/** How wide and tall these words are on one line each. The font must be in. */
export function measure(text: string, letters: Letters = {}): [number, number] {
  const { fontSize = FONT_SIZE, fontFamily, lineHeight = LINE } = letters
  pencil ??= document.createElement('canvas').getContext('2d')
  const lines = text.split('\n')
  const name = fontFamily && fontName(fontFamily)
  if (pencil) pencil.font = `${fontSize}px ${name ? `"${name}"` : FAMILY}`
  const width = Math.max(...lines.map(l => pencil?.measureText(l).width ?? 0))
  return [Math.ceil(width), Math.ceil(lines.length * fontSize * lineHeight)]
}
export const fontIn = (text: string): Promise<unknown> =>
  document.fonts.load(`${FONT_SIZE}px ${FAMILY}`, text).catch(() => [])

const newId = () => Math.random().toString(36).slice(2, 12) + Date.now().toString(36).slice(-4)

/** A new shape with its own name as the label, its body first, at 0,0. */
export async function newShape(name: ShapeName, strokeColor: string): Promise<ExcalidrawElement[]> {
  const text = wordsOf(name)
  await fontIn(text)
  const el: ServerElement = { id: newId(), type: 'rectangle', x: 0, y: 0, text, strokeColor }
  return prepareServerScene(drawShapeAt(name, el, sizeFor(name, measure(text))) as never)
}

// The twelve under the Shapes button. Each keeps its place; one used from the full list takes the place of the
// one left alone the longest.
const COMMON: ShapeName[] = [
  'service',
  'database',
  'bucket',
  'queue',
  'user',
  'browser',
  'laptop',
  'phone',
  'cloud',
  'file',
  'sticky',
  'zone',
]
const KEY = 'canvas-shapes'
type Kept = { name: ShapeName; at: number }
const isKept = (k: Kept) => Object.hasOwn(SHAPES, k?.name)
function kept(): Kept[] {
  try {
    const list = (JSON.parse(localStorage.getItem(KEY) ?? '[]') as Kept[]).filter(isKept)
    if (list.length === COMMON.length) return list
  } catch {
    /* private mode, or an old list */
  }
  return COMMON.map(name => ({ name, at: 0 }))
}
export const atHand = (): ShapeName[] => kept().map(k => k.name)
export function used(name: ShapeName): void {
  const list = kept()
  // among those never used, the last goes first: the front of the list is the most common
  const oldest = list.reduce((a, b) => (b.at <= a.at ? b : a))
  const next = list.find(k => k.name === name) ?? oldest
  next.name = name
  next.at = Date.now()
  try {
    localStorage.setItem(KEY, JSON.stringify(list))
  } catch {
    /* private mode */
  }
}
