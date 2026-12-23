import { normalizeFontFamily, type ServerElement } from '../types.js'
import { type Part, type Pt, SHAPES, type Shape, type ShapeName } from './shape-drawings.js'

// Turns a shape from the table into Excalidraw elements in one group. Runs on the server and in the browser.
//   body   an element with the shape's id. Arrows bind to it, it holds the label, and customData.shape names it.
//          Where the lines draw the outline it has opacity 0: a new colour on the iPad must not make it appear
//   parts  the drawn lines, `<id>~1`, `<id>~2` ..., numbered in customData.part
// The group ties them together, not the ids: a copy made on the iPad gets new ids and one new group.

export const INK = '#212B36'
export const FONT = 8 // Comic Shanns
export const FONT_SIZE = 20
const LINE_HEIGHT = 1.25
const CLEAR = 'transparent'
const ON_INK = '#ffffff'
/** Filled with its own ink, a white label on it: a new colour goes to the fill, not to the label. */
export const isSolid = (name: ShapeName): boolean => SHAPES[name].fill === 'ink'

const isShape = (name: unknown): name is ShapeName => typeof name === 'string' && Object.hasOwn(SHAPES, name)

/** The shape a stored element is the body of, if any. */
export const shapeOf = (el: ServerElement): ShapeName | null => {
  const name = el.customData?.shape
  return isShape(name) ? name : null
}
/** A drawn line of some shape. */
export const isPart = (el: ServerElement): boolean => typeof el.customData?.part === 'number'
const ownGroup = (el: ServerElement): string | null => {
  const name = shapeOf(el)
  return name && SHAPES[name].parts ? (el.groupIds?.[0] ?? null) : null
}
/** The lines of a shape. */
export function partsOf(body: ServerElement, scene: ServerElement[]): ServerElement[] {
  const group = ownGroup(body)
  return group ? scene.filter(e => isPart(e) && e.groupIds?.[0] === group) : []
}
/** The shape a line belongs to; none once a person has ungrouped it. */
export function bodyOf(part: ServerElement, scene: ServerElement[]): ServerElement | null {
  if (!isPart(part)) return null
  return scene.find(e => ownGroup(e) !== null && ownGroup(e) === part.groupIds?.[0]) ?? null
}
/** The groups an element is in, without the one that only holds a shape's own lines. */
export const groupsOf = (el: ServerElement): string[] => (el.groupIds ?? []).filter(g => g !== ownGroup(el))

const roundUp = (n: number, to = 10) => Math.ceil(n / to) * to
/** The size a shape takes for a label of this size: what was asked for, else its own, and more when words need it. */
export function sizeFor(name: ShapeName, [tw, th]: Pt, given: { width?: number; height?: number } = {}): Pt {
  const s = SHAPES[name]
  const grown = (own: number, need: number) => (need > own ? roundUp(need) : own)
  return [given.width ?? grown(s.w, tw + s.room[0]), given.height ?? grown(s.h, th + s.room[1])]
}

const rounded = (radius?: number) => ({ type: 3, ...(radius && { value: radius }) })
const boundsOf = (points: Pt[]) => {
  const xs = points.map(p => p[0]),
    ys = points.map(p => p[1])
  return { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }
}

type Style = Pick<ServerElement, 'strokeColor' | 'strokeWidth' | 'strokeStyle' | 'roughness' | 'opacity'>
const styleOf = (el: Partial<ServerElement>): Style => ({
  strokeColor: el.strokeColor ?? INK,
  strokeWidth: el.strokeWidth ?? 1,
  strokeStyle: el.strokeStyle ?? 'solid',
  roughness: el.roughness ?? 1,
  opacity: el.opacity ?? 100,
})

