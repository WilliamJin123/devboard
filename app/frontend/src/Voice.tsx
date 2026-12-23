// Local patch: Voice text. Speak, check the draft, then place it on the canvas as one text box.
// Spoken "new line", "new paragraph" and "bullet" shape the text (see formatSpeech).

import { Popover } from '@base-ui/react/popover'
import { CaptureUpdateAction, convertToExcalidrawElements, FONT_FAMILY } from '@excalidraw/excalidraw'
import type { ExcalidrawTextElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { type RefObject, useEffect, useState } from 'react'
import { Mic } from './icons'
import { appendSaid, canDictate, formatSpeech, useDictation } from './speech'
import { viewCentre } from './view'

const EMS = 26 // wrap width in font sizes (about 50 letters); the text rewraps when the box is resized

// Greedy word wrap at maxWidth. Excalidraw keeps its own wrapText private, so this measures with the same font.
// A resize or an edit rewraps from originalText with Excalidraw's own code.
function wrap(text: string, font: string, maxWidth: number): string {
  const ctx = document.createElement('canvas').getContext('2d')
  if (!ctx) return text
  ctx.font = font
  return text
    .split('\n')
    .map(line => {
      const out: string[] = []
      let cur = ''
      for (const word of line.split(' ')) {
        const next = cur ? `${cur} ${word}` : word
        if (cur && ctx.measureText(next).width > maxWidth) {
          out.push(cur)
          cur = word
        } else cur = next
      }
      out.push(cur)
      return out.join('\n')
    })
    .join('\n')
}

export function Voice(props: {
  api: ExcalidrawImperativeAPI | null
  flush: () => Promise<void>
  open: boolean
  close: () => void
  anchor: RefObject<HTMLElement | null>
}) {
  const { api, open } = props
  const [draft, setDraft] = useState('')
  const [status, setStatus] = useState('')
  const mic = useDictation(said => setDraft(d => formatSpeech(appendSaid(d, said))), setStatus)
  // it listens from the moment it opens
  // biome-ignore lint/correctness/useExhaustiveDependencies: on open and close only
  useEffect(() => {
    if (!open || !canDictate) return
    setStatus('')
    mic.start()
    return () => mic.stop()
  }, [open])
  if (!canDictate) return null

  const place = () => {
    const text = formatSpeech(draft).trim()
    if (!api || !text) return
    mic.stop()
    const s = api.getAppState()
    const fontSize = s.currentItemFontSize,
      WIDTH = EMS * fontSize
    // Centred in the visible canvas.
    const centre = viewCentre(api)
    const x = centre.x - WIDTH / 2,
      y = centre.y - 2 * fontSize
    const [el] = convertToExcalidrawElements([
      {
        type: 'text',
        x,
        y,
        text,
        fontSize,
        fontFamily: s.currentItemFontFamily,
        strokeColor: s.currentItemStrokeColor,
      },
    ]) as ExcalidrawTextElement[]
    if (!el) return
    const name = Object.entries(FONT_FAMILY).find(([, n]) => n === el.fontFamily)?.[0] ?? 'Excalifont'
    const wrapped = wrap(text, `${el.fontSize}px ${name}`, WIDTH)
    const lines = wrapped.split('\n').length
    const box =
      el.width <= WIDTH
        ? el
        : {
            ...el,
            text: wrapped,
            originalText: text,
            autoResize: false,
            width: WIDTH,
            height: lines * el.fontSize * el.lineHeight,
          }
    api.updateScene({
      elements: [...api.getSceneElementsIncludingDeleted(), box],
      appState: { selectedElementIds: { [box.id]: true } },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    })
    void props.flush() // a button edit has no canvas touch, so autosave would wait; save now
    setDraft('')
    props.close()
  }

  return (
    <Popover.Root open={open} onOpenChange={o => !o && props.close()}>
      <Popover.Portal>
        <Popover.Positioner className="over" anchor={props.anchor} sideOffset={8} collisionPadding={12}>
          <Popover.Popup className="menu pane" initialFocus={false} aria-label="Voice text">
            <div className="field">
              <textarea
                value={draft}
                onChange={e => setDraft(e.target.value)}
                placeholder="Speak. Say “new line” or “bullet” to shape it."
                rows={5}
                aria-label="What you said"
              />
              <button
                type="button"
                className="mic"
                onClick={mic.toggle}
                aria-pressed={mic.listening}
                aria-label={mic.listening ? 'Stop listening' : 'Speak'}
              >
                <Mic size={18} />
              </button>
            </div>
            {(mic.interim || status) && (
              <p className="pane-note" role="status">
                {mic.interim || status}
              </p>
            )}
            <button type="button" className="btn wide" onClick={place} disabled={!draft.trim()}>
              Place on page
            </button>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
