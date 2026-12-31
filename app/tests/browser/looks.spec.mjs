import { randomUUID as uuid } from 'node:crypto'
import { expect, test } from '@playwright/test'
import * as look from '../../src/core/text-look.ts'
import { openBlank, take } from './fixtures.mjs'

// Bold words, links and long list items (src/core/text-look.ts, frontend/src/looks.ts, LinkBox.tsx).
test.use({ hasTouch: true })

const live = async request => (await (await request.get('/api/elements')).json()).elements.filter(e => !e.isDeleted)
const text = async request => (await live(request)).find(e => e.type === 'text')
const words = request => async () => (await text(request))?.originalText
/** The bold words and the links, as he sees them. */
const looks = request => async () => {
  const t = await text(request)
  const { bold = [], links = [] } = t?.customData?.look ?? {}
  return [bold.map(([a, b]) => t.originalText.slice(a, b)), links.map(([a, b, to]) => [t.originalText.slice(a, b), to])]
}
const field = page => page.locator('textarea.excalidraw-wysiwyg')
const bar = page => page.getByRole('toolbar', { name: 'Selection' })
const mark = (page, from, to = from) => field(page).evaluate((f, [a, b]) => f.setSelectionRange(a, b), [from, to])
async function open(page, request, said = '') {
  await openBlank(page, request)
  await take(page, 'Text')
  await page.mouse.click(400, 300)
  await expect(field(page)).toBeVisible()
  await page.keyboard.type(said)
  // Excalidraw closes the words when they lose the keyboard only a moment after they open
  await expect.poll(() => field(page).evaluate(f => !!f.onblur)).toBe(true)
}

test('the look stays on its words', () => {
  const see = (l, t) => (l.bold ?? []).map(([a, b]) => t.slice(a, b))
  // the words, the bold ones, the words after, the bold ones after
  const cases = [
    ['a big dog', 'big', 'a very big dog', ['big']],
    ['a big dog', 'big', 'a bigger dog', ['bigger']],
    ['a big dog', 'big', 'a big', ['big']],
    ['a big dog', 'big', 'a dog', []],
    ['a big dog', 'big', 'a bg dog', ['bg']],
    ['a big dog', 'big', 'a red dog', ['red']],
    ['a big', 'big', 'a big\nnext', ['big']],
    ['one\ntwo', 'two', '• one\n• two', ['two']],
    ['1. one\n2. two\n3. six', 'six', '1. one\n2. six', ['six']],
  ]
  for (const [was, bold, now, after] of cases) {
    const at = was.indexOf(bold)
    expect(see(look.moved({ bold: [[at, at + bold.length]] }, was, now), now), `${was} > ${now}`).toEqual(after)
  }
  const bold = look.setBold({ bold: [[0, 9]] }, [2, 5], false)
  expect(bold.bold).toEqual([
    [0, 2],
    [5, 9],
  ])
  expect(look.setBold(bold, [1, 6], true).bold).toEqual([[0, 9]])
  const said = 'See (https://a.io/x), or https://b.io/y_(z).'
  expect(look.linksIn(said, {}).map(l => l[2])).toEqual(['https://a.io/x', 'https://b.io/y_(z)'])
  expect(look.lookOf({ customData: { look: { bold: [[3, 1], 'x', [0, 2]], links: 4 } } })).toEqual({ bold: [[0, 2]] })
})

test('a broken line knows its letters, and a long item hangs', () => {
  const measure = t => t.length * 10
  const original = '• one two  three'
  const wrap = (t, _f, room) => {
    const out = ['']
    for (const w of t.split(' ')) {
      const line = `${out.at(-1)}${w}`
      if (line.length * 10 <= room) out[out.length - 1] = `${line} `
      else out.push(`${w} `)
    }
    return out.map(l => l.trimEnd())
  }
  const lines = look.textLook.hang(original, '', 100, measure, wrap)
  expect(lines).toEqual(['• one two', `${look.HUNG}three`])
  const el = { text: lines.join('\n'), originalText: original, fontSize: 10, width: 100, strokeColor: '#000' }
  const at = original.indexOf('three')
  const rows = look.runsOf({ ...el, customData: { look: { bold: [[at, at + 5]] } } }, lines, measure)
  expect(rows[1]).toEqual([{ text: 'three', x: 20, width: 50, bold: true, href: null }])
  expect(look.runsOf({ ...el, text: 'plain', originalText: 'plain' }, ['plain'], measure)).toBeNull()
  expect(look.unhung(el.text)).toBe('• one two three')
})

