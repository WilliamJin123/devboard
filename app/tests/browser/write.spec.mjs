import { expect, test } from '@playwright/test'
import { openBlank, take } from './fixtures.mjs'

// The writing pen (frontend/src/Write.tsx, inkLines.ts): ink turns into text. The reader is played here, so the words are
// known; the real one has scripts/check-handwriting.mjs.
test.describe.configure({ mode: 'parallel' })
test.use({
  hasTouch: true,
  serviceWorkers: 'block', // in WebKit it sends the page's requests itself, past page.route
  viewport: { width: 1180, height: 820 },
  userAgent:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
})

const live = async request => (await (await request.get('/api/elements')).json()).elements.filter(e => !e.isDeleted)
const texts = async request => (await live(request)).filter(e => e.type === 'text')
const inks = async request => (await live(request)).filter(e => e.type === 'freedraw').length
const words = request => async () => (await texts(request)).map(t => t.originalText ?? t.text).sort()

/** An empty page with these on it. `said`: what the reader answers, a list of lines for each time; null = it is away. */
async function open(page, request, said, elements = []) {
  const asked = []
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => 5 })
    Element.prototype.setPointerCapture = () => {}
    const get = Storage.prototype.getItem
    Storage.prototype.getItem = function (key) {
      return key.startsWith('view:') ? '{"x":0,"y":0,"z":1}' : get.call(this, key)
    }
  })
  await page.route('**/api/handwriting', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { success: true, reads: true } })
    asked.push(route.request().postDataJSON().lines)
    const lines = said.shift()
    return lines ? route.fulfill({ json: { success: true, lines } }) : route.fulfill({ status: 503, json: {} })
  })
  await openBlank(page, request)
  if (elements.length) {
    expect((await request.post('/api/elements/batch', { data: { elements } })).ok()).toBeTruthy()
    await expect.poll(async () => (await live(request)).length).toBeGreaterThanOrEqual(elements.length)
    await page.waitForTimeout(300)
  }
  return asked
}

const fire = (page, type, x, y, pointerType = 'pen') =>
  page.evaluate(
    async ([type, clientX, clientY, pointerType]) => {
      const up = type === 'pointerup'
      document.querySelector('canvas.interactive').dispatchEvent(
        new PointerEvent(type, {
          pointerId: pointerType === 'pen' ? 9 : 1,
          pointerType,
          clientX,
          clientY,
          bubbles: true,
          cancelable: true,
          isPrimary: true,
          button: type === 'pointermove' ? -1 : 0,
          buttons: up ? 0 : 1,
          pressure: up ? 0 : 0.5,
        }),
      )
      // Excalidraw takes one point a frame
      if (type === 'pointermove') await new Promise(done => requestAnimationFrame(done))
    },
    [type, x, y, pointerType],
  )
/** Letters as zigzags, 24 high, one stroke each. */
async function scrawl(page, x, y, letters = 3) {
  for (let i = 0; i < letters; i++) {
    const left = x + i * 22
    await fire(page, 'pointerdown', left, y)
    for (const [dx, dy] of [
      [4, 24],
      [8, 2],
      [12, 24],
      [16, 0],
    ])
      await fire(page, 'pointermove', left + dx, y + dy)
    await fire(page, 'pointerup', left + 16, y)
  }
}
const tap = async (page, x, y) => {
  await fire(page, 'pointerdown', x, y, 'touch')
  await fire(page, 'pointerup', x, y, 'touch')
  await page.waitForTimeout(80)
}

test('ink turns into one text in its place, a line for each line, and one undo brings the ink back', async ({
  page,
  request,
}) => {
  const asked = await open(page, request, [['Hello', 'there']])
  await take(page, 'Write text')
  await scrawl(page, 300, 300)
  await scrawl(page, 300, 345)
  await expect.poll(words(request)).toEqual(['Hello\nthere'])
  expect(asked).toHaveLength(1)
  expect(asked[0].map(line => line.length)).toEqual([3, 3])
  await expect.poll(() => inks(request)).toBe(0)
  const [text] = await texts(request)
  expect(text.fontSize).toBe(28)
  expect(Math.abs(text.x - 300)).toBeLessThan(3)
  expect(Math.abs(text.y + 17.5 - 312)).toBeLessThan(4)
  await expect(page.locator('.ink-fade')).toHaveCount(0)

  await page.locator('.bars').getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => inks(request)).toBe(6)
  expect(await texts(request)).toHaveLength(0)
  await page.waitForTimeout(1500) // ink that was brought back stays ink
  expect(asked).toHaveLength(1)
})

