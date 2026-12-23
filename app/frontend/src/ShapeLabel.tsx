// The words on a drawn shape. A double tap or Enter opens them at once (Excalidraw would first open the group).
// When the words are done the shape grows to hold them, its lines and arrows with it.
import { CaptureUpdateAction } from '@excalidraw/excalidraw'
import type { ExcalidrawElement, ExcalidrawTextElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { useEffect } from 'react'
import { drawParts, partsOf, shapeOf, sizeFor } from '../../src/core/shape-elements'
import type { ServerElement } from '../../src/types'
import { edited } from './edits'
import { fontIn, measure, SHAPES } from './shapes'
import { type Point, scenePoint } from './view'

type El = ExcalidrawElement
const asServer = (e: El) => e as unknown as ServerElement
const TWICE_MS = 300
const TITLE_H = 40 // of a column

/** The shape whose words a double tap here means: the smallest one around the point. */
function shapeAt(api: ExcalidrawImperativeAPI, p: Point): El | null {
  const around = api.getSceneElements().filter(e => {
    const name = shapeOf(asServer(e))
    if (!name || !SHAPES[name].parts || e.locked) return false
    const h = SHAPES[name].text === 'top' ? TITLE_H : e.height
    return p.x >= e.x && p.x <= e.x + e.width && p.y >= e.y && p.y <= e.y + h
  })
  return around.sort((a, b) => a.width * a.height - b.width * b.height)[0] ?? null
}

function openWords(api: ExcalidrawImperativeAPI, body: El): void {
  api.updateScene({
    appState: {
      selectedElementIds: { [body.id]: true },
      selectedGroupIds: {},
      editingGroupId: body.groupIds[0] ?? null,
    },
  })
  // Excalidraw opens the words of the one selected shape on Enter; it has no call for it
  requestAnimationFrame(() =>
    document
      .querySelector('.excalidraw-container')
      ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true })),
  )
}

const PAD = 5 // Excalidraw's own, between a label and the sides
/** The words in lines no wider than this, broken as Excalidraw does. */
const wrap = (words: string, width: number, size?: number): string =>
  words
    .split('\n')
    .map(line => {
      const out: string[] = []
      for (const word of line.split(' ')) {
        const longer = out.length ? `${out.at(-1)} ${word}` : word
        if (out.length && measure(longer, size)[0] <= width) out[out.length - 1] = longer
        else out.push(word)
      }
      return out.join('\n')
    })
    .join('\n')

/** Only the clear box is picked after its words: pick the lines too, or a color would miss them. */
function pickWhole(api: ExcalidrawImperativeAPI, body: El): void {
  const group = body.groupIds[0]
  const now = Object.keys(api.getAppState().selectedElementIds)
  if (!group || now.length !== 1 || now[0] !== body.id) return
  const all = api.getSceneElements().filter(e => e.groupIds.includes(group) && e.type !== 'text')
  api.updateScene({
    appState: {
      selectedElementIds: Object.fromEntries(all.map(e => [e.id, true] as const)),
      selectedGroupIds: { [group]: true },
      editingGroupId: null,
    },
  })
}

const mid = (e: El) => e.x + e.width / 2

/** The shape at the size its words need, its lines drawn again; nothing if it fits as it is. */
function fitted(api: ExcalidrawImperativeAPI, was: El): Map<string, El> | null {
  const all: readonly El[] = api.getSceneElements()
  const body = all.find(e => e.id === was.id)
  const name = body && shapeOf(asServer(body))
  if (!body || !name || !SHAPES[name].parts) return null
  const label = all.find((e): e is ExcalidrawTextElement => e.type === 'text' && e.containerId === body.id)
  const size = label?.fontSize
  const said = label?.originalText ?? ''
  // a shape keeps its width and grows down, as the words did while they were typed; one long word widens it
  const longest = Math.max(0, ...said.split(/\s+/).map(w => measure(w, size)[0]))
  const width = longest + 2 * PAD > was.width ? sizeFor(name, [longest, 0])[0] : was.width
  const words = wrap(said, width - 2 * PAD, size)
  const [tw, th] = words ? measure(words, size) : [0, 0]
  const height = Math.max(was.height, sizeFor(name, [0, th])[1])
  if (width === body.width && height === body.height && label?.text === words) return null
  const next = edited(body, { width, height, x: mid(was) - width / 2, y: was.y } as Partial<El>)
  const out = new Map<string, El>([[body.id, next]])
  const old = partsOf(asServer(body), all.map(asServer))
  for (const part of drawParts(asServer(next), old[0] ?? asServer(body), words ? words.split('\n').length : 0, old)) {
    const line = all.find(e => e.id === part.id)
    if (line) out.set(line.id, edited(line, part as unknown as Partial<El>))
  }
  if (label) {
    const { text } = SHAPES[name]
    const y =
      text === 'middle' ? next.y + (height - th) / 2 : text === 'below' ? next.y + height - th - PAD : next.y + PAD
    const x = text === 'corner' ? next.x + PAD : next.x + (width - tw) / 2
    out.set(label.id, edited(label, { text: words, width: tw, height: th, x, y } as Partial<El>))
  }
  // an arrow that ends on a side goes out with it
  const [left, right, foot] = [next.x - was.x, next.x + width - was.x - was.width, height - was.height]
  for (const arrow of all) {
    if (arrow.type !== 'arrow') continue
    const points = [...arrow.points]
    const shift = (i: number, bound: boolean) => {
      const p = points[i]
      if (!p || !bound) return
      const [x, y] = [arrow.x + p[0], arrow.y + p[1]]
      const dx = x <= was.x + 1 ? left : x >= was.x + was.width - 1 ? right : 0
      const dy = y >= was.y + was.height - 1 ? foot : 0
      points[i] = [p[0] + dx, p[1] + dy] as unknown as typeof p
    }
    shift(0, arrow.startBinding?.elementId === body.id)
    shift(points.length - 1, arrow.endBinding?.elementId === body.id)
    const from = points[0]
    if (!from || points.every((p, i) => p === arrow.points[i])) continue
    const moved = points.map(p => [p[0] - from[0], p[1] - from[1]])
    const [xs, ys] = [moved.map(p => p[0] as number), moved.map(p => p[1] as number)]
    out.set(
      arrow.id,
      edited(arrow, {
        x: arrow.x + from[0],
        y: arrow.y + from[1],
        points: moved,
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys),
      } as unknown as Partial<El>),
    )
  }
  return out
}

