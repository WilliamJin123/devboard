import { existsSync } from 'node:fs'
import { expect, test, webkit } from '@playwright/test'
import { drawn, openBlank, still, take } from './fixtures.mjs'

// The text tool places a text box on a tap: mouse, and a finger on a touch screen (frontend/src/Touch.tsx).

test.use({ hasTouch: true })

async function textTool(page, request) {
  await openBlank(page, request)
  await take(page, 'Text')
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

// Sizes: the styles by name, a step of one, a typed value and the slider (SelectionBar.tsx, TextSize.tsx).

const saved = async request => (await (await request.get('/api/elements')).json()).elements.filter(e => !e.isDeleted)
const words = async request => {
  const text = (await saved(request)).find(e => e.type === 'text')
  return text && [text.text, text.fontSize]
}
const bar = page => page.getByRole('toolbar', { name: 'Selection' })
const undo = page => page.getByRole('button', { name: 'Undo', exact: true }).last()

async function written(page, request, said = 'Notes') {
  await textTool(page, request)
  await page.mouse.click(500, 500)
  await page.keyboard.type(said)
}

test('a size by name, one up, and typed', async ({ page, request }) => {
  await written(page, request)
  await page.keyboard.press('Escape')
  await bar(page).getByRole('button', { name: 'Text size' }).click()
  await page.getByRole('button', { name: /^Heading/ }).click()
  await expect.poll(() => words(request)).toEqual(['Notes', 48])
  await bar(page).getByRole('button', { name: 'Bigger' }).click()
  await expect.poll(() => words(request)).toEqual(['Notes', 49])
  await bar(page).getByRole('button', { name: 'Text size' }).click()
  await page.getByRole('textbox', { name: 'Text size, typed' }).fill('33')
  await page.keyboard.press('Enter')
  await expect.poll(() => words(request)).toEqual(['Notes', 33])
})

test('a size picked while typing keeps the keyboard', async ({ page, request }) => {
  await written(page, request, 'Big')
  await bar(page).getByRole('button', { name: 'Text size' }).click()
  await page.getByRole('button', { name: 'Title' }).click()
  await page.keyboard.type(' news')
  await page.keyboard.press('Escape')
  await expect.poll(() => words(request)).toEqual(['Big news', 64])
})

test('a size typed in the panel while words are typed is their size', async ({ page, request }) => {
  await written(page, request)
  await page.getByRole('button', { name: 'Style', exact: true }).click()
  await page.getByRole('textbox', { name: 'Text size, typed' }).click()
  await page.keyboard.type('41')
  await page.keyboard.press('Enter')
  await expect.poll(() => words(request)).toEqual(['Notes', 41])
})

test('the size slider is one undo, and a box goes back with its words', async ({ page, request }) => {
  await openBlank(page, request)
  const box = { type: 'rectangle', x: 300, y: 300, width: 200, height: 80, label: { text: 'Orders table' } }
  await request.post('/api/elements/sync', { data: { elements: [{ id: 'box', ...box }] } })
  await page.reload()
  await expect(page.locator('.save-state')).toHaveAttribute('aria-label', 'Saved')
  await take(page, 'Select')
  await page.mouse.click(301, 340)
  await page.getByRole('button', { name: 'Style', exact: true }).click()
  const slider = page.getByRole('slider', { name: 'Text size' })
  const from = await slider.inputValue()
  const at = await still(page, slider) // the panel slides in
  const y = at.y + at.height / 2
  const height = async () => (await saved(request)).find(e => e.id === 'box').height
  await page.mouse.move(at.x + 24, y)
  await page.mouse.down()
  await page.mouse.move(at.x + at.width - 4, y, { steps: 8 })
  await page.mouse.up()
  await expect.poll(height).toBeGreaterThan(150)
  await undo(page).click()
  await expect(slider).toHaveValue(from)
  await expect.poll(height).toBe(80)
  // up and down again in one go: the box is not left big
  await page.mouse.move(at.x + 24, y)
  await page.mouse.down()
  await page.mouse.move(at.x + at.width - 4, y, { steps: 8 })
  await page.mouse.move(at.x + 2, y, { steps: 8 })
  await page.mouse.up()
  await expect(slider).not.toHaveValue(from)
  await expect.poll(height).toBe(80)
})

const field = page => page.locator('textarea.excalidraw-wysiwyg')

test('words open with the caret at the end, and nothing picked', async ({ page, request }) => {
  await written(page, request, 'Notes')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Enter')
  await expect(field(page)).toBeFocused()
  expect(await field(page).evaluate(f => [f.selectionStart, f.selectionEnd])).toEqual([5, 5])
  await page.keyboard.type(' more')
  await page.keyboard.press('Escape')
  await expect.poll(() => words(request)).toEqual(['Notes more', 28])
})

test('words stay open while another tab is in front, and the click back does not close them', async ({
  page,
  request,
}) => {
  await written(page, request, 'Half')
  // what a browser does as the window loses the keyboard: the field is still the page's active one
  await field(page).evaluate(f => {
    f.dispatchEvent(new FocusEvent('blur'))
    window.dispatchEvent(new FocusEvent('blur'))
  })
  await page.waitForTimeout(100)
  await expect(field(page)).toBeFocused()
  await page.evaluate(() => {
    window.dispatchEvent(new FocusEvent('focus'))
    const at = { clientX: 800, clientY: 300, bubbles: true, cancelable: true, pointerType: 'mouse', pointerId: 1 }
    document.querySelector('canvas.interactive').dispatchEvent(new PointerEvent('pointerdown', at))
  })
  await page.waitForTimeout(100)
  await page.keyboard.type(' done')
  await expect(field(page)).toHaveValue('Half done')
  await page.waitForTimeout(300)
  await page.mouse.click(800, 300)
  await expect(field(page)).toHaveCount(0)
  await expect.poll(() => words(request)).toEqual(['Half done', 28])
})

// Agents write their columns with fixed spaces (board.py). WebKit takes a letter a font lacks from another font, at its width.
test('a fixed space is as wide as a space, in each font, on the iPad too', async ({ baseURL }) => {
  test.skip(!existsSync(webkit.executablePath()), 'no WebKit here')
  const browser = await webkit.launch()
  try {
    const page = await browser.newPage({ baseURL, serviceWorkers: 'block' })
    await page.goto('/')
    await drawn(page)
    const wide = () =>
      page.evaluate(() => {
        const pen = document.createElement('canvas').getContext('2d')
        return ['Excalifont', 'Nunito', 'Comic Shanns', 'Virgil', 'Cascadia', 'Lilita One'].flatMap(font => {
          pen.font = `20px "${font}"`
          const [plain, fixed] = ['a  b', 'a\u00a0\u00a0b'].map(t => pen.measureText(t).width.toFixed(1))
          return plain === fixed ? [] : [`${font}: ${fixed}, not ${plain}`]
        })
      })
    await expect.poll(wide).toEqual([])
  } finally {
    await browser.close()
  }
})