test('Cmd+B: on what is marked, on what comes next, and **stars**', async ({ page, request }) => {
  await open(page, request, 'buy milk ')
  await mark(page, 4, 8)
  await page.keyboard.press('ControlOrMeta+b')
  await mark(page, 9)
  await page.keyboard.press('ControlOrMeta+b')
  await page.keyboard.type('now')
  await page.keyboard.press('ControlOrMeta+b')
  await page.keyboard.type(' or **later** ok')
  await expect(field(page)).toHaveValue('buy milk now or later ok')
  await expect(page.locator('.word-look')).toHaveText('buy milk now or later ok')
  // typed in the middle of a bold word, and before it
  await mark(page, 6)
  await page.keyboard.type('ii')
  await mark(page, 0)
  await page.keyboard.type('We ')
  await page.keyboard.press('Escape')
  await expect.poll(words(request)).toBe('We buy miiilk now or later ok')
  await expect.poll(looks(request)).toEqual([['miiilk', 'now', 'later'], []])
  await expect(page.locator('.word-look')).toHaveCount(0)
  // all of it, from the bar, and back; bold is no wider
  const { width } = await text(request)
  await bar(page).getByRole('button', { name: 'Bold' }).click()
  await expect.poll(looks(request)).toEqual([['We buy miiilk now or later ok'], []])
  expect((await text(request)).width).toBe(width)
  await expect(bar(page).getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'true')
  await page.locator('.bars').getByRole('button', { name: 'Undo' }).click()
  await expect.poll(looks(request)).toEqual([['miiilk', 'now', 'later'], []])
})

test('the words he sees lie on the letters of the field', async ({ page, request }) => {
  await open(page, request, 'one two three')
  await mark(page, 4, 7)
  await page.keyboard.press('ControlOrMeta+b')
  const [a, b] = [await field(page).boundingBox(), await page.locator('.word-look').boundingBox()]
  expect(Math.abs(a.x - b.x) + Math.abs(a.y - b.y)).toBeLessThan(1)
  await page.mouse.wheel(0, 120)
  await expect
    .poll(async () =>
      Math.abs((await field(page).boundingBox()).y - (await page.locator('.word-look').boundingBox()).y),
    )
    .toBeLessThan(1)
})

test('a link: asked for in open words, opened from the bar, changed and taken off', async ({
  page,
  request,
  context,
}) => {
  await context.route('https://example.com/**', route => route.fulfill({ body: 'there' }))
  await open(page, request, 'see the docs today')
  await mark(page, 10)
  await page.keyboard.press('ControlOrMeta+k')
  const box = page.getByRole('textbox', { name: 'Address or page name' })
  await expect(box).toBeFocused()
  await box.fill('example.com/docs')
  await page.keyboard.press('Enter')
  await expect.poll(looks(request)).toEqual([[], [['docs', 'https://example.com/docs']]])
  await expect(field(page)).toHaveCount(0)

  await page.mouse.click(430, 300)
  const way = bar(page).getByRole('button', { name: 'Open example.com' })
  const [tab] = await Promise.all([context.waitForEvent('page'), way.click()])
  expect(tab.url()).toBe('https://example.com/docs')
  await tab.close()
  await page.keyboard.press('Escape')
  const t = await text(request)
  const [other] = await Promise.all([
    context.waitForEvent('page'),
    (async () => {
      await page.keyboard.down('ControlOrMeta')
      await page.mouse.click(t.x + t.width * 0.56, t.y + t.height / 2)
      await page.keyboard.up('ControlOrMeta')
    })(),
  ])
  await other.close()

  await page.mouse.click(430, 300)
  await bar(page).getByRole('button', { name: 'Link', exact: true }).click()
  await box.fill('https://example.com/new')
  await page.keyboard.press('Enter')
  await expect.poll(looks(request)).toEqual([[], [['docs', 'https://example.com/new']]])
  await bar(page).getByRole('button', { name: 'Link', exact: true }).click()
  await page.getByRole('button', { name: 'Remove link' }).click()
  await expect.poll(looks(request)).toEqual([[], []])
})

