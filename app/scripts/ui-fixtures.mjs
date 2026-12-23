// Boards that try to break the page: names at the limit, names with no space, other scripts, emoji, one letter,
// notebooks four deep, one with 150 pages, a page with nothing, a page far from the origin.
import { randomUUID as uuid } from 'node:crypto'

const LONG = 'Quarterly planning notes for the payments rewrite' // 48 after the cut: the limit
const NAMES = [
  LONG.slice(0, 48),
  'AutobrowseSitesFacadeConcretePathsMigrationPlan2',
  '四半期計画と支払いシステムの書き直しについてのメモ',
  'ملاحظات التخطيط الفصلي لإعادة كتابة المدفوعات',
  'Přehled úkolů – žluťoučký kůň'.replace('–', '-'),
  '🧠 brain dump',
  'x',
  "Will's (old) A+B? list, #3 @home",
  'Dec 22',
  'Dec 22 (2)',
]
const text = (id, x, y, words, fontSize = 28) => ({
  id,
  type: 'text',
  x,
  y,
  width: words.length * fontSize * 0.5,
  height: fontSize * 1.25,
  text: words,
  originalText: words,
  fontSize,
  fontFamily: 5,
  strokeColor: '#1e1e1e',
})
const box = (id, x, y, w, h, strokeColor) => ({
  id,
  type: 'rectangle',
  x,
  y,
  width: w,
  height: h,
  strokeColor,
  backgroundColor: 'transparent',
})

export async function fillWorst(rig) {
  const ops = []
  const add = (kind, name, parent, i, more = {}) => {
    const id = uuid()
    ops.push({
      op: uuid(),
      id,
      do: 'create',
      kind,
      name,
      parent,
      order: `a${String(i).padStart(4, '0').replace(/0$/, 'V')}`,
      ...more,
    })
    return id
  }
  const books = [LONG.slice(0, 48), 'Huge', 'Empty', '四半期計画と支払い'].map((n, i) => add('notebook', n, null, i))
  let deep = books[0]
  for (const n of ['Second level with a long name of its own', 'Third', 'Fourth']) deep = add('notebook', n, deep, 1)
  const pages = NAMES.map((n, i) =>
    add('page', n, i < 8 ? null : books[0], 10 + i, { paper: ['plain', 'dots', 'lines', 'grid'][i % 4] }),
  )
  add('page', 'At the bottom', deep, 1)
  for (let i = 0; i < 150; i++) add('page', i % 7 ? `Page ${i + 1}` : NAMES[i % NAMES.length], books[1], i)
  ops.push({ op: uuid(), id: pages[0], do: 'star', on: true }, { op: uuid(), id: pages[1], do: 'star', on: true })
  const made = await rig.call('/api/tree/ops', { method: 'POST', body: { ops } })
  const bad = made.results?.find(r => !r.ok)
  if (!made.results || bad) throw new Error(`fixtures: ${JSON.stringify(bad ?? made).slice(0, 400)}`)
  const put = (board, elements) => rig.call('/api/elements/batch', { method: 'POST', board, body: { elements } })
  await put(pages[0], [
    text('t1', 100, 100, LONG),
    box('b1', 100, 180, 900, 420, '#1971c2'),
    text('t2', 130, 210, 'rough: what breaks first?', 20),
  ])
  await put(pages[1], [
    box('b1', 90_000, -40_000, 500, 300, '#e03131'),
    text('t1', 90_040, -39_960, 'far from the origin'),
  ])
  await put(pages[2], [text('t1', 0, 0, '四半期計画'), box('b1', 0, 60, 30, 6000, '#2f9e44')])
}
