// Which notebooks and chapters stand folded on this device, in the contents and in the sidebar apart. And how a
// notebook shows its pages: as pictures, or as contents. And which one was asked for from outside the library.
import { useSyncExternalStore } from 'react'

const KEY = 'devboard:folded',
  VIEW = 'devboard:shelf-view'
const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null // private mode
  }
}
const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* private mode */
  }
}
let folded: ReadonlySet<string> = new Set((read(KEY) ?? '').split(' ').filter(Boolean))
export type ShelfView = 'pictures' | 'contents'
let view: ShelfView = read(VIEW) === 'contents' ? 'contents' : 'pictures'
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}
const tell = () => {
  for (const l of listeners) l()
}
/** A new object each time, so one place can be asked for twice. */
let visit: { id: string | null } | null = null
export const useVisit = () => useSyncExternalStore(subscribe, () => visit)
/** Open the library at this notebook; null is its first page. */
export const visitShelf = (id: string | null): void => {
  visit = { id }
  tell()
}
export const visitOver = (): void => {
  visit = null
}

export type Where = 'side' | 'contents'
export const useFolded = (): ReadonlySet<string> => useSyncExternalStore(subscribe, () => folded)
export const fold = (where: Where, ids: readonly string[], shut: boolean): void => {
  const next = new Set(folded)
  for (const id of ids) {
    if (shut) next.add(`${where}:${id}`)
    else next.delete(`${where}:${id}`)
  }
  folded = next
  write(KEY, [...next].join(' '))
  tell()
}
export const useShelfView = (): ShelfView => useSyncExternalStore(subscribe, () => view)
export const setShelfView = (v: ShelfView): void => {
  view = v
  write(VIEW, v)
  tell()
}
