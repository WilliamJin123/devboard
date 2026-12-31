import { expect, test } from '@playwright/test'
import { openBlank, take } from './fixtures.mjs'

// The Pencil with Text in hand (frontend/src/Write.tsx, inkLines.ts) and in open words (inBox.ts): ink turns into text. The reader is played here, so the words are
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

const fire = (page, type, x, y, pointerType = 'pen', buttons = 1) =>
  page.evaluate(
    async ([type, clientX, clientY, pointerType, buttons]) => {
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
          buttons: up ? 0 : buttons,
          pressure: up || !buttons ? 0 : 0.5,
        }),
      )
      // Excalidraw takes one point a frame
      if (type === 'pointermove') await new Promise(done => requestAnimationFrame(done))
    },
    [type, x, y, pointerType, buttons],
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
  await take(page, 'Text')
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
  await take(page, 'Text')
  await scrawl(page, 300, 300)
  await expect.poll(words(request)).toEqual(['one'])
  await scrawl(page, 385, 300)
  await expect.poll(words(request)).toEqual(['one two'])
  await scrawl(page, 300, 345)
  await expect.poll(words(request)).toEqual(['one two\nthree'])
  await scrawl(page, 700, 600)
  await expect.poll(words(request)).toEqual(['four', 'one two\nthree'])
})

/** Pixels in the red of the guides. */
const guideRed = page =>
  page.evaluate(() => {
    const c = document.querySelector('canvas.interactive')
    const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height)
    let n = 0
    for (let i = 0; i < data.length; i += 4)
      if (data[i + 3] > 100 && data[i] > 200 && data[i + 1] < 140 && data[i + 2] < 140) n++
    return n
  })

test('no guides while the Pencil writes; a mouse with Text still gets them', async ({ page, request }) => {
  const look = { strokeColor: '#1e1e1e', backgroundColor: 'transparent', strokeWidth: 2, roughness: 0, opacity: 100 }
  const box = { ...look, id: 'b', type: 'rectangle', x: 300, y: 300, width: 150, height: 60 }
  await open(page, request, [['side']], [box])
  await take(page, 'Text')
  const hover = async type => {
    for (const x of [598, 600]) await fire(page, 'pointermove', x, 300, type, 0)
    await page.waitForTimeout(150)
  }
  await hover('mouse')
  expect(await guideRed(page)).toBeGreaterThan(20)
  await hover('pen')
  expect(await guideRed(page)).toBe(0)
  await fire(page, 'pointerdown', 600, 300)
  await fire(page, 'pointermove', 620, 324)
  await page.waitForTimeout(100)
  expect(await guideRed(page)).toBe(0)
  await fire(page, 'pointerup', 620, 324)
})

test('two places written in one go are two texts', async ({ page, request }) => {
  await open(page, request, [['left', 'right']])
  await take(page, 'Text')
  await scrawl(page, 200, 300, 2)
  await scrawl(page, 700, 500, 2)
  await expect.poll(words(request)).toEqual(['left', 'right'])
})

test('ink in a shape goes on with its words, and the shape grows', async ({ page, request }) => {
  const look = { strokeColor: '#1e1e1e', backgroundColor: 'transparent', strokeWidth: 2, roughness: 0, opacity: 100 }
  const box = { ...look, id: 'b', type: 'rectangle', x: 300, y: 300, width: 150, height: 60, label: { text: 'Queue' } }
  await open(page, request, [['of all the jobs that wait here'], ['no']], [box])
  await take(page, 'Text')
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
  await take(page, 'Text')
  await scrawl(page, 300, 300)
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect.poll(words(request)).toEqual(['late'])
  await expect.poll(() => inks(request)).toBe(0)
})

test('a drawing with no words in it stays, and the plain pen never turns into text', async ({ page, request }) => {
  const asked = await open(page, request, [['']])
  await take(page, 'Text')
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
  await take(page, 'Text')
  await scrawl(page, 300, 300)
  await page.waitForRequest(r => r.url().endsWith('/api/handwriting') && r.method() === 'POST')
  await scrawl(page, 385, 300)
  hold()
  await expect.poll(words(request)).toEqual(['half more'])
  expect(asked[1][0]).toHaveLength(6)
})

