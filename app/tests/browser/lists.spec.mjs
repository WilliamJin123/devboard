import { expect, test } from '@playwright/test'
import * as lists from '../../frontend/src/lists.ts'
import { openBlank, take } from './fixtures.mjs'

// Lists in a text (frontend/src/lists.ts, listing.ts, ListMenu.tsx). The Pencil's own lists: write.spec.mjs.
test.use({ hasTouch: true })

const live = async request => (await (await request.get('/api/elements')).json()).elements.filter(e => !e.isDeleted)
const text = async request => (await live(request)).find(e => e.type === 'text')
const words = request => async () => (await text(request))?.originalText
const field = page => page.locator('textarea.excalidraw-wysiwyg')
const bar = page => page.getByRole('toolbar', { name: 'Selection' })
const pick = async (page, name) => {
  await bar(page).getByRole('button', { name: 'Lists' }).click()
  await page.locator('.list-menu').getByRole('button', { name, exact: true }).click()
}
async function open(page, request) {
  await openBlank(page, request)
  await take(page, 'Text')
  await page.mouse.click(400, 300)
  await expect(field(page)).toBeVisible()
}
/** `|` is the caret, or both ends of what is marked. */
const at = s => {
  const [a, b, c] = s.split('|')
  return { value: a + b + (c ?? ''), start: a.length, end: a.length + (c === undefined ? 0 : b.length) }
}
const show = it =>
  it &&
  (it.start === it.end
    ? `${it.value.slice(0, it.start)}|${it.value.slice(it.start)}`
    : `${it.value.slice(0, it.start)}|${it.value.slice(it.start, it.end)}|${it.value.slice(it.end)}`)

test('the rules', () => {
  const cases = [
    [lists.begun, '- |', '• |'],
    [lists.begun, '[] |', '☐ |'],
    [lists.begun, 'a\n[x] |', 'a\n☑ |'],
    [lists.begun, 'a - |', null],
    [lists.entered, '• milk|', '• milk\n• |'],
    [lists.entered, '☑ milk|', '☑ milk\n☐ |'],
    [lists.entered, '• mi|lk', '• mi\n• |lk'],
    [lists.entered, '• milk\n• |', '• milk\n|'],
    [lists.entered, '• a\n    • |', '• a\n• |'],
    [lists.entered, '1. a|\n2. b', '1. a\n2. |\n3. b'],
    [lists.entered, '9. a|', '9. a\n10. |'],
    [lists.entered, 'plain|', null],
    [lists.entered, '|• a', null],
    [lists.erased, 'a\n• |b', 'a\n|b'],
    [it => lists.shifted(it, 1), '1. a\n2. b|\n3. c', '1. a\n    1. b|\n2. c'],
    [it => lists.shifted(it, -1), '1. a\n    1. b|\n2. c', '1. a\n2. b|\n3. c'],
    [it => lists.toggled(it, 'number'), '|a\nb\n\nc|', '|1. a\n2. b\n\n3. c|'],
    [it => lists.toggled(it, 'check'), '|• a\n• b|', '|☐ a\n☐ b|'],
    [it => lists.toggled(it, 'bullet'), '|• a\n• b|', '|a\nb|'],
  ]
  for (const [f, from, to] of cases) {
    const got = show(f(at(from)))
    // what is marked may take in the marks or not: only the words count there
    const bare = s => (s?.split('|').length === 3 ? s.replaceAll('|', '') : s)
    expect(bare(got), from).toEqual(bare(to))
  }
  expect(lists.closedUp(at('1. a\n|3. c'), '1. a\n2. b\n3. c')?.value).toBe('1. a\n2. c')
  expect(['- milk', '-Milk', '•eggs', 'I. Home', '2.Go', '-5 C', 'well-known', 'I. e'].map(lists.fromInk)).toEqual([
    '• milk',
    '• Milk',
    '• eggs',
    '1. Home',
    '2. Go',
    '-5 C',
    'well-known',
    'I. e',
  ])
})

test('typed: a dash starts it, Enter goes on, Tab goes in, and an empty item ends it', async ({ page, request }) => {
  await open(page, request)
  await page.keyboard.type('- milk')
  await page.keyboard.press('Enter')
  await page.keyboard.type('eggs')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.type('six')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.type('done')
  await expect(field(page)).toHaveValue('• milk\n• eggs\n    • six\ndone')
  await page.keyboard.press('Escape')
  await expect.poll(words(request)).toBe('• milk\n• eggs\n    • six\ndone')
})

