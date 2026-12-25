// A field low on the screen stays in sight: the keyboard of an iPad lies over the page and moves nothing itself.
import { type RefObject, useEffect } from 'react'

const GAP = 72 // between the field and the keyboard: the line under the name shows too
const KEYBOARD = 120 // px; less than this is Safari's own bar

/** While the field is there, its list scrolls, or its strip rises, until it stands clear of the keyboard. */
export function useAboveKeyboard(field: RefObject<HTMLElement>): void {
  useEffect(() => {
    const view = window.visualViewport
    const strip = field.current?.closest<HTMLElement>('.strip')
    const list = strip ? null : field.current?.closest<HTMLElement>('.lib-main, .lib-side')
    if (!view || !(strip || list)) return
    const clear = () => {
      const at = field.current?.getBoundingClientRect()
      const end = view.offsetTop + view.height
      const hidden = window.innerHeight - end
      if (!at || hidden < KEYBOARD || view.scale > 1.01) return
      if (strip) {
        const risen = Number.parseFloat(getComputedStyle(strip).translate.split(' ')[1] ?? '0')
        strip.style.translate = `0 ${Math.min(0, end - GAP - (at.bottom - risen))}px`
      } else if (list) {
        list.style.transition = 'none' // the room is there at once, and goes with the keyboard
        list.style.paddingBottom = `${hidden + GAP}px`
        const foot = list.querySelector<HTMLElement>('.lib-foot')?.offsetHeight // it stays at the end, over the rows
        const under = at.bottom + (foot ? foot + 16 : 0) + GAP - end
        if (under > 0) list.scrollBy({ top: under, behavior: 'smooth' })
      }
    }
    clear()
    const settled = window.setTimeout(clear, 400) // a tile made just now has moved to its place
    view.addEventListener('resize', clear)
    return () => {
      clearTimeout(settled)
      view.removeEventListener('resize', clear)
      strip?.style.removeProperty('translate')
      list?.style.removeProperty('transition')
      list?.style.removeProperty('padding-bottom')
    }
  }, [field])
}
