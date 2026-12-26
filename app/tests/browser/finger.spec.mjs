import { expect, test } from '@playwright/test'
import { openBlank, take } from './fixtures.mjs'

// Fingers on an iPad (frontend/src/Touch.tsx, reach.ts, pinch.ts) and the bar over a selection (SelectionBar.tsx, letters.ts).
test.describe.configure({ mode: 'parallel' }) // so --shard can split this file
test.use({
  hasTouch: true,
  viewport: { width: 1180, height: 820 },
  userAgent:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
})

const live = async request => (await (await request.get('/api/elements')).json()).elements.filter(e => !e.isDeleted)
const one = async (request, id) => (await live(request)).find(e => e.id === id)
const bar = page => page.getByRole('toolbar', { name: 'Selection' })
const look = { strokeColor: '#1e1e1e', backgroundColor: 'transparent', strokeWidth: 2, roughness: 0, opacity: 100 }
const box = (id, x, y, width = 160, height = 100) => ({ ...look, id, type: 'rectangle', x, y, width, height })

/** An empty page, then these on it: the view stays at the origin, so the page's units are the screen's. */
async function open(page, request, elements) {
  // an iPad has five touch points, Chrome's stand-in one. Made-up pointers cannot be captured: Chrome would throw in the
  // middle of Excalidraw's pointerdown
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => 5 })
    Element.prototype.setPointerCapture = () => {}
    // a page this device has not seen would open centred on what it holds
    const get = Storage.prototype.getItem
    Storage.prototype.getItem = function (key) {
      return key.startsWith('view:') ? '{"x":0,"y":0,"z":1}' : get.call(this, key)
    }
  })
  await openBlank(page, request)
  expect((await request.post('/api/elements/batch', { data: { elements } })).ok()).toBeTruthy()
  for (const e of elements) await expect.poll(async () => !!(await one(request, e.id))).toBe(true)
  await page.waitForTimeout(300) // the page draws what the server sent
}

