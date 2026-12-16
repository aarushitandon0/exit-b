// Node tests for the pure on-device TRACE ASSIST pipeline.
// Synthetic RGBA floor plans are built in code (no image files needed).
// Run with: npm test   (node --test tests/)

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildWallMask,
  findColorBlobs,
  traceAssist,
  resolveOptions,
  grayscale,
} from '../src/maps/traceAssist.js'
import { TRACE } from '../src/game/constants.js'

// ---- synthetic image helpers -----------------------------------------------

const CELL = 20 // px per grid cell, so the 880x660 image maps to a 44x33 grid
const W = 880
const H = 660
const GW = 44
const GH = 33

const DARK = [24, 24, 24]
const PAPER = [236, 236, 232]
const GREEN = [140, 255, 175] // bright enough not to be read as dark ink
const RED = [230, 40, 40]

function makeImage(bg = PAPER) {
  const data = new Uint8ClampedArray(W * H * 4)
  for (let i = 0; i < W * H; i++) {
    data[i * 4] = bg[0]
    data[i * 4 + 1] = bg[1]
    data[i * 4 + 2] = bg[2]
    data[i * 4 + 3] = 255
  }
  return { data, width: W, height: H }
}

function fillRect(img, x0, y0, x1, y1, rgb) {
  const xa = Math.max(0, Math.floor(x0))
  const ya = Math.max(0, Math.floor(y0))
  const xb = Math.min(W, Math.ceil(x1))
  const yb = Math.min(H, Math.ceil(y1))
  for (let y = ya; y < yb; y++) {
    for (let x = xa; x < xb; x++) {
      const p = (y * W + x) * 4
      img.data[p] = rgb[0]
      img.data[p + 1] = rgb[1]
      img.data[p + 2] = rgb[2]
      img.data[p + 3] = 255
    }
  }
}

function fillCircle(img, cx, cy, r, rgb) {
  for (let y = Math.floor(cy - r); y <= cy + r; y++) {
    for (let x = Math.floor(cx - r); x <= cx + r; x++) {
      if (x < 0 || y < 0 || x >= W || y >= H) continue
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) {
        const p = (y * W + x) * 4
        img.data[p] = rgb[0]
        img.data[p + 1] = rgb[1]
        img.data[p + 2] = rgb[2]
        img.data[p + 3] = 255
      }
    }
  }
}

/** 3-room plan on the 44x33 grid: two dividing walls with a 1-cell door gap each. */
function threeRoomWalls() {
  const walls = new Set()
  const key = (x, y) => `${x},${y}`
  for (let x = 0; x < GW; x++) {
    walls.add(key(x, 0))
    walls.add(key(x, GH - 1))
  }
  for (let y = 0; y < GH; y++) {
    walls.add(key(0, y))
    walls.add(key(GW - 1, y))
  }
  for (let y = 1; y < GH - 1; y++) {
    if (y !== 16) walls.add(key(14, y))
    if (y !== 10) walls.add(key(29, y))
  }
  return walls
}

function drawPlan(img, walls, { filled = false } = {}) {
  for (const k of walls) {
    const [x, y] = k.split(',').map(Number)
    if (filled) {
      fillRect(img, x * CELL, y * CELL, (x + 1) * CELL, (y + 1) * CELL, DARK)
    } else {
      // dark outline strips through the cell centre (horizontal + vertical)
      fillRect(img, x * CELL, y * CELL + 6, (x + 1) * CELL, y * CELL + 14, DARK)
      fillRect(img, x * CELL + 6, y * CELL, x * CELL + 14, (y + 1) * CELL, DARK)
    }
  }
  return img
}

function addSymbols(img) {
  // green exit box centred on cell (6, 2)
  fillRect(img, 6 * CELL - 10, 2 * CELL - 10, 6 * CELL + 30, 2 * CELL + 30, GREEN)
  // red YOU ARE HERE dot centred on cell (22, 20), small enough to stay in one cell
  fillCircle(img, 22 * CELL + 10, 20 * CELL + 10, 9, RED)
  return img
}

function applyGradient(img) {
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const f = 0.45 + 0.55 * (x / (W - 1))
      const p = (y * W + x) * 4
      img.data[p] = Math.round(img.data[p] * f)
      img.data[p + 1] = Math.round(img.data[p + 1] * f)
      img.data[p + 2] = Math.round(img.data[p + 2] * f)
    }
  }
  return img
}

const cellChar = (map, x, y) => map.cells[y][x]
const floorCount = (map) => map.cells.reduce((n, row) => n + [...row].filter((c) => c === '.').length, 0)
const errors = (issues) => issues.filter((i) => i.level === 'error')

// ---- tests ------------------------------------------------------------------

