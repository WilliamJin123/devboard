import { expect, test } from '@playwright/test'
import { openBlank, take } from './fixtures.mjs'

// What is picked, one by one (frontend/src/Touch.tsx), and where its copy lands (place.ts).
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

const box = (id, x, y, more = {}) => ({ ...look, id, type: 'rectangle', x, y, width: 100, height: 80, ...more })
const [A, B, C] = [box('a', 30, 220), box('b', 200, 220), box('c', 30, 400)]
const [onA, onB, onC, paper] = [
  [80, 260],
  [250, 260],
  [80, 440],
  [300, 560],
]
const bar = page => page.getByRole('toolbar', { name: 'Selection' })
/** What is picked goes, and comes back: the ids that were picked. */
async function picked(page, request) {
  await page.waitForTimeout(350) // no double tap with the tap before
  const all = (await live(request)).map(e => e.id)
  if (!(await bar(page).count())) return []
  await bar(page).getByRole('button', { name: 'Delete selected' }).click()
  await expect.poll(async () => (await live(request)).length).toBeLessThan(all.length)
  const left = (await live(request)).map(e => e.id)
  await undo(page)
  await expect.poll(async () => (await live(request)).length).toBe(all.length)
  await page.waitForTimeout(350)
  await tap(page, paper) // the undo picked them again
  return all.filter(id => !left.includes(id)).sort()
}
const at = async (request, id) => {
  const e = await one(request, id)
  return [Math.round(e.x), Math.round(e.y)]
}

for (const [width, height] of SIZES)
  test(`at ${width} x ${height}, Select in hand: taps add and drop, paper lets go`, async ({ page, request }) => {
    await page.setViewportSize({ width, height })
    await open(page, request, [A, B, C])
    await take(page, 'Select')
    await tap(page, onA)
    await tap(page, onB)
    expect(await picked(page, request)).toEqual(['a', 'b'])
    await tap(page, onA)
    await tap(page, onB)
    await page.waitForTimeout(350)
    await tap(page, onA)
    expect(await picked(page, request)).toEqual(['b'])
    await tap(page, onA)
    await tap(page, paper)
    expect(await picked(page, request)).toEqual([])
  })

test('Select in hand: a drag moves all that is picked, or only the thing under it when that is not', async ({
  page,
  request,
}) => {
  await open(page, request, [A, B, C])
  await take(page, 'Select')
  await tap(page, onA)
  await tap(page, onB)
  await drag(page, [onA, [100, 290]])
  await expect.poll(() => at(request, 'a')).toEqual([50, 250])
  expect(await at(request, 'b')).toEqual([220, 250])
  await drag(page, [onC, [110, 460]])
  await expect.poll(() => at(request, 'c')).toEqual([60, 420])
  expect(await at(request, 'a')).toEqual([50, 250])
  expect(await picked(page, request)).toEqual(['c'])
})

test('Select in hand: a group and a box with words count as one, and the Pencil gathers too', async ({
  page,
  request,
}) => {
  const g = { groupIds: ['g'] }
  await open(page, request, [
    { ...A, ...g },
    { ...B, ...g },
    { ...C, label: { text: 'words' } },
  ])
  await expect.poll(async () => (await live(request)).length).toBe(4) // the words are a thing of their own
  await take(page, 'Select')
  const pen = async p => {
    await fire(page, 'pointerdown', 9, p, 'pen')
    await fire(page, 'pointerup', 9, p, 'pen')
    await page.waitForTimeout(60)
  }
  await pen(onC)
  await pen(onA)
  await page.waitForTimeout(600) // the hand of the Pencil is off the glass
  expect((await picked(page, request)).filter(id => id.length === 1)).toEqual(['a', 'b', 'c'])
  await pen(onC)
  await pen(onB)
  await pen(onC)
  await page.waitForTimeout(600)
  expect(await picked(page, request)).toEqual(['a', 'b'])
})

test('Select in hand: two fingers leave the pick; with the pen in hand a tap still picks one', async ({
  page,
  request,
}) => {
  await open(page, request, [A, B, C])
  await take(page, 'Select')
  await tap(page, onA)
  await tap(page, onB)
  await fire(page, 'pointerdown', 1, onC)
  await fire(page, 'pointerdown', 2, [200, 440])
  for (let i = 1; i <= 5; i++) await fire(page, 'pointermove', 2, [200 + 6 * i, 440])
  await fire(page, 'pointerup', 1, onC)
  await fire(page, 'pointerup', 2, [230, 440])
  await expect(bar(page)).toBeVisible()
  await page.waitForTimeout(600)
  expect(await picked(page, request)).toEqual(['a', 'b'])
})
for (const type of ['touch', 'pen'])
  test(`Select in hand: an arrow tapped by ${type} is dragged by its end`, async ({ page, request }) => {
    const points = [
      [0, 0],
      [200, 100],
    ]
    await open(page, request, [{ ...look, id: 'r', type: 'arrow', x: 60, y: 260, width: 200, height: 100, points }])
    await take(page, 'Select')
    await fire(page, 'pointerdown', 9, [160, 310], type)
    await fire(page, 'pointerup', 9, [160, 310], type)
    await page.waitForTimeout(400)
    const to = [300, 480]
    await drag(page, [[260, 360], to], { type, id: 9 })
    await expect.poll(async () => (await one(request, 'r')).points.at(-1).map(Math.round)).toEqual([240, 220])
    expect(await at(request, 'r')).toEqual([60, 260])
  })