// Pointer events as iPad Safari sends them, on the canvas.
const fire = (page, type, id, x, y, pointerType = 'touch') =>
  page.evaluate(
    ([type, pointerId, clientX, clientY, pointerType]) => {
      const up = type === 'pointerup' || type === 'pointercancel'
      document.querySelector('canvas.interactive').dispatchEvent(
        new PointerEvent(type, {
          pointerId,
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
    },
    [type, id, x, y, pointerType],
  )
async function drag(page, from, to, { type = 'touch', id = 1, lift = true } = {}) {
  await fire(page, 'pointerdown', id, ...from, type)
  for (let i = 1; i <= 10; i++)
    await fire(
      page,
      'pointermove',
      id,
      from[0] + ((to[0] - from[0]) * i) / 10,
      from[1] + ((to[1] - from[1]) * i) / 10,
      type,
    )
  if (lift) await fire(page, 'pointerup', id, ...to, type)
}
async function tap(page, ...points) {
  for (const [i, p] of points.entries()) await fire(page, 'pointerdown', i + 1, ...p)
  for (const [i, p] of points.entries()) await fire(page, 'pointerup', i + 1, ...p)
  await page.waitForTimeout(60)
}
const at = (request, id) => async () => {
  const e = await one(request, id)
  return [Math.round(e.x), Math.round(e.y)]
}

test('with the pen chosen, one finger drag moves a clear shape from its middle', async ({ page, request }) => {
  await open(page, request, [box('a', 300, 300)])
  await take(page, 'Pen')
  await drag(page, [380, 350], [480, 400])
  await expect.poll(at(request, 'a')).toEqual([400, 350])
  await expect(bar(page)).toBeVisible()
  await expect(bar(page).getByRole('button', { name: 'Duplicate' })).toBeVisible()
  await expect(bar(page).getByRole('button', { name: 'Bigger' })).toHaveCount(0)
})

test('a thin line is taken from near it, and a shape inside a holder before the holder', async ({ page, request }) => {
  const line = { ...look, id: 'l', type: 'line', x: 300, y: 620, width: 300, height: 0 }
  const points = [
    [0, 0],
    [300, 0],
  ]
  await open(page, request, [box('big', 250, 200, 500, 300), box('in', 400, 300, 120, 80), { ...line, points }])
  await drag(page, [420, 630], [420, 690])
  await expect.poll(at(request, 'l')).toEqual([300, 680])
  await drag(page, [460, 340], [500, 360])
  await expect.poll(at(request, 'in')).toEqual([440, 320])
  expect(await at(request, 'big')()).toEqual([250, 200])
})

test('the Pencil draws over a selection, and does not move it', async ({ page, request }) => {
  await open(page, request, [box('a', 300, 300)])
  await take(page, 'Pen')
  await tap(page, [380, 350])
  await expect(bar(page)).toBeVisible()
  await drag(page, [320, 320], [440, 380], { type: 'pen', id: 9 })
  await expect.poll(async () => (await live(request)).filter(e => e.type === 'freedraw').length).toBe(1)
  expect(await at(request, 'a')()).toEqual([300, 300])
})

test('a palm that dragged a shape before the Pencil landed is put back', async ({ page, request }) => {
  await open(page, request, [box('a', 300, 300)])
  await take(page, 'Pen')
  await drag(page, [380, 350], [480, 400], { id: 7, lift: false })
  await drag(page, [600, 500], [700, 600], { type: 'pen', id: 9 })
  await fire(page, 'pointerup', 7, 480, 400)
  await expect.poll(async () => (await live(request)).filter(e => e.type === 'freedraw').length).toBe(1)
  expect(await at(request, 'a')()).toEqual([300, 300])
})

test('two fingers zoom and keep the selection; two taps undo, three redo', async ({ page, request }) => {
  await open(page, request, [box('a', 300, 300)])
  await drag(page, [380, 350], [480, 400])
  await expect.poll(at(request, 'a')).toEqual([400, 350])
  await tap(page, [700, 600], [780, 600])
  await expect.poll(at(request, 'a')).toEqual([300, 300])
  await tap(page, [700, 600], [780, 600], [860, 600])
  await expect.poll(at(request, 'a')).toEqual([400, 350])
  await tap(page, [480, 400])
  await expect(bar(page)).toBeVisible()
  const was = await bar(page).boundingBox()
  await fire(page, 'pointerdown', 1, 400, 600)
  await fire(page, 'pointerdown', 2, 500, 600)
  for (let i = 1; i <= 10; i++) {
    await fire(page, 'pointermove', 1, 400 - 5 * i, 600)
    await fire(page, 'pointermove', 2, 500 + 5 * i, 600)
  }
  await fire(page, 'pointerup', 1, 350, 600)
  await fire(page, 'pointerup', 2, 550, 600)
  await expect(bar(page)).toBeVisible()
  await expect.poll(async () => (await bar(page).boundingBox()).y).not.toBe(was.y)
  expect(await at(request, 'a')()).toEqual([400, 350])
})

const heading = async page => {
  await bar(page).getByRole('button', { name: 'Text size' }).tap()
  await page.getByRole('button', { name: 'Heading 48' }).tap()
}

test('a double tap on empty paper types; the bar sets the font while the words stay open', async ({
  page,
  request,
}) => {
  await open(page, request, [])
  await page.touchscreen.tap(500, 400)
  await page.touchscreen.tap(500, 400)
  const area = page.locator('textarea.excalidraw-wysiwyg')
  await expect(area).toBeVisible()
  await page.keyboard.type('hello there')
  await bar(page).getByRole('button', { name: 'Plain' }).tap()
  await bar(page).getByRole('button', { name: 'Bigger' }).tap()
  await expect(area).toBeFocused()
  await page.keyboard.type(' you')
  await page.keyboard.press('Escape')
  const text = async () => (await live(request)).find(e => e.type === 'text')
  await expect.poll(async () => (await text())?.originalText).toBe('hello there you')
  expect((await text()).fontFamily).toBe(6)
  expect((await text()).fontSize).toBe(29) // one more than 28, the size new words start with
})

test('font and size of a picked text, each one undo; the words are measured again', async ({ page, request }) => {
  const words = {
    ...look,
    id: 't',
    type: 'text',
    x: 400,
    y: 400,
    text: 'measure me again',
    fontSize: 20,
    fontFamily: 5,
  }
  await open(page, request, [words])
  await tap(page, [430, 412])
  const was = await one(request, 't')
  await bar(page).getByRole('button', { name: 'Code' }).tap()
  await expect.poll(async () => (await one(request, 't')).fontFamily).toBe(8)
  const code = await one(request, 't')
  expect(code.width).not.toBe(was.width)
  await bar(page).getByRole('button', { name: 'Bigger' }).tap()
  await expect.poll(async () => (await one(request, 't')).fontSize).toBe(21)
  const big = await one(request, 't')
  // Linux rounds each letter's width, so it is not exact there
  expect(big.width / code.width).toBeCloseTo(21 / 20, 1)
  expect(big.height / code.height).toBeCloseTo(21 / 20, 2)
  await tap(page, [700, 600], [780, 600])
  await expect.poll(async () => (await one(request, 't')).fontSize).toBe(20)
  expect((await one(request, 't')).width).toBe(code.width)
  await tap(page, [700, 600], [780, 600])
  await expect.poll(async () => (await one(request, 't')).fontFamily).toBe(5)
  expect((await one(request, 't')).width).not.toBe(code.width)
})

test('bigger words in a box stay in the middle and the box grows down', async ({ page, request }) => {
  await open(page, request, [{ ...box('b', 400, 300, 160, 60), label: { text: 'orders and payments' } }])
  await tap(page, [480, 330])
  await heading(page)
  const label = async () => (await live(request)).find(e => e.containerId === 'b')
  await expect.poll(async () => (await label()).fontSize).toBe(48)
  const [b, t] = [await one(request, 'b'), await label()]
  expect(b.height).toBeGreaterThan(t.height)
  expect(b.y).toBe(300)
  expect(t.x + t.width / 2).toBeCloseTo(b.x + b.width / 2, 0)
  expect(t.y + t.height / 2).toBeCloseTo(b.y + b.height / 2, 0)
})

test('duplicate and delete from the bar', async ({ page, request }) => {
  await open(page, request, [{ ...box('b', 400, 300), label: { text: 'one' } }])
  await tap(page, [480, 350])
  await bar(page).getByRole('button', { name: 'Duplicate' }).tap()
  await expect.poll(async () => (await live(request)).length).toBe(4)
  await bar(page).getByRole('button', { name: 'Delete selected' }).tap()
  await expect.poll(async () => (await live(request)).length).toBe(2)
  expect(await one(request, 'b')).toBeTruthy()
})

test('the Pencil lands while words are open: the words stay and the stroke draws', async ({ page, request }) => {
  await open(page, request, [])
  await take(page, 'Pen')
  await page.touchscreen.tap(500, 400)
  await page.touchscreen.tap(500, 400)
  await expect(page.locator('textarea.excalidraw-wysiwyg')).toBeVisible()
  await page.keyboard.type('kept')
  await drag(page, [300, 600], [420, 650], { type: 'pen', id: 9 })
  await expect
    .poll(async () => (await live(request)).map(e => e.originalText ?? e.type).sort())
    .toEqual(['freedraw', 'kept'])
})

test('a finger draws the chosen shape, which stays picked, and the Pencil writes next', async ({ page, request }) => {
  await open(page, request, [])
  await take(page, 'Box')
  await drag(page, [300, 300], [460, 400])
  await expect.poll(async () => (await live(request)).map(e => e.type)).toEqual(['rectangle'])
  await expect(bar(page)).toBeVisible()
  await drag(page, [600, 500], [700, 560], { type: 'pen', id: 9 })
  await expect.poll(async () => (await live(request)).map(e => e.type).sort()).toEqual(['freedraw', 'rectangle'])
})

const typing = page => page.locator('textarea.excalidraw-wysiwyg')

test('two quick taps far apart are not a double tap', async ({ page, request }) => {
  await open(page, request, [])
  await page.touchscreen.tap(300, 600)
  await page.touchscreen.tap(800, 300)
  await page.waitForTimeout(200)
  await expect(typing(page)).toHaveCount(0)
})

test('a two-finger tap with the arrow, the text or the box tool leaves nothing, and the tool still works', async ({
  page,
  request,
}) => {
  await open(page, request, [])
  for (const tool of ['Arrow', 'Text', 'Box']) {
    await take(page, tool)
    await tap(page, [400, 500], [500, 500])
    await expect(typing(page)).toHaveCount(0)
    await fire(page, 'pointermove', 5, 700, 300)
  }
  await page.waitForTimeout(300)
  expect(await live(request)).toEqual([])
  await drag(page, [300, 300], [460, 400])
  await expect.poll(async () => (await live(request)).map(e => e.type)).toEqual(['rectangle'])
  await take(page, 'Arrow')
  await drag(page, [600, 500], [760, 560])
  await expect.poll(async () => (await live(request)).map(e => e.type).sort()).toEqual(['arrow', 'rectangle'])
  const arrow = (await live(request)).find(e => e.type === 'arrow')
  expect([Math.round(arrow.x), Math.round(arrow.y)]).toEqual([600, 500])
  await take(page, 'Text')
  await tap(page, [300, 650])
  await expect(typing(page)).toBeVisible()
})

test('a page moved by two fingers stays when the Pencil lands; a palm the system takes back does not move it', async ({
  page,
  request,
}) => {
  await open(page, request, [box('a', 300, 300)])
  await take(page, 'Pen')
  await tap(page, [380, 350])
  const y = async () => Math.round((await bar(page).boundingBox()).y)
  await page.waitForTimeout(250) // the bar slides in
  const was = await y()
  const pan = async wait => {
    await fire(page, 'pointerdown', 1, 600, 500)
    await fire(page, 'pointerdown', 2, 700, 500)
    for (let i = 1; i <= 5; i++) {
      await page.waitForTimeout(wait)
      await fire(page, 'pointermove', 1, 600, 500 + 10 * i)
      await fire(page, 'pointermove', 2, 700, 500 + 10 * i)
    }
    await page.waitForTimeout(60)
  }
  await pan(0)
  await expect.poll(y).toBeGreaterThan(was + 40) // the first px tell a pan from a tap
  await fire(page, 'pointercancel', 1, 600, 550)
  await fire(page, 'pointercancel', 2, 700, 550)
  await expect.poll(y).toBe(was)
  await pan(130)
  await expect.poll(y).toBeGreaterThan(was + 40)
  const by = (await y()) - was
  await drag(page, [900, 500], [960, 560], { type: 'pen', id: 9 })
  await expect.poll(async () => (await live(request)).filter(e => e.type === 'freedraw').length).toBe(1)
  const stroke = (await live(request)).find(e => e.type === 'freedraw')
  expect(Math.abs(stroke.y - (500 - by))).toBeLessThan(2)
})

test('inside an opened group a tap picks the part, and a drag moves only it', async ({ page, request }) => {
  const filled = { backgroundColor: '#a5d8ff', groupIds: ['g'] }
  await open(page, request, [
    { ...box('a', 300, 300), ...filled },
    { ...box('b', 520, 300), ...filled },
  ])
  await page.touchscreen.tap(380, 350)
  await page.touchscreen.tap(380, 350)
  await page.waitForTimeout(400)
  await drag(page, [600, 350], [600, 450])
  await expect.poll(at(request, 'b')).toEqual([520, 400])
  expect(await at(request, 'a')()).toEqual([300, 300])
})

test('a copy of a thing in a frame stays in the frame; a frame that goes leaves what is locked', async ({
  page,
  request,
}) => {
  const frame = { ...box('f', 250, 200, 500, 300), type: 'frame', name: 'F' }
  await open(page, request, [
    { ...box('in', 320, 280), frameId: 'f' },
    { ...box('kept', 560, 280, 100, 80), frameId: 'f', locked: true },
    frame,
  ])
  await tap(page, [400, 330])
  await bar(page).getByRole('button', { name: 'Duplicate' }).tap()
  await expect.poll(async () => (await live(request)).length).toBe(4)
  expect((await live(request)).filter(e => e.frameId === 'f').length).toBe(3)
  await tap(page, [250, 480]) // the frame's border
  await bar(page).getByRole('button', { name: 'Delete selected' }).tap()
  await expect.poll(async () => (await live(request)).map(e => [e.id, e.frameId ?? null])).toEqual([['kept', null]])
})

test('a box that grows for bigger words takes its arrows along', async ({ page, request }) => {
  const arrow = {
    ...look,
    id: 'r',
    type: 'arrow',
    x: 480,
    y: 360,
    width: 0,
    height: 200,
    points: [
      [0, 0],
      [0, 200],
    ],
    startBinding: { elementId: 'b', focus: 0, gap: 1 },
  }
  const bound = { boundElements: [{ type: 'arrow', id: 'r' }] }
  await open(page, request, [
    { ...box('b', 400, 300, 160, 60), ...bound, label: { text: 'orders and payments' } },
    arrow,
  ])
  await tap(page, [430, 312])
  await heading(page)
  await expect.poll(async () => (await one(request, 'b')).height).toBeGreaterThan(100)
  const [b, r] = [await one(request, 'b'), await one(request, 'r')]
  expect(Math.abs(r.y - b.y - b.height)).toBeLessThan(12)
  expect(r.y + r.height).toBeCloseTo(560, 0)
})

test('on a narrow page the bar keeps buttons a finger can hit, and lies low when a shape fills the page', async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 320, height: 780 })
  await open(page, request, [{ ...box('b', 40, 90, 240, 640), label: { text: 'one' } }])
  await tap(page, [60, 400])
  await expect(bar(page)).toBeVisible()
  await page.waitForTimeout(250) // it comes in a little smaller
  for (const button of await bar(page).getByRole('button').all()) {
    const { x, width, height } = await button.boundingBox()
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(44)
    expect(x).toBeGreaterThanOrEqual(0)
    expect(x + width).toBeLessThanOrEqual(320)
  }
  const { y, height } = await bar(page).boundingBox()
  expect(y).toBeGreaterThan(390)
  expect(y + height).toBeLessThanOrEqual(780 - 176)
})
