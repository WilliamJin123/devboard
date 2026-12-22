// A name that is edited where it stands. Menus anywhere start it; the field under the finger takes it.
import { useSyncExternalStore } from 'react'
import { cleanName, MAX_NAME, oddCharacter } from './names'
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

export const useIsNaming = (place: string, id: string | undefined): boolean => useNaming() === `${place}:${id}`

export function Name({ node, place, className }: { node: PageNode; place: string; className?: string }) {
  const mine = useIsNaming(place, node.id)
  if (!mine)
    return (
      <span className={`name ${className ?? ''}`} title={node.name}>
        {node.name}
      </span>
    )
  const save = (typed: string) => {
    const name = cleanName(typed)
    if (name && name !== node.name) act(node.id, { do: 'rename', name })
    startNaming(null)
  }
  return (
    <span className={`name editing ${className ?? ''}`}>
      <input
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
        onInput={e => {
          const field = e.currentTarget
          const odd = oddCharacter(field.value)
          field.setCustomValidity(odd ? `A name cannot hold ${odd}` : '')
          if (odd) {
            field.value = field.value.replaceAll(odd, '')
            field.reportValidity()
          }
        }}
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
