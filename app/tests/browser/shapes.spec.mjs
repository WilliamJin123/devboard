import { expect, test } from '@playwright/test'
import { openBlank } from './fixtures.mjs'

// The shape picker (frontend/src/Tools.tsx, ShapePanel.tsx, place.ts) and the words on a shape (ShapeLabel.tsx).

const live = async request => (await (await request.get('/api/elements')).json()).elements.filter(e => !e.isDeleted)
const bodies = async request => (await live(request)).filter(e => e.customData?.shape)
const names = async request => (await bodies(request)).map(e => e.customData.shape).sort()
const wordsOn = async (request, body) => (await live(request)).find(e => e.containerId === body.id)?.originalText
const apart = ([a, b]) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y

async function pick(page, name) {
  await page.getByRole('button', { name: 'Shapes', exact: true }).click()
  await page.getByLabel('Shapes', { exact: true }).getByRole('button', { name, exact: true }).click()
}
async function saved(request, shapes) {
  await expect.poll(() => names(request)).toEqual(shapes)
  return bodies(request)
}

test('shapes land side by side, named, and keys work at once', async ({ page, request }) => {
  await openBlank(page, request)
  await pick(page, 'Database')
  await pick(page, 'User')
  const both = await saved(request, ['database', 'user'])
  expect(apart(both)).toBe(true)
  expect(await wordsOn(request, both[0])).toBe('Database')
  await page.keyboard.press('Delete')
  await saved(request, ['database'])
})

test('a double click opens the words, and the shape grows down to hold them', async ({ page, request }) => {
  await openBlank(page, request)
  await pick(page, 'Database')
  const [was] = await saved(request, ['database'])
  const box = await page.locator('canvas.interactive').boundingBox()
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2 + 20)
  await expect(page.locator('textarea.excalidraw-wysiwyg')).toBeVisible()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('orders payments refunds and invoices')
  await page.keyboard.press('Escape')
  await expect.poll(async () => (await bodies(request))[0].height).toBeGreaterThan(was.height)
  const [now] = await bodies(request)
  expect(now.width).toBe(was.width)
  // the lines were drawn again with it: the outline reaches the new foot
  const lines = (await live(request)).filter(e => e.customData?.part)
  expect(Math.max(...lines.map(e => e.y + (e.points ? Math.max(...e.points.map(p => p[1])) : e.height)))).toBeCloseTo(
    now.y + now.height,
    0,
  )
})

test('one search finds shapes first, then icons; a tile can be dragged onto the page', async ({ page, request }) => {
  await openBlank(page, request)
  await page.getByRole('button', { name: 'Shapes', exact: true }).click()
  await page.getByRole('button', { name: 'All shapes' }).click()
  const panel = page.getByLabel('Shapes and icons', { exact: true })
  await panel.getByRole('searchbox').fill('cache')
  await expect(panel.locator('h3')).toHaveText(['Shapes', 'Icons'])
  const from = await panel.getByRole('button', { name: 'Cache', exact: true }).first().boundingBox()
  await page.mouse.move(from.x + 30, from.y + 30)
  await page.mouse.down()
  await page.mouse.move(400, 500, { steps: 8 })
  await page.mouse.up()
  const [cache] = await saved(request, ['cache'])
  expect(cache.width).toBe(180)
})
