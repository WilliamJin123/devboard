// Local patch: a bar over the selection. Words get their font and size; everything gets a copy and the bin, each one
// undo step. Hidden while a shape is drawn, moved, resized or rotated. While words are typed only the font and size stay.
import { Popover } from '@base-ui/react/popover'
import { CaptureUpdateAction, getCommonBounds, newElementWith } from '@excalidraw/excalidraw'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { useEffect, useState } from 'react'
import { CopyPlus, Minus, Plus, Trash } from './icons'
import { ListMenu } from './ListMenu'
import { type Align, FONTS, nextSize, setLetters, wordsPicked } from './letters'
import { kindNow } from './listing'
import type { Kind } from './lists'
import { copyPicked, withPicked } from './place'
import { Typed } from './Slide'
import { ONE_ROW, PHONE, TEXT_MAX, TEXT_MIN, TEXT_STYLES } from './tune'
import { fontName } from './utils/fonts'
import { type Box, toScreen } from './view'

type Bar = {
  box: Box
  low: number
  ends: boolean
  typing: boolean
  font: number | null
  size: number | null
  words: boolean
  list: Kind | null
  align: Align | null
}

const [ROW, TWO_ROWS] = [48, 92] // px high; the bar takes two rows where its buttons would get too small
const NARROW = 456 // px wide, as in look.css
// px from the selection: from words being typed; from a line, whose ends have handles; over the handle that turns a
// shape; under it
const [GAP, LINE_GAP, TURN_GAP, UNDER_GAP] = [14, 24, 48, 28]

const same = <T,>(xs: T[]): T | null => (xs.every(x => x === xs[0]) ? (xs[0] ?? null) : null)

function barFor(api: ExcalidrawImperativeAPI): Bar | null {
  const s = api.getAppState()
  if (s.newElement || s.selectedElementsAreBeingDragged || s.isResizing || s.isRotating || s.viewModeEnabled)
    return null
  if (s.selectionElement) return null
  const typing = !!s.editingTextElement
  const words = wordsPicked(api)
  const els = typing ? words : api.getSceneElements().filter(e => s.selectedElementIds[e.id])
  const [only] = els
  if (!only) return null
  const [x1, y1, x2, y2] = getCommonBounds(els)
  const h = window.innerHeight
  const view = window.visualViewport // less than the window while the keyboard is up
  return {
    // the foot of the free part of the page: over the pager, and the tools of a narrow page
    low: Math.min(h - (window.innerWidth <= PHONE ? 176 : 76), view ? view.offsetTop + view.height - 8 : h),
    box: toScreen(api, { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }),
    // a straight line has handles on its ends only
    ends: els.length === 1 && 'points' in only && only.points.length === 2,
    typing,
    font: same(words.map(w => w.fontFamily)),
    size: same(words.map(w => Math.round(w.fontSize))),
    words: words.length > 0,
    list: kindNow(api),
    align: same(words.map(w => w.textAlign as Align)),
  }
}

// Over the selection; under it when the bars at the top leave no room; else low on the page, near the thumb.
function placeOf({ box, low, ends, typing, words }: Bar) {
  const w = window.innerWidth
  const rows = words && !typing && w < NARROW
  const height = rows ? TWO_ROWS : ROW
  const half = Math.min(w / 2 - 8, typing || rows ? 170 : words ? 220 : 50)
  const left = Math.min(w - 8 - half, Math.max(8 + half, box.x + box.w / 2))
  const roof = w >= ONE_ROW || w <= PHONE ? 76 : 132
  const near = typing ? GAP : ends ? LINE_GAP : null
  const last = low - height
  const over = box.y - (near ?? TURN_GAP) - height
  if (over >= roof) return { left, top: Math.min(over, last) }
  const under = box.y + box.h + (near ?? UNDER_GAP)
  return { left, top: Math.min(Math.max(roof, under), last) }
}

// What stays lets go of what is binned: its frame, the shape an arrow is tied to, the arrows a shape holds.
function letGo(e: ExcalidrawElement, gone: Set<string>): ExcalidrawElement {
  const patch: Record<string, unknown> = {}
  if (e.frameId && gone.has(e.frameId)) patch.frameId = null // locked, in a frame that goes
  if (e.boundElements?.some(b => gone.has(b.id))) patch.boundElements = e.boundElements.filter(b => !gone.has(b.id))
  if (e.type === 'arrow') {
    if (e.startBinding && gone.has(e.startBinding.elementId)) patch.startBinding = null
    if (e.endBinding && gone.has(e.endBinding.elementId)) patch.endBinding = null
  }
  return Object.keys(patch).length ? newElementWith(e, patch) : e
}

