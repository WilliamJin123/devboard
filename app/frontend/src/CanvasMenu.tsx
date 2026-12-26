// A long press or a right click on the canvas: Excalidraw's menu in our look, with rows a finger can hit. Excalidraw has
// no prop for it. So its own menu stays in the page, hidden by css, and says which rows apply; a tap on one of ours
// clicks the one behind it. What it offers and we do not know shows under More in its own words.
import { Menu } from '@base-ui/react/menu'
import type { AppState, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { Fragment, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useBoard } from './board'
import { focusCanvas, hand } from './hand'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Clipboard,
  Copy,
  CopyPlus,
  Grid,
  Group,
  Layers,
  ListPlus,
  Lock,
  LockOpen,
  Magnet,
  More,
  Scan,
  Trash,
  Ungroup,
} from './icons'
import { DEVICE } from './names'
import { copyPicked } from './place'
import { holdPoint } from './reach'
import { PHONE } from './tune'
import { type Point, toScreen, viewCentre } from './view'

const OFF_PX = 8 // from the finger to the menu
const EDGE_PX = 12 // from the menu to the window's side
const FOLD_PX = 4 // from a row to the menu it opens
// A phone has no room beside a finger, nor beside a menu: the menu opens under the finger, a fold over the menu
// with a row to go back.
const narrow = () => window.innerWidth <= PHONE

// Excalidraw's rows by their fixed names, in our words and order.
const ORDER = {
  bringToFront: 'To front',
  bringForward: 'Forward',
  sendBackward: 'Backward',
  sendToBack: 'To back',
}
const REST: Record<string, string> = {
  cut: 'Cut',
  copyStyles: 'Copy style',
  pasteStyles: 'Paste style',
  wrapSelectionInFrame: 'Frame',
  flipHorizontal: 'Flip across',
  flipVertical: 'Flip down',
  hyperlink: 'Link',
  copyElementLink: 'Copy link',
  addToLibrary: 'Add to library',
  copyAsPng: 'Copy as PNG',
  copyAsSvg: 'Copy as SVG',
}

type Row = { name: string; words: string; keys: string; on: boolean }
type State = AppState['contextMenu']
type Opened = {
  menu: State
  at: Point
  rows: Row[]
  thing: boolean
  locked: boolean
  picked: Pick<AppState, 'selectedElementIds' | 'selectedGroupIds' | 'editingGroupId'>
}

const pickKeys = ({ key, code, metaKey, ctrlKey, altKey, shiftKey }: KeyboardEvent) => ({
  key,
  code,
  metaKey,
  ctrlKey,
  altKey,
  shiftKey,
})

const behind = () => [...document.querySelectorAll<HTMLElement>('.excalidraw .context-menu > li')]
const offered = (): Row[] =>
  behind().map(li => ({
    name: li.dataset.testid ?? '',
    words: li.querySelector('.context-menu-item__label')?.textContent ?? '',
    keys: li.querySelector('kbd')?.textContent ?? '',
    on: !!li.querySelector('.checkmark'),
  }))

function readMenu(api: ExcalidrawImperativeAPI): Opened {
  const s = api.getAppState()
  const { selectedElementIds, selectedGroupIds, editingGroupId } = s
  const rows = offered()
  return {
    menu: s.contextMenu,
    at: { x: (s.contextMenu?.left ?? 0) + s.offsetLeft, y: (s.contextMenu?.top ?? 0) + s.offsetTop },
    rows,
    thing: rows.some(r => r.name === 'copy'),
    locked: api.getSceneElements().some(e => selectedElementIds[e.id] && e.locked),
    picked: { selectedElementIds, selectedGroupIds, editingGroupId },
  }
}

/** The same menu for what is picked, from a button. */
export function openCanvasMenu(api: ExcalidrawImperativeAPI): void {
  const at = toScreen(api, { ...holdPoint(api, viewCentre(api)), w: 0, h: 0 })
  document
    .querySelector('canvas.interactive')
    ?.dispatchEvent(new MouseEvent('contextmenu', { clientX: at.x, clientY: at.y, bubbles: true, cancelable: true }))
}