test('writing on beside and below goes on with the text; far away starts another', async ({ page, request }) => {
  await open(page, request, [['one'], ['two'], ['three'], ['four']])
  await take(page, 'Write text')
  await scrawl(page, 300, 300)
  await expect.poll(words(request)).toEqual(['one'])
  await scrawl(page, 385, 300)
  await expect.poll(words(request)).toEqual(['one two'])
  await scrawl(page, 300, 345)
  await expect.poll(words(request)).toEqual(['one two\nthree'])
  await scrawl(page, 700, 600)
  await expect.poll(words(request)).toEqual(['four', 'one two\nthree'])
})

test('two places written in one go are two texts', async ({ page, request }) => {
  await open(page, request, [['left', 'right']])
  await take(page, 'Write text')
  await scrawl(page, 200, 300, 2)
  await scrawl(page, 700, 500, 2)
  await expect.poll(words(request)).toEqual(['left', 'right'])
})

test('ink in a picked shape goes on with its words, and the shape grows', async ({ page, request }) => {
  const look = { strokeColor: '#1e1e1e', backgroundColor: 'transparent', strokeWidth: 2, roughness: 0, opacity: 100 }
  const box = { ...look, id: 'b', type: 'rectangle', x: 300, y: 300, width: 150, height: 60, label: { text: 'Queue' } }
  await open(page, request, [['of all the jobs that wait here'], ['no']], [box])
  await take(page, 'Write text')
  await tap(page, 320, 310)
  await expect(page.getByRole('toolbar', { name: 'Selection' })).toBeVisible()
  await scrawl(page, 330, 320, 2)
  await expect.poll(words(request)).toEqual(['Queue of all the jobs that wait here'])
  const grown = (await live(request)).find(e => e.type === 'rectangle')
  const [label] = await texts(request)
  expect(grown.height).toBeGreaterThan(60)
  expect(label.y).toBeGreaterThanOrEqual(grown.y)
  expect(label.y + label.height).toBeLessThanOrEqual(grown.y + grown.height + 1)
})

test('with no answer the ink stays, and Try again reads it', async ({ page, request }) => {
  await open(page, request, [null, ['late']])
  await take(page, 'Write text')
  await scrawl(page, 300, 300)
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect.poll(words(request)).toEqual(['late'])
  await expect.poll(() => inks(request)).toBe(0)
})

test('a drawing with no words in it stays, and the plain pen never turns into text', async ({ page, request }) => {
  const asked = await open(page, request, [['']])
  await take(page, 'Write text')
  await scrawl(page, 300, 300, 2)
  await expect(page.getByText('No words found in this ink')).toBeVisible()
  await take(page, 'Pen')
  await scrawl(page, 300, 500, 2)
  await expect.poll(() => inks(request)).toBe(4)
  await page.waitForTimeout(1200) // longer than the pen's rest
  expect(asked).toHaveLength(1)
})

test('a stroke begun while the reader works is read with the rest', async ({ page, request }) => {
  const asked = await open(page, request, [['hal'], ['half more']])
  let hold = () => {}
  await page.route('**/api/handwriting', async route => {
    if (route.request().method() === 'POST' && !asked.length) {
      await new Promise(resolve => {
        hold = resolve
      })
    }
    await route.fallback()
  })
  await take(page, 'Write text')
  await scrawl(page, 300, 300)
  await page.waitForRequest(r => r.url().endsWith('/api/handwriting') && r.method() === 'POST')
  await scrawl(page, 385, 300)
  hold()
  await expect.poll(words(request)).toEqual(['half more'])
  expect(asked[1][0]).toHaveLength(6)
})

test('a lone dash or underline stays ink and is never sent', async ({ page, request }) => {
  const asked = await open(page, request, [['word']])
  await take(page, 'Write text')
  await fire(page, 'pointerdown', 300, 300)
  for (const x of [320, 340, 360, 380]) await fire(page, 'pointermove', x, 301)
  await fire(page, 'pointerup', 380, 301)
  await page.waitForTimeout(1200) // longer than the pen's rest
  expect(asked).toHaveLength(0)
  await scrawl(page, 300, 500)
  await expect.poll(words(request)).toEqual(['word'])
  await expect.poll(() => inks(request)).toBe(1)
})

test('ink the Mac did not answer is read with the next writing, in the order it was written', async ({
  page,
  request,
}) => {
  const asked = await open(page, request, [null, ['first', 'second']])
  await take(page, 'Write text')
  await scrawl(page, 700, 300)
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
  await scrawl(page, 200, 500, 2)
  await fire(page, 'pointerdown', 760, 290) // a late dot on the first word
  await fire(page, 'pointermove', 761, 291)
  await fire(page, 'pointerup', 761, 291)
  await expect.poll(words(request)).toEqual(['first', 'second'])
  expect(asked[1].map(line => line.length)).toEqual([4, 2])
  await expect.poll(() => inks(request)).toBe(0)
})