test('with the pen in hand a tap picks one thing', async ({ page, request }) => {
  await open(page, request, [A, B])
  await take(page, 'Pen')
  await tap(page, onA)
  await tap(page, onB)
  expect(await picked(page, request)).toEqual(['b'])
})

/** Where the copy is, next to its original. */
async function copied(page, request, id) {
  const before = (await live(request)).map(e => e.id)
  await bar(page).getByRole('button', { name: 'Duplicate' }).click()
  await expect.poll(async () => (await live(request)).length).toBeGreaterThan(before.length)
  const [o, c] = [await one(request, id), (await live(request)).find(e => !before.includes(e.id))]
  return [Math.round(c.x - o.x), Math.round(c.y - o.y)]
}
for (const [width, height] of SIZES)
  test(`at ${width} x ${height} a copy lands to the right, the next in a row, in one undo step each`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width, height })
    await open(page, request, [{ ...A, width: 60 }])
    await tap(page, [60, 260])
    expect(await copied(page, request, 'a')).toEqual([84, 0])
    await bar(page).getByRole('button', { name: 'Duplicate' }).click()
    await expect
      .poll(async () => (await live(request)).map(e => Math.round(e.x)).sort((a, b) => a - b))
      .toEqual([30, 114, 198])
    await undo(page)
    await expect.poll(async () => (await live(request)).length).toBe(2)
    await undo(page)
    await expect.poll(async () => (await live(request)).length).toBe(1)
  })
test('a copy goes below at the right edge, and stays in its frame', async ({ page, request }) => {
  const frame = { ...box('f', 200, 180), type: 'frame', name: 'F', width: 260, height: 300 }
  const small = { ...frame, id: 'g', x: 520, y: 180, width: 130, height: 110 }
  await open(page, request, [
    box('edge', 1040, 300),
    { ...box('in', 330, 200), frameId: 'f' },
    { ...box('tight', 525, 185), frameId: 'g' },
    frame,
    small,
  ])
  await tap(page, [1090, 340])
  expect(await copied(page, request, 'edge')).toEqual([0, 104])
  await tap(page, [380, 240])
  expect(await copied(page, request, 'in')).toEqual([0, 104])
  await tap(page, [575, 225])
  expect(await copied(page, request, 'tight')).toEqual([24, 24])
})

test.describe('with a mouse', () => {
  test.use({ hasTouch: false, viewport: { width: 1440, height: 900 } })
  const click = async (page, p, keys) => {
    await fire(page, 'pointermove', 1, p, 'mouse', { buttons: 0 })
    await fire(page, 'pointerdown', 1, p, 'mouse', keys)
    await fire(page, 'pointerup', 1, p, 'mouse', keys)
    await page.waitForTimeout(60)
  }
  // the Undo button stands in for the two fingers
  const gone = async (page, request) => {
    const all = (await live(request)).map(e => e.id)
    if (!(await bar(page).count())) return []
    await bar(page).getByRole('button', { name: 'Delete selected' }).click()
    await expect.poll(async () => (await live(request)).length).toBeLessThan(all.length)
    const left = (await live(request)).map(e => e.id)
    return all.filter(id => !left.includes(id)).sort()
  }
  const inner = box('in', 420, 260)
  const outer = box('out', 380, 220, { width: 400, height: 300 })

  test('a click in a clear box picks it, Shift adds, the inner one comes first', async ({ page, request }) => {
    await open(page, request, [outer, inner, A, B], 0)
    await take(page, 'Select')
    await click(page, onA)
    await click(page, onB, { shiftKey: true })
    expect(await gone(page, request)).toEqual(['a', 'b'])
    await click(page, [470, 300])
    expect(await gone(page, request)).toEqual(['in'])
    await click(page, [600, 450])
    expect(await gone(page, request)).toEqual(['out'])
  })
  test('Shift and a click in a picked clear box drops only that one', async ({ page, request }) => {
    await open(page, request, [A, B, C], 0)
    await take(page, 'Select')
    await click(page, onA)
    await click(page, onB, { shiftKey: true })
    await click(page, onC, { shiftKey: true })
    await click(page, onB, { shiftKey: true })
    expect(await gone(page, request)).toEqual(['a', 'c'])
  })
  test('a press and drag in a clear box is still a box around things; a click beside picks nothing', async ({
    page,
    request,
  }) => {
    await open(page, request, [outer, inner, A], 0)
    await take(page, 'Select')
    await click(page, onA)
    await click(page, [300, 600])
    expect(await gone(page, request)).toEqual([])
    await drag(
      page,
      [
        [400, 240],
        [560, 380],
      ],
      { type: 'mouse', lift: false },
    )
    await page.waitForTimeout(50) // Excalidraw hears one move a frame
    await fire(page, 'pointermove', 1, [560, 380], 'mouse')
    await fire(page, 'pointerup', 1, [560, 380], 'mouse')
    expect(await gone(page, request)).toEqual(['in'])
    expect(await at(request, 'out')).toEqual([380, 220])
  })
})
