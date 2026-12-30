// Lists, on the bar over the words: the kind, a level in or out, and which side the lines start at.
import { Popover } from '@base-ui/react/popover'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { useState } from 'react'
import { AlignCentre, AlignLeft, AlignRight, Bullets, Checks, IndentLess, IndentMore, Numbers } from './icons'
import { type Align, setLetters } from './letters'
import { setList, shift } from './listing'
import type { Kind } from './lists'

const KINDS = [
  ['bullet', 'Bullets', Bullets],
  ['number', 'Numbers', Numbers],
  ['check', 'Checkboxes', Checks],
] as const
const SIDES = [
  ['left', 'Align left', AlignLeft],
  ['center', 'Align center', AlignCentre],
  ['right', 'Align right', AlignRight],
] as const

type Props = {
  api: ExcalidrawImperativeAPI
  kind: Kind | null
  align: Align | null
  then: (work: void | Promise<void>) => void
}
export function ListMenu({ api, kind, align, then }: Props) {
  const [open, setOpen] = useState(false)
  const Now = KINDS.find(([k]) => k === kind)?.[2] ?? Bullets
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className="bar-btn" aria-label="Lists" title="Lists" aria-pressed={kind !== null}>
        <Now size={20} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className="over" side="top" sideOffset={10} collisionPadding={12}>
          {/* the words being typed keep the keyboard */}
          <Popover.Popup className="menu small text-menu list-menu" initialFocus={false} finalFocus={false}>
            {KINDS.map(([k, name, Icon]) => (
              <button
                key={k}
                type="button"
                className="menu-row"
                aria-pressed={kind === k}
                onClick={() => {
                  setOpen(false)
                  then(setList(api, k))
                }}
              >
                <Icon size={20} /> {name}
              </button>
            ))}
            <div className="list-more">
              <button type="button" className="bar-btn" title="Indent less" onClick={() => then(shift(api, -1))}>
                <IndentLess size={20} aria-label="Indent less" />
              </button>
              <button type="button" className="bar-btn" title="Indent more" onClick={() => then(shift(api, 1))}>
                <IndentMore size={20} aria-label="Indent more" />
              </button>
              <hr />
              {SIDES.map(([side, name, Icon]) => (
                <button
                  key={side}
                  type="button"
                  className="bar-btn"
                  title={name}
                  aria-pressed={align === side}
                  onClick={() => then(setLetters(api, { textAlign: side }))}
                >
                  <Icon size={20} aria-label={name} />
                </button>
              ))}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
