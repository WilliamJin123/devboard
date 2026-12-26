// Local patch: Excalidraw's style panel, opened by the Style button on the bar (Tools.tsx). Its three fixed widths
// become four presets and a slider for any width: for the pen in hand, or the selected shapes.
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { restyle } from './edits'
import { Slide } from './Slide'
import { useSlots } from './slots'
import { MARKER_WIDTHS, WIDTHS } from './tune'
import { useCanvas } from './useCanvas'

const WORDS = ['Fine', 'Thin', 'Bold', 'Heavy']
const MIN = 0.25,
  MAX = 10

export function StrokeWidth({ api, open, close }: { api: ExcalidrawImperativeAPI; open: boolean; close: () => void }) {
  const c = useCanvas(api)
  const slot = useSlots(
    ':is(.selected-shape-actions, .App-mobile-menu) fieldset:has(input[name="stroke-width"])',
    'sw-slot',
  )[0]
  const picked = !!c?.picked
  const styled = picked || !['selection', 'lasso', 'hand', 'eraser', 'laser'].includes(c?.tool ?? 'hand')

  useEffect(() => {
    document.documentElement.dataset.styleSel = picked ? '1' : '0'
    document.documentElement.dataset.stylePen = !picked && c?.tool === 'freedraw' ? '1' : '0'
  }, [picked, c?.tool])
  useEffect(() => {
    document.documentElement.dataset.styleHidden = open ? '0' : '1'
    api.updateScene({ appState: { openMenu: open ? 'shape' : null } as never }) // the phone's panel asks this
  }, [api, open])
  // The button opens it and takes up the pen in one tap, so for a moment it is open with nothing to style.
  const had = useRef(styled)
  useEffect(() => {
    if (open && had.current && !styled) close()
    had.current = styled
  }, [open, styled, close])
  // A stroke with the pen puts the panel away; picking other shapes keeps it.
  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => {
      if (e.target instanceof HTMLCanvasElement && api.getAppState().activeTool.type === 'freedraw') close()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('keydown', key)
    }
  }, [api, open, close])

  if (!slot || !c) return null
  const apply = (value: number, capture: 'EVENTUALLY' | 'IMMEDIATELY' = 'IMMEDIATELY') =>
    restyle(api, picked ? {} : { currentItemStrokeWidth: value }, { strokeWidth: value }, capture)
  const presets: readonly number[] = c.pen === 'marker' ? MARKER_WIDTHS : WIDTHS
  return createPortal(
    <div className="sw-row">
      <div className="sw-presets">
        {presets.map((w, i) => (
          <button
            key={w}
            type="button"
            aria-pressed={c.width === w}
            onClick={() => apply(w)}
            title={`${WORDS[i]} (${w})`}
            aria-label={WORDS[i]}
          >
            <span className="sw-line" style={{ height: Math.max(1, w * 1.5) }} />
          </button>
        ))}
      </div>
      <Slide
        label="Stroke width"
        value={c.width}
        min={MIN}
        max={MAX}
        step={0.25}
        live={w => apply(w, 'EVENTUALLY')}
        done={apply}
      />
    </div>,
    slot,
  )
}
