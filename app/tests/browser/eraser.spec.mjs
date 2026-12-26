import { expect, test } from '@playwright/test'
import { openBlank, take } from './fixtures.mjs'

// The eraser that takes part of a stroke (frontend/src/Eraser.tsx, cut.ts).

const IPAD =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15'
const ink = (id, y, more = {}) => ({
  id,
  type: 'freedraw',
  x: 100,
  y,
  width: 200,
  height: 0,
  points: Array.from({ length: 21 }, (_, i) => [i * 10, 0]),
  pressures: Array(21).fill(0.5),
  simulatePressure: false,
  strokeColor: '#1971c2',
  backgroundColor: 'transparent',
  strokeWidth: 1,
  opacity: 100,
  ...more,
})
const live = async request => (await (await request.get('/api/elements')).json()).elements.filter(e => !e.isDeleted)
const ids = async request => (await live(request)).map(e => e.id).sort()
/** From where to where each stroke runs, on the page, left to right. */
const spans = async request =>
  (await live(request))
    .filter(e => e.type === 'freedraw')
    .map(e => [e.x, e.x + e.width])
    .sort((a, b) => a[0] - b[0])

async function open(page, request, elements) {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => 5 })
    Element.prototype.setPointerCapture = () => {} // made-up pointers cannot be captured
    const get = Storage.prototype.getItem
    Storage.prototype.getItem = function (key) {
      return key.startsWith('view:') ? '{"x":0,"y":0,"z":1}' : get.call(this, key)
    }
  })
  await openBlank(page, request)
  expect((await request.post('/api/elements/batch', { data: { elements } })).ok()).toBeTruthy()
  await expect.poll(async () => (await live(request)).length).toBe(elements.length)
  await page.waitForTimeout(400) // the page draws what the server sent
}
const button = page => page.getByRole('button', { name: 'Eraser', exact: true })
async function part(page, size = 'Medium') {
  await take(page, 'Eraser')
  await button(page).click()
  await page.getByRole('button', { name: 'Part', exact: true }).click()
  await page.getByRole('button', { name: size, exact: true }).click()
}
/** One press along these points, as the Pencil sends it. */
const rub = (page, points, { type = 'pen', last = 'pointerup' } = {}) =>
  page.evaluate(
    ([points, pointerType, last]) => {
      const canvas = document.querySelector('canvas.interactive')
      const fire = (kind, [clientX, clientY], down) =>
        canvas.dispatchEvent(
          new PointerEvent(kind, {
            pointerId: 9,
            pointerType,
            clientX,
            clientY,
            bubbles: true,
            cancelable: true,
            isPrimary: true,
            button: kind === 'pointermove' ? -1 : 0,
            buttons: down ? 1 : 0,
            pressure: down ? 0.5 : 0,
          }),
        )
      fire('pointerdown', points[0], true)
      for (const p of points) fire('pointermove', p, true)
      if (last) fire(last, points[points.length - 1], false)
    },
    [points, type, last],
  )
const undo = page => page.getByRole('button', { name: 'Undo', exact: true }).last().click()

