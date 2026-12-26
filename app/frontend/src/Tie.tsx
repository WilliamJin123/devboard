// Local patch: an arrow ties to the shape it starts or ends in, also a clear one (bindings.ts), and that shape lights up
// while the arrow is drawn. Mounted by Touch.tsx.
import { CaptureUpdateAction, mutateElement, newElementWith } from '@excalidraw/excalidraw'
import type { ExcalidrawArrowElement, ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { type End, inside, outline, type Patch, pointsOf, target, tie } from './bindings'
import { type Point, toScreen } from './view'

const [IN_MS, OUT_MS, DONE_MS] = [120, 100, 150] // the fill comes, leaves a shape passed over, leaves at the lift
const CLICK_PX = 10 // Excalidraw's own: a shorter drag with the arrow is a click, which sets one point

type Arrow = ExcalidrawArrowElement
type Live = { arrow: Arrow; ends: End[]; drawn: boolean }
type Lit = { id: string; path: string; ms: number; on: boolean }

const bends = (el: unknown): el is Arrow => {
  const e = el as Arrow | null | undefined
  return e?.type === 'arrow' && !e.elbowed && !e.isDeleted
}
/** The arrow being made point by point. Excalidraw keeps it here after another tool is picked. */
const byPoints = (api: ExcalidrawImperativeAPI) => {
  const { activeTool, multiElement } = api.getAppState()
  return activeTool.type === 'arrow' && bends(multiElement) ? multiElement : null
}
/** The arrow being drawn, or the one whose end is being dragged. */
function liveArrow(api: ExcalidrawImperativeAPI, moved = false): Live | null {
  const s = api.getAppState()
  const drawn = s.activeTool.type === 'selection' ? null : (s.newElement ?? byPoints(api))
  if (drawn) return bends(drawn) ? { arrow: drawn, ends: ['start', 'end'], drawn: true } : null
  const held = s.editingLinearElement ?? s.selectedLinearElement
  if (!held?.isDragging && !(moved && held?.selectedPointsIndices)) return null
  const arrow = api.getSceneElements().find(e => e.id === held.elementId)
  if (!bends(arrow)) return null
  const at = held.selectedPointsIndices ?? []
  const ends = (['start', 'end'] as const).filter((_, i) => at.includes(i ? arrow.points.length - 1 : 0))
  return { arrow, ends, drawn: false }
}

/** The shapes that would be tied if the hand let go now. */
function litNow(api: ExcalidrawImperativeAPI): ExcalidrawElement[] {
  const s = api.getAppState()
  const live = liveArrow(api)
  if (!live?.arrow.points.length || !s.isBindingEnabled) return []
  const all = api.getSceneElements()
  const line = pointsOf(live.arrow)
  const [from, to] = [line[0] as Point, line.at(-1) as Point]
  // near an edge from outside, what Excalidraw will tie; a frame keeps Excalidraw's own mark
  const near = (el: { id: string } | null | undefined, whole: readonly Point[]) => {
    const e = all.find(e => e.id === el?.id)
    return e && e.type !== 'frame' && e.type !== 'magicframe' && !whole.every(p => inside(e, p)) ? e : null
  }
  const lit = [
    live.ends.includes('start') && (target(all, from) ?? near(live.drawn ? s.startBoundElement : null, [from])),
    live.ends.includes('end') &&
      line.length > 1 &&
      (target(all, to, line) ?? near(s.suggestedBindings.at(-1) as ExcalidrawElement, line)),
  ]
  return [...new Set(lit.filter(e => !!e))]
}

const pathOf = (api: ExcalidrawImperativeAPI, el: ExcalidrawElement) => {
  const at = outline(el).map(p => toScreen(api, { ...p, w: 0, h: 0 }))
  const c = toScreen(api, { x: el.x + el.width / 2, y: el.y + el.height / 2, w: 0, h: 0 })
  const [cos, sin] = [Math.cos(el.angle), Math.sin(el.angle)]
  const turn = ({ x, y }: Point) =>
    `${(c.x + (x - c.x) * cos - (y - c.y) * sin).toFixed(1)} ${(c.y + (x - c.x) * sin + (y - c.y) * cos).toFixed(1)}`
  return `M${at.map(turn).join('L')}Z`
}

export function Tie({ api }: { api: ExcalidrawImperativeAPI | null }) {
  const [lit, setLit] = useState<Lit[]>([])
  useEffect(() => {
    if (!api) return
    let from: Point | null = null, // where the pointer landed
      ours = false,
      bent: string | null = null // an arrow made point by point

    const light = () => {
      const on = litNow(api).map(el => ({ id: el.id, path: pathOf(api, el), ms: IN_MS, on: true }))
      const ms = liveArrow(api) ? OUT_MS : DONE_MS
      setLit(prev => {
        if (!on.length && !prev.some(l => l.on)) return prev
        const gone = prev.filter(l => !on.some(o => o.id === l.id)).map(l => (l.on ? { ...l, ms, on: false } : l))
        const next = [...on, ...gone]
        return JSON.stringify(next) === JSON.stringify(prev) ? prev : next
      })
    }

    const down = (e: PointerEvent) => {
      from = { x: e.clientX, y: e.clientY }
    }
    // Excalidraw hears of the lift from in here, and has not yet kept its undo step when it returns: the arrow and its
    // ties go into one.
    const up = (e: PointerEvent) => {
      if (ours) return
      // a quick drag may be over before Excalidraw has heard of a move
      const far = from ? Math.hypot(e.clientX - from.x, e.clientY - from.y) : 0
      const live = liveArrow(api, far > 1)
      if (!live?.ends.length || byPoints(api)) return
      const { arrow, ends, drawn } = live
      if (drawn && far < CLICK_PX) return
      // Excalidraw keeps one move a frame, the first: without this a quick arrow stops short of the hand
      e.target?.dispatchEvent(new PointerEvent('pointermove', e))
      if (!api.getAppState().isBindingEnabled || e.metaKey || e.ctrlKey) return
      const was = { start: arrow.startBinding, end: arrow.endBinding }
      e.stopImmediatePropagation()
      ours = true
      e.target?.dispatchEvent(new PointerEvent('pointerup', e))
      ours = false
      const now = api.getSceneElements().find(e => e.id === arrow.id)
      if (!bends(now)) return
      const todo = tie(api.getSceneElements(), now, ends, was)
      for (const el of api.getSceneElements()) {
        const patch = todo.get(el.id)
        if (patch) mutateElement(el, patch as never)
      }
      // else the next press anywhere ties the end again, to what Excalidraw saw under it
      if (!drawn)
        setTimeout(() => {
          const held = api.getAppState().selectedLinearElement
          if (held?.elementId !== arrow.id || held.isDragging) return
          const keep = { startBindingElement: 'keep', endBindingElement: 'keep' }
          api.updateScene({ appState: { selectedLinearElement: { ...held, ...keep } } as never })
        })
    }

    // An arrow made point by point ends with a key, a double click or another tool.
    const finish = (id: string) => {
      // Excalidraw undoes nothing while it holds an arrow another tool ended
      if (!byPoints(api)) api.updateScene({ appState: { multiElement: null, newElement: null } as never })
      const arrow = api.getSceneElements().find(e => e.id === id)
      if (!bends(arrow) || !api.getAppState().isBindingEnabled) return
      const todo = tie(api.getSceneElements(), arrow, ['start', 'end'])
      if (!todo.size) return
      const changed = (e: ExcalidrawElement, patch?: Patch) => (patch ? newElementWith(e, patch as never) : e)
      api.updateScene({
        elements: api.getSceneElementsIncludingDeleted().map(e => changed(e, todo.get(e.id))),
        captureUpdate: CaptureUpdateAction.NEVER, // it belongs to the step that made the arrow
      })
    }

    const off = api.onChange(() => {
      const done = bent
      bent = byPoints(api)?.id ?? null
      if (done && !bent) setTimeout(() => finish(done))
      light()
    })
    // On the document: after Touch.tsx, which listens on the window, and before Excalidraw
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('pointerup', up, true)
    return () => {
      off()
      document.removeEventListener('pointerdown', down, true)
      document.removeEventListener('pointerup', up, true)
    }
  }, [api])

  if (!lit.length) return null
  return (
    <svg
      aria-hidden="true"
      className="tie-lit"
      style={{ position: 'fixed', inset: 0, width: '100%', height: '100%', zIndex: 3, pointerEvents: 'none' }}
    >
      {lit.map(l => (
        <Fill key={l.id} {...l} gone={() => setLit(prev => prev.filter(p => p.id !== l.id || p.on))} />
      ))}
    </svg>
  )
}

function Fill({ path, ms, on, gone }: Lit & { gone: () => void }) {
  const ref = useRef<SVGPathElement>(null)
  const done = useRef(gone)
  done.current = gone
  const time = useRef(ms)
  time.current = ms
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const from = Number(getComputedStyle(el).opacity)
    el.style.opacity = on ? '1' : '0'
    const motion = el.animate([{ opacity: from }, { opacity: on ? 1 : 0 }], {
      duration: time.current,
      easing: 'cubic-bezier(.23, 1, .32, 1)',
    })
    if (!on) motion.onfinish = () => done.current()
    return () => motion.cancel()
  }, [on])
  return <path ref={ref} d={path} style={{ fill: 'var(--tint)', opacity: 0 }} data-on={on} />
}
