import { expect, test } from '@playwright/test'
import { openBlank, still, take } from './fixtures.mjs'

// The canvas's own menu (frontend/src/CanvasMenu.tsx) and the guides (guides.ts, Zoom.tsx).
test.describe.configure({ mode: 'parallel' }) // so --shard can split this file
const IPAD =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15'
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1'

const live = async request => (await (await request.get('/api/elements')).json()).elements.filter(e => !e.isDeleted)
const order = async request =>
  (await live(request))
    .sort((a, b) => (a.index < b.index ? -1 : 1))
    .map(e => e.id)
    .join('')
const one = async (request, id) => (await live(request)).find(e => e.id === id)
const look = { strokeColor: '#1e1e1e', backgroundColor: 'transparent', strokeWidth: 2, roughness: 0, opacity: 100 }
const box = (id, x, y, more = {}) => ({ ...look, id, type: 'rectangle', x, y, width: 160, height: 100, ...more })
const FILLED = { backgroundColor: '#a5d8ff', fillStyle: 'solid' }

/** An empty page, then these on it: the view stays at the origin, so the page's units are the screen's. */
async function open(page, request, elements) {
  await page.addInitScript(() => {
    if ('ontouchstart' in window) Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => 5 })
    Element.prototype.setPointerCapture = () => {}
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
const fire = (page, type, id, x, y) =>
  page.evaluate(
    ([type, pointerId, clientX, clientY]) => {
      const up = type === 'pointerup'
      const init = { clientX, clientY, bubbles: true, cancelable: true, button: type === 'pointermove' ? -1 : 0 }
      const finger = { pointerId, pointerType: 'touch', isPrimary: true, buttons: up ? 0 : 1, pressure: up ? 0 : 0.5 }
      document.querySelector('canvas.interactive').dispatchEvent(new PointerEvent(type, { ...init, ...finger }))
    },
    [type, id, x, y],
  )
const menu = page => page.locator('.canvas-menu .menu').first()
const row = (page, name) =>
  page.locator('.canvas-menu .menu-row').filter({ hasText: new RegExp(`^\\s*${name}(?![a-z ])`) })
async function hold(page, x, y) {
  await fire(page, 'pointerdown', 1, x, y)
  await expect(menu(page)).toBeVisible()
  await fire(page, 'pointerup', 1, x, y)
  await still(page, menu(page))
}
/** Every row is as high as a finger needs, in the window, and on top of all else. */
async function reachable(page) {
  const rows = page.locator('.canvas-menu').last().locator('.menu-row')
  for (const r of await rows.all()) {
    await r.scrollIntoViewIfNeeded()
    const seen = await r.evaluate(el => {
      const b = el.getBoundingClientRect()
      const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)
      const inside = b.x >= 0 && b.y >= 0 && b.right <= innerWidth && b.bottom <= innerHeight
      return { high: b.height >= 44, inside, hit: el.contains(top) }
    })
    expect(seen, await r.textContent()).toEqual({ high: true, inside: true, hit: true })
  }
}
/** The rows of the folds, one after the other. */
async function folds(page) {
  let n = 0
  for (const name of ['Order', 'More']) {
    const fold = row(page, name)
    if (!(await fold.count())) continue
    await fold.tap()
    await expect(page.locator('.canvas-menu')).toHaveCount(2)
    await still(page, page.locator('.canvas-menu .menu').last())
    await reachable(page)
    n += (await page.locator('.canvas-menu').last().locator('.menu-row').count()) - 1 // the fold itself is no act
    // the way back: a row of its own where the fold lies over the menu
    const back = row(page, 'Back')
    if (await back.count()) n--
    await ((await back.count()) ? back : fold).tap()
    await expect(page.locator('.canvas-menu')).toHaveCount(1)
  }
  return n
}
const offered = page => page.locator('.excalidraw .context-menu > li').count()

for (const [name, viewport, userAgent] of [
  ['iPad', { width: 1180, height: 820 }, IPAD],
  ['iPad upright', { width: 820, height: 1180 }, IPAD],
  ['phone', { width: 390, height: 844 }, IPHONE],
])
  test.describe(name, () => {
    test.use({ hasTouch: true, viewport, userAgent })

    test('a long press opens rows a finger can hit, one for each act, on a thing, a locked thing and paper', async ({
      page,
      request,
    }) => {
      await open(page, request, [box('a', 60, 200, FILLED), box('b', 60, 340, { ...FILLED, locked: true })])
      await take(page, 'Select')
      for (const [x, y, own] of [
        [140, 250, name === 'phone' ? 0 : 1], // Select more is ours alone
        [200, 390, 0], // no room at either side of the finger on a phone
        [viewport.width - 40, viewport.height - 200, 0],
      ]) {
        await hold(page, x, y)
        const all = await offered(page)
        await reachable(page)
        const first = await page.locator('.canvas-menu .menu-row').count()
        expect(first + (await folds(page)) - own).toBe(all)
        await page.keyboard.press('Escape')
        await expect(menu(page)).toHaveCount(0)
      }
      // nothing was hit by a lift
      expect(await live(request)).toHaveLength(2)
    })
  })