export function ShapeLabel({ api }: { api: ExcalidrawImperativeAPI | null }) {
  useEffect(() => {
    if (!api) return
    const onCanvas = (e: Event) => e.target instanceof HTMLCanvasElement && e.target.classList.contains('interactive')
    const ready = () => {
      const s = api.getAppState()
      return s.activeTool.type === 'selection' && !s.editingTextElement && !s.viewModeEnabled
    }
    const open = (e: Event, at: Point): boolean => {
      const body = ready() && shapeAt(api, scenePoint(api, at))
      if (!body) return false
      e.stopImmediatePropagation()
      e.preventDefault()
      openWords(api, body)
      return true
    }
    const twice = (e: MouseEvent) => {
      if (onCanvas(e)) open(e, { x: e.clientX, y: e.clientY })
    }
    // Excalidraw counts a finger's taps itself, on touchstart
    let last = { t: Number.NEGATIVE_INFINITY, x: 0, y: 0 }
    const touch = (e: TouchEvent) => {
      const t = e.touches[0]
      if (!onCanvas(e) || !t || e.touches.length > 1) return
      const again = e.timeStamp - last.t < TWICE_MS && Math.hypot(t.clientX - last.x, t.clientY - last.y) < 24
      last = { t: e.timeStamp, x: t.clientX, y: t.clientY }
      if (again) open(e, { x: t.clientX, y: t.clientY })
    }
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || !e.isTrusted || e.metaKey || e.ctrlKey || !ready()) return
      if (e.target instanceof HTMLElement && e.target.closest('input, textarea, button, [role="menu"]')) return
      const ids = api.getAppState().selectedElementIds
      const bodies = api.getSceneElements().filter(el => ids[el.id] && shapeOf(asServer(el)))
      const [body] = bodies
      const own = new Set(body?.groupIds)
      const alone = api.getSceneElements().every(el => !ids[el.id] || el.groupIds.some(g => own.has(g)))
      if (!body || bodies.length > 1 || !own.size || !alone) return
      e.stopImmediatePropagation()
      e.preventDefault()
      openWords(api, body)
    }

    // the shape as it was when its words were opened
    let was: El | null = null
    const off = api.onChange(() => {
      const text = api.getAppState().editingTextElement
      if (text) {
        if (was || text.type !== 'text' || !text.containerId) return
        const body = api.getSceneElements().find(e => e.id === text.containerId)
        if (body && shapeOf(asServer(body))) was = { ...body }
      } else if (was) {
        const before = was
        was = null
        // after Excalidraw has put the words down
        setTimeout(async () => {
          await fontIn('a')
          const next = fitted(api, before)
          pickWhole(api, before)
          if (!next) return
          api.updateScene({
            elements: api.getSceneElementsIncludingDeleted().map(e => next.get(e.id) ?? e),
            captureUpdate: CaptureUpdateAction.NEVER,
          })
        }, 0)
      }
    })
    const early = { capture: true, passive: false }
    window.addEventListener('dblclick', twice, early)
    window.addEventListener('touchstart', touch, early)
    window.addEventListener('keydown', key, early)
    return () => {
      off()
      window.removeEventListener('dblclick', twice, early)
      window.removeEventListener('touchstart', touch, early)
      window.removeEventListener('keydown', key, early)
    }
  }, [api])
  return null
}
