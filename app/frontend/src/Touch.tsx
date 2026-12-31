// Local patch: Pencil and finger do different jobs, so the tool rarely needs a tap on the toolbar.
// The Pencil uses the chosen tool (the pen), also on top of a selection. One finger selects: a tap picks, a drag moves
// what is under it, a drag on empty paper draws a selection box, a double tap on empty paper types. Two fingers move and
// zoom the page (pinch.ts); a two-finger tap undoes, a three-finger tap redoes. The hand, the text tool and the shapes,
// when chosen, work with a finger as they do with a mouse.
// The finger borrows Excalidraw's own selection tool, set in a capture listener before Excalidraw reads the
// pointerdown; the person's tool comes back when the Pencil lands.
// Palm rejection: a touch while the Pencil is down or just lifted is the writing hand, and so is a touch still
// down when the Pencil lands. What such a touch moved goes back.
// While words are open the Pencil writes in them (inBox.ts); beside them it puts them down and draws.
// A tap on the checkbox of a list ticks it, with the pen in hand too.
// With Select in hand on an iPad, taps of a finger or the Pencil gather: each adds a thing to what is picked, or drops it.
import type { AppState, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { useEffect } from 'react'
import { flushSync } from 'react-dom'
import { hand, inHand, lent, type ToolType } from './hand'
import { dabbed, penNow, takeUp, undraw } from './ink'
import { boxHere } from './listing'
import { DEVICE } from './names'
import { pinching } from './pinch'
import { type Hit, hitAt, holdPoint, onSelection, wholeOf } from './reach'
import { Tie } from './Tie'
import { DRAG_PX, REGRET_MS } from './tune'
import { press } from './useCanvas'
import { type Point, scenePoint, toScreen } from './view'

const TAP_MS = 300,
  TAP_PX = 10, // of each finger of a two or three finger tap
  TWICE_MS = 300, // from one tap to the next, Excalidraw's own
  TWICE_PX = 24,
  PAN_MS = 500, // two fingers this long on the page meant to move it: a palm is quicker
  SLOP = 12, // screen px of grace around the selection, for its handles
  PALM_MS = 500, // after the Pencil lifts or hovers, a new touch is still the writing hand
  HOLD_MS = 450 // just before Excalidraw's menu opens (500), which acts on what is picked

type Finger = Point & { from: Point }
// The line with its dots counts too: left out, a two-finger tap undid its loss and not the arrow
type Picked = Pick<AppState, 'selectedElementIds' | 'selectedGroupIds' | 'editingGroupId' | 'selectedLinearElement'>
const NOTHING: Picked = {
  selectedElementIds: {},
  selectedGroupIds: {},
  editingGroupId: null,
  selectedLinearElement: null,
}
// The one finger Excalidraw follows
type Lead = {
  id: number
  began: number
  dragged: boolean
  picks: boolean // it selects; else the chosen tool has it
  held: boolean // Excalidraw has not heard of it yet
  hit: Hit | null
  shift: Point // from the finger to where Excalidraw is told it is, so it takes hold of what we hit
  before: Picked
  gathers: boolean // its tap adds or drops
  alone: (() => void) | null // leaves only what it is on, of all that was gathered
  timer: number
}
// A press of the mouse, or of the Pencil with Select in hand
type Press = { id: number; at: Point; before: Picked; gathers: boolean }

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
    let closing: number | null = null // the Pencil that landed beside open words
    let ticks = false // the pen that landed on a checkbox
    let boxed = false // the last Pencil went to words that are open
    const pinch = pinching(api)

    const tool = () => api.getAppState().activeTool.type
    // Synchronous, so Excalidraw's own pointerdown, next on the same event, reads the new tool.
    const set = (type: ToolType) =>
      flushSync(() => api.setActiveTool({ type } as Parameters<ExcalidrawImperativeAPI['setActiveTool']>[0]))
    const show = (appState: unknown) => api.updateScene({ appState: appState as AppState })
    const picked = (): Picked => {
      const { selectedElementIds, selectedGroupIds, editingGroupId, selectedLinearElement } = api.getAppState()
      return { selectedElementIds, selectedGroupIds, editingGroupId, selectedLinearElement }
    }
    /** What was picked and this thing too, or without it when all of it was picked. */
    const gathered = (before: Picked, el: Hit['el']): Picked => {
      const it = wholeOf(api, el)
      const ids = Object.keys(it.selectedElementIds)
      // a line picked alone shows its dots, set by Excalidraw at the lift
      const line = api.getAppState().selectedLinearElement
      const dots = (all: object) => (Object.keys(all).join() === line?.elementId ? line : null)
      if (!ids.every(id => before.selectedElementIds[id]))
        return {
          selectedElementIds: { ...before.selectedElementIds, ...it.selectedElementIds },
          selectedGroupIds: { ...before.selectedGroupIds, ...it.selectedGroupIds },
          editingGroupId: it.editingGroupId,
          selectedLinearElement: dots({ ...before.selectedElementIds, ...it.selectedElementIds }),
        }
      const without = <T,>(all: Record<string, T>, gone: object) =>
        Object.fromEntries(Object.entries(all).filter(([id]) => !(id in gone)))
      return {
        selectedElementIds: without(before.selectedElementIds, it.selectedElementIds) as Picked['selectedElementIds'],
        selectedGroupIds: without(before.selectedGroupIds, it.selectedGroupIds),
        editingGroupId: before.editingGroupId,
        selectedLinearElement: null,
      }
    }
    let pressed: Press | null = null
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
    lent.tap = (x, y) => {
      flushSync(() => tell('pointerdown', 1, { x, y })) // the box is made by the lift, from what this left
      tell('pointerup', 1, { x, y })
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
      const { id, shift, dragged, before, picks, held, timer } = lead
      const f = fingers.get(id)
      clearTimeout(timer)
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
      else if (putBack && drawn) undraw(api)
      else if (putBack && dragged) tell('pointermove', id, at)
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

    // Excalidraw takes a picked line by its dot only after a hover, which a finger has not: it would stretch the line.
    const dotUnder = (p: Point): Point | null => {
      const { selectedLinearElement: line, zoom } = api.getAppState()
      const el = line && api.getSceneElements().find(e => e.id === line.elementId)
      if (!el || !('points' in el) || el.angle || ('elbowed' in el && el.elbowed)) return null
      const dots = el.points.map(([x, y]) => ({ x: el.x + x, y: el.y + y }))
      const far = dots.map(d => Math.hypot(d.x - p.x, d.y - p.y))
      const near = Math.min(...far)
      const hoverPointIndex = near <= SLOP / zoom.value ? far.indexOf(near) : -1
      if (line.hoverPointIndex !== hoverPointIndex)
        flushSync(() => show({ selectedLinearElement: { ...line, hoverPointIndex } }))
      return dots[hoverPointIndex] ?? null
    }

    // What the finger landed on is picked before Excalidraw reads the event, so its own drag moves it.
    const aim = (e: PointerEvent, it: Lead) => {
      const s = api.getAppState()
      const p = scenePoint(api, { x: e.clientX, y: e.clientY })
      it.hit = hitAt(api, p)
      const dot = dotUnder(p)
      if (dot) {
        const at = toScreen(api, { ...dot, w: 0, h: 0 })
        it.shift = { x: at.x - e.clientX, y: at.y - e.clientY }
        return nudge(e, it.shift)
      }
      if (onSelection(api, p, SLOP / s.zoom.value)) return
      if (it.hit?.backdrop) {
        // with this key Excalidraw draws its box from on top of a shape
        for (const key of ['metaKey', 'ctrlKey']) Object.defineProperty(e, key, { value: true })
      } else if (it.hit) {
        const { el } = it.hit
        const only = () => flushSync(() => show({ ...wholeOf(api, el), selectedLinearElement: null }))
        if (it.gathers && Object.keys(it.before.selectedElementIds).length) {
          // the rest stays picked under a tap; a drag or the menu is for this one
          flushSync(() => show(gathered(it.before, el)))
          it.alone = () => {
            it.alone = null
            only()
          }
          it.timer = window.setTimeout(() => lead === it && it.alone?.(), HOLD_MS)
        } else only()
        const hold = toScreen(api, { ...holdPoint(api, p), w: 0, h: 0 })
        it.shift = { x: hold.x - e.clientX, y: hold.y - e.clientY }
        nudge(e, it.shift)
      }
    }

    const penDown = (e: PointerEvent) => {
      if (fingers.size) palmsNow()
      pinch.stop()
      // words being typed are put down first; Excalidraw would drop the stroke with them
      if ((hand.held !== null || hand.owed) && api.getAppState().editingTextElement) {
        const { owed } = hand // the blur may already count it as given back, but only after this stroke
        ;(document.activeElement as HTMLElement | null)?.blur()
        closing = e.pointerId
        if (owed) flushSync(() => takeUp(api, penNow()))
        hand.owed = false
      }
      restore()
      even(e)
      ticks = tool() === 'freedraw' && penNow() === 'pen' && !!boxHere(api, { x: e.clientX, y: e.clientY })
      if (tool() === 'selection') dotUnder(scenePoint(api, { x: e.clientX, y: e.clientY }))
      note(e, DEVICE === 'iPad')
    }

    // The mouse and the Pencil keep Excalidraw's own pick; `settle` adds to it after the lift.
    const note = (e: PointerEvent, gathers: boolean) => {
      const plain = e.button === 0 && !e.metaKey && !e.ctrlKey && !e.altKey
      if (!plain || tool() !== 'selection' || (e.pointerType === 'pen' && !gathers)) return
      pressed = { id: e.pointerId, at: { x: e.clientX, y: e.clientY }, before: picked(), gathers }
    }
    const settle = (e: PointerEvent, it: Press) => {
      const s = api.getAppState()
      if (s.editingTextElement || s.editingLinearElement || s.croppingElementId || s.contextMenu || s.viewModeEnabled)
        return
      const tick = !e.shiftKey && boxHere(api, it.at)
      if (tick) {
        show(it.before)
        return tick()
      }
      const p = scenePoint(api, it.at)
      if (it.gathers) {
        const hit = hitAt(api, p)
        return show(hit ? gathered(it.before, hit.el) : NOTHING)
      }
      // only the inside of a clear shape is left to us: what Excalidraw picked or dropped itself stands
      const [was, now] = [it.before.selectedElementIds, s.selectedElementIds]
      const none = !Object.keys(now).length
      const kept = Object.keys(now).length === Object.keys(was).length && Object.keys(now).every(id => was[id])
      const hit = (none || (e.shiftKey && kept)) && hitAt(api, p, 0)
      if (hit) show(e.shiftKey ? gathered(it.before, hit.el) : wholeOf(api, hit.el))
    }

    const down = (e: PointerEvent) => {
      if (ours) return
      twice = false
      pressed = null
      if (e.pointerType === 'pen') {
        pens.add(e.pointerId)
        penAt = e.timeStamp
      } else if (e.pointerType === 'touch' && (pens.size || e.timeStamp - penAt < PALM_MS)) {
        palms.add(e.pointerId)
        swallow(e)
        return
      }
      if (e.pointerType === 'pen' && lent.box?.(e)) {
        if (fingers.size) palmsNow()
        boxed = true
        return swallow(e)
      }
      if (e.pointerType === 'pen') boxed = false
      if (!onCanvas(e)) return
      hand.last = e.pointerType
      if (hand.held !== null && tool() !== 'selection') hand.held = null // another tool was picked on the bar
      if (e.pointerType === 'pen') return penDown(e)
      even(e)
      if (e.pointerType !== 'touch') return note(e, false)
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
        before: picked(),
        gathers: DEVICE === 'iPad' && inHand(tool()) === 'selection' && !twice,
        alone: null,
        timer: 0,
      }
      if (lead.held) return swallow(e)
      if (!picks) return
      borrow()
      if (!api.getAppState().editingTextElement) aim(e, lead)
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
      if (palms.has(e.pointerId) || (pens.has(e.pointerId) && lent.box?.(e))) return swallow(e)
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
      lead.alone?.()
      lead.dragged = true
      nudge(e, lead.shift)
    }

    const up = (e: PointerEvent) => {
      if (ours) return
      even(e)
      const click = pressed?.id === e.pointerId ? pressed : null
      if (click) {
        pressed = null
        if (Math.hypot(e.clientX - click.at.x, e.clientY - click.at.y) < DRAG_PX) setTimeout(() => settle(e, click))
      }
      const pen = pens.delete(e.pointerId)
      if (pen) penAt = e.timeStamp
      if (pen && lent.box?.(e)) return swallow(e)
      // a tap beside open words closes them and leaves no dot
      if (closing === e.pointerId) {
        if (dabbed(api)) undraw(api)
        closing = null
      }
      // so does the pen on a checkbox: it ticks it
      if (pen && ticks && dabbed(api)) {
        undraw(api)
        setTimeout(() => boxHere(api, { x: e.clientX, y: e.clientY })?.())
      }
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
      clearTimeout(it.timer)
      if (!it.dragged && !twice) tapped = { t: it.began, ...f.from }
      nudge(e, it.shift)
      // Excalidraw keeps one move a frame, the first: without this a thing stops short of the finger
      if (it.dragged) tell('pointermove', it.id, { x: e.clientX, y: e.clientY })
      if (!it.picks || it.dragged) return
      const menu = api.getAppState().contextMenu && picked()
      // After Excalidraw's own pointerup, which picks by its own rule. An open menu acts on what it opened with.
      setTimeout(() => {
        if (api.getAppState().editingTextElement || lead) return
        const tick = !menu && boxHere(api, f.from)
        if (tick) {
          tapped.t = Number.NEGATIVE_INFINITY // quick taps on two boxes are no double tap
          show(it.before)
          tick()
        } else if (menu) show(menu)
        else if (!it.hit) show(NOTHING)
        else show(it.gathers ? gathered(it.before, it.hit.el) : wholeOf(api, it.hit.el))
      })
    }

    // The system took the touch: a palm, or its own swipe
    const cancel = (e: PointerEvent) => {
      const pen = pens.delete(e.pointerId)
      closing = null
      if (pen && lent.box?.(e)) return swallow(e)
      // Excalidraw is not told: a shape or an arrow half drawn would hang, and the next one would not start
      if (pen && ![null, 'freedraw'].includes(api.getAppState().newElement?.type ?? null))
        tell('pointerup', e.pointerId, { x: e.clientX, y: e.clientY })
      pressed = null
      if (palms.delete(e.pointerId)) return swallow(e)
      if (lead?.id === e.pointerId) {
        const menu = !lead.dragged && api.getAppState().contextMenu && picked()
        release(true)
        if (menu) show(menu) // Safari may end a long press this way
      }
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
      // the Pencil writes in open words: the iPad's own writing in fields stays out of it. A finger later is a tap
      const pencil = [...e.changedTouches].some(t => (t as Touch & { touchType?: string }).touchType === 'stylus')
      if (boxed && (pens.size || pencil) && e.cancelable) return swallow(e)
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
      lent.selection = lent.pen = lent.tap = null
      hand.pinching = () => false
      pinch.stop()
      for (const [type, f] of on) window.removeEventListener(type, f as EventListener, opts)
    }
  }, [api])
  return <Tie api={api} />
}
