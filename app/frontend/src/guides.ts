// Guides: a thing that is moved lines up with the others, and a line shows it. Excalidraw's own snapping, but it forgets
// the choice on a reload; this device keeps it.
import type { AppState, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { useEffect, useState } from 'react'

const AT_FIRST = true // on a device that never chose
const KEY = 'guides'

const kept = (): boolean => {
  try {
    const was = localStorage.getItem(KEY)
    return was === null ? AT_FIRST : was === 'on'
  } catch {
    return AT_FIRST // private mode
  }
}
const keep = (on: boolean): void => {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off')
  } catch {
    /* private mode: until the page closes */
  }
}

export const setGuides = (api: ExcalidrawImperativeAPI, on: boolean): void =>
  api.updateScene({
    // Excalidraw has one or the other
    appState: (on
      ? { objectsSnapModeEnabled: true, gridModeEnabled: false }
      : { objectsSnapModeEnabled: false }) as AppState,
  })

/** Are they on? Also puts back what this device kept, and keeps each change, whoever made it (Option+S, a menu). */
export function useGuides(api: ExcalidrawImperativeAPI): boolean {
  const [on, setOn] = useState(kept)
  useEffect(() => {
    let was: { on: boolean; grid: boolean } | null = null
    let choice = kept()
    const read = () => {
      const s = api.getAppState()
      if (s.isLoading) return // Excalidraw's start would put its own setting over ours
      const now = { on: s.objectsSnapModeEnabled, grid: s.gridModeEnabled }
      if (!was || (was.grid && !now.grid && !now.on)) {
        if (choice !== now.on) setGuides(api, choice) // the grid took them away while it was on: not his choice
      } else if (now.on !== was.on && !now.grid) {
        choice = now.on
        keep(choice)
      }
      was = now
      setOn(now.on)
    }
    read()
    return api.onChange(read)
  }, [api])
  return on
}