for (const [width, height] of [
  [1180, 820],
  [820, 1180],
  [390, 844],
])
  test.describe(`at ${width} x ${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, userAgent: IPAD })

    test('a cut in the middle leaves two like the one, and one undo brings it back', async ({ page, request }) => {
      const box = { id: 'box', type: 'rectangle', x: 160, y: 340, width: 80, height: 120 }
      await open(page, request, [
        ink('a', 400, { groupIds: ['g'] }),
        ink('marker', 440, { strokeWidth: 6, opacity: 45 }),
        ink('locked', 370, { locked: true }),
        box,
      ])
      await part(page)
      await rub(page, [
        [200, 330],
        [200, 470],
      ])
      await expect.poll(async () => (await live(request)).length).toBe(6)
      const now = await live(request)
      expect(now.map(e => e.id)).toEqual(expect.arrayContaining(['box', 'locked']))
      const pieces = now.filter(e => e.groupIds?.includes('g')).sort((a, b) => a.x - b.x)
      expect(pieces).toHaveLength(2)
      for (const p of pieces) {
        expect([p.strokeColor, p.strokeWidth, p.opacity, p.y]).toEqual(['#1971c2', 1, 100, 400])
        expect(p.pressures).toHaveLength(p.points.length)
      }
      // the hole that shows is as wide as the eraser: the ink's own width comes on top
      const [left, right] = pieces
      expect(left.x).toBe(100)
      expect(right.x + right.width).toBeCloseTo(300, 0)
      const hole = right.x - (left.x + left.width)
      expect(hole).toBeGreaterThan(20)
      expect(hole).toBeLessThan(28)
      await undo(page)
      await expect.poll(() => ids(request)).toEqual(['a', 'box', 'locked', 'marker'])
      await page.evaluate(() => document.querySelector('.excalidraw-container').focus())
      await page.keyboard.press('ControlOrMeta+Shift+z')
      await expect.poll(async () => (await live(request)).length).toBe(6)
    })

    test('the sizes show on the second tap, and the choice is kept', async ({ page, request }) => {
      await open(page, request, [ink('a', 400)])
      await take(page, 'Eraser')
      const whole = page.getByRole('button', { name: 'Whole', exact: true })
      await expect(whole).toHaveCount(0)
      await button(page).click()
      await expect(whole).toHaveAttribute('aria-pressed', 'true')
      await expect(page.getByRole('button', { name: 'Large', exact: true })).toBeDisabled()
      await page.getByRole('button', { name: 'Part', exact: true }).click()
      await page.getByRole('button', { name: 'Large', exact: true }).click()
      // the first press on the page puts it away and erases at once
      await rub(page, [[200, 400]])
      await expect(whole).toHaveCount(0)
      await expect.poll(async () => (await spans(request)).length).toBe(2)
      const [left, right] = await spans(request)
      expect(right[0] - left[1]).toBeGreaterThan(40)
      await page.reload()
      await take(page, 'Eraser')
      await button(page).click()
      await expect(page.getByRole('button', { name: 'Large', exact: true })).toHaveAttribute('aria-pressed', 'true')
    })
  })

test.describe('on an iPad', () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true, userAgent: IPAD })

  test('Whole is how it starts, and takes the whole stroke', async ({ page, request }) => {
    await open(page, request, [ink('a', 400), ink('b', 500)])
    await take(page, 'Eraser')
    await rub(page, [
      [200, 380],
      [200, 390],
      [200, 400],
      [200, 420],
    ])
    await expect.poll(() => ids(request)).toEqual(['b'])
  })

  test('at an end one piece stays; crumbs and a dot go; a graze is no cut', async ({ page, request }) => {
    // as Excalidraw saves a tap of the pen
    const points = [
      [0, 0],
      [0.0001, 0.0001],
    ]
    const dot = ink('dot', 600, { x: 500, width: 0.0001, height: 0.0001, points, pressures: [0.5, 0.5] })
    await open(page, request, [ink('end', 300), ink('all', 450), dot, ink('graze', 700)])
    await part(page)
    await rub(page, [[295, 300]])
    await expect.poll(async () => Math.min(...(await spans(request)).map(([, to]) => to))).toBeLessThan(290)
    await rub(page, [
      [109, 450],
      [291, 450],
    ])
    await expect.poll(async () => (await live(request)).length).toBe(3)
    await rub(page, [[500, 600]])
    await expect.poll(async () => (await live(request)).length).toBe(2)
    await rub(page, [[200, 712.9]])
    await page.waitForTimeout(500)
    expect(await ids(request)).toContain('graze')
  })

  test('the pieces of a turned stroke lie where it lay', async ({ page, request }) => {
    // a quarter turn: it runs down the page from y 300 to y 500 at x 200
    await open(page, request, [ink('a', 400, { angle: Math.PI / 2 })])
    await part(page)
    await rub(page, [
      [150, 350],
      [250, 350],
    ])
    await expect.poll(async () => (await live(request)).length).toBe(2)
    const ends = (await live(request)).flatMap(e => {
      const [x, y] = [e.x + e.width / 2, e.y + e.height / 2]
      expect(x).toBeCloseTo(200, 0)
      return [y - e.width / 2, y + e.width / 2]
    })
    ends.sort((a, b) => a - b)
    expect(ends[0]).toBeCloseTo(300, 0)
    expect(ends[1]).toBeGreaterThan(330)
    expect(ends[1]).toBeLessThan(340)
    expect(ends[3]).toBeCloseTo(500, 0)
  })

  test('nothing is cut when the system takes the Pencil, or by a finger', async ({ page, request }) => {
    await open(page, request, [ink('a', 400)])
    await part(page)
    const across = [
      [200, 350],
      [200, 450],
    ]
    await rub(page, across, { last: 'pointercancel' })
    await rub(page, across, { type: 'touch' })
    await page.waitForTimeout(600)
    expect(await ids(request)).toEqual(['a'])
  })

  test('ink that was just highlighted comes back whole with one undo', async ({ page, request }) => {
    await open(page, request, [])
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
    await part(page)
    await rub(page, [
      [450, 300],
      [450, 500],
    ])
    await expect.poll(async () => (await live(request)).length).toBe(4)
    await undo(page)
    await expect.poll(() => ids(request)).toEqual(before)
  })

  test('a finger on the page puts the sizes away', async ({ page, request }) => {
    await open(page, request, [])
    await part(page)
    const sizes = page.getByRole('button', { name: 'Large', exact: true })
    await rub(page, [[700, 500]], { type: 'touch' })
    await expect(sizes).toHaveCount(0)
  })

  test('one press over many strokes is one undo', async ({ page, request }) => {
    const many = Array.from({ length: 60 }, (_, i) => ink(`s${i}`, 150 + i * 10))
    await open(page, request, many)
    await part(page)
    await rub(page, [
      [200, 100],
      [200, 790],
    ])
    await expect.poll(async () => (await live(request)).length).toBe(120)
    await undo(page)
    await expect.poll(async () => (await ids(request)).every(id => id.startsWith('s'))).toBe(true)
    expect(await live(request)).toHaveLength(60)
  })

  test('the ring follows a hovering Pencil and leaves with it', async ({ page, request }) => {
    await open(page, request, [])
    await part(page, 'Large')
    const hover = (type, x) =>
      page.evaluate(
        ([type, clientX]) =>
          document
            .querySelector('canvas.interactive')
            .dispatchEvent(
              new PointerEvent(type, { pointerId: 9, pointerType: 'pen', clientX, clientY: 400, bubbles: true }),
            ),
        [type, x],
      )
    await hover('pointermove', 500)
    const ring = page.locator('.erase-ring')
    await expect(ring).toHaveCSS('opacity', '1')
    const at = await ring.boundingBox()
    expect([at.x + at.width / 2, at.y + at.height / 2, at.width]).toEqual([500, 400, 40])
    await hover('pointerout', 500)
    await expect(ring).toHaveCSS('opacity', '0')
  })
})

test.describe('on an iPhone', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
  })
  test('a second tap opens nothing', async ({ page, request }) => {
    await open(page, request, [])
    await take(page, 'Eraser')
    await button(page).click()
    await page.waitForTimeout(300)
    await expect(page.getByRole('button', { name: 'Part', exact: true })).toHaveCount(0)
  })
})
