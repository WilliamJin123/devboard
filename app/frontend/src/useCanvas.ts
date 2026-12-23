// What the bars show of the canvas: the tool in hand, its ink, what is selected, the zoom, undo and redo.
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { useEffect, useState } from 'react'
import { hand } from './hand'
import { isMarker, type Pen, penNow } from './ink'

const now = (api: ExcalidrawImperativeAPI) => {
  const s = api.getAppState()
  const ids = Object.keys(s.selectedElementIds)
  const el = ids.length ? api.getSceneElements().find(e => e.id === ids[0]) : undefined
  return {
    tool: hand.held ?? s.activeTool.type,
    picked: el ? ids.length : 0,
    pen: (el ? (isMarker(el) ? 'marker' : 'pen') : penNow()) as Pen,
    color: el ? el.strokeColor : s.currentItemStrokeColor,
    width: el ? el.strokeWidth : s.currentItemStrokeWidth,
    opacity: el ? el.opacity : s.currentItemOpacity,
    zoom: Math.round(s.zoom.value * 100),
  }
}
export type Canvas = ReturnType<typeof now>

export function useCanvas(api: ExcalidrawImperativeAPI | null): Canvas | null {
  const [state, setState] = useState<Canvas | null>(null)
  useEffect(() => {
    if (!api) return
    const read = () => {
      const next = now(api)
      setState(prev => (prev && (Object.keys(next) as (keyof Canvas)[]).every(k => prev[k] === next[k]) ? prev : next))
    }
    read()
    const off = [api.onChange(read), api.onScrollChange(read)]
    return () => {
      for (const f of off) f()
    }
  }, [api])
  return state
}

const button = (what: 'Undo' | 'Redo') =>
  document.querySelector<HTMLButtonElement>(`.excalidraw button[aria-label="${what}"]`)
/** Excalidraw keeps its undo steps to itself; its own (hidden) buttons do the work and know when they can. */
export const press = (what: 'Undo' | 'Redo'): void => button(what)?.click()
export function useUndo(): { undo: boolean; redo: boolean } {
  const [can, setCan] = useState({ undo: false, redo: false })
  useEffect(() => {
    const read = () => {
      const [u, r] = [button('Undo'), button('Redo')]
      const next = { undo: !!u && !u.disabled, redo: !!r && !r.disabled }
      setCan(prev => (prev.undo === next.undo && prev.redo === next.redo ? prev : next))
    }
    read()
    const root = document.querySelector('.canvas-hold')
    if (!root) return
    const mo = new MutationObserver(read)
    mo.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled'] })
    return () => mo.disconnect()
  }, [])
  return can
}
