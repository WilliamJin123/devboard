import { expect, test } from '@playwright/test'
import { openBlank, take } from './fixtures.mjs'

// Color: the five dots in the toolbar, and the rows of the Style panel (frontend/src/Colors.tsx) for every other color.

async function saved(request, ok) {
  let got = []
  await expect
    .poll(async () => {
      const { elements } = await (await request.get('/api/elements')).json()
      got = elements.filter(e => !e.isDeleted)
      return ok(got)
    })
    .toBe(true)
  return got
}

const row = (page, n) => page.locator('.selected-shape-actions .cp-row').nth(n)

test('each style row is one line: six picks, purple among them, and the custom swatch', async ({ page, request }) => {
  await openBlank(page, request)
  await take(page, 'Box')
  await page.getByRole('button', { name: 'Style' }).click()
  await expect(page.locator('.selected-shape-actions .color-picker-container').first()).toBeHidden()
  for (const n of [0, 1]) {
    await expect(row(page, n).locator('button')).toHaveCount(6)
    await expect(row(page, n).locator('input[type=color]')).toHaveCount(1)
    expect((await row(page, n).boundingBox()).height).toBeLessThanOrEqual(48)
  }
  await expect(row(page, 0).getByRole('button', { name: '#9c36b5' })).toBeVisible()
})

test('a pick sets the pen; width and custom color set the selection, and one undo takes back the color', async ({
  page,
  request,
}) => {
  await openBlank(page, request)
  await take(page, 'Pen')
  await page.getByRole('radio', { name: 'Blue' }).click()
  await page.mouse.move(300, 300)
  await page.mouse.down()
  await page.mouse.move(400, 360, { steps: 8 })
  await page.mouse.up()
  await saved(request, l => l.length === 1 && l[0].strokeColor === '#1971c2')

  await take(page, 'Box')
  await page.mouse.move(500, 300)
  await page.mouse.down()
  await page.mouse.move(650, 420, { steps: 6 })
  await page.mouse.up()
  await page.getByRole('button', { name: 'Style' }).click()
  // The width row shares the same edit path (StrokeWidth.tsx).
  await page.getByRole('button', { name: 'Heavy' }).click()
  await saved(request, l => l.some(e => e.type === 'rectangle' && e.strokeWidth === 4))
  await row(page, 0).locator('input[type=color]').fill('#123456')
  await saved(request, l => l.some(e => e.type === 'rectangle' && e.strokeColor === '#123456'))
  await expect(row(page, 0).locator('.cp-custom')).toHaveClass(/active/)
  await page.getByRole('button', { name: 'Undo' }).click()
  await saved(request, l => l.some(e => e.type === 'rectangle' && e.strokeColor !== '#123456'))
})
