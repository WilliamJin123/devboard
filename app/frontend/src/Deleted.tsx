// What was deleted, and the way back. The Mac keeps it.
import { useEffect, useState } from 'react'
import { fetchJson } from './api'
import { Chapter, File, Notebook, RotateCcw, Subchapter } from './icons'
import { ago } from './names'
import { act, type PageNode, usePages } from './pages'

type Gone = { id: string; kind: PageNode['kind']; name: string; path: string; at: string }
/** As BookIcon has it; what is deleted has only its path left to say how deep it was. */
const Mark = ({ kind, path }: Gone) => {
  const Icon = kind === 'page' ? File : ([Notebook, Chapter][path.split('/').length - 1] ?? Subchapter)
  return <Icon size={18} />
}
export function Deleted() {
  const { waiting } = usePages()
  const [items, setItems] = useState<Gone[] | null | 'away'>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: `waiting` drops when the Mac has run a restore: ask again
  useEffect(() => {
    void fetchJson<{ items: Gone[] }>('/api/tree/trash').then(
      r => setItems(r.items),
      () => setItems(i => (Array.isArray(i) ? i : 'away')),
    )
  }, [waiting])
  if (items === null) return <div className="lib-empty">Asking the Mac for deleted pages…</div>
  if (items === 'away')
    return <div className="lib-empty">Deleted pages are on the Mac. They show here when it answers.</div>
  if (!items.length) return <div className="lib-empty">Pages you delete go here. Nothing has been deleted.</div>
  return (
    <ul className="gone">
      {items.map(g => (
        <li key={g.id}>
          <Mark {...g} />
          <div>
            <b>{g.name}</b>
            <small>{ago(Date.parse(g.at))}</small>
          </div>
          <button
            type="button"
            className="btn q"
            onClick={() => {
              act(g.id, { do: 'undelete' })
              setItems(items.filter(x => x.id !== g.id))
            }}
          >
            <RotateCcw size={16} /> Restore
          </button>
        </li>
      ))}
    </ul>
  )
}
