import { expect, test } from '@playwright/test'
import { openBlank, take } from './fixtures.mjs'

// The arrow ends in the style panel (frontend/src/ArrowEnds.tsx).

const ends = async request => {
  const { elements } = await (await request.get('/api/elements')).json()
  return elements.filter(e => e.type === 'arrow' && !e.isDeleted).map(e => [e.startArrowhead, e.endArrowhead])
}
async function arrow(page, y) {
  await take(page, 'Arrow')
  await page.mouse.move(200, y)
  await page.mouse.down()
  await page.mouse.move(420, y + 20, { steps: 6 })
  await page.mouse.up()
}

test('a pair in one tap, one end alone, a swap, and the next arrow is the same', async ({ page, request }) => {
  await openBlank(page, request)
  await arrow(page, 300)
  await page.getByRole('button', { name: 'Style', exact: true }).click()
  const tap = name => page.getByRole('button', { name, exact: true }).click()
  await tap('One to many')
  await expect.poll(() => ends(request)).toEqual([['cardinality_one', 'cardinality_many']])
  await expect(page.getByRole('button', { name: 'One to many' })).toHaveAttribute('aria-pressed', 'true')
  await tap('Zero or many')
  await expect.poll(() => ends(request)).toEqual([['cardinality_one', 'cardinality_zero_or_many']])
  await tap('Change the start')
  await tap('Ring')
  await expect.poll(() => ends(request)).toEqual([['circle_outline', 'cardinality_zero_or_many']])
  await tap('Swap the ends')
  await expect.poll(() => ends(request)).toEqual([['cardinality_zero_or_many', 'circle_outline']])
  await page.getByRole('button', { name: 'Undo', exact: true }).last().click()
  await expect.poll(() => ends(request)).toEqual([['circle_outline', 'cardinality_zero_or_many']])
  await tap('One way')
  await arrow(page, 420)
  await expect
    .poll(() => ends(request))
    .toEqual([
      [null, 'arrow'],
      [null, 'arrow'],
    ])
})

test('arrows that differ show no end as theirs, and each swaps its own', async ({ page, request }) => {
  await openBlank(page, request)
  await arrow(page, 300)
  await page.getByRole('button', { name: 'Style', exact: true }).click()
  await page.getByRole('button', { name: 'One to many' }).click()
  await arrow(page, 420)
  await page.getByRole('button', { name: 'One way' }).click()
  await expect
    .poll(() => ends(request))
    .toEqual([
      ['cardinality_one', 'cardinality_many'],
      [null, 'arrow'],
    ])
  await page.keyboard.press('ControlOrMeta+a')
  await expect(page.locator('.ends .sw-presets [aria-pressed="true"]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Swap the ends' }).click()
  await expect
    .poll(() => ends(request))
    .toEqual([
      ['cardinality_many', 'cardinality_one'],
      ['arrow', null],
    ])
})

test('the keys work on the page right after a pick in the panel', async ({ page, request }) => {
  await openBlank(page, request)
  await arrow(page, 300)
  await page.getByRole('button', { name: 'Style', exact: true }).click()
  await page.getByRole('button', { name: 'Many to many' }).click()
  await expect.poll(() => ends(request)).toEqual([['cardinality_many', 'cardinality_many']])
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => ends(request)).toEqual([[null, 'arrow']])
})

test('a typed line width is one undo', async ({ page, request }) => {
  await openBlank(page, request)
  await arrow(page, 300)
  await page.getByRole('button', { name: 'Style', exact: true }).click()
  const value = page.getByRole('textbox', { name: 'Stroke width, typed' })
  const from = await value.inputValue()
  await value.click()
  await page.keyboard.type('9.5')
  await page.keyboard.press('Enter')
  await expect(value).toHaveValue('9.5')
  await page.getByRole('button', { name: 'Undo', exact: true }).last().click()
  await expect(value).toHaveValue(from)
})

test('only the arrows of a selection change', async ({ page, request }) => {
  await openBlank(page, request)
  await take(page, 'Line')
  await page.mouse.move(200, 200)
  await page.mouse.down()
  await page.mouse.move(420, 200, { steps: 6 })
  await page.mouse.up()
  await arrow(page, 300)
  await page.keyboard.press('ControlOrMeta+a')
  await page.getByRole('button', { name: 'Style', exact: true }).click()
  await page.getByRole('button', { name: 'Many to many' }).click()
  await expect.poll(() => ends(request)).toEqual([['cardinality_many', 'cardinality_many']])
  const { elements } = await (await request.get('/api/elements')).json()
  expect(elements.find(e => e.type === 'line').endArrowhead ?? null).toBeNull()
})

test('a line and a route picked in the panel, for this arrow and the next', async ({ page, request }) => {
  const lines = async () => {
    const { elements } = await (await request.get('/api/elements')).json()
    return elements.filter(e => e.type === 'arrow').map(e => [e.strokeStyle, !!e.elbowed, !!e.roundness])
  }
  await openBlank(page, request)
  await arrow(page, 300)
  await page.getByRole('button', { name: 'Style', exact: true }).click()
  // Excalidraw's own radios have no names: by their place
  const pick = (group, at) => page.getByRole('group', { name: group }).locator('label').nth(at).click()
  const [dashed, dotted] = [1, 2]
  const [straight, curved, elbow] = [0, 1, 2]
  await pick('Stroke style', dashed)
  await pick('Arrow type', curved)
  await expect.poll(lines).toEqual([['dashed', false, true]])
  await pick('Arrow type', straight)
  await expect.poll(lines).toEqual([['dashed', false, false]])
  await pick('Stroke style', dotted)
  await pick('Arrow type', elbow)
  await expect.poll(lines).toEqual([['dotted', true, false]])
  await arrow(page, 420)
  await expect.poll(lines).toEqual([
    ['dotted', true, false],
    ['dotted', true, false],
  ])
})