export function SelectionBar({ api, flush }: { api: ExcalidrawImperativeAPI | null; flush: () => Promise<void> }) {
  const [bar, setBar] = useState<Bar | null>(null)
  const [sizing, setSizing] = useState(false)

  useEffect(() => {
    if (!api) return
    const read = () => {
      const next = barFor(api)
      setBar(prev => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
    }
    read()
    const off = api.onChange(read)
    window.visualViewport?.addEventListener('resize', read)
    return () => {
      off()
      window.visualViewport?.removeEventListener('resize', read)
    }
  }, [api])

  if (!api || !bar) return null
  // a button edit has no canvas touch, so autosave would wait; save now
  const then = (work: void | Promise<void>) => void Promise.resolve(work).then(flush)
  const remove = () => {
    const goes = withPicked(api)
    const gone = new Set(api.getSceneElements().flatMap(e => (goes(e) ? e.id : [])))
    api.updateScene({
      elements: api
        .getSceneElementsIncludingDeleted()
        .map(e => (gone.has(e.id) ? newElementWith(e, { isDeleted: true }) : e.isDeleted ? e : letGo(e, gone))),
      appState: { selectedElementIds: {}, selectedGroupIds: {} },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    })
  }
  const { size } = bar
  const step = (by: 1 | -1) => (
    <button
      type="button"
      className="bar-btn"
      aria-label={by > 0 ? 'Bigger' : 'Smaller'}
      disabled={size !== null && nextSize(size, by) === size}
      onClick={() => then(setLetters(api, { by }))}
    >
      {by > 0 ? <Plus size={18} /> : <Minus size={18} />}
    </button>
  )

  return (
    <div
      className={`bar-group sel-bar${bar.words && !bar.typing ? ' full' : ''}`}
      role="toolbar"
      aria-label="Selection"
      style={placeOf(bar)}
      onPointerDown={e => e.stopPropagation()}
      // the words being typed keep the keyboard
      onMouseDown={e => e.target instanceof HTMLInputElement || e.preventDefault()}
    >
      {bar.words && (
        <>
          {FONTS.map(([font, name]) => (
            <button
              key={font}
              type="button"
              className="bar-btn font"
              style={{ fontFamily: `"${fontName(font)}"` }}
              aria-label={name}
              title={name}
              aria-pressed={bar.font === font}
              onClick={() => then(setLetters(api, { fontFamily: font }))}
            >
              Aa
            </button>
          ))}
          <hr />
          {step(-1)}
          <Popover.Root open={sizing} onOpenChange={setSizing}>
            <Popover.Trigger
              className={`bar-btn size${size === null ? ' differs' : ''}`}
              aria-label={`Text size, ${size ?? 'mixed'}`}
              title="Text size"
            >
              {size ?? 'Mixed'}
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Positioner className="over" side="top" sideOffset={10} collisionPadding={12}>
                {/* the words being typed keep the keyboard */}
                <Popover.Popup className="menu small text-menu" initialFocus={false} finalFocus={false}>
                  {TEXT_STYLES.map(([name, at]) => (
                    <button
                      key={name}
                      type="button"
                      className="menu-row"
                      aria-pressed={size === at}
                      onClick={() => {
                        setSizing(false)
                        then(setLetters(api, { fontSize: at }))
                      }}
                    >
                      <span className={`t-${name.toLowerCase()}`}>{name}</span>
                      <small>{at}</small>
                    </button>
                  ))}
                  {!bar.typing && (
                    <div className="text-any">
                      Size
                      <Typed
                        label="Text size"
                        value={size}
                        min={TEXT_MIN}
                        max={TEXT_MAX}
                        step={1}
                        // on a touch screen the keyboard would come up over the page
                        autoFocus={window.matchMedia('(pointer: fine)').matches}
                        done={fontSize => then(setLetters(api, { fontSize }))}
                        onDone={() => setSizing(false)}
                      />
                    </div>
                  )}
                </Popover.Popup>
              </Popover.Positioner>
            </Popover.Portal>
          </Popover.Root>
          {step(1)}
          <ListMenu api={api} kind={bar.list} align={bar.align} then={then} />
          {!bar.typing && <hr className="break" />}
        </>
      )}
      {!bar.typing && (
        <>
          <button
            type="button"
            className="bar-btn"
            aria-label="Duplicate"
            title="Duplicate"
            onClick={() => then(copyPicked(api))}
          >
            <CopyPlus size={19} />
          </button>
          <button
            type="button"
            className="bar-btn bin"
            aria-label="Delete selected"
            title="Delete"
            onClick={() => then(remove())}
          >
            <Trash size={19} />
          </button>
        </>
      )}
    </div>
  )
}
