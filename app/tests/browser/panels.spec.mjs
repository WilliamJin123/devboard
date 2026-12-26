import { expect, test } from '@playwright/test'
import { openBlank, still } from './fixtures.mjs'

// Excalidraw's style panel and its Find in finger size, clear of our bars (frontend/src/panels.css).

const look = { strokeColor: '#1e1e1e', backgroundColor: 'transparent', strokeWidth: 2, roughness: 0, opacity: 100 }
const box = (id, x, y) => ({ ...look, id, type: 'rectangle', x, y, width: 110, height: 80 })
const words = (id, x, y, text) => ({ ...look, id, type: 'text', x, y, text, fontSize: 28, fontFamily: 5 })

async function open(page, request, elements) {
  await page.addInitScript(() => {
    const get = Storage.prototype.getItem
    Storage.prototype.getItem = function (key) {
      return key.startsWith('view:') ? '{"x":0,"y":0,"z":1}' : get.call(this, key)
    }
  })
  await openBlank(page, request)
  expect((await request.post('/api/elements/batch', { data: { elements } })).ok()).toBeTruthy()
  await page.waitForTimeout(400) // the page draws what the server sent
}
const panel = page => page.locator('.selected-shape-actions > .App-menu__left, .App-mobile-menu')
async function pickAll(page) {
  await page.getByRole('button', { name: 'Select', exact: true }).click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.getByRole('button', { name: 'Style', exact: true }).click()
  await still(page, panel(page))
}
/** Whether a finger in the middle of it lands on it, and not on what lies over it. */
const free = thing =>
  thing.evaluate(el => {
    const r = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
  })

for (const [width, height] of [
  [1180, 820],
  [820, 1180],
  [390, 844],
])
  test.describe(`at ${width} x ${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true })

    test('every button of the style panel is 44 px or more, and one box needs no scroll', async ({ page, request }) => {
      await open(page, request, [box('a', 100, 260)])
      await pickAll(page)
      const small = () =>
        panel(page).evaluate(p =>
          [...p.querySelectorAll('button, .buttonList label, .cp-custom, .sw-val')].flatMap(e => {
            const r = e.getBoundingClientRect()
            return r.width && Math.min(r.width, r.height) < 43.9
              ? `${e.title || e.ariaLabel}: ${r.width} ${r.height}`
              : []
          }),
        )
      expect(await small()).toEqual([])
      expect(await panel(page).evaluate(p => p.scrollHeight <= p.clientHeight)).toBe(true)
      await page.getByRole('button', { name: 'Style', exact: true }).click()
      await request.post('/api/elements/batch', { data: { elements: [box('b', 100, 400), words('t', 60, 500, 'Hi')] } })
      await page.waitForTimeout(400)
      await pickAll(page)
      expect(await small()).toEqual([])
      expect(await panel(page).evaluate(p => p.scrollWidth <= p.clientWidth)).toBe(true)
    })

    test('with words picked nothing lies over the widths and swatches, and the bar comes back after', async ({
      page,
      request,
    }) => {
      // a wide pick, whose bar comes near the panel
      await open(page, request, [words('t', 60, 460, 'Hello words'), box('b', width - 200, 460)])
      await pickAll(page)
      for (const swatch of await panel(page).locator('.sw-presets > *, .cp-row > *').all()) {
        await swatch.scrollIntoViewIfNeeded()
        await expect.poll(() => free(swatch)).toBe(true)
      }
      await page.getByRole('button', { name: 'Style', exact: true }).click()
      await expect(panel(page)).toBeHidden()
      await expect(page.getByRole('toolbar', { name: 'Selection' })).toBeVisible()
    })

    test('Find: nothing covers it, it covers no page control, and the word it finds shows', async ({
      page,
      request,
    }) => {
      await open(page, request, [words('far', 3000, 2400, 'needle'), words('t', 60, 460, 'Hello')])
      // the style panel makes room for it
      await page.getByRole('button', { name: 'Pen', exact: true }).click()
      if (!(await panel(page).isVisible())) await page.getByRole('button', { name: 'Style', exact: true }).click()
      await expect(panel(page)).toBeVisible()
      await page.keyboard.press('ControlOrMeta+f')
      await expect(panel(page)).toBeHidden()
      const find = page.locator('.sidebar')
      const field = find.getByPlaceholder(/Find/)
      await still(page, field)
      await field.fill('needle')
      const row = find.locator('.layer-ui__result-item')
      await expect(row).toHaveCount(1)
      for (const part of [
        field,
        find.getByRole('button', { name: 'Close' }),
        find.locator('.result-nav-btn').last(),
        row,
      ])
        expect(await free(part)).toBe(true)
      expect((await row.boundingBox()).height).toBeGreaterThanOrEqual(44)
      for (const arrow of await page.locator('.pager button').all()) expect(await free(arrow)).toBe(true)
      await row.click()
      // the page glided there, at a size that can be read: the marked word is on the free part of the page
      const card = await page.locator('.sidebar-tabs-root').boundingBox()
      // the middle of the mark behind the word, by its color in a picture of the page
      const marked = async () =>
        page.evaluate(
          async src => {
            const c = Object.assign(document.createElement('canvas'), { width: innerWidth, height: innerHeight })
            const img = new Image()
            img.src = src
            await img.decode()
            const g = c.getContext('2d')
            g.drawImage(img, 0, 0, c.width, c.height)
            const { data } = g.getImageData(0, 0, c.width, c.height)
            let [n, x, y] = [0, 0, 0]
            for (let i = 0; i < data.length; i += 4) {
              const warm = data[i] - data[i + 2]
              if (data[i] < 240 || warm < 60 || warm > 150) continue
              n++
              x += (i / 4) % c.width
              y += Math.floor(i / 4 / c.width)
            }
            return n > 400 && [x / n, y / n]
          },
          `data:image/png;base64,${(await page.screenshot()).toString('base64')}`,
        )
      await expect.poll(marked).toBeTruthy()
      await page.waitForTimeout(400)
      const [x, y] = await marked()
      expect(x > card.x && x < card.x + card.width && y > card.y && y < card.y + card.height).toBe(false)
      expect(y).toBeGreaterThan(60)
      expect(y).toBeLessThan(height - 80)
      await find.getByRole('button', { name: 'Close' }).click()
      await expect(find).toHaveCount(0)
    })
  })

test.describe('on a phone held sideways', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true })
  test('the last of many finds can be reached', async ({ page, request }) => {
    await open(
      page,
      request,
      Array.from({ length: 12 }, (_, i) => words(`t${i}`, 60, 100 + i * 60, `note ${i}`)),
    )
    await page.getByRole('button', { name: 'Select', exact: true }).click()
    await page.keyboard.press('ControlOrMeta+f')
    await page.getByPlaceholder(/Find/).fill('note')
    const last = page.locator('.layer-ui__result-item').last()
    await last.scrollIntoViewIfNeeded()
    await expect.poll(() => free(last)).toBe(true)
  })
})
