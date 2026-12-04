import { expect, test } from '@playwright/test'

// The text tool places a text box on a tap: mouse, and a finger on a touch screen (frontend/src/Touch.tsx).

test.use({ hasTouch: true })

async function textTool(page, request) {
  expect((await request.post('/api/elements/sync', { data: { elements: [] } })).ok()).toBeTruthy()
  await page.goto('/')
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible()
  await page.getByTestId('toolbar-text').click({ force: true })
  await expect(page.getByRole('radio', { name: 'Text' })).toBeChecked()
}

async function typedAndSaved(page, request, words) {
  const box = page.locator('textarea.excalidraw-wysiwyg')
  await expect(box).toBeVisible()
  await page.keyboard.type(words)
  await page.keyboard.press('Escape')
  await expect
    .poll(async () => {
      const { elements } = await (await request.get('/api/elements')).json()
      return elements.filter(e => e.type === 'text' && !e.isDeleted).map(e => e.text)
    })
    .toEqual([words])
}

test('a click with the text tool places a text box', async ({ page, request }) => {
  await textTool(page, request)
  await page.mouse.click(500, 400)
  await typedAndSaved(page, request, 'by mouse')
})

test('a finger tap with the text tool places a text box', async ({ page, request }) => {
  await textTool(page, request)
  await page.touchscreen.tap(500, 400)
  await typedAndSaved(page, request, 'by finger')
})
