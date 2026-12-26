// How close the page is. A pinch does it; this shows it and gets back to the whole page. Guides have their switch here
// too. The canvas's own menu and the way back when he is lost come along: unlike the button, a phone has them.
import { Menu } from '@base-ui/react/menu'
import type { AppState, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { CanvasMenu } from './CanvasMenu'
import { setGuides, useGuides } from './guides'
import { Check } from './icons'
import { Lost } from './Lost'
import { useCanvas } from './useCanvas'
import { fitView, viewCentre } from './view'

export function Zoom({ api }: { api: ExcalidrawImperativeAPI }) {
  const c = useCanvas(api)
  const guides = useGuides(api)
  const actual = () => {
    const at = viewCentre(api)
    const { width, height } = api.getAppState()
    api.updateScene({
      appState: { zoom: { value: 1 }, scrollX: width / 2 - at.x, scrollY: height / 2 - at.y } as AppState,
    })
  }
  const whole = () => api.updateScene({ appState: fitView(api.getSceneElements(), api) as AppState })
  return (
    <>
      <Menu.Root modal={false}>
        <Menu.Trigger className="bar-group zoom" aria-label={`Zoom, ${c?.zoom ?? 100} percent`}>
          {c?.zoom ?? 100}%
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner className="over" side="top" align="start" sideOffset={8} collisionPadding={12}>
            <Menu.Popup className="menu small" finalFocus={false}>
              <Menu.Item className="menu-row" onClick={whole}>
                Whole page
              </Menu.Item>
              <Menu.Item className="menu-row" onClick={actual}>
                Actual size
              </Menu.Item>
              <Menu.Separator className="menu-gap" />
              <Menu.CheckboxItem className="menu-row" checked={guides} onCheckedChange={on => setGuides(api, on)}>
                Guides <Check size={18} className="menu-end tick" />
              </Menu.CheckboxItem>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      <Lost api={api} />
      <CanvasMenu api={api} />
    </>
  )
}