test.describe('by finger', () => {
  test.use({ hasTouch: true, viewport: { width: 1180, height: 820 }, userAgent: IPAD })

  test('lock, unlock, order, duplicate and delete act, each one undo step', async ({ page, request }) => {
    await open(page, request, [box('a', 300, 300, FILLED), box('b', 400, 340, FILLED)])
    await hold(page, 320, 320)
    await row(page, 'Lock').tap()
    await expect.poll(async () => (await one(request, 'a')).locked).toBe(true)
    await expect(menu(page)).toHaveCount(0)
    await hold(page, 320, 320)
    await expect(page.locator('.canvas-menu .menu-row').first()).toHaveText('Unlock')
    await row(page, 'Unlock').tap()
    await expect.poll(async () => (await one(request, 'a')).locked).toBe(false)

    await hold(page, 320, 320)
    await row(page, 'Order').tap()
    await row(page, 'To front').tap()
    await expect.poll(() => order(request)).toBe('ba')
    const undo = page.getByRole('button', { name: 'Undo', exact: true }).last()
    await undo.tap()
    await expect.poll(() => order(request)).toBe('ab')

    await hold(page, 320, 320)
    await row(page, 'Duplicate').tap()
    await expect.poll(async () => (await live(request)).length).toBe(3)
    await undo.tap()
    await expect.poll(async () => (await live(request)).length).toBe(2)

    await hold(page, 320, 320)
    await row(page, 'Delete').tap()
    await expect.poll(async () => (await live(request)).map(e => e.id)).toEqual(['b'])
    await undo.tap()
    await expect.poll(async () => (await live(request)).length).toBe(2)
  })

  test('a touch beside the menu closes it, a second finger too', async ({ page, request }) => {
    await open(page, request, [box('a', 300, 300, FILLED)])
    await hold(page, 320, 320)
    await fire(page, 'pointerdown', 1, 900, 700)
    await fire(page, 'pointerup', 1, 900, 700)
    await expect(menu(page)).toHaveCount(0)
    await fire(page, 'pointerdown', 1, 320, 320)
    await expect(menu(page)).toBeVisible()
    await fire(page, 'pointerdown', 2, 420, 320)
    await expect(menu(page)).toHaveCount(0)
    await fire(page, 'pointerup', 2, 420, 320)
    await fire(page, 'pointerup', 1, 320, 320)
    await page.waitForTimeout(100)
    await expect(menu(page)).toHaveCount(0)
  })

  test('Select more takes the Select tool and keeps what is picked', async ({ page, request }) => {
    await open(page, request, [box('a', 300, 300, FILLED)])
    await take(page, 'Pen')
    await hold(page, 320, 320)
    await row(page, 'Select more').tap()
    await expect(page.getByRole('button', { name: 'Select', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('toolbar', { name: 'Selection' })).toBeVisible()
  })

  test('guides are on, a thing dropped near a line lands on it; the choice outlives a reload', async ({
    page,
    request,
  }) => {
    await open(page, request, [box('a', 300, 200, FILLED), box('b', 600, 400, FILLED)])
    const moveB = async (from, to) => {
      await fire(page, 'pointerdown', 1, ...from)
      for (let i = 1; i <= 10; i++) {
        await fire(
          page,
          'pointermove',
          1,
          from[0] + ((to[0] - from[0]) * i) / 10,
          from[1] + ((to[1] - from[1]) * i) / 10,
        )
        await page.waitForTimeout(16)
      }
      await fire(page, 'pointerup', 1, ...to)
    }
    const y = async () => Math.round((await one(request, 'b')).y)
    await moveB([680, 450], [680, 255])
    await expect.poll(y).toBe(200)

    const guides = page.getByRole('menuitemcheckbox', { name: 'Guides' })
    await page.locator('.zoom').tap()
    await expect(guides).toBeChecked()
    await guides.tap()
    await expect(guides).not.toBeChecked()
    await page.reload()
    await page.waitForFunction(() => performance.getEntriesByName('devboard:scene').length > 0)
    await page.locator('.zoom').tap()
    await expect(guides).not.toBeChecked()
    await page.keyboard.press('Escape')
    await moveB([680, 250], [680, 256])
    await expect.poll(y).toBe(206)
  })
})

test('the grid takes the guides away only while it is on; the paper menu has both', async ({ page, request }) => {
  await open(page, request, [box('a', 300, 300, FILLED)])
  const guides = page.getByRole('menuitemcheckbox', { name: 'Guides' })
  const paper = async name => {
    await page.mouse.click(900, 600, { button: 'right' })
    await row(page, name).click()
    await expect(menu(page)).toHaveCount(0)
  }
  const on = async yes => {
    await page.locator('.zoom').click()
    await expect(guides).toBeChecked({ checked: yes })
    await page.keyboard.press('Escape')
    await expect(guides).toHaveCount(0)
  }
  await on(true)
  await paper('Grid')
  await on(false)
  await paper('Grid')
  await on(true)
  await paper('Guides')
  await on(false)
  await page.reload()
  await page.waitForFunction(() => performance.getEntriesByName('devboard:scene').length > 0)
  await on(false)
})

test('by mouse: two picked things group, rows name their keys, Escape gives the keys back to the canvas', async ({
  page,
  request,
}) => {
  await open(page, request, [box('a', 300, 300, FILLED), box('b', 600, 300, FILLED)])
  await take(page, 'Select')
  await page.mouse.click(320, 320)
  await page.keyboard.down('Shift')
  await page.mouse.click(620, 320)
  await page.keyboard.up('Shift')
  await page.mouse.click(620, 320, { button: 'right' })
  await expect(row(page, 'Delete').locator('kbd')).toHaveText('Delete')
  await row(page, 'Group').click()
  await expect
    .poll(async () => {
      const [a, b] = await live(request)
      return a.groupIds?.length === 1 && a.groupIds[0] === b.groupIds?.[0]
    })
    .toBe(true)
  await page.mouse.click(620, 320, { button: 'right' })
  await expect(menu(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu(page)).toHaveCount(0)
  await page.keyboard.press('Delete')
  await expect.poll(async () => (await live(request)).length).toBe(0)
})

test('a page turned by another session takes the menu along', async ({ page, request }) => {
  await open(page, request, [box('a', 300, 300, FILLED)])
  const { current } = await (await request.get('/api/projects')).json() // an earlier spec may have left another one open
  await page.mouse.click(320, 320, { button: 'right' })
  await expect(menu(page)).toBeVisible()
  expect((await request.post('/api/projects/open', { data: { name: 'menu-two', show: true } })).ok()).toBeTruthy()
  await expect(menu(page)).toHaveCount(0)
  expect((await request.post('/api/projects/open', { data: { name: current, show: true } })).ok()).toBeTruthy()
  await expect.poll(async () => (await live(request)).length).toBe(1)
})

test('a key a row names works while the menu is open, on what the menu is for', async ({ page, request }) => {
  await open(page, request, [box('a', 300, 300, FILLED), box('b', 600, 300, FILLED)])
  await page.mouse.click(320, 320, { button: 'right' })
  await expect(menu(page)).toBeVisible()
  await page.keyboard.press('ControlOrMeta+d')
  await expect(menu(page)).toHaveCount(0)
  await expect.poll(async () => (await live(request)).length).toBe(3)
  await page.mouse.click(620, 320, { button: 'right' })
  await expect(menu(page)).toBeVisible()
  await page.keyboard.press('Delete')
  await expect(menu(page)).toHaveCount(0)
  await expect.poll(async () => !!(await one(request, 'b'))).toBe(false)
  expect(await live(request)).toHaveLength(2)
  // a cut and a paste go through the browser
  await page.mouse.click(320, 320, { button: 'right' })
  await expect(menu(page)).toBeVisible()
  await page.keyboard.press('ControlOrMeta+x')
  await expect.poll(async () => (await live(request)).length).toBe(1)
  await page.keyboard.press('ControlOrMeta+v')
  await expect.poll(async () => (await live(request)).length).toBe(2)
})

test('a key pressed before the focus is in the menu is for the menu too', async ({ page, request }) => {
  await open(page, request, [box('a', 300, 300, FILLED), box('b', 600, 300, FILLED)])
  const early = key =>
    page.evaluate(key => {
      const canvas = document.querySelector('.excalidraw-container')
      canvas.focus({ preventScroll: true })
      canvas.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true }))
    }, key)
  await page.mouse.click(620, 320, { button: 'right' })
  await expect(menu(page)).toBeVisible()
  await early('Escape')
  await expect(menu(page)).toHaveCount(0)
  expect(await live(request)).toHaveLength(2)
  await page.mouse.click(620, 320, { button: 'right' })
  await expect(menu(page)).toBeVisible()
  await early('Delete')
  await expect(menu(page)).toHaveCount(0)
  await expect.poll(async () => (await live(request)).map(e => e.id)).toEqual(['a'])
})

test('Paste lands where the menu was asked for', async ({ page, request }) => {
  await open(page, request, [])
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: { read: async () => Promise.reject(new Error('none')), readText: async () => 'hello' },
    }),
  )
  await page.mouse.click(300, 550, { button: 'right' })
  await row(page, 'Paste').click()
  await expect.poll(async () => (await live(request)).length).toBe(1)
  const [t] = await live(request)
  expect(Math.abs(t.x + t.width / 2 - 300)).toBeLessThan(12)
  expect(Math.abs(t.y + t.height / 2 - 550)).toBeLessThan(12)
})