test('a lone dash or underline stays ink and is never sent', async ({ page, request }) => {
  const asked = await open(page, request, [['word']])
  await take(page, 'Text')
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
  await take(page, 'Text')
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

const field = page => page.locator('textarea.excalidraw-wysiwyg')
/** Two taps of a finger, as the touch screen gives them. */
const twoTaps = async (page, x, y) => {
  await page.waitForTimeout(600) // a finger right after the Pencil is the palm
  await page.touchscreen.tap(x, y)
  await page.touchscreen.tap(x, y)
  await expect(field(page)).toBeFocused()
  // Excalidraw listens for what closes the words from the next frame on; no hand is that quick
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => setTimeout(done, 50))))
}
const penTap = async (page, x, y) => {
  await fire(page, 'pointerdown', x, y)
  await fire(page, 'pointerup', x, y)
}
const look = { strokeColor: '#1e1e1e', backgroundColor: 'transparent', strokeWidth: 2, roughness: 0, opacity: 100 }

test('a Pencil tap with Text opens a box, and what is written in it is typed there', async ({ page, request }) => {
  const asked = await open(page, request, [['Buy milk'], ['and eggs']])
  await take(page, 'Text')
  await penTap(page, 300, 300)
  await expect(field(page)).toBeFocused()
  await scrawl(page, 310, 290)
  await expect(field(page)).toHaveValue('Buy milk')
  await expect(page.locator('.ink-over')).toHaveCount(0)
  await scrawl(page, 420, 290)
  await expect(field(page)).toHaveValue('Buy milk and eggs')
  await page.keyboard.type('!')
  await page.keyboard.press('Escape')
  await expect.poll(words(request)).toEqual(['Buy milk and eggs!'])
  expect(asked).toHaveLength(2)
  expect(await inks(request)).toBe(0)
  await expect(page.getByRole('button', { name: 'Pen', exact: true })).toHaveAttribute('aria-pressed', 'true')
})

test('a Pencil tap in open words moves the caret, and the writing lands there', async ({ page, request }) => {
  await open(page, request, [['big']])
  await take(page, 'Text')
  await penTap(page, 300, 300)
  await expect(field(page)).toBeFocused()
  await page.keyboard.type('the dog')
  const at = await field(page).boundingBox()
  // just after "the "
  const x = await field(page).evaluate(f => {
    const pen = document.createElement('canvas').getContext('2d')
    pen.font = getComputedStyle(f).font
    return pen.measureText('the ').width
  })
  await penTap(page, at.x + x + 1, at.y + at.height / 2)
  expect(await field(page).evaluate(f => [f.selectionStart, f.selectionEnd])).toEqual([4, 4])
  await scrawl(page, at.x + 20, at.y)
  await expect(field(page)).toHaveValue('the big dog')
  expect(await field(page).evaluate(f => f.selectionEnd)).toBe(8)
})

test('after the Pencil wrote in open words, a finger still presses buttons', async ({ page, request }) => {
  await open(page, request, [['milk']])
  await take(page, 'Text')
  await penTap(page, 300, 300)
  await expect(field(page)).toBeFocused()
  await scrawl(page, 310, 290)
  await expect(field(page)).toHaveValue('milk')
  /** Is a touch on the open words kept from the iPad? Chromium has no touchType; Safari does. */
  const kept = touchType =>
    field(page).evaluate((f, touchType) => {
      const e = new Event('touchstart', { bubbles: true, cancelable: true })
      Object.assign(e, { touches: [], changedTouches: [{ touchType }] })
      return !f.dispatchEvent(e)
    }, touchType)
  expect(await kept('stylus')).toBe(true)
  expect(await kept('direct')).toBe(false)
  await fire(page, 'pointerdown', 320, 300)
  expect(await kept('direct')).toBe(true) // the pen is down: a touch now is the hand
  await fire(page, 'pointerup', 320, 300)
  await page.waitForTimeout(600) // a finger right after the Pencil is the palm
  const at = await page.getByRole('button', { name: 'Send to Claude' }).boundingBox()
  await page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2)
  await expect(page.getByLabel('Message to Claude')).toBeVisible()
})

test('the pen writes in a shape whose words are open', async ({ page, request }) => {
  const box = { ...look, id: 'b', type: 'rectangle', x: 300, y: 300, width: 300, height: 120, label: { text: 'Queue' } }
  await open(page, request, [['of jobs']], [box])
  await take(page, 'Pen')
  await twoTaps(page, 450, 360)
  await scrawl(page, 320, 385, 2)
  await expect(field(page)).toHaveValue('Queue of jobs')
  await page.keyboard.press('Escape')
  await expect.poll(words(request)).toEqual(['Queue of jobs'])
  expect(await inks(request)).toBe(0)
})