/** The lines of a shape, placed for this body, in the ids they have. `labelLines` keeps a picture clear of its label. */
export function drawParts(
  body: ServerElement,
  style: Partial<ServerElement>,
  labelLines: number,
  old: ServerElement[] = [],
): ServerElement[] {
  const name = shapeOf(body)
  const s: Shape | null = name ? SHAPES[name] : null
  if (!s?.parts) return []
  const w = body.width ?? s.w,
    h = body.height ?? s.h
  let [dx, dy, pw, ph] = [0, 0, w, h]
  if (s.picture) {
    // as large as fits above the label, in its own proportions
    const above = h - labelLines * FONT_SIZE * LINE_HEIGHT - 12
    const k = Math.max(0.1, Math.min(w / s.picture[0], above / s.picture[1]))
    pw = s.picture[0] * k
    ph = s.picture[1] * k
    dx = (w - pw) / 2
    dy = 0
  }
  const base = {
    ...styleOf(style),
    backgroundColor: CLEAR,
    fillStyle: 'solid',
    angle: 0,
    groupIds: body.groupIds ?? [],
    frameId: body.frameId ?? null,
    locked: body.locked ?? false,
    boundElements: null,
  }
  return s.parts(pw, ph).map((part: Part, i): ServerElement => {
    const customData = { part: i + 1 }
    const dashed = part.dashed && { strokeStyle: 'dashed' }
    const id = old.find(e => e.customData?.part === i + 1)?.id ?? `${body.id}~${i + 1}`
    if ('ellipse' in part || 'box' in part) {
      const [x, y, width, height] = 'ellipse' in part ? part.ellipse : part.box
      return {
        ...base,
        id,
        customData,
        type: 'ellipse' in part ? 'ellipse' : 'rectangle',
        x: body.x + dx + x,
        y: body.y + dy + y,
        width,
        height,
        roundness: 'ellipse' in part ? { type: 2 } : rounded(part.radius),
        ...dashed,
      }
    }
    const curve = 'curve' in part
    const path = curve ? part.curve : part.line
    const [x0, y0] = path[0] as Pt
    const points = path.map(([x, y]): Pt => [x - x0, y - y0])
    return {
      ...base,
      id,
      customData,
      type: 'line',
      x: body.x + dx + x0,
      y: body.y + dy + y0,
      points,
      ...boundsOf(points),
      roundness: curve ? { type: 2 } : null,
      startArrowhead: null,
      endArrowhead: null,
      ...dashed,
    }
  })
}

/** A new shape as elements: the body first, then its lines. */
export function drawShapeAt(name: ShapeName, el: ServerElement, [width, height]: Pt): ServerElement[] {
  const s = SHAPES[name]
  const text = el.label?.text ?? el.text ?? ''
  if (!s.drawn && el.backgroundColor && el.backgroundColor !== CLEAR) {
    throw new Error(`"${name}" takes no backgroundColor: it is drawn as lines`)
  }
  const { shape: _shape, text: _text, label, fontSize, fontFamily, ...rest } = el
  const parts = Boolean(s.parts)
  const solid = isSolid(name)
  const style = styleOf({ ...rest, strokeStyle: rest.strokeStyle ?? s.drawn })
  const groupIds = [...(parts ? [`${el.id}~group`] : []), ...(rest.groupIds ?? [])]
  const body: ServerElement = {
    ...rest,
    ...style,
    type: s.body ?? 'rectangle',
    opacity: s.drawn ? style.opacity : 0,
    backgroundColor: rest.backgroundColor ?? (solid ? style.strokeColor : s.fill) ?? CLEAR,
    fillStyle: rest.fillStyle ?? 'solid',
    roundness: s.body ? { type: 2 } : rounded(s.radius),
    width,
    height,
    groupIds,
    customData: { ...rest.customData, shape: name },
    ...(text && {
      label: {
        ...label,
        text,
        fontSize: fontSize ?? s.font ?? FONT_SIZE,
        fontFamily: normalizeFontFamily(fontFamily) ?? FONT,
        strokeColor: solid ? ON_INK : style.strokeColor,
        textAlign: s.text === 'corner' ? 'left' : 'center',
        verticalAlign: s.text === 'middle' ? 'middle' : s.text === 'below' ? 'bottom' : 'top',
        groupIds,
      },
    }),
  }
  return [body, ...drawParts(body, style, text ? text.split('\n').length : 0)]
}
