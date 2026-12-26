// The tools, in one bar: move the page, pick, pens, shapes, what can be added, then the ink. A color tapped with no pen in hand
// picks the pen up in that color. Excalidraw's own bar is hidden; its tools and keys do the work.
import { Menu } from '@base-ui/react/menu'
import { Popover } from '@base-ui/react/popover'
import type { AppState, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { type RefObject, useEffect, useRef, useState } from 'react'
import { Eraser } from './Eraser'
import { restyle } from './edits'
import { focusCanvas, hand, keepKeys, lent, type ToolType } from './hand'
import {
  AppWindow,
  Arrow,
  Circle,
  Diamond,
  EyeOff,
  Frame,
  Hand,
  Highlighter,
  Image,
  LayoutGrid,
  Mic,
  Pen as PenIcon,
  Plus,
  Pointer,
  Search,
  Shapes,
  Slash,
  Square,
  Type,
  WriteText,
} from './icons'
import { followInk, inkState, type Pen, penNow, takeUp } from './ink'
import { DEVICE } from './names'
import { ShapeTile } from './PickTile'
import { type Drop, placeShape } from './place'
import { atHand, type ShapeName } from './shapes'
import { canDictate } from './speech'
import { MARKER_COLORS, PEN_COLORS } from './tune'
import { useCanvas } from './useCanvas'
import { useReader } from './Write'

export type Panel = 'shapes' | 'icons' | 'voice' | 'scratch' | null

const FORMS = [
  ['rectangle', Square, 'Box'],
  ['ellipse', Circle, 'Circle'],
  ['diamond', Diamond, 'Diamond'],
  ['line', Slash, 'Line'],
] as const
type Form = (typeof FORMS)[number][0]
const isForm = (t: string): t is Form => FORMS.some(([s]) => s === t)
const DRAWN = new Set<string>([
  'rectangle',
  'ellipse',
  'diamond',
  'line',
  'arrow',
  'text',
  'frame',
  'embeddable',
  'image',
])
const COLOR_WORDS: Record<string, string> = {
  '#1e1e1e': 'Black',
  '#e03131': 'Red',
  '#1971c2': 'Blue',
  '#2f9e44': 'Green',
  '#f08c00': 'Orange',
  '#ffd43b': 'Yellow',
  '#69db7c': 'Green',
  '#4dabf7': 'Blue',
  '#f783ac': 'Pink',
  '#ffa94d': 'Orange',
}

// Drawn with the Pencil, a shape hands back to the pen: the next stroke writes. Drawn with a finger on an iPad it stays
// selected, and the Pencil still writes. With a mouse Excalidraw's own rule stays (the shape is selected).
function useBackToPen(api: ExcalidrawImperativeAPI) {
  useEffect(() => {
    let was: ToolType = api.getAppState().activeTool.type
    let owed = false
    return api.onChange(() => {
      followInk(api)
      const s = api.getAppState()
      const tool = s.activeTool.type
      if (tool !== was) {
        owed =
          tool === 'selection' &&
          DRAWN.has(was) &&
          hand.held === null &&
          (hand.last === 'pen' || (hand.last === 'touch' && DEVICE === 'iPad'))
        was = tool
      }
      if (!owed || s.newElement || s.multiElement || s.editingTextElement || s.selectedElementsAreBeingDragged) return
      owed = false
      setTimeout(() => {
        if (api.getAppState().activeTool.type !== 'selection' || api.getAppState().editingTextElement) return
        if (hand.last === 'pen') takeUp(api, penNow())
        else lent.pen?.()
      }, 0)
    })
  }, [api])
}

export function Tools(props: {
  api: ExcalidrawImperativeAPI
  open: (p: Panel) => void
  styleOpen: boolean
  setStyleOpen: (on: boolean) => void
  plus: RefObject<HTMLButtonElement>
  connected: boolean
}) {
  const { api } = props
  const c = useCanvas(api)
  const reads = useReader(props.connected)
  const [shapesOpen, setShapesOpen] = useState(false)
  const styleButton = useRef<HTMLButtonElement>(null)
  useBackToPen(api)
  // On a device with a Pencil the page opens ready to write.
  useEffect(() => {
    if (DEVICE === 'iPad') takeUp(api, 'pen')
    else api.updateScene({ appState: inkState() as AppState })
  }, [api])
  // the style panel is Excalidraw's own; it opens under this button
  useEffect(() => {
    if (!props.styleOpen) return
    const place = () => {
      const r = styleButton.current?.getBoundingClientRect()
      if (r) document.documentElement.style.setProperty('--style-x', `${Math.round(r.left + r.width / 2)}px`)
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [props.styleOpen])
  useEffect(keepKeys, [])
  // Find takes its place
  const { styleOpen, setStyleOpen } = props
  useEffect(() => {
    if (styleOpen) return api.onChange((_, s) => s.openSidebar && setStyleOpen(false))
  }, [api, styleOpen, setStyleOpen])
  if (!c) return null

  const { tool } = c
  const pick = (type: ToolType) => {
    if (DRAWN.has(type) && penNow() === 'marker') takeUp(api, 'pen')
    hand.held = null
    api.setActiveTool({ type } as Parameters<ExcalidrawImperativeAPI['setActiveTool']>[0])
  }
  const place = (name: ShapeName, at?: Drop) => {
    setShapesOpen(false)
    void placeShape(api, name, at)
  }
  const pen = (which: Pen) => {
    // again on the pen in hand: its width and opacity
    if (tool === 'freedraw' && penNow() === which) return props.setStyleOpen(!props.styleOpen)
    takeUp(api, which)
  }
  const dip = (color: string) => {
    if (c.picked) return restyle(api, {}, { strokeColor: color })
    if (tool === 'freedraw') return takeUp(api, penNow(), color)
    if (DRAWN.has(tool)) return api.updateScene({ appState: { currentItemStrokeColor: color } as AppState })
    takeUp(api, penNow(), color)
  }
  const colors: readonly string[] = c.pen === 'marker' ? MARKER_COLORS : PEN_COLORS
  const is = (t: string) => (tool === t ? true : undefined)

  return (
    <div className="bar-group tools" role="toolbar" aria-label="Tools">
      <button
        type="button"
        className="bar-btn hand-btn"
        aria-label="Hand"
        aria-pressed={!!is('hand')}
        title="Move around  H, or hold Space"
        onClick={() => pick('hand')}
      >
        <Hand size={20} />
      </button>
      <button
        type="button"
        className="bar-btn"
        aria-label="Select"
        aria-pressed={!!is('selection')}
        title="Select  V"
        onClick={() => pick('selection')}
      >
        <Pointer size={20} />
      </button>
      <button
        type="button"
        className="bar-btn"
        aria-label="Pen"
        aria-pressed={!!is('freedraw') && penNow() === 'pen'}
        title="Pen  P"
        onClick={() => pen('pen')}
      >
        <PenIcon size={20} />
      </button>
      <button
        type="button"
        className="bar-btn"
        aria-label="Highlighter"
        aria-pressed={!!is('freedraw') && penNow() === 'marker'}
        title="Highlighter"
        onClick={() => pen('marker')}
      >
        <Highlighter size={20} />
      </button>
      <Eraser api={api} on={!!is('eraser')} take={() => pick('eraser')} />
      <hr />
      <Popover.Root
        open={shapesOpen}
        onOpenChange={setShapesOpen}
        onOpenChangeComplete={o => !o && !document.activeElement?.closest('.icon-panel') && focusCanvas()}
      >
        <Popover.Trigger className="bar-btn" aria-label="Shapes" aria-pressed={isForm(tool)} title="Shapes  R O D L">
          <Shapes size={20} />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner className="over" sideOffset={8} collisionPadding={12}>
            <Popover.Popup className="menu shape-menu" initialFocus={false} finalFocus={false} aria-label="Shapes">
              <div className="shape-forms">
                {FORMS.map(([s, Icon, word]) => (
                  <button
                    key={s}
                    type="button"
                    className="bar-btn"
                    aria-label={`Draw a ${word.toLowerCase()}`}
                    title={word}
                    aria-pressed={tool === s}
                    onClick={() => {
                      pick(s)
                      setShapesOpen(false)
                    }}
                  >
                    <Icon size={22} />
                  </button>
                ))}
              </div>
              <div className="icon-grid">
                {atHand().map(name => (
                  <ShapeTile key={name} name={name} onPick={place} />
                ))}
              </div>
              <button
                type="button"
                className="btn q wide"
                onClick={() => {
                  setShapesOpen(false)
                  props.open('shapes')
                }}
              >
                <Search size={18} /> All shapes
              </button>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
      <button
        type="button"
        className="bar-btn"
        aria-label="Arrow"
        aria-pressed={!!is('arrow')}
        title="Arrow  A"
        onClick={() => pick('arrow')}
      >
        <Arrow size={20} />
      </button>
      <button
        type="button"
        className="bar-btn"
        aria-label="Text"
        aria-pressed={!!is('text')}
        title="Text  T"
        onClick={() => pick('text')}
      >
        <Type size={20} />
      </button>
      {reads && (
        <button
          type="button"
          className="bar-btn write-btn"
          aria-label="Write text"
          aria-pressed={!!is('freedraw') && penNow() === 'write'}
          title={props.connected ? 'Write, and it turns into text' : 'Needs the Mac'}
          // the pen in hand is not taken away by a short break in the line
          disabled={!props.connected && penNow() !== 'write'}
          onClick={() => pen('write')}
        >
          <WriteText size={20} />
        </button>
      )}
      <Menu.Root modal={false}>
        <Menu.Trigger
          ref={props.plus}
          className="bar-btn"
          aria-label="Add"
          aria-pressed={['image', 'frame', 'embeddable'].includes(tool)}
          title="Add"
        >
          <Plus size={21} />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner className="over" sideOffset={8} collisionPadding={12}>
            <Menu.Popup className="menu" finalFocus={false}>
              <Menu.Item className="menu-row" onClick={() => pick('image')}>
                <Image size={18} /> Image
              </Menu.Item>
              <Menu.Item className="menu-row" onClick={() => props.open('icons')}>
                <LayoutGrid size={18} /> Icons
              </Menu.Item>
              {canDictate && (
                <Menu.Item className="menu-row" onClick={() => props.open('voice')}>
                  <Mic size={18} /> Voice text
                </Menu.Item>
              )}
              <Menu.Item className="menu-row" onClick={() => pick('frame')}>
                <Frame size={18} /> Frame
              </Menu.Item>
              <Menu.Item className="menu-row" onClick={() => pick('embeddable')}>
                <AppWindow size={18} /> Web page
              </Menu.Item>
              <Menu.Item className="menu-row" onClick={() => props.open('scratch')}>
                <EyeOff size={18} />
                <span>
                  Scratch area
                  <small>Claude never sees inside it</small>
                </span>
              </Menu.Item>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      <hr />
      <div className="ink" role="radiogroup" aria-label="Color">
        {colors.map((color, i) => (
          // biome-ignore lint/a11y/useSemanticElements: a swatch, not a dot in a form
          <button
            // by place, so a swatch eases to its new color when the pen changes
            // biome-ignore lint/suspicious/noArrayIndexKey: see above
            key={i}
            type="button"
            role="radio"
            aria-checked={c.color.toLowerCase() === color}
            aria-label={COLOR_WORDS[color] ?? color}
            className="dot"
            onClick={() => dip(color)}
          >
            <span style={{ background: color }} />
          </button>
        ))}
      </div>
      <button
        ref={styleButton}
        type="button"
        className="bar-btn stroke-btn"
        aria-label="Style"
        aria-expanded={props.styleOpen}
        title={c.words ? 'Font and style' : 'Width and style'}
        onClick={() => {
          if (!c.picked && !DRAWN.has(tool) && tool !== 'freedraw') takeUp(api, penNow())
          props.setStyleOpen(!props.styleOpen)
        }}
      >
        {c.words ? (
          <b className="aa">Aa</b>
        ) : (
          <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
            <path
              d="M4 17c3-9 6.500-9.500 9-4s6 4.500 9-4"
              stroke={c.color}
              strokeOpacity={c.opacity / 100}
              strokeWidth={Math.min(9, 1.4 + c.width * 1.1)}
            />
          </svg>
        )}
      </button>
    </div>
  )
}
