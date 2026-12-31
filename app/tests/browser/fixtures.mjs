import { expect } from '@playwright/test'

/** The page is on the canvas. */
export const drawn = page => page.waitForFunction(() => performance.getEntriesByName('devboard:scene').length > 0)
/** The page on screen, empty and in step with the server. */
export async function openBlank(page, request) {
  expect((await request.post('/api/elements/sync', { data: { elements: [] } })).ok()).toBeTruthy()
  await page.goto('/')
  // "Saved" shows before the page is on the canvas, and ink drawn then is lost
  await drawn(page)
  await expect(page.locator('.save-state')).toHaveAttribute('aria-label', 'Saved')
}
/** A tool from the toolbar, by its name there. Box, Circle, Diamond and Line are in Shapes. */
export async function take(page, tool) {
  const tools = page.getByRole('toolbar', { name: 'Tools' })
  if (!['Box', 'Circle', 'Diamond', 'Line'].includes(tool)) {
    await tools.getByRole('button', { name: tool, exact: true }).click()
    return expect(tools.getByRole('button', { name: tool, exact: true })).toHaveAttribute('aria-pressed', 'true')
  }
  await tools.getByRole('button', { name: 'Shapes' }).click()
  await page.locator('.shape-menu').getByLabel(`Draw a ${tool.toLowerCase()}`).click()
}

/**
 * A tap of one finger or more, at these points. Sent in one go and stamped as the glass stamps it: a call from here for
 * each event takes longer on a slow machine than the app gives a tap (300 ms), and an undo tap was then a hold.
 */
export async function tap(page, ...points) {
  await page.evaluate(async points => {
    const start = performance.now()
    for (const [n, type] of ['pointerdown', 'pointerup'].entries())
      for (const [i, [clientX, clientY]] of points.entries()) {
        const e = new PointerEvent(type, {
          pointerId: i + 1,
          pointerType: 'touch',
          clientX,
          clientY,
          bubbles: true,
          cancelable: true,
          isPrimary: true,
          button: 0,
          buttons: n ? 0 : 1,
          pressure: n ? 0 : 0.5,
        })
        Object.defineProperty(e, 'timeStamp', { value: start + n * 40 + i * 5 })
        document.querySelector('canvas.interactive').dispatchEvent(e)
        await new Promise(r => setTimeout(r)) // between real events the page catches up
      }
  }, points)
  await page.waitForTimeout(60)
}

// Issue #109's native frame shape: no skeleton-only `children` property.
const base = {
  x: 0,
  y: 0,
  width: 400,
  height: 300,
  strokeColor: '#1971c2',
  backgroundColor: 'transparent',
  version: 1,
  versionNonce: 1,
  isDeleted: false,
  groupIds: [],
  frameId: null,
  seed: 1,
  updated: 1,
  angle: 0,
  fillStyle: 'solid',
  link: null,
  locked: false,
  opacity: 100,
  roughness: 1,
  roundness: null,
  strokeStyle: 'solid',
  strokeWidth: 2,
}

export function frameScene() {
  return [
    { ...base, id: 'frame-repro-1', type: 'frame', name: 'repro-frame', index: 'a0' },
    ...['Hello inside frame', 'Second text inside frame'].map((text, i) => ({
      ...base,
      id: `text-repro-${i + 1}`,
      type: 'text',
      x: 20,
      y: 30 + 60 * i,
      width: 220,
      height: 24,
      text,
      originalText: text,
      fontSize: 18,
      fontFamily: 5,
      textAlign: 'left',
      verticalAlign: 'top',
      containerId: null,
      boundElements: null,
      autoResize: true,
      lineHeight: 1.3,
      frameId: 'frame-repro-1',
      index: `a${i + 1}`,
    })),
  ]
}

export function mixedScene() {
  return [
    {
      ...base,
      id: 'shape',
      type: 'rectangle',
      x: 450,
      width: 140,
      height: 80,
      boundElements: [
        { id: 'label', type: 'text' },
        { id: 'arrow', type: 'arrow' },
      ],
    },
    {
      ...base,
      id: 'label',
      type: 'text',
      text: 'Bound label',
      originalText: 'Bound label',
      x: 460,
      y: 30,
      width: 120,
      height: 25,
      fontSize: 20,
      fontFamily: 5,
      textAlign: 'center',
      verticalAlign: 'middle',
      containerId: 'shape',
      autoResize: false,
      lineHeight: 1.25,
    },
    {
      ...base,
      id: 'image',
      type: 'image',
      x: 650,
      width: 30,
      height: 30,
      fileId: 'pixel',
      status: 'saved',
      scale: [1, 1],
    },
    ...frameScene(),
    {
      ...base,
      id: 'freehand',
      type: 'freedraw',
      x: 500,
      y: 150,
      width: 40,
      height: 20,
      points: [
        [0, 0],
        [20, 20],
        [40, 0],
      ],
      pressures: [0.5, 0.5, 0.5],
      simulatePressure: false,
    },
    {
      ...base,
      id: 'arrow',
      type: 'arrow',
      x: 591,
      y: 40,
      width: 80,
      height: 0,
      points: [
        [0, 0],
        [80, 0],
      ],
      startBinding: { elementId: 'shape', focus: 0, gap: 1 },
      endBinding: null,
      endArrowhead: 'arrow',
      startArrowhead: null,
    },
    { id: 'shorthand', type: 'rectangle', x: 450, y: 220, label: { text: 'Agent label' } },
  ].map((element, i) => ({ ...element, index: `a${i}` }))
}

export const pixelFile = {
  id: 'pixel',
  mimeType: 'image/png',
  created: 1,
  dataURL:
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
}

/** Where it is, once it has stopped sliding to its place. */
export async function still(page, thing) {
  let last
  await expect(async () => {
    const before = await thing.boundingBox()
    await page.waitForTimeout(80)
    last = await thing.boundingBox()
    expect(last).toEqual(before)
  }).toPass()
  return last
}
