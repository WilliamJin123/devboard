// Local patch: Pencil and finger do different jobs, so the tool rarely needs a tap on the toolbar.
// The Pencil uses the chosen tool (the pen), also on top of a selection. One finger selects: a tap picks, a drag moves
// what is under it, a drag on empty paper draws a selection box, a double tap on empty paper types. Two fingers move and
// zoom the page (pinch.ts); a two-finger tap undoes, a three-finger tap redoes. The hand, the text tool and the shapes,
// when chosen, work with a finger as they do with a mouse.
// The finger borrows Excalidraw's own selection tool, set in a capture listener before Excalidraw reads the
// pointerdown; the person's tool comes back when the Pencil lands.
// Palm rejection: a touch while the Pencil is down or just lifted is the writing hand, and so is a touch still
// down when the Pencil lands. What such a touch moved goes back.
import { CaptureUpdateAction } from '@excalidraw/excalidraw'
import type { AppState, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { useEffect } from 'react'
import { flushSync } from 'react-dom'
import { hand, lent, type ToolType } from './hand'
import { penNow } from './ink'
import { DEVICE } from './names'
import { pinching } from './pinch'
import { type Hit, hitAt, holdPoint, onSelection, wholeOf } from './reach'
import { DRAG_PX, REGRET_MS } from './tune'
import { press } from './useCanvas'
import { type Point, scenePoint, toScreen } from './view'

const TAP_MS = 300,
  TAP_PX = 10, // of each finger of a two or three finger tap
  TWICE_MS = 300, // from one tap to the next, Excalidraw's own
  TWICE_PX = 24,
  PAN_MS = 500, // two fingers this long on the page meant to move it: a palm is quicker
  SLOP = 12, // screen px of grace around the selection, for its handles
  PALM_MS = 500 // after the Pencil lifts or hovers, a new touch is still the writing hand

type Finger = Point & { from: Point }
// The one finger Excalidraw follows
type Lead = {
  id: number
  began: number
  dragged: boolean
  picks: boolean // it selects; else the chosen tool has it
  held: boolean // Excalidraw has not heard of it yet
  hit: Hit | null
  shift: Point // from the finger to where Excalidraw is told it is, so it takes hold of what we hit
  before: Pick<AppState, 'selectedElementIds' | 'selectedGroupIds' | 'editingGroupId'>
}

export function Touch({ api }: { api: ExcalidrawImperativeAPI | null }) {
  useEffect(() => {
    if (!api) return
    const fingers = new Map<number, Finger>()
    let lead: Lead | null = null
    let many = false // two fingers or more, until all are up
    let most = 0,
      moved = false,
      began = 0
    const pens = new Set<number>(),
      palms = new Set<number>()
    let penAt = Number.NEGATIVE_INFINITY,
      ours = false, // an event we send Excalidraw
      view: Pick<AppState, 'scrollX' | 'scrollY' | 'zoom'> | null = null
    let tapped = { t: Number.NEGATIVE_INFINITY, x: 0, y: 0 }, // the last tap of one finger
      twice = false
    const pinch = pinching(api)

    const tool = () => api.getAppState().activeTool.type
    // Synchronous, so Excalidraw's own pointerdown, next on the same event, reads the new tool.
    const set = (type: ToolType) =>
      flushSync(() => api.setActiveTool({ type } as Parameters<ExcalidrawImperativeAPI['setActiveTool']>[0]))
    const show = (appState: unknown) => api.updateScene({ appState: appState as AppState })
    const borrow = () => {
      if (tool() === 'selection') return
      hand.held = tool()
      set('selection')
    }
    const restore = () => {
      const to = tool() === 'selection' ? hand.held : null
      hand.held = null
      if (to !== null) set(to)
    }
    lent.selection = borrow
    hand.pinching = () => many
    lent.pen = () => {
      hand.held = 'freedraw'
    }
    const onCanvas = (e: Event) => e.target instanceof HTMLCanvasElement && e.target.classList.contains('interactive')
    const swallow = (e: Event) => {
      e.stopImmediatePropagation()
      e.preventDefault()
    }
    const tell = (type: string, id: number, at: Point) => {
      ours = true
      document.querySelector('canvas.interactive')?.dispatchEvent(
        new PointerEvent(type, {
          pointerId: id,
          pointerType: 'touch',
          isPrimary: true,
          clientX: at.x,
          clientY: at.y,
          buttons: type === 'pointerup' ? 0 : 1,
          bubbles: true,
          cancelable: true,
        }),
      )
      ours = false
    }
    // Excalidraw's finger ends here, though it may still be on the glass. putBack: as if it had never landed.
    const release = (putBack: boolean) => {
      if (!lead) return
      const { id, shift, dragged, before, picks, held } = lead
      const f = fingers.get(id)
      lead = null
      if (!f || held) return
      // a held finger opens Excalidraw's menu, unless it has moved
      document.querySelector('canvas.interactive')?.dispatchEvent(new Event('touchmove', { bubbles: true }))
      const to = putBack ? f.from : f
      const at = { x: to.x + shift.x, y: to.y + shift.y }
      const drawn = api.getAppState().newElement
      const erases = putBack && tool() === 'eraser'
      if (erases)
        set('selection') // a lift with another tool lets go of what the eraser had marked
      else if (putBack && drawn) {
        api.updateScene({
          elements: api.getSceneElementsIncludingDeleted().filter(e => e.id !== drawn.id),
          appState: { newElement: null } as never,
          captureUpdate: CaptureUpdateAction.NEVER,
        })
      } else if (putBack && dragged) tell('pointermove', id, at)
      tell('pointerup', id, at)
      if (erases) set('eraser')
      if (putBack && picks) show(before)
    }
    // The Pencil landed on fingers still down: they are the palm.
    const palmsNow = () => {
      release(true)
      pinch.stop()
      for (const id of fingers.keys()) palms.add(id)
      fingers.clear()
      many = false
      if (view) show(view)
      view = null
    }

    // A highlighter has one width however hard it is pressed. Exactly .5 would read as "no pressure", so just under.
    const even = (e: PointerEvent) => {
      if (penNow() === 'marker' && tool() === 'freedraw') Object.defineProperty(e, 'pressure', { value: 0.4999 })
    }
    const nudge = (e: PointerEvent, by: Point) => {
      if (!by.x && !by.y) return
      const [x, y] = [e.clientX + by.x, e.clientY + by.y]
      Object.defineProperty(e, 'clientX', { value: x })
      Object.defineProperty(e, 'clientY', { value: y })
    }

    // What the finger landed on is picked before Excalidraw reads the event, so its own drag moves it.
    const aim = (e: PointerEvent, it: Lead) => {
      const s = api.getAppState()
      const p = scenePoint(api, { x: e.clientX, y: e.clientY })
      it.hit = hitAt(api, p)
      if (onSelection(api, p, SLOP / s.zoom.value)) return
      if (it.hit?.backdrop) {
        // with this key Excalidraw draws its box from on top of a shape
        for (const key of ['metaKey', 'ctrlKey']) Object.defineProperty(e, key, { value: true })
      } else if (it.hit) {
        const { el } = it.hit
        flushSync(() => show({ ...wholeOf(api, el), selectedLinearElement: null }))
        const hold = toScreen(api, { ...holdPoint(api, p), w: 0, h: 0 })
        it.shift = { x: hold.x - e.clientX, y: hold.y - e.clientY }
        nudge(e, it.shift)
      }
    }

    const penDown = (e: PointerEvent) => {
      if (fingers.size) palmsNow()
      pinch.stop()
      // words being typed are put down first; Excalidraw would drop the stroke with them
      if (hand.held !== null && api.getAppState().editingTextElement)
        (document.activeElement as HTMLElement | null)?.blur()
      restore()
      even(e)
    }

    const down = (e: PointerEvent) => {
      if (ours) return
      twice = false
      if (e.pointerType === 'pen') {
        pens.add(e.pointerId)
        penAt = e.timeStamp
      } else if (e.pointerType === 'touch' && (pens.size || e.timeStamp - penAt < PALM_MS)) {
        palms.add(e.pointerId)
        swallow(e)
        return
      }
      if (!onCanvas(e)) return
      hand.last = e.pointerType
      if (hand.held !== null && tool() !== 'selection') hand.held = null // another tool was picked on the bar
      if (e.pointerType === 'pen') return penDown(e)
      even(e)
      if (e.pointerType !== 'touch') return
      pinch.stop()
      const at = { x: e.clientX, y: e.clientY }
      if (!fingers.size) {
        const { scrollX, scrollY, zoom } = api.getAppState()
        view = { scrollX, scrollY, zoom }
        most = 0
        moved = many = false
        began = e.timeStamp
      }
      twice =
        !fingers.size && e.timeStamp - tapped.t < TWICE_MS && Math.hypot(at.x - tapped.x, at.y - tapped.y) < TWICE_PX
      tapped.t = Number.NEGATIVE_INFINITY
      fingers.set(e.pointerId, { ...at, from: at })
      most = Math.max(most, fingers.size)
      if (fingers.size > 1) {
        many = true
        // most of the time the first finger only came first
        release(!!lead && (!lead.dragged || e.timeStamp - lead.began < REGRET_MS))
        two()
        return swallow(e)
      }
      const s = api.getAppState()
      // on a phone there is no Pencil: the finger draws
      const picks = tool() === 'selection' || (DEVICE !== 'iPhone' && (tool() === 'freedraw' || tool() === 'eraser'))
      lead = {
        id: e.pointerId,
        began: e.timeStamp,
        dragged: false,
        picks,
        // these leave something behind at the first touch, and it may be the first of two fingers
        held: ['line', 'arrow', 'text', 'eraser'].includes(tool()) && !picks,
        hit: null,
        shift: { x: 0, y: 0 },
        before: {
          selectedElementIds: s.selectedElementIds,
          selectedGroupIds: s.selectedGroupIds,
          editingGroupId: s.editingGroupId,
        },
      }
      if (lead.held) return swallow(e)
      if (!picks) return
      borrow()
      if (!s.editingTextElement) aim(e, lead)
    }

    const two = () => {
      const [a, b] = [...fingers.values()]
      if (a && b) pinch.start({ x: a.x, y: a.y }, { x: b.x, y: b.y })
    }

    // Excalidraw hears of a finger held back, and is done with it before the event that let it go
    const land = () => {
      const f = lead?.held && fingers.get(lead.id)
      if (!lead || !f) return
      lead.held = false
      const { id } = lead
      flushSync(() => tell('pointerdown', id, f.from))
    }

    const move = (e: PointerEvent) => {
      if (ours) return
      if (e.pointerType === 'pen') penAt = e.timeStamp // a hovering Pencil counts: the hand is on the glass
      if (palms.has(e.pointerId)) return swallow(e)
      if (e.buttons) even(e)
      const f = fingers.get(e.pointerId)
      if (!f) return
      f.x = e.clientX
      f.y = e.clientY
      const far = Math.hypot(f.x - f.from.x, f.y - f.from.y)
      if (far > TAP_PX) moved = true
      if (many) {
        if (moved && e.timeStamp - began > PAN_MS) view = null // the page stays where they took it
        const [a, b] = [...fingers.values()]
        if (a && b) pinch.move(a, b, e.timeStamp)
        return swallow(e)
      }
      if (lead?.id !== e.pointerId) return
      // a tap that trembles moves nothing
      if ((lead.picks || lead.held) && !lead.dragged && far < DRAG_PX) return swallow(e)
      land()
      lead.dragged = true
      nudge(e, lead.shift)
    }

    const up = (e: PointerEvent) => {
      if (ours) return
      even(e)
      if (pens.delete(e.pointerId)) penAt = e.timeStamp
      if (palms.delete(e.pointerId)) return swallow(e)
      const f = fingers.get(e.pointerId)
      if (!f) return
      if (lead?.id === e.pointerId) land()
      fingers.delete(e.pointerId)
      if (many) {
        swallow(e)
        if (fingers.size > 1) return two()
        pinch.end(e.timeStamp)
        if (fingers.size) return
        many = false
        if (!moved && e.timeStamp - began < TAP_MS) {
          if (view) show(view)
          if (most === 2) press('Undo')
          if (most === 3) press('Redo')
        }
        view = null
        return
      }
      view = null
      const it = lead
      if (it?.id !== e.pointerId) return
      lead = null
      if (!it.dragged && !twice) tapped = { t: it.began, ...f.from }
      nudge(e, it.shift)
      // Excalidraw keeps one move a frame, the first: without this a thing stops short of the finger
      if (it.dragged) tell('pointermove', it.id, { x: e.clientX, y: e.clientY })
      if (!it.picks || it.dragged) return
      // After Excalidraw's own pointerup, which picks by its own rule.
      setTimeout(() => {
        const s = api.getAppState()
        if (s.editingTextElement || s.contextMenu || lead) return
        show(it.hit ? wholeOf(api, it.hit.el) : { selectedElementIds: {}, selectedGroupIds: {}, editingGroupId: null })
      })
    }

    // The system took the touch: a palm, or its own swipe
    const cancel = (e: PointerEvent) => {
      pens.delete(e.pointerId)
      if (palms.delete(e.pointerId)) return swallow(e)
      if (lead?.id === e.pointerId) release(true)
      if (!fingers.delete(e.pointerId)) return
      moved = true // no tap, whatever the others do
      if (fingers.size > 1) return two()
      pinch.stop()
      if (fingers.size) return
      if (view) show(view)
      view = null
      many = false
    }

    // Excalidraw drops the selection when a second finger lands, and takes any two quick touches for a double tap,
    // however far apart. Two taps of one finger in one place reach it as a double click.
    const touch = (e: TouchEvent) => {
      if (!onCanvas(e)) return
      if (e.type === 'touchstart' || e.touches.length) swallow(e)
      if (e.type !== 'touchstart' || !twice || e.touches.length > 1) return
      twice = false
      const [x, y] = [e.touches[0]?.clientX, e.touches[0]?.clientY]
      e.target?.dispatchEvent(new MouseEvent('dblclick', { clientX: x, clientY: y, bubbles: true, cancelable: true }))
    }
    // Safari sends a pinch a second time as gesture events; a trackpad's has no finger here and passes.
    const gesture = (e: Event) => {
      if (pens.size || palms.size || fingers.size) swallow(e)
    }

    const opts = { capture: true, passive: false }
    const on: [string, (e: never) => void][] = [
      ['pointerdown', down],
      ['pointermove', move],
      ['pointerup', up],
      ['pointercancel', cancel],
      ['touchstart', touch],
      ['touchend', touch],
      ['gesturestart', gesture],
      ['gesturechange', gesture],
      ['gestureend', gesture],
    ]
    for (const [type, f] of on) window.addEventListener(type, f as EventListener, opts)
    return () => {
      lent.selection = lent.pen = null
      hand.pinching = () => false
      pinch.stop()
      for (const [type, f] of on) window.removeEventListener(type, f as EventListener, opts)
    }
  }, [api])
  return null
}
