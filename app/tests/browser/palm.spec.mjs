import { expect, test } from '@playwright/test'

// Palm rejection (frontend/src/Touch.tsx): a touch with the Pencil is the writing hand. Excalidraw must not
// read palm + Pencil as a two-finger pinch: the stroke draws where the Pencil goes, and the board stays put.

async function pen(page, request) {
  expect((await request.post('/api/elements/sync', { data: { elements: [] } })).ok()).toBeTruthy()
  await page.goto('/')
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible()
  await page.getByTestId('toolbar-freedraw').click({ force: true })
  await expect(page.getByRole('radio', { name: 'Draw' })).toBeChecked()
}

// A pointer event as iPad Safari sends it, on the canvas.
const fire = (page, type, pointerId, pointerType, x, y) =>
  page.evaluate(
    ([type, pointerId, pointerType, x, y]) => {
      const canvas = document.querySelector('canvas.interactive')
      canvas.dispatchEvent(
        new PointerEvent(type, {
          pointerId,
          pointerType,
          clientX: x,
          clientY: y,
          bubbles: true,
          cancelable: true,
          isPrimary: true,
          button: type === 'pointermove' ? -1 : 0,
          buttons: type === 'pointerup' ? 0 : 1,
          pressure: type === 'pointerup' ? 0 : 0.5,
        }),
      )
    },
    [type, pointerId, pointerType, x, y],
  )

async function stroke(page, from, to, during) {
  await fire(page, 'pointerdown', 1, 'pen', from[0], from[1])
  for (let i = 1; i <= 20; i++) {
    if (i === 10 && during) await during()
    await fire(
      page,
      'pointermove',
      1,
      'pen',
      from[0] + ((to[0] - from[0]) * i) / 20,
      from[1] + ((to[1] - from[1]) * i) / 20,
    )
  }
  await fire(page, 'pointerup', 1, 'pen', to[0], to[1])
}

// The one saved stroke spans the Pencil's path: drawn, and not dragged by a pan.
async function drawnAlong(request, width, height) {
  await expect
    .poll(async () => {
      const { elements } = await (await request.get('/api/elements')).json()
      const s = elements.filter(e => e.type === 'freedraw' && !e.isDeleted)
      return s.length === 1 && Math.abs(s[0].width - width) < 6 && Math.abs(s[0].height - height) < 6
    })
    .toBe(true)
}

test('a palm down before the Pencil: the stroke draws and the board stays put', async ({ page, request }) => {
  await pen(page, request)
  await fire(page, 'pointerdown', 7, 'touch', 900, 700)
  await fire(page, 'pointermove', 7, 'touch', 880, 690)
  await stroke(page, [300, 300], [500, 400], async () => {
    await fire(page, 'pointermove', 7, 'touch', 860, 650)
  })
  await fire(page, 'pointerup', 7, 'touch', 860, 650)
  await drawnAlong(request, 200, 100)
})

test('a palm that lands mid-stroke and drags: the stroke follows the Pencil only', async ({ page, request }) => {
  await pen(page, request)
  await stroke(page, [300, 300], [500, 400], async () => {
    await fire(page, 'pointerdown', 8, 'touch', 900, 700)
    await fire(page, 'pointermove', 8, 'touch', 800, 600)
  })
  await fire(page, 'pointerup', 8, 'touch', 800, 600)
  await drawnAlong(request, 200, 100)
})
