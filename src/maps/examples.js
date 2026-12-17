// Examples for TRY AN EXAMPLE PHOTO.
//
// The real examples are the hand-traced maps in public/examples/*.map.json.
// Their floor-plan photos are private and stay out of the repo and the build,
// so cards show a thumbnail drawn from the map grid and the editor opens the
// traced map directly (no photo underlay).
// Two synthetic floor-plan images are drawn in code (dark outlined rooms,
// green exit boxes, a red you-are-here dot) and labelled SYNTHETIC EXAMPLE.
// Nothing here is cached: every run re-traces the pixels.

import { TRACE } from '../game/constants.js'

// Optional hand-traced maps: public/examples/<name>.map.json.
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

/** Pre-traced example maps in public/examples/ (no photos; empty when none exist). */
export function realExampleSources() {
  const byStem = new Map()
  const entries = Object.entries(preTracedModules).sort(([a], [b]) => a.localeCompare(b))
  for (const [path, rawMap] of entries) {
    if (typeof rawMap !== 'string') continue
    let preTraced = null
    try {
      const parsed = JSON.parse(rawMap)
      if (parsed && Array.isArray(parsed.cells)) preTraced = parsed
    } catch {
      preTraced = null
    }
    if (!preTraced) continue
    const file = path.split('/').pop() || path
    const stem = file.replace(/\.map\.json$/, '')
    const base = stem.replace(/[-_]+/g, ' ').trim().toUpperCase()
    const name = /^\d+$/.test(base) ? `EXAMPLE PHOTO ${base}` : base || 'EXAMPLE PHOTO'
    byStem.set(stem, { id: `map:${stem}`, name, synthetic: false, url: null, preTraced })
  }
  return [...byStem.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/** All examples shown in the chooser: pre-traced maps first, then synthetic ones. */
export function exampleSources() {
  return [...realExampleSources(), ...syntheticExamples()]
}

// Small blueprint thumbnail drawn from a map grid (rooms, corridors, exits, seat).
const THUMB_COLORS = {
  bg: '#0B0D10',
  floor: '#20252C',
  wall: '#3B434E',
  door: '#FFB020',
  exit: '#3DFF8F',
  seat: '#8FB3C7',
}

export function mapThumbUrl(map) {
  const w = map.width
  const h = map.height
  const cell = Math.max(2, Math.floor(Math.min(220 / w, 140 / h)))
  const canvas = document.createElement('canvas')
  canvas.width = w * cell
  canvas.height = h * cell
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = THUMB_COLORS.bg
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const cells = map.cells || []
  for (let y = 0; y < h; y++) {
    const row = cells[y] || ''
    for (let x = 0; x < w; x++) {
      const ch = row[x] || '#'
      ctx.fillStyle =
        ch === '#'
          ? THUMB_COLORS.wall
          : ch === 'D'
            ? THUMB_COLORS.door
            : ch === 'E'
              ? THUMB_COLORS.exit
              : THUMB_COLORS.floor
      ctx.fillRect(x * cell, y * cell, cell, cell)
    }
  }
  for (const ex of map.exits || []) {
    ctx.fillStyle = THUMB_COLORS.exit
    ctx.fillRect(ex.x * cell, ex.y * cell, cell, cell)
  }
  const seats = Array.isArray(map.seats) && map.seats.length > 0 ? map.seats : map.youAreHere ? [map.youAreHere] : []
  for (const seat of seats) {
    ctx.fillStyle = THUMB_COLORS.seat
    const pad = Math.max(1, Math.floor(cell * 0.25))
    ctx.fillRect(seat.x * cell + pad, seat.y * cell + pad, cell - pad * 2, cell - pad * 2)
  }
  return canvas.toDataURL('image/jpeg', 0.72)
}

/**
 * Resolve a drawn example to pixels. Synthetic canvases are used as-is;
 * pre-traced map examples have no photo and open directly in the editor.
 * @returns {Promise<{canvas: HTMLCanvasElement, url: string, imageData: {data:Uint8ClampedArray,width:number,height:number}, width:number, height:number}>}
 */
export function loadExample(example) {
  if (!example?.synthetic || !example.canvas) {
    return Promise.reject(new Error('example has no photo to load'))
  }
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
