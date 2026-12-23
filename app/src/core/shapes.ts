import { normalizeFontFamily, type ServerElement } from '../types.js'
import { getFontEntry } from './render/fonts.js'
import { measureTextWidth } from './render/text-metrics.js'
import { GROUPS, type Pt, SHAPE_NAMES, SHAPES, type ShapeName } from './shape-drawings.js'
import { drawShapeAt, FONT, FONT_SIZE, INK, sizeFor } from './shape-elements.js'

// The look of a new diagram, on the server: the shapes (shape-drawings.ts, shape-elements.ts) sized to their
// words, and the house style for the rest. The shapes say what a part is: a bucket looks like a bucket.
// Style after Hello Interview's diagrams, measured from their SVGs: one ink, thin lines, no fills, wide gaps.

export { SHAPE_NAMES, SHAPES, type ShapeName } from './shape-drawings.js'
export {
  bodyOf,
  drawParts,
  FONT,
  FONT_SIZE,
  groupsOf,
  INK,
  isPart,
  isSolid,
  partsOf,
  shapeOf,
} from './shape-elements.js'

const ARROW_FONT_SIZE = 16

export function textSize(text: string, fontSize = FONT_SIZE, fontFamily: string | number = FONT): Pt {
  const font = getFontEntry(normalizeFontFamily(fontFamily))
  const lines = text.split('\n')
  const width = Math.max(...lines.map(l => measureTextWidth(l, `${fontSize}px ${font.family}`)))
  return [Math.ceil(width), Math.ceil(lines.length * fontSize * font.metrics.lineHeight)]
}

/** The size a shape takes for these words. */
export const fitShape = (name: ShapeName, text: string, given: { width?: number; height?: number } = {}): Pt =>
  sizeFor(name, text ? textSize(text) : [0, 0], given)

/** A new shape as elements: the body first, then its lines. */
export const drawShape = (name: ShapeName, el: ServerElement): ServerElement[] =>
  drawShapeAt(name, el, fitShape(name, el.label?.text ?? el.text ?? '', el))

/** The house style for what an agent leaves out. Never applied to a scene that is loaded or copied. */
export function withHouseStyle(el: ServerElement): ServerElement {
  if (el.type === 'image' || el.type === 'embeddable' || el.type === 'frame' || el.type === 'magicframe') return el
  const { fontSize, fontFamily, label, ...rest } = el
  const styled: ServerElement = {
    ...rest,
    strokeColor: el.strokeColor ?? INK,
    strokeWidth: el.strokeWidth ?? 1,
    ...(el.type === 'rectangle' && el.roundness === undefined && { roundness: { type: 3 } }),
    // an arrow that goes round something bends; a right-angled one does not
    ...(el.type === 'arrow' &&
      (el.points?.length ?? 0) > 2 &&
      !el.elbowed &&
      el.roundness === undefined && { roundness: { type: 2 } }),
  }
  if (el.type === 'text') return { ...styled, fontSize: fontSize ?? FONT_SIZE, fontFamily: fontFamily ?? FONT }
  if (!label)
    return { ...styled, ...(fontSize !== undefined && { fontSize }), ...(fontFamily !== undefined && { fontFamily }) }
  const size = el.type === 'arrow' || el.type === 'line' ? ARROW_FONT_SIZE : FONT_SIZE
  return { ...styled, label: { fontSize: fontSize ?? size, fontFamily: fontFamily ?? FONT, ...label } }
}

/** The shapes by group, one line each, for the drawing guide. */
export const shapeList = (): string =>
  GROUPS.map(
    group =>
      `${group}\n${SHAPE_NAMES.filter(n => SHAPES[n].group === group)
        .map(n => `- \`${n}\`: ${SHAPES[n].is}`)
        .join('\n')}`,
  ).join('\n')
