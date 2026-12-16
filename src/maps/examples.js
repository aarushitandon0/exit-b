// Example photos for TRY AN EXAMPLE PHOTO.
//
// Real photos placed in test-photos/examples/ (copied to public/examples/) are
// picked up by the Vite glob below and go through the real on-device pipeline.
// When that folder is empty, two synthetic floor-plan images are drawn in code
// (dark outlined rooms, green exit boxes, a red you-are-here dot) and labelled
// SYNTHETIC EXAMPLE. Nothing here is cached: every run re-traces the pixels.

import { TRACE } from '../game/constants.js'

const realModules = import.meta.glob(
  [
    '/test-photos/examples/*.{jpg,jpeg,png,webp,JPG,JPEG,PNG,WEBP}',
    '/public/examples/*.{jpg,jpeg,png,webp,JPG,JPEG,PNG,WEBP}',
  ],
  { eager: true, query: '?url', import: 'default' },
)

// Optional hand-traced maps next to the example photos:
// public/examples/<name>.map.json beside public/examples/<name>.png.
const preTracedModules = import.meta.glob('/public/examples/*.map.json', {
  eager: true,
  query: '?raw',
  import: 'default',
})

const SYNTH_CELL = 25
const SYNTH_GW = 44
const SYNTH_GH = 32
const SYNTH_W = SYNTH_GW * SYNTH_CELL // 1100
const SYNTH_H = SYNTH_GH * SYNTH_CELL // 800
const PAPER = '#ECECE8'
const INK = '#181818'
const GREEN = '#8CFFAF'
const RED = '#E62828'

function addWalls(walls, x, y) {
  walls.add(`${x},${y}`)
}

function outerRing(walls) {
  for (let x = 0; x < SYNTH_GW; x++) {
    addWalls(walls, x, 0)
    addWalls(walls, x, SYNTH_GH - 1)
  }
  for (let y = 0; y < SYNTH_GH; y++) {
    addWalls(walls, 0, y)
    addWalls(walls, SYNTH_GW - 1, y)
  }
}

function vWall(walls, x, y0, y1, gaps = []) {
  for (let y = y0; y <= y1; y++) if (!gaps.includes(y)) addWalls(walls, x, y)
}

function hWall(walls, y, x0, x1, gaps = []) {
  for (let x = x0; x <= x1; x++) if (!gaps.includes(x)) addWalls(walls, x, y)
}

function paintPlan(walls, exits, seat) {
  const canvas = document.createElement('canvas')
  canvas.width = SYNTH_W
  canvas.height = SYNTH_H
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = PAPER
  ctx.fillRect(0, 0, SYNTH_W, SYNTH_H)
  ctx.fillStyle = INK
  const t = 9
  const off = Math.floor((SYNTH_CELL - t) / 2)
  for (const key of walls) {
    const [x, y] = key.split(',').map(Number)
    ctx.fillRect(x * SYNTH_CELL, y * SYNTH_CELL + off, SYNTH_CELL, t)
    ctx.fillRect(x * SYNTH_CELL + off, y * SYNTH_CELL, t, SYNTH_CELL)
  }
  ctx.fillStyle = GREEN
  for (const [gx, gy] of exits) {
    const cx = (gx + 0.5) * SYNTH_CELL
    const cy = (gy + 0.5) * SYNTH_CELL
    ctx.fillRect(cx - 21, cy - 21, 42, 42)
  }
  if (seat) {
    ctx.fillStyle = RED
    ctx.beginPath()
    ctx.arc((seat[0] + 0.5) * SYNTH_CELL, (seat[1] + 0.5) * SYNTH_CELL, 11, 0, Math.PI * 2)
    ctx.fill()
  }
  return canvas
}

