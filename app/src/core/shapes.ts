import { normalizeFontFamily, type ServerElement } from '../types.js'
import { getFontEntry } from './render/fonts.js'
import { measureTextWidth } from './render/text-metrics.js'

// The look of a new diagram and the shapes that say what a part is: a bucket looks like a bucket.
// Style after Hello Interview's diagrams, measured from their SVGs: one ink, thin lines, no fills, wide gaps.
// An agent sends {shape: "bucket", id, x, y, text}; this file turns it into Excalidraw elements in one group:
//   body   a rectangle with that id. Arrows bind to it, it holds the label, and customData.shape names it. Where
//          the lines draw the outline it has opacity 0: a new colour on the iPad must not make it appear
//   parts  the drawn lines, `<id>~1`, `<id>~2` ..., numbered in customData.part
// The group ties them together, not the ids: a copy made on the iPad gets new ids and one new group.

export const INK = '#212B36'
export const FONT = 8 // Comic Shanns
export const FONT_SIZE = 20
const ARROW_FONT_SIZE = 16
const LINE_HEIGHT = 1.25
const CLEAR = 'transparent'

type Pt = [number, number]
// `curve` runs smooth through its points. A corner is where two parts meet: a hand-drawn curve overshoots one.
type Part =
  | { line: Pt[] }
  | { curve: Pt[] }
  | { ellipse: [x: number, y: number, w: number, h: number] }
  | { box: [x: number, y: number, w: number, h: number]; radius?: number }

interface Shape {
  is: string // when to use it: the guide prints this
  w: number
  h: number
  room: Pt // the least space around the label, both sides together
  text: 'middle' | 'below' | 'corner'
  drawn?: 'solid' | 'dashed' // the body is the outline itself
  radius?: number // its corners; Excalidraw's own radius if left out
  picture?: Pt // a picture with its label below: the picture's size at the default height
  parts?: (w: number, h: number) => Part[]
}

// Points on an ellipse from angle a to b, in degrees; 0 is right, 90 is down.
const arc = (cx: number, cy: number, rx: number, ry: number, a: number, b: number, steps = 6): Pt[] =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const t = ((a + ((b - a) * i) / steps) * Math.PI) / 180
    return [cx + rx * Math.cos(t), cy + ry * Math.sin(t)]
  })

