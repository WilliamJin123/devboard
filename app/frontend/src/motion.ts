// Changes that cross from one view to another, and tiles that come, go and move. Times and curves: notebook.css.
import autoAnimate from '@formkit/auto-animate'
import { type RefObject, useEffect, useRef } from 'react'
import { flushSync } from 'react-dom'

export const stillness = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** What crosses: a book's cover, the look (light, dark), a card or a bar that leaves. `settled`: tiles skip their entry. */
type Crossing = 'book' | 'look' | 'card' | 'bar'
const root = document.documentElement
let latest = 0
// The browser takes its picture of the old view before it makes the change. A tap in that time must not overtake it.
let unmade: (() => void) | null = null
export const catchUp = (): void => {
  const make = unmade
  unmade = null
  make?.()
}
// While the look fades the whole page is lifted, and a tap lands on the root: to a sheet that is a tap outside, and it
// would close. It is no tap at all.
for (const type of ['pointerdown', 'mousedown', 'touchstart', 'click'])
  window.addEventListener(
    type,
    e => root.dataset.cross === 'look' && e.target === root && e.stopImmediatePropagation(),
    true,
  )

/** Make the change and show it as one motion. A new change ends the motion of the one before. */
export function cross(what: Crossing, change: () => void, after: () => void = () => {}): void {
  catchUp()
  if (!document.startViewTransition || (what !== 'look' && stillness())) {
    delete root.dataset.cross
    change()
    after()
    return
  }
  const mine = ++latest
  root.dataset.cross = what
  const make = () => flushSync(change)
  unmade = make
  const t = document.startViewTransition(() => {
    if (unmade === make) catchUp()
  })
  t.ready.catch(() => {}) // a newer change took over
  void t.finished.finally(() => {
    if (mine !== latest) return
    after()
    root.dataset.cross = 'settled'
  })
}
/** The tiles are in place already: a sheet that carries them in, or a flight that just ended. */
export const settle = (): void => {
  root.dataset.cross = 'settled'
}
export const unsettle = (): void => {
  delete root.dataset.cross
}

const MOVE = 'cubic-bezier(.77, 0, .175, 1)'
const OUT = 'cubic-bezier(.23, 1, .32, 1)'
/** Tiles of this box shrink away, slide to their new place, or appear. Off while a long list is still filling. */
export function useTileMotion<T extends HTMLElement>(on: boolean, given?: RefObject<T>) {
  const own = useRef<T>(null)
  const ref = given ?? own
  useEffect(() => {
    if (!on || !ref.current) return
    const motion = autoAnimate(ref.current, (el, action, was, now) => {
      if (action === 'remove')
        return new KeyframeEffect(el, [{}, { opacity: 0, transform: 'scale(.9)' }], { duration: 160, easing: OUT })
      if (action === 'add')
        return new KeyframeEffect(el, [{ opacity: 0, transform: 'scale(.95)', filter: 'blur(3px)' }, {}], {
          duration: 200,
          easing: OUT,
        })
      const by = was && now ? `translate(${was.left - now.left}px, ${was.top - now.top}px)` : 'none'
      return new KeyframeEffect(el, [{ transform: by }, { transform: 'none' }], { duration: 240, easing: MOVE })
    })
    return () => motion.destroy?.()
  }, [on, ref])
  return ref
}