test('trace: simple 3-room plan with door gaps → 44x33 grid, 3 floor regions, 2 door candidates', () => {
  const img = drawPlan(makeImage(), threeRoomWalls())
  const res = traceAssist(img)
  const { map, analysis, issues, blobs } = res

  assert.equal(map.width, GW)
  assert.equal(map.height, GH)
  assert.equal(map.cells.length, GH)
  for (const row of map.cells) assert.equal(row.length, GW)

  // 3 rooms become floor, walls stay wall
  assert.equal(analysis.floorRegions, 3)
  assert.equal(floorCount(map), 13 * 31 + 14 * 31 + 13 * 31)
  assert.equal(cellChar(map, 5, 5), '.')
  assert.equal(cellChar(map, 20, 20), '.')
  assert.equal(cellChar(map, 35, 20), '.')
  assert.equal(cellChar(map, 0, 0), '#')
  assert.equal(cellChar(map, 14, 5), '#')

  // door gaps become DOOR candidates
  assert.equal(analysis.doorCandidates.length, 2)
  assert.equal(cellChar(map, 14, 16), 'D')
  assert.equal(cellChar(map, 29, 10), 'D')
  assert.ok(analysis.doorCandidates.some((d) => d.x === 14 && d.y === 16))
  assert.ok(analysis.doorCandidates.some((d) => d.x === 29 && d.y === 10))

  // no green symbols → no exits, seat at the centre of the largest room
  assert.equal(blobs.exits.length, 0)
  assert.equal(blobs.seat, null)
  assert.equal(map.exits.length, 0)
  assert.equal(analysis.seatFound, false)
  assert.equal(cellChar(map, map.youAreHere.x, map.youAreHere.y), '.')
  assert.ok(issues.some((i) => i.level === 'warning' && /green exit/i.test(i.message)))
  // validator runs: no exits is an error from the shared validator
  assert.ok(errors(issues).some((i) => /No exits/i.test(i.message)))
})

test('trace: green exit square becomes an exit on the outer wall, red dot becomes the seat', () => {
  const img = addSymbols(drawPlan(makeImage(), threeRoomWalls()))
  const res = traceAssist(img)
  const { map, analysis, issues, blobs } = res

  // colour finders in HSV
  assert.equal(blobs.exits.length, 1)
  assert.ok(Math.abs(blobs.exits[0].x - 130) <= 3)
  assert.ok(Math.abs(blobs.exits[0].y - 50) <= 3)
  assert.ok(blobs.exits[0].confidence > 0.4 && blobs.exits[0].confidence <= 1)
  assert.ok(blobs.seat)
  assert.equal(blobs.seat.color, 'red')
  assert.ok(Math.abs(blobs.seat.x - 450) <= 3)
  assert.ok(Math.abs(blobs.seat.y - 410) <= 3)
  assert.ok(blobs.seat.confidence > 0.4 && blobs.seat.confidence <= 1)

  // exit snapped to the top outer wall nearest the green box
  assert.equal(map.exits.length, 1)
  assert.equal(map.exits[0].id, 'A')
  assert.equal(map.exits[0].y, 0)
  assert.ok(map.exits[0].x === 5 || map.exits[0].x === 6)
  assert.equal(cellChar(map, map.exits[0].x, map.exits[0].y), 'E')

  // seat sits on a floor cell near the red dot (the dot itself reads as ink, so
  // the seat snaps to the nearest floor cell)
  assert.equal(analysis.seatFound, true)
  const seat = map.youAreHere
  assert.equal(cellChar(map, seat.x, seat.y), '.')
  assert.ok(Math.abs(seat.x - 22) + Math.abs(seat.y - 20) <= 2)

  // rooms and doors still intact
  assert.equal(analysis.floorRegions, 3)
  assert.equal(cellChar(map, 14, 16), 'D')
  assert.equal(cellChar(map, 29, 10), 'D')

  // shared validator: warnings only (one exit warning), no errors
  assert.deepEqual(errors(issues), [])
  assert.ok(issues.some((i) => i.level === 'warning' && /Only one exit/i.test(i.message)))
})

test('trace: accept / ignore lists for exits and the seat', () => {
  const img = addSymbols(drawPlan(makeImage(), threeRoomWalls()))
  const ignoredExit = traceAssist(img, { ignoreExits: [0] })
  assert.equal(ignoredExit.map.exits.length, 0)
  assert.equal(ignoredExit.blobs.exits.length, 1)
  assert.ok(ignoredExit.issues.some((i) => /No green exit/i.test(i.message)))

  const ignoredSeat = traceAssist(img, { ignoreSeat: true })
  assert.equal(ignoredSeat.analysis.seatFound, false)
  // fallback seat is the centre of the largest (middle) room
  assert.ok(ignoredSeat.map.youAreHere.x >= 15 && ignoredSeat.map.youAreHere.x <= 28)
  assert.ok(ignoredSeat.map.youAreHere.y >= 1 && ignoredSeat.map.youAreHere.y <= 31)
  assert.ok(ignoredSeat.issues.some((i) => /ignored/i.test(i.message)))
})