export const SHAPES = {
  service: { is: 'one service, function or process', w: 180, h: 90, room: [40, 40], text: 'middle', drawn: 'solid' },
  servers: {
    is: 'many copies of one service',
    w: 190,
    h: 100,
    room: [60, 50],
    text: 'middle',
    parts: (w, h) => [
      { box: [0, 14, w - 14, h - 14], radius: 14 },
      {
        line: [
          [14, 7],
          [w - 7, 7],
          [w - 7, h - 24],
        ],
      },
      {
        line: [
          [24, 0],
          [w, 0],
          [w, h - 34],
        ],
      },
    ],
  },
  gateway: {
    is: 'an API gateway or load balancer, drawn tall so many clients reach it',
    w: 180,
    h: 240,
    room: [40, 40],
    text: 'middle',
    drawn: 'solid',
  },
  database: {
    is: 'a database',
    w: 170,
    h: 130,
    room: [40, 60],
    text: 'middle',
    parts: (w, h) => {
      const lid = Math.min(18, h * 0.12)
      return [
        { ellipse: [0, 0, w, lid * 2] },
        {
          line: [
            [0, lid],
            [0, h - lid],
          ],
        },
        { curve: arc(w / 2, h - lid, w / 2, lid, 180, 0) },
        {
          line: [
            [w, h - lid],
            [w, lid],
          ],
        },
      ]
    },
  },
  cache: {
    is: 'a cache or in-memory store',
    w: 180,
    h: 90,
    room: [70, 40],
    text: 'middle',
    drawn: 'solid',
    parts: w => [
      {
        line: [
          [w - 20, 10],
          [w - 30, 25],
          [w - 22, 25],
          [w - 28, 39],
          [w - 13, 21],
          [w - 21, 21],
          [w - 20, 10],
        ],
      },
    ],
  },
  bucket: {
    is: 'object storage (S3, R2, B2)',
    w: 170,
    h: 140,
    room: [70, 70],
    text: 'middle',
    parts: (w, h) => {
      const rim = Math.min(18, h * 0.13)
      const foot = rim * 0.7
      const slant = w * 0.11
      return [
        { ellipse: [0, 0, w, rim * 2] },
        {
          line: [
            [0, rim],
            [slant, h - foot],
          ],
        },
        { curve: arc(w / 2, h - foot, w / 2 - slant, foot, 180, 0) },
        {
          line: [
            [w - slant, h - foot],
            [w, rim],
          ],
        },
      ]
    },
  },
  queue: {
    is: 'a queue, stream or topic',
    w: 200,
    h: 90,
    room: [10, 60],
    text: 'below',
    picture: [200, 50],
    parts: (w, h) => [
      { box: [0, 0, w, h], radius: 10 },
      ...[0.2, 0.4, 0.6, 0.8].map(
        (f): Part => ({
          line: [
            [w * f, 0],
            [w * f, h],
          ],
        }),
      ),
    ],
  },
  cloud: {
    is: 'the internet, a CDN or an outside service',
    w: 210,
    h: 130,
    room: [80, 70],
    text: 'middle',
    parts: (w, h) => {
      const bump = (cx: number, cy: number, rx: number, ry: number, a: number, b: number) =>
        arc(cx * w, cy * h, rx * w, ry * h, a, b)
      const left = bump(0.2, 0.66, 0.2, 0.34, 90, 262)
      const top = bump(0.45, 0.36, 0.25, 0.36, 188, 338)
      const right = bump(0.78, 0.62, 0.22, 0.38, 262, 450)
      const end = (points: Pt[]) => points[points.length - 1] as Pt
      return [
        { curve: left },
        { curve: [end(left), ...top.slice(1)] },
        { curve: [end(top), ...right.slice(1)] },
        { line: [end(right), left[0] as Pt] },
      ]
    },
  },
  phone: {
    is: 'a phone client',
    w: 110,
    h: 160,
    room: [10, 120],
    text: 'below',
    picture: [68, 124],
    parts: (w, h) => [
      { box: [0, 0, w, h], radius: 12 },
      {
        line: [
          [w * 0.34, h - 10],
          [w * 0.66, h - 10],
        ],
      },
    ],
  },
  tablet: {
    is: 'an iPad or tablet client',
    w: 200,
    h: 140,
    room: [50, 60],
    text: 'middle',
    drawn: 'solid',
    radius: 18,
    parts: (w, h) => [{ box: [10, 10, w - 20, h - 20], radius: 8 }],
  },
  laptop: {
    is: 'a computer: a Mac, a desktop client',
    w: 220,
    h: 140,
    room: [70, 60],
    text: 'middle',
    parts: (w, h) => [
      { box: [w * 0.09, 0, w * 0.82, h - 14], radius: 10 },
      {
        line: [
          [w * 0.09, h - 14],
          [0, h],
          [w, h],
          [w * 0.91, h - 14],
        ],
      },
    ],
  },
  browser: {
    is: 'a web page or web client',
    w: 220,
    h: 140,
    room: [40, 80],
    text: 'middle',
    drawn: 'solid',
    radius: 14,
    parts: w => [
      {
        line: [
          [0, 28],
          [w, 28],
        ],
      },
      ...[16, 30, 44].map((x): Part => ({ ellipse: [x, 11, 7, 7] })),
    ],
  },
  user: {
    is: 'a person',
    w: 110,
    h: 120,
    room: [10, 90],
    text: 'below',
    picture: [76, 86],
    parts: (w, h) => [
      { ellipse: [w / 2 - h * 0.21, 0, h * 0.42, h * 0.42] },
      { curve: arc(w / 2, h, w / 2, h * 0.46, 180, 360, 8) },
      {
        line: [
          [w, h],
          [0, h],
        ],
      },
    ],
  },
  file: {
    is: 'a file or document',
    w: 110,
    h: 130,
    room: [10, 90],
    text: 'below',
    picture: [74, 94],
    parts: (w, h) => {
      const fold = w * 0.3
      return [
        {
          line: [
            [w - fold, 0],
            [0, 0],
            [0, h],
            [w, h],
            [w, fold],
            [w - fold, 0],
            [w - fold, fold],
            [w, fold],
          ],
        },
        ...[0.5, 0.66, 0.82].map(
          (f): Part => ({
            line: [
              [w * 0.2, h * f],
              [w * 0.8, h * f],
            ],
          }),
        ),
      ]
    },
  },
  clock: {
    is: 'a schedule or timer',
    w: 110,
    h: 120,
    room: [10, 90],
    text: 'below',
    picture: [84, 84],
    parts: (w, h) => [
      { ellipse: [0, 0, w, h] },
      {
        line: [
          [w / 2, h * 0.2],
          [w / 2, h / 2],
          [w * 0.7, h * 0.62],
        ],
      },
    ],
  },
  lock: {
    is: 'sign-in, a key or a secret',
    w: 110,
    h: 120,
    room: [10, 90],
    text: 'below',
    picture: [70, 86],
    parts: (w, h) => [
      { box: [0, h * 0.42, w, h * 0.58], radius: 10 },
      { curve: arc(w / 2, h * 0.42, w * 0.3, h * 0.42, 180, 360, 8) },
      {
        line: [
          [w / 2, h * 0.64],
          [w / 2, h * 0.78],
        ],
      },
    ],
  },
  zone: {
    is: 'a dashed area around parts that live together; draw it first and give its width and height',
    w: 400,
    h: 300,
    room: [20, 40],
    text: 'corner',
    drawn: 'dashed',
    radius: 12,
  },
} satisfies Record<string, Shape>