test('an address pasted on marked words is their link; one written out opens too', async ({ page, request }) => {
  await open(page, request, 'read this')
  await mark(page, 5, 9)
  await field(page).evaluate(f => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', 'https://example.com/a')
    const e = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(e, 'clipboardData', { value: clipboardData })
    f.dispatchEvent(e)
  })
  await expect(field(page)).toHaveValue('read this')
  await page.keyboard.press('Escape')
  await expect.poll(looks(request)).toEqual([[], [['this', 'https://example.com/a']]])
  await openBlank(page, request)
  await take(page, 'Text')
  await page.mouse.click(400, 300)
  await page.keyboard.type('go https://example.com.')
  await page.keyboard.press('Escape')
  await expect(bar(page).getByRole('button', { name: 'Open example.com' })).toBeVisible()
})

test('a link to another page, found by its name, opens it', async ({ page, request }) => {
  const name = `Plan ${uuid().slice(0, 8)}`
  const id = uuid()
  const ops = [{ op: uuid(), do: 'create', id, kind: 'page', name, parent: null, created: Date.now() }]
  const made = await (await request.post('/api/tree/ops', { data: { ops } })).json()
  expect(made.results.every(r => r.ok)).toBeTruthy()
  await open(page, request, 'the plan')
  await mark(page, 4, 8)
  await page.keyboard.press('ControlOrMeta+k')
  await page.getByRole('textbox', { name: 'Address or page name' }).fill(name.toLowerCase())
  await page.getByRole('button', { name, exact: true }).click()
  await expect.poll(looks(request)).toEqual([[], [['plan', `#page=${id}`]]])
  await page.mouse.click(430, 300)
  await bar(page).getByRole('button', { name: 'Open the page' }).click()
  await expect(page).toHaveURL(new RegExp(id))
})

test('what is no address is not taken', async ({ page, request }) => {
  await open(page, request, 'word')
  await mark(page, 0, 4)
  await page.keyboard.press('ControlOrMeta+k')
  const box = page.getByRole('textbox', { name: 'Address or page name' })
  const set = page.locator('.link-set')
  for (const bad of ['', 'javascript:alert(1)', 'data:text/html,x', 'file:///etc/hosts', 'two words zz', 'https://']) {
    await box.fill(bad)
    await expect(set, bad).toBeDisabled()
  }
  for (const good of ['a.io', 'https://a.io/x?y=1', 'me@a.io', 'mailto:me@a.io', 'http://localhost:3000']) {
    await box.fill(good)
    await expect(set, good).toBeEnabled()
  }
})

test('an agent that changes the words keeps the bold on its word', async ({ page, request }) => {
  await open(page, request, 'ship it soon')
  await mark(page, 8, 12)
  await page.keyboard.press('ControlOrMeta+b')
  await page.keyboard.press('Escape')
  await expect.poll(looks(request)).toEqual([['soon'], []])
  const { id } = await text(request)
  expect((await request.put(`/api/elements/${id}`, { data: { text: 'we ship it soon' } })).ok()).toBeTruthy()
  await expect.poll(looks(request)).toEqual([['soon'], []])
})

test('a long item in a box hangs under its words', async ({ page, request }) => {
  await openBlank(page, request)
  const said = '• a long item that takes more than one line here\n• short'
  const box = { type: 'rectangle', x: 300, y: 300, width: 260, height: 160, label: { text: said, textAlign: 'left' } }
  await request.post('/api/elements/batch', { data: { elements: [{ id: 'box', ...box }] } })
  await page.waitForTimeout(600)
  await page.mouse.dblclick(430, 380)
  await expect(field(page)).toBeVisible()
  await page.keyboard.type('!')
  await page.keyboard.press('Escape')
  await expect.poll(words(request)).toBe(`${said}!`)
  const lines = (await text(request)).text.split('\n')
  expect(lines.length).toBeGreaterThan(2)
  expect(lines.filter(l => l.startsWith(look.HUNG)).length).toBe(lines.length - 2)
})
