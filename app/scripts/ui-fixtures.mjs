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

/** A shelf as a person has it: a notebook with chapters, one of them with a subchapter, and some loose pages. */
export async function fillShelf(rig) {
  const ops = []
  const ids = {}
  const drawn = []
  const day = 86_400_000
  let n = 0
  const add = (kind, name, parent) => {
    const id = uuid()
    const order = `a${String(n).padStart(4, '0')}V`
    ops.push({ op: uuid(), id, do: 'create', kind, name, parent, order, created: Date.now() - (60 - n++) * day })
    ids[name] ??= id
    if (kind === 'page') drawn.push([id, name])
    return id
  }
  const course = add('notebook', 'Databases', null)
  for (const p of ['Syllabus', 'Reading list']) add('page', p, course)
  const chapters = { Storage: 6, Indexes: 9, Transactions: 14 }
  for (const [c, many] of Object.entries(chapters)) {
    const id = add('notebook', c, course)
    for (let i = 1; i <= many; i++) add('page', `${c} ${i}`, id)
  }
  const sub = add('notebook', 'Isolation levels', ids.Transactions)
  for (const p of ['Read committed', 'Snapshot', 'Serializable']) add('page', p, sub)
  const small = add('notebook', 'LeetCode', null)
  for (const p of ['Two pointers', 'Sliding window', 'Heaps']) add('page', p, small)
  add('notebook', 'Ideas', null)
  for (const p of ['Dec 20', 'Dec 21', 'Call with the bank']) add('page', p, null)
  const made = await rig.call('/api/tree/ops', { method: 'POST', body: { ops } })
  const bad = made.results?.find(r => !r.ok)
  if (!made.results || bad) throw new Error(`fixtures: ${JSON.stringify(bad ?? made).slice(0, 400)}`)
  const color = ['#1971c2', '#e03131', '#2f9e44', '#f08c00']
  const draw = ([id, name], i) =>
    rig.call('/api/elements/batch', {
      method: 'POST',
      board: id,
      body: {
        elements: [
          text('t', 60, 40, name, 36),
          box('a', 60, 130, 180 + (i % 3) * 60, 120, color[i % 4]),
          box('b', 420, 180 + (i % 5) * 20, 200, 160, color[(i + 1) % 4]),
          text('u', 70, 320, 'why this one, and what it costs', 20),
        ],
      },
    })
  for (let i = 0; i < drawn.length; i += 8) await Promise.all(drawn.slice(i, i + 8).map((d, k) => draw(d, i + k)))
  return ids
}
