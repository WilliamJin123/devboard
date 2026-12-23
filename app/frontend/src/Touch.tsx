// Local patch: Pencil and finger do different jobs, so the tool rarely needs a tap on the toolbar.
// The Pencil uses the chosen tool (the pen). One finger pans (not in the text tool: a tap places a text box); a finger tap selects the top shape under it,
// and a finger drag that starts on the selection moves it. Two fingers pinch. A two-finger tap undoes,
// a three-finger tap redoes. Each switch is to Excalidraw's own tool (hand or selection) for one gesture,
// set in a capture listener before Excalidraw reads the pointerdown; the pen tool comes back after it.
// Palm rejection: a touch while the Pencil is down or just lifted is the writing hand, and so is a touch still
// down when the Pencil lands. Excalidraw never sees it: palm + Pencil read as a two-finger pinch and panned the board.

import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { useEffect } from 'react'
import { flushSync } from 'react-dom'
import { hand, lent, type ToolType } from './hand'
import { penNow } from './ink'
import { DEVICE } from './names'
import { press } from './useCanvas'
import { type Point, scenePoint } from './view'

const TAP_MS = 300,
  TAP_PX = 10,
  SLOP = 12, // screen px of grace around the selection, for its handles
  PALM_MS = 500 // after the Pencil lifts or hovers, a new touch is still the writing hand
const DRAWS = new Set<ToolType>(['freedraw', 'rectangle', 'diamond', 'ellipse', 'arrow', 'line', 'eraser', 'frame'])

// Scene bounds of an element; a line, arrow or stroke spans its points.
function bounds(el: ExcalidrawElement) {
  if ('points' in el && el.points.length) {
    const xs = el.points.map(p => p[0]),
      ys = el.points.map(p => p[1])
    return {
      x1: el.x + Math.min(...xs),
      y1: el.y + Math.min(...ys),
      x2: el.x + Math.max(...xs),
      y2: el.y + Math.max(...ys),
    }
  }
  return { x1: el.x, y1: el.y, x2: el.x + el.width, y2: el.y + el.height }
}

const inside = (el: ExcalidrawElement, p: Point, pad: number) => {
  const b = bounds(el)
  return p.x >= b.x1 - pad && p.x <= b.x2 + pad && p.y >= b.y1 - pad && p.y <= b.y2 + pad
}

// The top shape under a point. A frame is a backdrop: a tap inside it picks what it holds.
function topAt(api: ExcalidrawImperativeAPI, p: Point, pad: number): ExcalidrawElement | undefined {
  const all = api.getSceneElements()
  for (let i = all.length - 1; i >= 0; i--) {
    const el = all[i]
    if (el && el.type !== 'frame' && el.type !== 'magicframe' && !el.locked && inside(el, p, pad)) return el
  }
  return undefined
}

/** What a tap on this element picks: its container for a label, and all of its group. */
function wholeOf(api: ExcalidrawImperativeAPI, hit: ExcalidrawElement) {
  const all = api.getSceneElements()
  const held = hit.type === 'text' ? hit.containerId : null
  const el: ExcalidrawElement = all.find(e => e.id === held) ?? hit
  const group = el.groupIds.at(-1)
  const picked = group ? all.filter(e => e.groupIds.includes(group) && !(e.type === 'text' && e.containerId)) : [el]
  return {
    selectedElementIds: Object.fromEntries(picked.map(e => [e.id, true] as const)),
    selectedGroupIds: group ? { [group]: true } : {},
    editingGroupId: null,
  }
}

const onSelection = (api: ExcalidrawImperativeAPI, p: Point, pad: number) => {
  const ids = api.getAppState().selectedElementIds
  return api.getSceneElements().some(el => ids[el.id] && inside(el, p, pad))
}

