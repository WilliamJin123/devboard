import { expect, test } from '@playwright/test'
import { openBlank, take } from './fixtures.mjs'

// An arrow ties to the shape it starts or ends in, also a clear one (frontend/src/Tie.tsx, bindings.ts).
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
const redo = page => tap(page, [40, 620], [120, 620], [200, 620])

const box = (id, x, y, more = {}) => ({ ...look, id, type: 'rectangle', x, y, width: 130, height: 90, ...more })
const [A, B] = [box('a', 30, 220), box('b', 220, 430)]
const [midA, midB] = [
  [95, 265],
  [285, 475],
]
const arrowOf = async request => (await live(request)).find(e => e.type === 'arrow')
const ends = r => [
  [r.x + r.points[0][0], r.y + r.points[0][1]],
  [r.x + r.points.at(-1)[0], r.y + r.points.at(-1)[1]],
]
const ties = async request => {
  const r = await arrowOf(request)
  return r ? [r.startBinding?.elementId ?? null, r.endBinding?.elementId ?? null] : null
}
const lists = async (request, id) => ((await one(request, id)).boundElements ?? []).some(b => b.type === 'arrow')
/** How far outside a straight box this point is; less than 0 inside. */
const outside = (e, [x, y]) => {
  const [dx, dy] = [Math.max(e.x - x, x - e.x - e.width), Math.max(e.y - y, y - e.y - e.height)]
  return dx > 0 && dy > 0 ? Math.hypot(dx, dy) : Math.max(dx, dy)
}
async function atEdges(request, a = 'a', b = 'b') {
  const [from, to] = ends(await arrowOf(request))
  const far = [outside(await one(request, a), from), outside(await one(request, b), to)]
  return far.every(d => d > 0 && d <= 6)
}
async function draw(page, from, to, opts) {
  await take(page, 'Arrow')
  await drag(page, [from, to], opts)
}
const apart = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1])

for (const [width, height] of SIZES)
  for (const type of width === 1180 ? ['touch', 'pen', 'mouse'] : ['touch', 'pen'])
    test(`at ${width} x ${height} by ${type}: middle to middle of clear boxes ties both ends, in one undo step`, async ({
      page,
      request,
    }) => {
      await page.setViewportSize({ width, height })
      await open(page, request, [A, B])
      await draw(page, midA, midB, { type })
      await expect.poll(() => ties(request)).toEqual(['a', 'b'])
      expect(await atEdges(request)).toBe(true)
      expect([await lists(request, 'a'), await lists(request, 'b')]).toEqual([true, true])
      const was = ends(await arrowOf(request))
      if (type === 'pen') await page.waitForTimeout(600) // a touch right after the Pencil is the hand
      // Excalidraw's own step: the pen comes back to the hand and lets go of the arrow
      if (type === 'pen') await undo(page)
      await undo(page)
      await expect.poll(() => ties(request)).toBe(null)
      expect([await lists(request, 'a'), await lists(request, 'b')]).toEqual([false, false])
      await redo(page)
      await expect.poll(() => ties(request)).toEqual(['a', 'b'])
      expect(await lists(request, 'a')).toBe(true)
      const now = ends(await arrowOf(request))
      expect(Math.max(apart(was[0], now[0]), apart(was[1], now[1]))).toBeLessThan(1)
      await take(page, 'Pen')
      await tap(page, [330, 300]) // nothing picked
      await drag(page, [midA, [115, 345]])
      await expect.poll(async () => Math.round((await one(request, 'a')).y)).toBe(300)
      await expect.poll(() => atEdges(request)).toBe(true)
      await drag(page, [midB, [265, 555]])
      await expect.poll(async () => Math.round((await one(request, 'b')).y)).toBe(510)
      await expect.poll(() => atEdges(request)).toBe(true)
    })

const round = { roundness: { type: 3 } }
for (const [name, a, b] of [
  ['boxes', {}, {}],
  ['round corners', round, round],
  ['a turned box and a turned diamond', { angle: 0.6 }, { type: 'diamond', angle: 0.4 }],
  ['a circle and a diamond', { type: 'ellipse' }, { type: 'diamond' }],
  [
    'a filled box and a round diamond',
    { backgroundColor: '#a5d8ff', fillStyle: 'solid' },
    { type: 'diamond', roundness: { type: 2 } },
  ],
])
  test(`off the middle, no end jumps when the shape moves away and back: ${name}`, async ({ page, request }) => {
    for (const [from, to] of [
      [
        [70, 250],
        [310, 490],
      ],
      [
        [120, 280],
        [270, 455],
      ],
    ]) {
      await open(page, request, [
        { ...A, ...a },
        { ...B, ...b },
      ])
      await draw(page, from, to)
      await expect.poll(() => ties(request)).toEqual(['a', 'b'])
      const was = ends(await arrowOf(request))
      await take(page, 'Pen')
      await tap(page, [330, 300])
      const { version } = await one(request, 'a')
      await drag(page, [midA, [115, 285], midA])
      await expect.poll(async () => (await one(request, 'a')).version).toBeGreaterThan(version)
      const now = ends(await arrowOf(request))
      expect(Math.max(apart(was[0], now[0]), apart(was[1], now[1]))).toBeLessThan(2)
    }
  })

