import { expect, test } from '@playwright/test'
import { openBlank, take } from './fixtures.mjs'

// The bin on the selection bar (frontend/src/SelectionBar.tsx): what goes, what lets go of it, and the undo.

const all = async request => (await (await request.get('/api/elements')).json()).elements
const live = async request => (await all(request)).filter(e => !e.isDeleted)
const ids = async request => (await live(request)).map(e => e.id).sort()
const undo = page => page.getByRole('button', { name: 'Undo', exact: true }).last().click()
const bin = page => page.getByRole('button', { name: 'Delete selected', exact: true }).click()

test('ink that was just highlighted comes back with one undo', async ({ page, request }) => {
  await openBlank(page, request)
  const draw = async (from, to, y) => {
    await page.mouse.move(from, y)
    await page.mouse.down()
    await page.mouse.move((from + to) / 2, y + 20, { steps: 8 })
    await page.mouse.move(to, y, { steps: 8 })
    await page.mouse.up()
  }
  await take(page, 'Pen')
  await draw(300, 600, 400)
  await expect.poll(async () => (await live(request)).length).toBe(1)
  await take(page, 'Highlighter')
  await draw(320, 580, 404)
  await expect.poll(async () => (await live(request)).length).toBe(2)
  const before = await ids(request)
  await take(page, 'Select')
  // a fast drag: that is when an undo step left the ink out. In WebKit one this fast at times picks nothing, so again.
  await expect(async () => {
    await page.mouse.move(250, 330)
    await page.mouse.down()
    await page.mouse.move(650, 480, { steps: 8 })
    await page.mouse.up()
    await expect(page.getByRole('button', { name: 'Delete selected', exact: true })).toBeVisible({ timeout: 1000 })
  }).toPass()
  await bin(page)
  await expect.poll(async () => (await live(request)).length).toBe(0)
  await undo(page)
  await expect.poll(() => ids(request)).toEqual(before)
})

const box = (id, x, more) => ({
  id,
  type: 'rectangle',
  x,
  y: 300,
  width: 120,
  height: 80,
  backgroundColor: '#a5d8ff',
  boundElements: [{ type: 'arrow', id: 'tie' }],
  ...more,
})
const tie = {
  id: 'tie',
  type: 'arrow',
  x: 330,
  y: 340,
  width: 260,
  height: 0,
  points: [
    [0, 0],
    [260, 0],
  ],
  startBinding: { elementId: 'one', focus: 0, gap: 10 },
  endBinding: { elementId: 'two', focus: 0, gap: 10 },
}
const start = async (page, request) => {
  await openBlank(page, request)
  const elements = [box('one', 200), box('two', 600), tie]
  expect((await request.post('/api/elements/batch', { data: { elements } })).ok()).toBeTruthy()
  await expect.poll(async () => (await live(request)).length).toBe(3)
  await page.waitForTimeout(400) // the page draws what the server sent
  await take(page, 'Select')
}
const get = async (request, id) => (await all(request)).find(e => e.id === id)

test('an arrow lets go of a shape that is binned, and undo ties it again', async ({ page, request }) => {
  await start(page, request)
  await page.mouse.click(260, 320)
  await bin(page)
  await expect.poll(async () => (await live(request)).length).toBe(2)
  await expect.poll(async () => (await get(request, 'tie')).startBinding ?? null).toBe(null)
  expect((await get(request, 'tie')).endBinding?.elementId).toBe('two')
  await undo(page)
  await expect.poll(async () => (await live(request)).length).toBe(3)
  await expect.poll(async () => (await get(request, 'tie')).startBinding?.elementId).toBe('one')
})

test('a shape lets go of an arrow that is binned, and undo ties it again', async ({ page, request }) => {
  await start(page, request)
  const ties = async id => ((await get(request, id)).boundElements ?? []).map(b => b.id)
  await page.mouse.click(460, 340)
  await bin(page)
  await expect.poll(async () => (await live(request)).length).toBe(2)
  await expect.poll(async () => [await ties('one'), await ties('two')]).toEqual([[], []])
  await undo(page)
  await expect.poll(async () => (await live(request)).length).toBe(3)
  await expect.poll(async () => [await ties('one'), await ties('two')]).toEqual([['tie'], ['tie']])
})