export function Touch({ api }: { api: ExcalidrawImperativeAPI | null }) {
  useEffect(() => {
    if (!api) return
    let back: ToolType | null = null // the user's tool while a gesture borrows hand or selection
    let ours: ToolType | null = null // the tool this patch set; any other means the user chose one
    const fingers = new Map<number, { x: number; y: number; t: number }>()
    let most = 0,
      moved = false,
      began = 0
    const pens = new Set<number>(),
      palms = new Set<number>()
    let penAt = Number.NEGATIVE_INFINITY,
      letGo = false, // our own pointerup that drops a palm from Excalidraw's pointers
      view: Pick<ReturnType<ExcalidrawImperativeAPI['getAppState']>, 'scrollX' | 'scrollY' | 'zoom'> | null = null

    const tool = () => api.getAppState().activeTool.type
    // Synchronous, so Excalidraw's own pointerdown, next on the same event, reads the new tool.
    const set = (type: ToolType) =>
      flushSync(() => api.setActiveTool({ type } as Parameters<ExcalidrawImperativeAPI['setActiveTool']>[0]))
    const use = (type: ToolType) => {
      if (tool() === type) return
      if (back === null || tool() !== ours) back = hand.held = tool()
      ours = type
      set(type)
    }
    const restore = () => {
      const to = back !== null && tool() === ours ? back : null
      back = ours = hand.held = null
      if (to !== null) set(to)
    }
    lent.selection = () => use('selection')
    const onCanvas = (e: PointerEvent) =>
      e.target instanceof HTMLCanvasElement && e.target.classList.contains('interactive')
    const pad = () => SLOP / api.getAppState().zoom.value
    const swallow = (e: Event) => {
      e.stopImmediatePropagation()
      e.preventDefault()
    }
    // The Pencil landed on fingers still down: they are the palm. Excalidraw drops them; the view goes back.
    const palmsNow = () => {
      for (const [id, f] of fingers) {
        palms.add(id)
        letGo = true
        document.dispatchEvent(
          new PointerEvent('pointerup', {
            pointerId: id,
            pointerType: 'touch',
            clientX: f.x,
            clientY: f.y,
            bubbles: true,
          }),
        )
        letGo = false
      }
      fingers.clear()
      if (view) api.updateScene({ appState: view })
      view = null
    }

    // A highlighter has one width however hard it is pressed. Exactly .5 would read as "no pressure", so just under.
    const even = (e: PointerEvent) => {
      if (penNow() === 'marker' && tool() === 'freedraw') Object.defineProperty(e, 'pressure', { value: 0.4999 })
    }

    const down = (e: PointerEvent) => {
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
      if (back !== null && tool() !== ours) back = ours = hand.held = null // the user picked a tool on the bar
      const p = scenePoint(api, { x: e.clientX, y: e.clientY })
      if (e.pointerType === 'pen') {
        if (fingers.size) {
          palmsNow()
          restore()
          return
        }
        // The Pencil draws, unless it lands on the selection a finger made: then it moves it.
        if (ours === 'selection' && onSelection(api, p, pad())) return
        restore()
        even(e)
        return
      }
      even(e)
      if (e.pointerType !== 'touch') return
      if (!fingers.size) {
        most = 0
        moved = false
        began = e.timeStamp
        const { scrollX, scrollY, zoom } = api.getAppState()
        view = { scrollX, scrollY, zoom }
      }
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, t: e.timeStamp })
      most = Math.max(most, fingers.size)
      if (fingers.size > 1) return // Excalidraw pinches with two fingers in any tool
      // The user chose selection or text: Excalidraw's own touch. A text box goes where the finger taps.
      if (back === null && (tool() === 'selection' || tool() === 'text')) return
      if (DEVICE === 'iPhone' && back === null && DRAWS.has(tool())) return // no Pencil there: the finger draws
      use(onSelection(api, p, pad()) ? 'selection' : 'hand')
    }

    const move = (e: PointerEvent) => {
      if (e.pointerType === 'pen') penAt = e.timeStamp // a hovering Pencil counts: the hand is on the glass
      if (palms.has(e.pointerId)) return swallow(e)
      if (e.buttons) even(e)
      const f = fingers.get(e.pointerId)
      if (f && Math.hypot(e.clientX - f.x, e.clientY - f.y) > TAP_PX) moved = true
    }

    const up = (e: PointerEvent) => {
      if (letGo) return
      even(e)
      if (pens.delete(e.pointerId)) penAt = e.timeStamp
      if (palms.delete(e.pointerId)) return swallow(e)
      if (!fingers.delete(e.pointerId) || fingers.size) return
      view = null
      const tap = !moved && e.timeStamp - began < TAP_MS
      if (most > 1) {
        // A pinch or a multi-finger tap: the first finger borrowed the hand, give the tool back.
        if (ours === 'hand') restore()
        if (tap && most === 2) press('Undo')
        if (tap && most === 3) press('Redo')
        return
      }
      if (ours === null) return
      if (!tap) {
        if (ours === 'hand') restore()
        return
      }
      // A tap: select the top shape under the finger, or clear the selection.
      const hit = topAt(api, scenePoint(api, { x: e.clientX, y: e.clientY }), 0)
      if (!hit) {
        api.updateScene({ appState: { selectedElementIds: {}, selectedGroupIds: {}, editingGroupId: null } })
        restore()
        return
      }
      use('selection')
      // After Excalidraw's own pointerup, which may clear the selection of the hand tool.
      setTimeout(() => api.updateScene({ appState: wholeOf(api, hit) }))
    }

    const cancel = (e: PointerEvent) => {
      pens.delete(e.pointerId)
      if (palms.delete(e.pointerId)) return swallow(e)
      fingers.delete(e.pointerId)
      if (!fingers.size && ours === 'hand') restore()
    }

    const opts = { capture: true }
    window.addEventListener('pointerdown', down, opts)
    window.addEventListener('pointermove', move, opts)
    window.addEventListener('pointerup', up, opts)
    window.addEventListener('pointercancel', cancel, opts)
    // Safari's own pinch events from two palm contacts: dropped while the Pencil or a palm is down.
    const gesture = (e: Event) => {
      if (pens.size || palms.size) swallow(e)
    }
    for (const type of ['gesturestart', 'gesturechange', 'gestureend']) window.addEventListener(type, gesture, opts)
    return () => {
      lent.selection = null
      for (const type of ['gesturestart', 'gesturechange', 'gestureend'])
        window.removeEventListener(type, gesture, opts)
      window.removeEventListener('pointerdown', down, opts)
      window.removeEventListener('pointermove', move, opts)
      window.removeEventListener('pointerup', up, opts)
      window.removeEventListener('pointercancel', cancel, opts)
    }
  }, [api])
  return null
}
