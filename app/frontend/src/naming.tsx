// A name that is edited where it stands. Menus anywhere start it; the field under the finger takes it.
import { type ReactNode, useRef, useState, useSyncExternalStore } from 'react'
import { useAboveKeyboard } from './aboveKeyboard'
import { cleanName, MAX_NAME, onlyFitting } from './names'
import { act, type PageNode } from './pages'

let editing: string | null = null
const listeners = new Set<() => void>()
/** `place` tells two fields of one page apart (its tile, the header). */
export const startNaming = (place: string | null, id = ''): void => {
  editing = place && `${place}:${id}`
  for (const l of listeners) l()
}
const useNaming = () =>
  useSyncExternalStore(
    l => {
      listeners.add(l)
      return () => {
        listeners.delete(l)
      }
    },
    () => editing,
  )

/** Is a name being typed there now? */
export const isNaming = (place: string): boolean => !!editing?.startsWith(`${place}:`)

let asked = 0
/** He asked to type a moment ago, with `openKeyboard`. */
export const wantsKeyboard = (): boolean => Date.now() - asked < 3000
/**
 * Call it in the tap itself. An iPad opens its keyboard only for a field that takes the focus inside a tap, and the
 * real field comes a moment later: an unseen one holds the keyboard open until then.
 */
export function openKeyboard(): void {
  asked = Date.now()
  const stand = document.createElement('input')
  stand.className = 'keyboard-first'
  stand.setAttribute('aria-hidden', 'true')
  stand.tabIndex = -1
  const sheet = [...document.querySelectorAll('[role="dialog"][data-open]')].at(-1) // a sheet lets no focus out
  ;(sheet ?? document.body).append(stand)
  stand.focus({ preventScroll: true })
  stand.onblur = () => stand.remove()
  setTimeout(() => stand.remove(), 3000)
}

export const useIsNaming = (place: string, id: string | undefined): boolean => useNaming() === `${place}:${id}`

/** A name that is edited where it stands, one tap away. */
export function NameButton(props: { node: PageNode; place: string; className?: string; children?: ReactNode }) {
  const { node, place, children } = props
  return (
    <button
      type="button"
      className={`name-tap ${props.className ?? ''}`}
      aria-label={`Rename ${node.name}`}
      onClick={() => {
        openKeyboard()
        startNaming(place, node.id)
      }}
    >
      {children ?? <span className="name">{node.name}</span>}
    </button>
  )
}

export function Name({ node, place, className }: { node: PageNode; place: string; className?: string }) {
  if (useIsNaming(place, node.id)) return <NameField node={node} className={className} />
  return (
    <span className={`name ${className ?? ''}`} title={node.name}>
      {node.name}
    </span>
  )
}

function NameField({ node, className }: { node: PageNode; className?: string }) {
  const field = useRef<HTMLInputElement>(null)
  const [was] = useState(node.name) // another device may rename it while the field is open
  useAboveKeyboard(field)
  const save = (typed: string) => {
    const name = cleanName(typed)
    if (name && name !== was) act(node.id, { do: 'rename', name })
    startNaming(null)
  }
  return (
    <span className={`name editing ${className ?? ''}`}>
      <input
        ref={field}
        // biome-ignore lint/a11y/noAutofocus: the person just asked to rename this
        autoFocus
        aria-label={`Name of ${node.name}`}
        defaultValue={node.name}
        maxLength={MAX_NAME}
        enterKeyHint="done"
        autoComplete="off"
        onFocus={e => e.currentTarget.select()}
        onClick={e => e.stopPropagation()}
        onPointerDown={e => e.stopPropagation()}
        onInput={e => onlyFitting(e.currentTarget)}
        onBlur={e => save(e.currentTarget.value)}
        onKeyDown={e => {
          e.stopPropagation()
          if (e.key === 'Enter') save(e.currentTarget.value)
          if (e.key === 'Escape') startNaming(null)
        }}
      />
    </span>
  )
}
