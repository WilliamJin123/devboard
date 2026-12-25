// A new page asks for its name once, in a small field under the title. It is optional: the page has its day for a name
// already, and the first stroke on the page puts the field away.
import { Popover } from '@base-ui/react/popover'
import { useEffect, useRef, useState } from 'react'
import { Check } from './icons'
import { cleanName, MAX_NAME, onlyFitting } from './names'
import { startNaming, useIsNaming, wantsKeyboard } from './naming'
import { act, type PageNode } from './pages'

const LEAVES_MS = 7000 // nobody typed: it goes by itself

export function NewName({ page }: { page: PageNode | undefined }) {
  const asked = useIsNaming('new', page?.id)
  const field = useRef<HTMLInputElement>(null)
  const [keyboard, setKeyboard] = useState(false)
  const [was, setWas] = useState(asked)
  if (was !== asked) {
    // read once, as it opens: a page made with a swipe shows the field and leaves the keyboard down
    setWas(asked)
    if (asked) setKeyboard(wantsKeyboard())
  }
  const close = (keep: boolean) => {
    const name = cleanName(field.current?.value ?? '')
    if (keep && page && name && name !== page.name) act(page.id, { do: 'rename', name })
    startNaming(null)
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: one wait from the moment it opens
  useEffect(() => {
    if (!asked) return
    const timer = setTimeout(() => {
      if (document.activeElement !== field.current) close(true)
    }, LEAVES_MS)
    return () => clearTimeout(timer)
  }, [asked])
  return (
    <Popover.Root open={asked} onOpenChange={(open, e) => !open && close(e.reason !== 'escape-key')}>
      <Popover.Portal>
        <Popover.Positioner
          className="over"
          anchor={() => document.querySelector('.bar')} // the whole bar: on an upright iPad the tools are its second row
          side="bottom"
          align="start"
          sideOffset={8}
          collisionPadding={12}
        >
          <Popover.Popup
            className="menu new-name"
            aria-label="Name this page"
            initialFocus={keyboard ? field : false}
            finalFocus={false}
          >
            <form
              onSubmit={e => {
                e.preventDefault()
                close(true)
              }}
            >
              <input
                ref={field}
                aria-label="Name of the new page"
                placeholder={page?.name}
                maxLength={MAX_NAME}
                enterKeyHint="done"
                autoComplete="off"
                onInput={e => onlyFitting(e.currentTarget)}
                onKeyDown={e => e.stopPropagation()}
              />
              <button type="submit" className="bar-btn" aria-label="Save name">
                <Check size={20} />
              </button>
            </form>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