test('typed: numbers count, and close up when one goes; Undo in the field takes it back', async ({
  page,
  request,
  browserName,
}) => {
  await open(page, request)
  await page.keyboard.type('1. a')
  for (const w of ['b', 'c']) {
    await page.keyboard.press('Enter')
    await page.keyboard.type(w)
  }
  await expect(field(page)).toHaveValue('1. a\n2. b\n3. c')
  await field(page).evaluate(f => f.setSelectionRange(5, 10))
  await page.keyboard.press('Backspace')
  await expect(field(page)).toHaveValue('1. a\n2. c')
  if (browserName === 'webkit') return // its Undo takes back all that was typed, in any field
  await expect(async () => {
    await page.keyboard.press('ControlOrMeta+z')
    expect(await field(page).inputValue()).toBe('1. a\n2. b\n3. c')
  }).toPass({ intervals: [50] })
})

test('the menu makes a list of picked words, and of words being typed', async ({ page, request }) => {
  await open(page, request)
  await page.keyboard.type('milk')
  await pick(page, 'Checkboxes')
  await page.keyboard.press('Enter')
  await page.keyboard.type('eggs')
  await expect(field(page)).toHaveValue('☐ milk\n☐ eggs')
  await page.keyboard.press('Escape')
  await pick(page, 'Numbers')
  await expect.poll(words(request)).toBe('1. milk\n2. eggs')
  await pick(page, 'Indent more')
  await expect.poll(words(request)).toBe('    1. milk\n    2. eggs')
  await expect(page.locator('.list-menu')).toBeVisible() // for the next level
  await page.locator('.list-menu').getByRole('button', { name: 'Align right' }).click()
  await expect.poll(async () => (await text(request)).textAlign).toBe('right')
})

test('a click or a tap on a checkbox ticks it, and nothing moves or is picked', async ({ page, request }) => {
  await open(page, request)
  await page.keyboard.type('[] milk')
  await page.keyboard.press('Enter')
  await page.keyboard.type('eggs')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect.poll(words(request)).toBe('☐ milk\n☐ eggs')
  await page.waitForTimeout(300)
  const box = await field(page).count()
  expect(box).toBe(0)
  const { width } = await text(request)
  await page.mouse.click(900, 700)
  const line = row => [410, 300 + row * 35]
  await page.mouse.click(...line(1))
  await expect.poll(words(request)).toBe('☐ milk\n☑ eggs')
  await expect(bar(page)).toHaveCount(0)
  await page.touchscreen.tap(...line(0))
  await expect.poll(words(request)).toBe('☑ milk\n☑ eggs')
  await page.waitForTimeout(400)
  await page.touchscreen.tap(...line(1))
  await expect.poll(words(request)).toBe('☑ milk\n☐ eggs')
  expect((await text(request)).width).toBe(width)
  await page.locator('.bars').getByRole('button', { name: 'Undo' }).click()
  await expect.poll(words(request)).toBe('☑ milk\n☑ eggs')
  await page.mouse.click(470, 300)
  await expect(bar(page)).toBeVisible()
})

test('in a shape a list starts at one edge, and its shape grows with it', async ({ page, request }) => {
  await openBlank(page, request)
  const box = { type: 'rectangle', x: 300, y: 300, width: 220, height: 80, label: { text: 'Plan' } }
  await request.post('/api/elements/sync', { data: { elements: [{ id: 'box', ...box }] } })
  await page.reload()
  await page.waitForTimeout(800)
  await page.mouse.dblclick(410, 340)
  await expect(field(page)).toBeVisible()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('- milk')
  for (const w of ['eggs', 'a longer one']) {
    await page.keyboard.press('Enter')
    await page.keyboard.type(w)
  }
  await page.keyboard.press('Escape')
  await expect.poll(words(request)).toBe('• milk\n• eggs\n• a longer one')
  const [label, shape] = [await text(request), (await live(request)).find(e => e.type === 'rectangle')]
  expect(label.textAlign).toBe('left')
  expect(label.x - shape.x).toBeLessThan(12)
  expect(shape.height).toBeGreaterThan(label.height)
})