test('trace: uneven lighting (brightness gradient) still yields the same grid', () => {
  const img = applyGradient(addSymbols(drawPlan(makeImage(), threeRoomWalls())))
  const res = traceAssist(img)
  const { map, analysis, blobs } = res

  assert.equal(map.width, GW)
  assert.equal(map.height, GH)
  assert.equal(analysis.floorRegions, 3)
  assert.equal(cellChar(map, 14, 16), 'D')
  assert.equal(cellChar(map, 29, 10), 'D')
  assert.equal(map.exits.length, 1)
  assert.equal(map.exits[0].y, 0)
  assert.equal(analysis.seatFound, true)
  assert.equal(cellChar(map, map.youAreHere.x, map.youAreHere.y), '.')
  // the dim side is still read: left room floor + wall column
  assert.equal(cellChar(map, 4, 4), '.')
  assert.equal(cellChar(map, 14, 4), '#')
  assert.ok(blobs.exits.length === 1 && blobs.seat)
})

test('trace: filled dark walls work with the filled toggle', () => {
  const img = addSymbols(drawPlan(makeImage(), threeRoomWalls(), { filled: true }))
  const res = traceAssist(img, { filled: true })
  const { map, analysis } = res

  assert.equal(map.width, GW)
  assert.equal(map.height, GH)
  assert.equal(analysis.floorRegions, 3)
  assert.equal(cellChar(map, 14, 16), 'D')
  assert.equal(cellChar(map, 29, 10), 'D')
  assert.equal(cellChar(map, 14, 4), '#')
  assert.equal(cellChar(map, 0, 0), '#')
  assert.equal(map.exits.length, 1)
  assert.equal(map.exits[0].y, 0)
  assert.equal(analysis.seatFound, true)
  assert.equal(cellChar(map, map.youAreHere.x, map.youAreHere.y), '.')
  assert.ok(floorCount(map) >= 13 * 31 + 14 * 31 + 13 * 31 - 2)
})

test('trace: DARKNESS and LINE THICKNESS options change the wall mask', () => {
  const img = drawPlan(makeImage(), threeRoomWalls())
  const thin = buildWallMask(img, { darkness: TRACE.assist.darkness, lineThickness: 1 })
  const thick = buildWallMask(img, { darkness: TRACE.assist.darkness, lineThickness: 4 })
  const countOn = (m) => m.data.reduce((s, v) => s + v, 0)
  assert.ok(countOn(thick) > countOn(thin))

  const light = traceAssist(img, { lineThickness: 1 })
  const heavy = traceAssist(img, { lineThickness: 3 })
  for (const res of [light, heavy]) {
    assert.equal(res.map.width, GW)
    assert.equal(res.map.height, GH)
    assert.equal(res.analysis.floorRegions, 3)
    assert.equal(cellChar(res.map, 14, 16), 'D')
  }

  // very high darkness finds almost no ink; low darkness finds the walls
  const none = buildWallMask(img, { darkness: 0.9 })
  assert.equal(countOn(none), 0)
})

test('trace: pure helpers — grayscale, options, door-gap logic does not flag corridors', () => {
  const img = makeImage([100, 150, 200])
  const gray = grayscale(img)
  assert.ok(Math.abs(gray[0] - ((100 * 77 + 150 * 150 + 200 * 29) >> 8)) <= 1)

  const o = resolveOptions({ darkness: 0.2 })
  assert.equal(o.darkness, 0.2)
  assert.equal(o.lineThickness, TRACE.assist.lineThickness)

  // 1-cell-wide horizontal corridor: should not produce door candidates
  const walls = threeRoomWalls()
  // close the two door gaps and carve a 1-cell-wide corridor along y=16 in the left room
  for (let y = 1; y < GH - 1; y++) {
    walls.add(`14,${y}`)
    walls.add(`29,${y}`)
  }
  const corridor = drawPlan(makeImage(), walls)
  const res = traceAssist(corridor)
  assert.equal(res.analysis.doorCandidates.length, 0)
  assert.ok(res.analysis.floorRegions >= 2)

  const blobs = findColorBlobs(addSymbols(makeImage()), {})
  assert.equal(blobs.exits.length, 1)
  assert.equal(blobs.seat.color, 'red')
})