test('our own shape ties from its middle, as a whole', async ({ page, request }) => {
  await open(page, request, [B])
  const service = { id: 's', shape: 'service', x: 30, y: 220, text: 'Service' }
  expect((await request.post('/api/elements/batch', { data: { elements: [service] } })).ok()).toBeTruthy()
  await expect.poll(async () => !!(await one(request, 's'))).toBe(true)
  await page.waitForTimeout(300)
  const s = await one(request, 's')
  await draw(page, [s.x + s.width / 2, s.y + 12], midB)
  await expect.poll(() => ties(request)).toEqual(['s', 'b'])
})

test('an area around things does not tie from its inside, a box with handwriting in it does', async ({
  page,
  request,
}) => {
  const area = box('area', 20, 200, { width: 360, height: 180 })
  const points = [
    [0, 0],
    [20, 10],
    [40, 0],
  ]
  const ink = { ...look, id: 'ink', type: 'freedraw', x: 240, y: 450, width: 40, height: 10, points }
  await open(page, request, [area, A, B, ink])
  await draw(page, [300, 290], [285, 490])
  await expect.poll(() => ties(request)).toEqual([null, 'b'])
})

test('both ends in one box, or Cmd held: no tie', async ({ page, request }) => {
  for (const [backgroundColor, keys, to] of [
    ['transparent', {}, [145, 290]],
    ['#a5d8ff', {}, [145, 290]],
    ['transparent', { metaKey: true, ctrlKey: true }, midB],
  ]) {
    await open(page, request, [{ ...A, backgroundColor, fillStyle: 'solid' }, B])
    await draw(page, [60, 240], to, { type: 'mouse', keys })
    await expect.poll(() => ties(request)).toEqual([null, null])
    expect(ends(await arrowOf(request)).map(p => p.map(Math.round))).toEqual([[60, 240], to])
    expect(await lists(request, 'a')).toBe(false)
  }
})

test('the end of an old arrow, dragged into a clear box, ties; one undo takes the tie and the move back', async ({
  page,
  request,
}) => {
  await open(page, request, [B])
  await draw(page, [60, 220], [60, 420])
  await expect.poll(() => ties(request)).toEqual([null, null])
  await drag(page, [[60, 420], midB])
  await expect.poll(() => ties(request)).toEqual([null, 'b'])
  expect(outside(await one(request, 'b'), ends(await arrowOf(request))[1])).toBeLessThan(6)
  await undo(page)
  await expect.poll(() => ties(request)).toEqual([null, null])
  expect(await lists(request, 'b')).toBe(false)
  expect(ends(await arrowOf(request))[1].map(Math.round)).toEqual([60, 420])
  await redo(page)
  await expect.poll(() => ties(request)).toEqual([null, 'b'])
  // a press elsewhere does not take the tie away
  await tap(page, [330, 300])
  await drag(page, [midB, [265, 535]])
  await expect.poll(async () => outside(await one(request, 'b'), ends(await arrowOf(request))[1])).toBeLessThan(6)
})

test('an end put into the shape of the other end: no tie, and redo does not shrink the arrow', async ({
  page,
  request,
}) => {
  await open(page, request, [A, B])
  await draw(page, midA, midB)
  await expect.poll(() => ties(request)).toEqual(['a', 'b'])
  const [, end] = ends(await arrowOf(request))
  await drag(page, [end, midA])
  await expect.poll(() => ties(request)).toEqual([null, null])
  const where = async () => ends(await arrowOf(request)).map(p => p.map(Math.round))
  const was = await where()
  await undo(page)
  await expect.poll(() => ties(request)).toEqual(['a', 'b'])
  await redo(page)
  await expect.poll(() => ties(request)).toEqual([null, null])
  expect(await where()).toEqual(was)
  expect([await lists(request, 'a'), await lists(request, 'b')]).toEqual([false, false])
})

