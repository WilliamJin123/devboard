// Every shape and icon, over the page: two lists and one search over both. Tap one to drop it in a free spot, or
// drag it sideways onto the page (no long press). It stays open, so a diagram's parts go in one after another.
// Shapes come from the table the agents draw from; icons from the pack (/lib/wren.excalidrawlib).
// Excalidraw 0.18's own library has no search.

import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { useEffect, useMemo, useRef, useState } from 'react'
import { loadPack, type PackItem } from './api'
import { X } from './icons'
import { IconTile, ShapeTile } from './PickTile'
import { type Drop, placeOnCanvas, placeShape } from './place'
import { GROUPS, SHAPE_NAMES, SHAPES, type ShapeName, titleOf } from './shapes'

// A typed word also matches these (so "database" finds "Relational DB").
const SYNONYMS: Record<string, string[]> = {
  database: ['db', 'sql', 'postgres', 'storage'],
  db: ['database', 'sql', 'postgres'],
  lb: ['load balancer'],
  queue: ['message q', 'kafka', 'stream'],
  cache: ['redis'],
  user: ['person', 'people', 'stick', 'users'],
  person: ['user', 'stick'],
  people: ['user', 'person', 'stick'],
  email: ['mail', 'gmail', 'inbox'],
  mail: ['email'],
  ads: ['google ads', 'meta'],
  ad: ['ads'],
  payment: ['stripe', 'paypal', 'wise', 'pay'],
  pay: ['payment', 'stripe'],
  crm: ['hubspot', 'sales'],
  note: ['post it', 'sticky'],
  sticky: ['post it', 'note'],
  video: ['youtube', 'tiktok', 'loom'],
  ai: ['openai', 'anthropic', 'claude', 'perplexity', 'llm'],
  llm: ['openai', 'anthropic', 'claude'],
  phone: ['mobile', 'device', 'twilio', 'sms'],
  sms: ['twilio', 'text'],
  booking: ['cal.com', 'calendly'],
  website: ['web app', 'webflow', 'wordpress', 'framer'],
  decision: ['condition', 'yes no'],
}

export type Kind = 'shapes' | 'icons'
const DRAWN = 'Diagram shapes' // the pack's copies of the shapes, for Excalidraw's own library

/** How well a name fits the typed words: 0 best, null not at all. */
function rank(name: string, rest: string, words: string[]): number | null {
  const [title, hay] = [name.toLowerCase(), `${name} ${rest}`.toLowerCase()]
  const other = (w: string) => (Object.hasOwn(SYNONYMS, w) ? (SYNONYMS[w] ?? []) : [])
  // a word counts from its start: "ai" finds "AI model", not "Email"
  const has = (text: string, w: string) => text.startsWith(w) || new RegExp(`[^a-z0-9]${literal(w)}`).test(text)
  if (!words.every(w => has(hay, w) || other(w).some(x => has(hay, x)))) return null
  const w = words[0] ?? ''
  return title.startsWith(w) ? 0 : has(title, w) ? 1 : has(hay, w) ? 2 : 3
}
const literal = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
function found<T>(list: readonly T[], words: string[], text: (t: T) => [string, string]): T[] {
  return list
    .flatMap(t => {
      const r = rank(...text(t), words)
      // a pack drawing with only a number for a name goes last
      return r === null ? [] : [{ t, r: r + (/ \d+$/.test(text(t)[0]) ? 4 : 0) }]
    })
    .sort((a, b) => a.r - b.r)
    .map(x => x.t)
}
const kept = (key: string) => {
  try {
    return sessionStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}
/** Text that stays while the tab is open. */
function useKept(key: string): [string, (v: string) => void] {
  const [value, set] = useState(() => kept(key))
  useEffect(() => {
    try {
      sessionStorage.setItem(key, value)
    } catch {
      /* private mode */
    }
  }, [key, value])
  return [value, set]
}

type Section = { title: string; shapes?: ShapeName[]; icons?: PackItem[] }

export function ShapePanel(props: {
  api: ExcalidrawImperativeAPI
  kind: Kind
  setKind: (k: Kind) => void
  onClose: () => void
}) {
  const { api, kind } = props
  const [icons, setIcons] = useState<PackItem[]>([])
  const [query, setQuery] = useKept('pick-query')
  const [group, setGroup] = useKept('pick-group')
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    void loadPack().then(all => setIcons(all.filter(i => i.category !== DRAWN)))
  }, [])

  const groups = useMemo<readonly string[]>(
    () => (kind === 'shapes' ? GROUPS : [...new Set(icons.map(i => i.category))]),
    [kind, icons],
  )
  const on = groups.includes(group) ? group : ''
  const words = useMemo(() => query.toLowerCase().split(/\s+/).filter(Boolean), [query])
  const sections = useMemo<Section[]>(() => {
    if (words.length) {
      // the pack tags whole sets with the same words, so tags count only when no name fits
      const byName = found(icons, words, i => [i.name, i.category])
      return [
        { title: 'Shapes', shapes: found(SHAPE_NAMES, words, n => [titleOf(n), `${SHAPES[n].also ?? ''} ${n}`]) },
        { title: 'Icons', icons: byName.length ? byName : found(icons, words, i => [i.name, i.tags ?? '']) },
      ].filter(s => (s.shapes ?? s.icons)?.length)
    }
    return groups
      .filter(g => !on || g === on)
      .map(g =>
        kind === 'shapes'
          ? { title: g, shapes: SHAPE_NAMES.filter(n => SHAPES[n].group === g) }
          : { title: g, icons: icons.filter(i => i.category === g) },
      )
  }, [words, icons, groups, kind, on])
  // a new list starts at its top
  // biome-ignore lint/correctness/useExhaustiveDependencies: these say the list is new
  useEffect(() => {
    list.current?.scrollTo({ top: 0 }) // braces: Chrome returns a promise, React would call it as a cleanup
  }, [query, on, kind])

  const shape = (name: ShapeName, at?: Drop) => void placeShape(api, name, at)
  const icon = (item: PackItem, at?: Drop) => placeOnCanvas(api, item.elements, at)

  return (
    <aside className="icon-panel" aria-label="Shapes and icons">
      <div className="icon-panel-top">
        <input
          className="icon-search"
          type="search"
          placeholder="Search"
          aria-label="Search shapes and icons"
          value={query}
          onChange={e => setQuery(e.target.value)}
          autoCapitalize="off"
          autoCorrect="off"
        />
        <button type="button" className="icon-close" onClick={props.onClose} aria-label="Close">
          <X size={20} />
        </button>
      </div>
      {!words.length && (
        <>
          <div className="icon-kinds" role="tablist">
            {(['shapes', 'icons'] as const).map(k => (
              <button key={k} type="button" role="tab" aria-selected={kind === k} onClick={() => props.setKind(k)}>
                {k === 'shapes' ? 'Shapes' : 'Icons'}
              </button>
            ))}
          </div>
          <div className="icon-cats" key={kind}>
            {['', ...groups].map(g => (
              <button key={g} type="button" aria-pressed={on === g} onClick={() => setGroup(g)}>
                {g || 'All'}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="icon-list" ref={list}>
        {!sections.length && words.length > 0 && <p className="icon-empty">Nothing matches "{query}"</p>}
        {sections.map(s => (
          <section key={s.title}>
            <h3>{s.title}</h3>
            <div className="icon-grid">
              {s.shapes?.map(n => (
                <ShapeTile key={n} name={n} onPick={shape} />
              ))}
              {s.icons?.map(i => (
                <IconTile key={i.id} item={i} onPick={icon} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </aside>
  )
}
