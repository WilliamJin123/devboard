import { expect, test } from '@playwright/test'
import { openBlank, take } from './fixtures.mjs'

// A finger held on a thing (frontend/src/Touch.tsx): the menu that opens acts on what was picked when it opened.
test.describe.configure({ mode: 'parallel' }) // so --shard can split this file
test.use({
  hasTouch: true,
  viewport: { width: 1180, height: 820 },
  userAgent:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
})
const SIZES = [
  [1180, 820],
  [820, 1180],
  [390, 844],
]

const live = async request => (await (await request.get('/api/elements')).json()).elements.filter(e => !e.isDeleted)
const one = async (request, id) => (await live(request)).find(e => e.id === id)
const look = { strokeColor: '#1e1e1e', backgroundColor: 'transparent', strokeWidth: 2, roughness: 0, opacity: 100 }

/** An empty page, then these on it: the view stays at the origin, so the page's units are the screen's. */
async function open(page, request, elements, touches = 5) {
  await page.addInitScript(touches => {
    Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => touches })
    Element.prototype.setPointerCapture = () => {} // a made-up pointer cannot be captured
    const get = Storage.prototype.getItem
    Storage.prototype.getItem = function (key) {
      return key.startsWith('view:') ? '{"x":0,"y":0,"z":1}' : get.call(this, key)
    }
  }, touches)
  await openBlank(page, request)
  expect((await request.post('/api/elements/batch', { data: { elements } })).ok()).toBeTruthy()
  for (const e of elements) await expect.poll(async () => !!(await one(request, e.id))).toBe(true)
  await page.waitForTimeout(300) // the page draws what the server sent
}

// Pointer events as iPad Safari sends them, on the canvas.
const fire = (page, type, id, [x, y], pointerType = 'touch', keys = {}) =>
  page.evaluate(
    ([type, pointerId, clientX, clientY, pointerType, keys]) => {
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
          ...keys,
        }),
      )
    },
    [type, id, x, y, pointerType, keys],
  )
/** Down at the first point, by the others, up at the last. */
async function drag(page, points, { type = 'touch', id = 1, lift = true, keys = {} } = {}) {
  await fire(page, 'pointerdown', id, points[0], type, keys)
  for (const [n, to] of points.slice(1).entries())
    for (let i = 1; i <= 6; i++) {
      const from = points[n]
      const at = [from[0] + ((to[0] - from[0]) * i) / 6, from[1] + ((to[1] - from[1]) * i) / 6]
      await fire(page, 'pointermove', id, at, type, keys)
    }
  if (lift) await fire(page, 'pointerup', id, points.at(-1), type, keys)
}
async function tap(page, ...points) {
  for (const [i, p] of points.entries()) await fire(page, 'pointerdown', i + 1, p)
  for (const [i, p] of points.entries()) await fire(page, 'pointerup', i + 1, p)
  await page.waitForTimeout(60)
}
const undo = page => tap(page, [40, 620], [120, 620])

const box = (id, x, y, more = {}) => ({ ...look, id, type: 'rectangle', x, y, width: 120, height: 80, ...more })
/** Long enough for the menu, then up. */
async function hold(page, at, end = 'pointerup') {
  await fire(page, 'pointerdown', 1, at)
  await page.waitForTimeout(700)
  await fire(page, end, 1, at)
  await page.waitForTimeout(100)
}
// At 390 the tools lie over the last rows, so the row is pressed from the page.
const row = (page, name) =>
  page.evaluate(name => {
    const rows = [...document.querySelectorAll('.context-menu-item')]
    rows.find(r => r.textContent.trim().startsWith(name)).click()
  }, name)
const groups = async request => (await live(request)).map(e => e.groupIds?.at(-1) ?? null)
const oneGroup = async request => {
  const [a, b] = await groups(request)
  return !!a && a === b
}
const pickBoth = page =>
  drag(page, [
    [30, 200],
    [370, 420],
  ])

for (const [width, height] of SIZES)
  test(`at ${width} x ${height} the menu acts on the clear box it was opened on`, async ({ page, request }) => {
    await page.setViewportSize({ width, height })
    await open(page, request, [box('a', 40, 240)])
    await take(page, 'Pen')
    await hold(page, [100, 280])
    await row(page, 'Delete')
    await expect.poll(async () => (await live(request)).length).toBe(0)
    await undo(page)
    await expect.poll(async () => (await live(request)).length).toBe(1)
  })

for (const [where, at] of [
  ['one of them', [100, 280]],
  ['the paper between them', [185, 300]],
])
  test(`two picked, held on ${where}: Group groups both, in one undo step`, async ({ page, request }) => {
    await open(page, request, [box('a', 40, 240), box('b', 210, 300)])
    await take(page, 'Pen')
    await pickBoth(page)
    await hold(page, at)
    await row(page, 'Group selection')
    await expect.poll(() => oneGroup(request)).toBe(true)
    await undo(page)
    await expect.poll(() => groups(request)).toEqual([null, null])
  })

test('a hold on something else picks only that; a hold the system takes back keeps it too', async ({
  page,
  request,
}) => {
  await open(page, request, [box('a', 40, 240), box('b', 210, 300), box('c', 60, 450)])
  await take(page, 'Pen')
  await pickBoth(page)
  await hold(page, [120, 490], 'pointercancel')
  await row(page, 'Delete')
  await expect.poll(async () => (await live(request)).map(e => e.id).sort()).toEqual(['a', 'b'])
})

test('with Select in hand a hold is for the one thing under it', async ({ page, request }) => {
  await open(page, request, [box('a', 40, 240), box('c', 60, 450)])
  await take(page, 'Select')
  await tap(page, [100, 280])
  await hold(page, [120, 490])
  await row(page, 'Delete')
  await expect.poll(async () => (await live(request)).map(e => e.id)).toEqual(['a'])
})