test('ink not read yet when the words are closed still goes into them', async ({ page, request }) => {
  await open(page, request, [['late']])
  await take(page, 'Text')
  await penTap(page, 300, 300)
  await expect(field(page)).toBeFocused()
  await page.keyboard.type('never')
  await scrawl(page, 390, 290)
  await page.keyboard.press('Escape')
  await expect.poll(words(request)).toEqual(['never late'])
  await expect.poll(() => inks(request)).toBe(0)
})

test('with no answer in open words the ink stays, and Try again types it', async ({ page, request }) => {
  await open(page, request, [null, ['again']])
  await take(page, 'Text')
  await penTap(page, 300, 300)
  await expect(field(page)).toBeFocused()
  await scrawl(page, 310, 290)
  await page.getByRole('button', { name: 'Try again' }).click()
  await page.keyboard.press('Escape')
  await expect.poll(words(request)).toEqual(['again'])
  await expect.poll(() => inks(request)).toBe(0)
})

test('the Pencil away from open words closes them: a tap leaves no dot, a small o is drawn', async ({
  page,
  request,
}) => {
  await open(page, request, [])
  await take(page, 'Text')
  await penTap(page, 300, 300)
  await expect(field(page)).toBeFocused()
  await page.keyboard.type('words')
  await penTap(page, 800, 600)
  await expect(field(page)).toHaveCount(0)
  await expect.poll(words(request)).toEqual(['words'])
  expect(await inks(request)).toBe(0)

  await twoTaps(page, 330, 300)
  await fire(page, 'pointerdown', 800, 600)
  for (const [x, y] of [
    [812, 606],
    [812, 618],
    [800, 622],
    [792, 612],
    [800, 600],
  ])
    await fire(page, 'pointermove', x, y)
  await fire(page, 'pointerup', 800, 600)
  await expect(field(page)).toHaveCount(0)
  await expect.poll(() => inks(request)).toBe(1)
})

test('ink in an empty shape becomes its label', async ({ page, request }) => {
  await open(
    page,
    request,
    [['Queue']],
    [{ ...look, id: 'b', type: 'rectangle', x: 300, y: 300, width: 200, height: 90 }],
  )
  await take(page, 'Text')
  await scrawl(page, 330, 320)
  await expect.poll(words(request)).toEqual(['Queue'])
  const [label] = await texts(request)
  expect(label.containerId).toBe('b')
  expect(Math.abs(label.x + label.width / 2 - 400)).toBeLessThan(2)
  const shape = (await live(request)).find(e => e.type === 'rectangle')
  expect(shape.boundElements).toEqual([{ type: 'text', id: label.id }])
})

test('Text stays in hand while the Pencil writes, and a finger still opens a box', async ({ page, request }) => {
  await open(page, request, [['one']])
  await take(page, 'Text')
  const button = page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: 'Text', exact: true })
  await scrawl(page, 300, 300)
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(words(request)).toEqual(['one'])
  await page.waitForTimeout(600) // a finger right after the Pencil is the palm
  await tap(page, 700, 500)
  await expect(field(page)).toBeFocused()
})

test('a written dash is a bullet, on the page and in open words; after words on their line it is a dash', async ({
  page,
  request,
}) => {
  await open(page, request, [['- milk', '-Eggs'], ['- tea'], ['- two'], ['-Bread']])
  await take(page, 'Text')
  await scrawl(page, 300, 300)
  await scrawl(page, 300, 345)
  await expect.poll(words(request)).toEqual(['• milk\n• Eggs'])
  await scrawl(page, 300, 390)
  await expect.poll(words(request)).toEqual(['• milk\n• Eggs\n• tea'])
  await scrawl(page, 385, 390)
  await expect.poll(words(request)).toEqual(['• milk\n• Eggs\n• tea - two'])
  const [t] = await texts(request)
  await twoTaps(page, t.x + 40, t.y + 20)
  await field(page).evaluate(f => f.setSelectionRange(f.value.length, f.value.length))
  await scrawl(page, t.x, t.y + t.height + 12)
  await expect(field(page)).toHaveValue('• milk\n• Eggs\n• tea - two\n• Bread')
})

for (const tool of ['Pen', 'Text'])
  test(`a Pencil tap on a checkbox ticks it with ${tool} in hand, and leaves no dot`, async ({ page, request }) => {
    const list = { id: 'list', type: 'text', x: 300, y: 300, text: '☐ milk\n☐ eggs', fontSize: 28 }
    await open(page, request, [], [list])
    await take(page, tool)
    await fire(page, 'pointerdown', 311, 353)
    await fire(page, 'pointerup', 311, 353)
    await expect.poll(words(request)).toEqual(['☐ milk\n☑ eggs'])
    expect(await inks(request)).toBe(0)
    await expect(field(page)).toHaveCount(0)
  })