for (const backgroundColor of ['transparent', '#a5d8ff'])
  test(`an arrow over the seam of two touching boxes (${backgroundColor}) stays as drawn when one moves away and back`, async ({
    page,
    request,
  }) => {
    const fill = { backgroundColor, fillStyle: 'solid' }
    await open(page, request, [box('a', 30, 220, fill), box('b', 162, 220, fill)])
    await draw(page, midA, [227, 265])
    await take(page, 'Pen')
    await tap(page, [330, 420])
    await drag(page, [
      [262, 285],
      [262, 485],
    ])
    await expect.poll(async () => Math.round((await one(request, 'b')).y)).toBe(420)
    await undo(page)
    await expect.poll(async () => Math.round((await one(request, 'b')).y)).toBe(220)
    expect(ends(await arrowOf(request)).map(p => p.map(Math.round))).toEqual([midA, [227, 265]])
  })

test('a Pencil arrow the system cuts off is kept and tied, and nothing stays lit', async ({ page, request }) => {
  await open(page, request, [A, B])
  await take(page, 'Arrow')
  await drag(page, [midA, midB], { type: 'pen', id: 9, lift: false })
  await fire(page, 'pointercancel', 9, midB, 'pen')
  await expect(page.locator('.tie-lit path')).toHaveCount(0)
  await expect.poll(() => ties(request)).toEqual(['a', 'b'])
})

test('a flick of the Pencil within one frame is an arrow', async ({ page, request }) => {
  await open(page, request, [A, B])
  await take(page, 'Arrow')
  await page.evaluate(
    async points => {
      for (const [i, type] of ['pointerdown', 'pointermove', 'pointerup'].entries()) {
        await null // between real events the page catches up
        document.querySelector('canvas.interactive').dispatchEvent(
          new PointerEvent(type, {
            pointerId: 9,
            pointerType: 'pen',
            clientX: points[i][0],
            clientY: points[i][1],
            buttons: i < 2 ? 1 : 0,
            isPrimary: true,
            bubbles: true,
            cancelable: true,
          }),
        )
      }
    },
    [midA, [150, 300], midB],
  )
  await expect.poll(() => ties(request)).toEqual(['a', 'b'])
})

for (const how of ['Escape', 'another tool'])
  test(`an arrow made point by point and ended with ${how} ties at both ends`, async ({ page, request }) => {
    await open(page, request, [A, B], 0)
    await take(page, 'Arrow')
    for (const p of [midA, [285, 265], midB]) {
      await fire(page, 'pointermove', 1, p, 'mouse', { buttons: 0 })
      await fire(page, 'pointerdown', 1, p, 'mouse')
      await fire(page, 'pointerup', 1, p, 'mouse')
      await page.waitForTimeout(60)
    }
    if (how === 'Escape') await page.keyboard.press('Escape')
    else await take(page, 'Select')
    await expect(page.locator('.tie-lit path')).toHaveCount(0)
    await expect.poll(() => ties(request)).toEqual(['a', 'b'])
    expect((await arrowOf(request)).points.length).toBe(3)
    expect(await atEdges(request)).toBe(true)
    for (let i = 0; i < 4; i++) await undo(page) // Excalidraw keeps a step for each point
    await expect.poll(() => ties(request)).toBe(null)
    expect([await lists(request, 'a'), await lists(request, 'b')]).toEqual([false, false])
  })

test('the shapes light up while the arrow is drawn, and a second finger puts them out', async ({ page, request }) => {
  await open(page, request, [A, B])
  const lit = page.locator('.tie-lit path[data-on="true"]')
  const over = async p => {
    await page.waitForTimeout(50) // Excalidraw hears one move a frame
    await fire(page, 'pointermove', 1, p)
  }
  await take(page, 'Arrow')
  await drag(page, [midA, [200, 380]], { lift: false })
  await expect(lit).toHaveCount(1)
  await over(midB)
  await expect(lit).toHaveCount(2)
  await over([200, 380])
  await expect(lit).toHaveCount(1)
  await over(midB)
  await fire(page, 'pointerup', 1, midB)
  await expect(page.locator('.tie-lit path')).toHaveCount(0)
  await expect.poll(() => ties(request)).toEqual(['a', 'b'])
  await undo(page)
  await take(page, 'Arrow')
  await fire(page, 'pointerdown', 1, midA)
  await fire(page, 'pointermove', 1, [120, 300])
  await fire(page, 'pointerdown', 2, [300, 300])
  await expect(page.locator('.tie-lit path')).toHaveCount(0)
  await fire(page, 'pointerup', 1, [120, 300])
  await fire(page, 'pointerup', 2, [300, 300])
  await expect.poll(() => ties(request)).toBe(null)
})
