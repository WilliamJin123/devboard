// Local patch: the size of words in the style panel. Excalidraw has four fixed sizes; here are the styles by name, a
// slider and a typed value: for the words picked or being typed, or the text tool in hand.
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { useRef } from 'react'
import { createPortal } from 'react-dom'
import { type Slide as Began, setLetters, slideFrom } from './letters'
import { Slide } from './Slide'
import { useSlots } from './slots'
import { TEXT_MAX, TEXT_MIN, TEXT_SLIDE, TEXT_STYLES } from './tune'
import { useCanvas } from './useCanvas'

export function TextSize({ api, flush }: { api: ExcalidrawImperativeAPI; flush: () => Promise<void> }) {
  const c = useCanvas(api)
  const began = useRef<Began | undefined>(undefined)
  const typing = useRef<string | undefined>(undefined)
  const slot = useSlots(
    ':is(.selected-shape-actions, .App-mobile-menu) fieldset:has([data-testid="fontSize-small"])',
    'ts-slot',
  )[0]
  if (!slot || !c) return null
  const done = (fontSize: number) => {
    const slide = began.current
    began.current = undefined
    void setLetters(api, { fontSize }, { slide }).then(flush)
  }
  return createPortal(
    <>
      <div className="text-styles">
        {TEXT_STYLES.map(([name, size]) => (
          <button
            key={name}
            type="button"
            className={`t-${name.toLowerCase()}`}
            aria-pressed={c.size === size}
            title={`${name}, ${size}`}
            onClick={() => done(size)}
          >
            {name}
          </button>
        ))}
      </div>
      <Slide
        label="Text size"
        value={c.size}
        min={TEXT_MIN}
        max={TEXT_SLIDE}
        most={TEXT_MAX}
        step={1}
        live={fontSize => {
          began.current ??= slideFrom(api)
          void setLetters(api, { fontSize }, { slide: began.current, live: true })
        }}
        done={done}
        // the value takes the keyboard from words being typed: they stay picked, so it is their size
        onGrab={() => {
          typing.current = api.getAppState().editingTextElement?.id
        }}
        onFocus={() => {
          const id = typing.current
          typing.current = undefined
          if (id) setTimeout(() => api.updateScene({ appState: { selectedElementIds: { [id]: true } } as never }))
        }}
      />
    </>,
    slot,
  )
}
