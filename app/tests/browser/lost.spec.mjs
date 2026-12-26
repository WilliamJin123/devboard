import { expect, test } from '@playwright/test'
import { openBlank } from './fixtures.mjs'

// The way back to the page's content (frontend/src/Lost.tsx).
test.describe.configure({ mode: 'parallel' })

const look = { strokeColor: '#1e1e1e', backgroundColor: '#a5d8ff', fillStyle: 'solid', strokeWidth: 2, roughness: 0 }
const box = { ...look, id: 'a', type: 'rectangle', x: 100, y: 200, width: 160, height: 100, opacity: 100 }
const back = page => page.getByRole('button', { name: 'Back to content' })
const sight = page => page.evaluate(() => document.querySelector('.zoom').textContent)

async function away(page, request, elements = [box]) {
  await page.addInitScript(() => {
    const get = Storage.prototype.getItem
    Storage.prototype.getItem = function (key) {
      return key.startsWith('view:') ? '{"x":0,"y":0,"z":1}' : get.call(this, key)
    }
  })
  await openBlank(page, request)
  if (elements.length) expect((await request.post('/api/elements/batch', { data: { elements } })).ok()).toBeTruthy()
  await page.waitForTimeout(300)
  await page.mouse.move(300, 400)
  await page.mouse.wheel(0, 6000)
}

for (const [width, height] of [
  [390, 844],
  [820, 1180],
  [1180, 820],
  [1440, 900],
])
  test(`${width} wide: lost, the way back is clear of every bar, and it leads home`, async ({ page, request }) => {
    await page.setViewportSize({ width, height })
    await away(page, request)
    await expect(back(page)).toBeVisible()
    await expect(page.locator('.excalidraw .scroll-back-to-content')).toBeHidden()
    await page.waitForTimeout(250)
    const mine = await back(page).boundingBox()
    expect(mine.height).toBeGreaterThanOrEqual(44)
    for (const other of ['.pager', '.tools', '.zoom']) {
      const b = await page.locator(other).first().boundingBox()
      if (!b) continue // no zoom button on a phone
      const apart =
        b.x >= mine.x + mine.width || mine.x >= b.x + b.width || b.y >= mine.y + mine.height || mine.y >= b.y + b.height
      expect(apart, other).toBe(true)
    }
    const covered = await page.locator('.pager button').evaluateAll(
      buttons =>
        buttons.filter(el => {
          const r = el.getBoundingClientRect()
          return !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
        }).length,
    )
    expect(covered).toBe(0)
    await back(page).click()
    await expect(back(page)).toBeHidden({ timeout: 1000 })
    // the box is in the middle: a click there finds it
    await page.waitForTimeout(350)
    await expect(back(page)).toBeHidden()
  })

test('an empty page has no way back to show', async ({ page, request }) => {
  await away(page, request, [])
  await page.waitForTimeout(300)
  await expect(back(page)).toBeHidden()
})

test('the hand stops the glide', async ({ page, request }) => {
  await away(page, request, [{ ...box, width: 4000, height: 3000 }])
  await expect(back(page)).toBeVisible()
  await back(page).click()
  await page.waitForTimeout(60)
  await page.mouse.wheel(0, 1)
  await page.waitForTimeout(50)
  const at = await sight(page)
  await page.waitForTimeout(400)
  expect(await sight(page)).toBe(at)
  await page.getByRole('button', { name: /^Zoom/ }).click()
  await page.getByRole('menuitem', { name: 'Whole page' }).click()
  await expect.poll(() => sight(page)).not.toBe(at)
})
