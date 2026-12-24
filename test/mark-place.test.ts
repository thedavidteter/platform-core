import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

import {
  MARK_SLOTS,
  TARGET_CONTRAST,
  analyzePixelsForMark,
  candidateBoxes,
  geometryOnlyPlan,
  selectFromPlan,
  solvePlateStyle,
  stabilizeGalleryMarks,
} from '../src/mark-place/index.ts'
import * as esm from '../src/mark-place/mark-place-esm.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')

function loadWindowRuntime() {
  const code = fs.readFileSync(path.join(ROOT, 'src/mark-place/ss-mark-place.js'), 'utf8')
  const sandbox: { window: Record<string, any>; globalThis?: any } = { window: {} }
  sandbox.globalThis = sandbox.window
  vm.runInNewContext(code, sandbox, { filename: 'ss-mark-place.js' })
  return sandbox.window.SSMarkPlace
}

function makeSolidRgba(w: number, h: number, r: number, g: number, b: number) {
  const data = new Uint8Array(w * h * 4)
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = r
    data[i * 4 + 1] = g
    data[i * 4 + 2] = b
    data[i * 4 + 3] = 255
  }
  return { width: w, height: h, data, channels: 4 }
}

function paintRect(
  buf: { width: number; height: number; data: Uint8Array },
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  fn: (x: number, y: number) => [number, number, number],
) {
  for (let y = Math.max(0, y0); y < Math.min(buf.height, y1); y++) {
    for (let x = Math.max(0, x0); x < Math.min(buf.width, x1); x++) {
      const [r, g, b] = fn(x, y)
      const i = (y * buf.width + x) * 4
      buf.data[i] = r
      buf.data[i + 1] = g
      buf.data[i + 2] = b
      buf.data[i + 3] = 255
    }
  }
}

test('candidateBoxes covers all 6 slots and enforces Story and square crop-safe bounds', () => {
  const story = candidateBoxes(1080, 1920, 220, 48, { cropSafe: 'story' })
  assert.deepEqual(story.map((b) => b.slot), [...MARK_SLOTS])
  for (const b of story) {
    assert.ok(b.y >= Math.round(1920 * (250 / 1920)), `top safe violation on ${b.slot}`)
    assert.ok(b.y + b.h <= 1920 - Math.round(1920 * (310 / 1920)), `bottom safe violation on ${b.slot}`)
  }

  const sq = candidateBoxes(1600, 900, 200, 44, { cropSafe: 'square' })
  const cropLeft = Math.round((1600 - 900) / 2)
  const cropRight = cropLeft + 900
  for (const b of sq) {
    assert.ok(b.x >= cropLeft && b.x + b.w <= cropRight, `${b.slot} escapes 1:1 crop`)
  }
})

test('solvePlateStyle enforces WCAG 7:1 target, chroma veil lift, and allowLight gating', () => {
  const brightCalm = { meanLum: 0.86, p10Lum: 0.82, p90Lum: 0.90, meanEdge: 0.02, p90Edge: 0.04, meanChroma: 0.02 }
  const lightStyle = solvePlateStyle(brightCalm, true, TARGET_CONTRAST)
  assert.equal(lightStyle.polarity, 'onlight')
  assert.ok(lightStyle.contrast >= TARGET_CONTRAST)

  const forcedDark = solvePlateStyle(brightCalm, false, TARGET_CONTRAST)
  assert.equal(forcedDark.polarity, 'ondark')
  assert.equal(forcedDark.scrimAlpha, 0.78)
  assert.ok(lightStyle.contrast > forcedDark.contrast && forcedDark.contrast >= 3.5, `onlight (${lightStyle.contrast}) must beat forced-dark (${forcedDark.contrast})`)

  const lowChroma = solvePlateStyle({ meanLum: 0.08, p10Lum: 0.04, p90Lum: 0.14, meanEdge: 0.01, p90Edge: 0.02, meanChroma: 0.05 }, false)
  const highChroma = solvePlateStyle({ meanLum: 0.08, p10Lum: 0.04, p90Lum: 0.14, meanEdge: 0.01, p90Edge: 0.02, meanChroma: 0.45 }, false)
  assert.ok(highChroma.scrimAlpha > lowChroma.scrimAlpha, 'chroma veil lift must increase dark scrim alpha')
})

test('analyzePixelsForMark avoids multi-face, fine checkerboard clutter, and neon glare', () => {
  const W = 160
  const H = 120
  const plate = { w: 220, h: 48 }
  const dims = { w: 1600, h: 1200 }

  // Multi-face crowd occupying bottom-right & bottom-left + bright clutter in br
  const faces = [
    { x: 0.7, y: 0.65, w: 0.25, h: 0.3 },
    { x: 0.04, y: 0.65, w: 0.22, h: 0.3 },
  ]
  const px = makeSolidRgba(W, H, 18, 20, 24)
  paintRect(px, 100, 80, 160, 120, (x, y) => ((x + y) % 2 === 0 ? [250, 250, 250] : [10, 10, 10]))
  const res = analyzePixelsForMark(px, dims, plate, { faces, allowLight: true })
  assert.notEqual(res.slot, 'br')
  assert.notEqual(res.slot, 'bl')
  assert.match(res.reason, /clutter|face/)

  // Neon glare corner in br
  const glare = makeSolidRgba(W, H, 20, 22, 26)
  paintRect(glare, 105, 82, 160, 120, () => [255, 45, 220])
  const gRes = analyzePixelsForMark(glare, dims, plate, { allowLight: true })
  assert.notEqual(gRes.slot, 'br')
  assert.ok(gRes.contrast >= TARGET_CONTRAST)
})