function Fold({ icon, words, children }: { icon: ReactNode; words: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <Menu.SubmenuRoot open={open} onOpenChange={setOpen}>
      <Menu.SubmenuTrigger className="menu-row">
        {icon} {words}
        <ChevronRight size={15} className="menu-more" />
      </Menu.SubmenuTrigger>
      <Menu.Portal>
        <Menu.Positioner
          className="over canvas-menu"
          sideOffset={FOLD_PX}
          collisionPadding={EDGE_PX}
          collisionAvoidance={narrow() ? { side: 'shift' } : undefined}
        >
          <Menu.Popup className="menu small">
            {narrow() && (
              <Menu.Item className="menu-row" closeOnClick={false} onClick={() => setOpen(false)}>
                <ChevronLeft size={18} /> Back
              </Menu.Item>
            )}
            {children}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.SubmenuRoot>
  )
}

export function CanvasMenu({ api }: { api: ExcalidrawImperativeAPI }) {
  const [it, setIt] = useState<Opened | null>(null) // stays while the menu fades
  const [open, setOpen] = useState(false)
  const { page } = useBoard()

  // Another session can turn the page under the menu, and a thing there may have the same id.
  // biome-ignore lint/correctness/useExhaustiveDependencies: each page, not each render
  useEffect(() => {
    setOpen(false)
    if (api.getAppState().contextMenu) api.updateScene({ appState: { contextMenu: null } as AppState })
  }, [page])

  // before Touch.tsx listens: it keeps a second finger and a palm from everyone after it
  useLayoutEffect(() => {
    let seen: State = null
    const read = () => {
      const { contextMenu } = api.getAppState()
      if (!contextMenu || contextMenu === seen) return
      seen = contextMenu
      setIt(readMenu(api))
      setOpen(true)
    }
    const outside = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.closest('.canvas-menu')) return
      setOpen(false)
      if (api.getAppState().contextMenu) api.updateScene({ appState: { contextMenu: null } as AppState })
    }
    const turned = () => setOpen(false) // the iPad turned: the point it hangs on is elsewhere
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('resize', turned)
    const off = api.onChange(read)
    return () => {
      off()
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('resize', turned)
    }
  }, [api])

  // On the window, from the moment the menu shows: the focus comes into it a little later, and a key pressed before that
  // would go to the canvas under an open menu.
  const pressed = useRef<((e: KeyboardEvent) => void) | null>(null)
  useLayoutEffect(() => {
    if (!open) return
    const hear = (e: KeyboardEvent) => pressed.current?.(e)
    window.addEventListener('keydown', hear, true)
    return () => window.removeEventListener('keydown', hear, true)
  }, [open])

  if (!it) return null
  const left = new Set(it.rows.map(r => r.name)) // what no row of ours has yet
  // The lift of the finger, and a press beside Excalidraw's hidden menu, may have changed both: put them back.
  const again = () => flushSync(() => api.updateScene({ appState: { ...it.picked, contextMenu: it.menu } as AppState }))
  const act = (name: string) => {
    again()
    behind()
      .find(li => li.dataset.testid === name)
      ?.click()
  }
  // Excalidraw pastes where it last saw the pointer
  const paste = () => {
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: it.at.x, clientY: it.at.y }))
    act('paste')
  }
  // The keys the rows name work here too: the canvas gets them, and the menu goes.
  const leave = () => {
    // at once, so the menu hears nothing of a key that is then sent to the canvas
    flushSync(() => {
      api.updateScene({ appState: { contextMenu: null } as AppState })
      setOpen(false)
    })
    focusCanvas()
  }
  pressed.current = e => {
    const inMenu = e.target instanceof Element && !!e.target.closest('.canvas-menu')
    if (e.key === 'Escape' && !inMenu) {
      e.preventDefault()
      e.stopPropagation()
      return leave()
    }
    const chord = e.metaKey || e.ctrlKey || e.altKey || e.shiftKey
    if (!(e.key === 'Delete' || e.key === 'Backspace' || (chord && e.key.length === 1))) return
    e.stopPropagation()
    again()
    leave()
    // the browser itself sends the canvas a copy, a cut or a paste
    if ((e.metaKey || e.ctrlKey) && 'cxv'.includes(e.key.toLowerCase())) return
    e.preventDefault()
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', { ...pickKeys(e), bubbles: true, cancelable: true }),
    )
  }
  const inside = (r: Row, icon: ReactNode, words: string) => (
    <>
      {icon} {words}
      {r.on && <Check size={18} className="menu-end" />}
      {DEVICE === 'computer' && r.keys && !r.on && <kbd className="menu-end">{r.keys}</kbd>}
    </>
  )
  const row = (name: string, icon: ReactNode, words: string, does = () => act(name), bad = false) => {
    const r = it.rows.find(x => x.name === name)
    if (!r) return null
    left.delete(name)
    return (
      <Menu.Item className={`menu-row${bad ? ' bad' : ''}`} onClick={does}>
        {inside(r, icon, words)}
      </Menu.Item>
    )
  }
  const fold = (icon: ReactNode, words: string, rows: [string, string][]) => {
    const here = rows.filter(([name]) => left.delete(name))
    return (
      here.length > 0 && (
        <Fold icon={icon} words={words}>
          {here.map(([name, text]) => (
            <Fragment key={name}>{row(name, null, text)}</Fragment>
          ))}
        </Fold>
      )
    )
  }
  const lock = it.locked
    ? row('toggleElementLock', <LockOpen size={18} />, 'Unlock')
    : row('toggleElementLock', <Lock size={18} />, 'Lock')
  const duplicate = () => {
    again()
    api.updateScene({ appState: { contextMenu: null } as AppState })
    copyPicked(api)
  }
  const more = () => {
    const known = Object.entries(REST)
    const others = it.rows.filter(r => !(r.name in REST)).map(r => [r.name, r.words] as [string, string])
    return fold(<More size={18} />, 'More', [...known, ...others])
  }
  const onThing = () => (
    <>
      {row('copy', <Copy size={18} />, 'Copy')}
      {row('paste', <Clipboard size={18} />, 'Paste', paste)}
      {row('duplicateSelection', <CopyPlus size={18} />, 'Duplicate', duplicate)}
      {row('group', <Group size={18} />, 'Group')}
      {row('ungroup', <Ungroup size={18} />, 'Ungroup')}
      {DEVICE === 'iPad' && (
        <Menu.Item className="menu-row" onClick={gather}>
          <ListPlus size={18} /> Select more
        </Menu.Item>
      )}
      {fold(<Layers size={18} />, 'Order', Object.entries(ORDER))}
      {lock}
    </>
  )
  // the Select tool for good, not a finger's for now; what is picked stays picked
  const gather = () => {
    again()
    hand.held = null
    api.setActiveTool({ type: 'selection' })
    api.updateScene({ appState: { contextMenu: null } as AppState })
  }
  const body = () => {
    if (!it.thing)
      return (
        <>
          {row('paste', <Clipboard size={18} />, 'Paste', paste)}
          {row('selectAll', <Scan size={18} />, 'Select all')}
          {row('objectsSnapMode', <Magnet size={18} />, 'Guides')}
          {row('gridMode', <Grid size={18} />, 'Grid')}
          {row('unlockAllElements', <LockOpen size={18} />, 'Unlock all')}
          {more()}
        </>
      )
    if (it.locked)
      return (
        <>
          {lock}
          {row('copy', <Copy size={18} />, 'Copy')}
          {more()}
        </>
      )
    const first = onThing()
    // Delete is no row for More
    const bin = row('deleteSelectedElements', <Trash size={18} />, 'Delete', undefined, true)
    return (
      <>
        {first}
        {more()}
        {bin && <Menu.Separator className="menu-gap" />}
        {bin}
      </>
    )
  }
  return (
    <Menu.Root
      modal={false}
      open={open}
      onOpenChange={(to, e) => {
        if (to) return
        setOpen(false)
        if (e.reason === 'escape-key') {
          api.updateScene({ appState: { contextMenu: null } as AppState })
          focusCanvas()
        }
      }}
    >
      <Menu.Portal>
        <Menu.Positioner
          className="over canvas-menu"
          anchor={{ getBoundingClientRect: () => new DOMRect(it.at.x, it.at.y, 0, 0) }}
          side={narrow() ? 'bottom' : 'right'}
          align="start"
          sideOffset={OFF_PX}
          collisionPadding={EDGE_PX}
        >
          <Menu.Popup className="menu" finalFocus={false}>
            {body()}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  )
}
