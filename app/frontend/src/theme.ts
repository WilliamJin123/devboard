// Light or dark: as the device says, until the person picks one. Excalidraw's own key (⌥⇧D) counts as a pick.
import { useSyncExternalStore } from 'react'
import { cross } from './motion'

export type Theme = 'light' | 'dark'
export type Look = Theme | 'auto'
const KEY = 'excalidraw-canvas-theme'
const system = window.matchMedia('(prefers-color-scheme: dark)')
const kept = (): Look => {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved === 'light' || saved === 'dark') return saved
  } catch {
    /* private mode */
  }
  return 'auto'
}
let look = kept()
const listeners = new Set<() => void>()
const resolved = (): Theme => (look === 'auto' ? (system.matches ? 'dark' : 'light') : look)
const show = () => {
  document.documentElement.dataset.theme = resolved()
  for (const l of listeners) l()
}
system.addEventListener('change', show)
document.documentElement.dataset.theme = resolved()

const choose = (next: Look): void => {
  if (next === look) return
  const was = resolved()
  look = next
  try {
    if (next === 'auto') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, next)
  } catch {
    /* private mode */
  }
  if (resolved() === was) show()
  else cross('look', show)
}
const listen = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}
export const useTheme = () => ({
  theme: useSyncExternalStore(listen, resolved),
  look: useSyncExternalStore(listen, () => look),
  choose,
})