test('exact parity across mark-place.ts, mark-place-esm.js, ss-mark-place.js, and clips twin', async () => {
  const win = loadWindowRuntime()
  const norm = (v: unknown) => JSON.parse(JSON.stringify(v))
  const dims = { w: 1600, h: 1200 }
  const plate = { w: 220, h: 48 }
  const px = makeSolidRgba(160, 120, 24, 26, 30)
  paintRect(px, 108, 86, 158, 118, (x, y) => ((x * 7 + y * 13) % 2 === 0 ? [255, 90, 20] : [10, 10, 18]))
  const faces = [{ x: 0.1, y: 0.15, w: 0.18, h: 0.25 }]

  const pTs = analyzePixelsForMark(px, dims, plate, { faces, allowLight: true })
  const pEsm = esm.analyzePixelsForMark(px, dims, plate, { faces, allowLight: true })
  const pWin = norm(win.analyzePixelsForMark(px, dims, plate, { faces, allowLight: true }))
  assert.deepEqual(pEsm, pTs)
  assert.deepEqual(pWin, pTs)

  const gTs = geometryOnlyPlan(dims, plate, { cropSafe: '4:5', faces })
  assert.deepEqual(esm.geometryOnlyPlan(dims, plate, { cropSafe: '4:5', faces }), gTs)
  assert.deepEqual(norm(win.geometryOnlyPlan(dims, plate, { cropSafe: '4:5', faces })), gTs)

  const calm = analyzePixelsForMark(makeSolidRgba(160, 120, 232, 230, 224), dims, plate, { allowLight: true })
  const sTs = stabilizeGalleryMarks([pTs, pTs, calm])
  assert.deepEqual(esm.stabilizeGalleryMarks([pTs, pTs, calm]), sTs)
  assert.deepEqual(norm(win.stabilizeGalleryMarks([pTs, pTs, calm])), sTs)
  assert.deepEqual(
    norm(win.selectFromPlan(pTs, dims, plate, { prefer: 'bl', hysteresis: 0.26 })),
    selectFromPlan(pTs, dims, plate, { prefer: 'bl', hysteresis: 0.26 }),
  )

  const clipsPath = path.resolve(ROOT, '../clips/scripts/mark-place.mjs')
  if (fs.existsSync(clipsPath)) {
    const clips = await import(clipsPath)
    assert.deepEqual(clips.analyzePixelsForMark(px, dims, plate, { faces, allowLight: true }), pTs)
    assert.deepEqual(clips.stabilizeGalleryMarks([pTs, pTs, calm]), sTs)
  }
})

test('ss-mark-place.js browser helpers: analyzeCanvasForMark, drawSmartPlate, planProofSheet', () => {
  const win = loadWindowRuntime()
  const px = makeSolidRgba(160, 120, 236, 234, 228)
  const plan = win.analyzeCanvasForMark({ width: 1600, height: 1200 }, {
    createCanvas: () => ({
      getContext: () => ({
        drawImage() {},
        getImageData: () => ({ data: px.data }),
      }),
    }),
  })
  assert.equal(plan.polarity, 'onlight')
  assert.ok(plan.contrast >= TARGET_CONTRAST)

  const ops: string[] = []
  const drawn = win.drawSmartPlate({
    save: () => ops.push('save'),
    beginPath: () => ops.push('beginPath'),
    roundRect: () => ops.push('roundRect'),
    fill: () => ops.push('fill'),
    stroke: () => ops.push('stroke'),
    fillText: (t: string) => ops.push(`text:${t}`),
    restore: () => ops.push('restore'),
  }, { ...plan, x: 40, y: 40, w: 200, h: 40 }, { label: '[S]²' })
  assert.equal(drawn.polarity, 'onlight')
  assert.ok(ops.includes('stroke'), 'onlight plate must draw hairline border')
  assert.ok(ops.includes('text:[S]²'))

  const proof = win.planProofSheet([
    { id: 'a', plan, protected: false },
    { id: 'b', plan, protected: true },
    { id: 'c', plan, protected: false, overrideSlot: 'tl' },
  ], { mode: 'auto', cropSafe: 'none' })
  assert.equal(proof.items[0].skipped, false)
  assert.equal(proof.items[1].skipped, true)
  assert.equal(proof.items[1].reason, 'protected')
  assert.equal(proof.items[2].plan.slot, 'tl')
  assert.equal(proof.items[2].plan.overridden, true)
})
