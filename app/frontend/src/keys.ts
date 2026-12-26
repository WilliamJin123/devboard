// Excalidraw hears keys only while the focus is in its own box, and a clicked button keeps the focus in Chrome. So a
// click on our tools and panels gives it back: ⌘Z and ⌘A work right after a style is picked. Tab and Enter stay put.
const OURS = '.tools, .sel-bar, .sw-row, .ends, .text-styles, .cp-row'

export function keysToCanvas(): () => void {
  const back = (e: MouseEvent) => {
    const button = e.target instanceof Element ? e.target.closest('button') : null
    // no detail: pressed from the keyboard. A menu keeps the focus itself.
    if (!e.detail || !button?.closest(OURS) || button.ariaHasPopup || button !== document.activeElement) return
    document.querySelector<HTMLElement>('.excalidraw-container')?.focus({ preventScroll: true })
  }
  window.addEventListener('click', back)
  return () => window.removeEventListener('click', back)
}