export type ShapeName = keyof typeof SHAPES
export const SHAPE_NAMES = Object.keys(SHAPES) as [ShapeName, ...ShapeName[]]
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
  return name && (SHAPES[name] as Shape).parts ? (el.groupIds?.[0] ?? null) : null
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

export function textSize(text: string, fontSize = FONT_SIZE, fontFamily: string | number = FONT): Pt {
  const font = getFontEntry(normalizeFontFamily(fontFamily))
  const lines = text.split('\n')
  const width = Math.max(...lines.map(l => measureTextWidth(l, `${fontSize}px ${font.family}`)))
  return [Math.ceil(width), Math.ceil(lines.length * fontSize * font.metrics.lineHeight)]
}

const roundUp = (n: number, to = 10) => Math.ceil(n / to) * to

/** The size a shape takes: what the agent asked for, else its own, and wider or taller when the label needs it. */
export function fitShape(name: ShapeName, text: string, given: { width?: number; height?: number } = {}): Pt {
  const s: Shape = SHAPES[name]
  const [tw, th] = text ? textSize(text) : [0, 0]
  return [given.width ?? roundUp(Math.max(s.w, tw + s.room[0])), given.height ?? roundUp(Math.max(s.h, th + s.room[1]))]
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
  return s.parts(pw, ph).map((part, i): ServerElement => {
    const customData = { part: i + 1 }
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
    }
  })
}

/** A new shape as elements: the body first, then its lines. */
export function drawShape(name: ShapeName, el: ServerElement): ServerElement[] {
  const s: Shape = SHAPES[name]
  const text = el.label?.text ?? el.text ?? ''
  if (!s.drawn && el.backgroundColor && el.backgroundColor !== CLEAR) {
    throw new Error(`"${name}" takes no backgroundColor: it is drawn as lines`)
  }
  const { shape: _shape, text: _text, label, fontSize, fontFamily, ...rest } = el
  const [width, height] = fitShape(name, text, el)
  const parts = Boolean(s.parts)
  const style = styleOf({ ...rest, strokeStyle: rest.strokeStyle ?? s.drawn })
  const groupIds = [...(parts ? [`${el.id}~group`] : []), ...(rest.groupIds ?? [])]
  const body: ServerElement = {
    ...rest,
    ...style,
    type: 'rectangle',
    opacity: s.drawn ? style.opacity : 0,
    backgroundColor: rest.backgroundColor ?? CLEAR,
    fillStyle: rest.fillStyle ?? 'solid',
    roundness: rounded(s.radius),
    width,
    height,
    groupIds,
    customData: { ...rest.customData, shape: name },
    ...(text && {
      label: {
        ...label,
        text,
        fontSize: fontSize ?? FONT_SIZE,
        fontFamily: normalizeFontFamily(fontFamily) ?? FONT,
        strokeColor: style.strokeColor,
        textAlign: s.text === 'corner' ? 'left' : 'center',
        verticalAlign: s.text === 'middle' ? 'middle' : s.text === 'below' ? 'bottom' : 'top',
        groupIds,
      },
    }),
  }
  return [body, ...drawParts(body, style, text ? text.split('\n').length : 0)]
}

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

/** One line per shape, for the drawing guide. */
export const shapeList = (): string =>
  Object.entries(SHAPES)
    .map(([name, s]) => `- \`${name}\` (${s.w}×${s.h}): ${s.is}`)
    .join('\n')
