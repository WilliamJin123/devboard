// The way back when all of the page's content is out of sight. Excalidraw's own button lies on the pager, so it is hidden.
import type { AppState, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { animate } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { focusCanvas } from './hand'
import { Scan } from './icons'
import { stillness } from './motion'
import { fitView, viewCentre } from './view'

const GLIDE_MS = 280 // the way back to the whole page
const HANDS = ['pointerdown', 'wheel', 'keydown'] as const // any of these stops it where it is

/** Glides to the whole page; the person's hand wins. Returns what stops it. */
function glideHome(api: ExcalidrawImperativeAPI): () => void {
  const { width, height, zoom } = api.getAppState()
  const from = { ...viewCentre(api), z: zoom.value }
  const end = fitView(api.getSceneElements(), api)
  const z = end.zoom.value
  const to = { x: width / 2 / z - end.scrollX, y: height / 2 / z - end.scrollY, z }
  const show = (t: number) => {
    const near = from.z * (to.z / from.z) ** t
    const [x, y] = [from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t]
    api.updateScene({
      appState: { zoom: { value: near }, scrollX: width / 2 / near - x, scrollY: height / 2 / near - y } as AppState,
    })
  }
  if (stillness()) {
    show(1)
    return () => {}
  }
  const go = animate(0, 1, {
    duration: GLIDE_MS / 1000,
    ease: [0.23, 1, 0.32, 1],
    onUpdate: show,
    onComplete: () => stop(),
  })
  const stop = () => {
    go.stop()
    for (const type of HANDS) window.removeEventListener(type, stop, true)
  }
  for (const type of HANDS) window.addEventListener(type, stop, { capture: true, passive: true })
  return stop
}

export function Lost({ api }: { api: ExcalidrawImperativeAPI }) {
  const [lost, setLost] = useState(false)
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => {
    const read = () => setLost(api.getAppState().scrolledOutside)
    read()
    const off = api.onChange(read)
    return () => {
      off()
      stop.current?.()
    }
  }, [api])
  return (
    <button
      type="button"
      className="bar-group lost"
      data-on={lost || undefined}
      onClick={() => {
        stop.current = glideHome(api)
        focusCanvas()
      }}
    >
      <Scan size={18} /> Back to content
    </button>
  )
}