/** Two synthetic plans drawn in code; used when test-photos/examples/ is empty. */
export function syntheticExamples() {
  // 1. OFFICE: three rooms off a middle room, two exits, one seat
  const office = new Set()
  outerRing(office)
  vWall(office, 15, 1, 30, [8, 22])
  vWall(office, 30, 1, 30, [10, 24])
  hWall(office, 20, 1, 14, [7])
  const officeCanvas = paintPlan(office, [[5, 2], [37, 27]], [22, 12])

  // 2. SCHOOL: two rows of classrooms on the left, two rooms on the right
  const school = new Set()
  outerRing(school)
  vWall(school, 20, 1, 30, [6, 14, 26])
  hWall(school, 11, 1, 19, [10])
  hWall(school, 22, 1, 19, [10])
  hWall(school, 16, 21, 42, [32])
  const schoolCanvas = paintPlan(school, [[5, 3], [38, 28]], [10, 16])

  return [
    { id: 'syn-office', name: 'OFFICE PLAN', synthetic: true, canvas: officeCanvas },
    { id: 'syn-school', name: 'SCHOOL PLAN', synthetic: true, canvas: schoolCanvas },
  ]
}

/** Real example photos found in test-photos/examples/ or public/examples/ (empty when none exist). */
export function realExampleSources() {
  const byFile = new Map()
  // public/examples/ wins when the same file was copied from test-photos/examples/
  const entries = Object.entries(realModules).sort(([a], [b]) => {
    const ap = a.startsWith('/public/') ? 0 : 1
    const bp = b.startsWith('/public/') ? 0 : 1
    return ap - bp || a.localeCompare(b)
  })
  for (const [path, url] of entries) {
    const file = path.split('/').pop() || path
    if (byFile.has(file)) continue
    const base = file
      .replace(/\.[^.]+$/, '')
      .replace(/[-_]+/g, ' ')
      .trim()
      .toUpperCase()
    const name = /^\d+$/.test(base) ? `EXAMPLE PHOTO ${base}` : base || 'EXAMPLE PHOTO'
    const stem = file.replace(/\.[^.]+$/, '')
    const rawMap = preTracedModules[`/public/examples/${stem}.map.json`]
    let preTraced = null
    if (typeof rawMap === 'string') {
      try {
        const parsed = JSON.parse(rawMap)
        if (parsed && Array.isArray(parsed.cells)) preTraced = parsed
      } catch {
        preTraced = null
      }
    }
    byFile.set(file, { id: `real:${file}`, name, synthetic: false, url, preTraced })
  }
  return [...byFile.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/** All examples shown in the chooser: real photos first, then synthetic ones. */
export function exampleSources() {
  return [...realExampleSources(), ...syntheticExamples()]
}

function imageToCanvas(img) {
  const maxSide = TRACE.image.maxSide
  const nw = img.naturalWidth || img.width || 1
  const nh = img.naturalHeight || img.height || 1
  const scale = Math.min(1, maxSide / Math.max(nw, nh))
  const w = Math.max(1, Math.round(nw * scale))
  const h = Math.max(1, Math.round(nh * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#0B0D10'
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(img, 0, 0, w, h)
  return canvas
}

/**
 * Resolve an example to pixels. Synthetic canvases are used as-is; real photos
 * are decoded and downscaled in memory like an upload.
 * @returns {Promise<{canvas: HTMLCanvasElement, url: string, imageData: {data:Uint8ClampedArray,width:number,height:number}, width:number, height:number}>}
 */
export function loadExample(example) {
  if (example.synthetic) {
    const canvas = example.canvas
    const ctx = canvas.getContext('2d')
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
    return Promise.resolve({
      canvas,
      url: canvas.toDataURL('image/jpeg', TRACE.image.jpegQuality),
      imageData,
      width: canvas.width,
      height: canvas.height,
    })
  }
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      try {
        const canvas = imageToCanvas(img)
        const ctx = canvas.getContext('2d')
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
        resolve({
          canvas,
          url: canvas.toDataURL('image/jpeg', TRACE.image.jpegQuality),
          imageData,
          width: canvas.width,
          height: canvas.height,
        })
      } catch (err) {
        reject(err)
      }
    }
    img.onerror = () => reject(new Error('example image could not be loaded'))
    img.src = example.url
  })
}
