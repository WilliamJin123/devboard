import { expect, test } from '@playwright/test'
import { openBlank } from './fixtures.mjs'

// After a click on the bar the keys still go to the canvas (frontend/src/hand.ts, keepKeys). Only WebKit fails without it.
test('a key works right after a click on the bar', async ({ page, request }) => {
  await openBlank(page, request)
  const pressed = name =>
    expect(page.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true')
  for (const [name, key, then] of [
    ['Select', 'e', 'Eraser'],
    ['Pen', 'h', 'Hand'],
  ]) {
    await page.getByRole('button', { name, exact: true }).click()
    await pressed(name)
    await page.keyboard.press(key)
    await pressed(then)
  }
})
