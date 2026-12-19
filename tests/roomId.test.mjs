// Node tests for roomId grouping in photoToMap (L- and U-shaped spaces).
// Run with: npm test

import test from 'node:test'
import assert from 'node:assert/strict'
import { photoToMap } from '../src/maps/photoToMap.js'

const WALK = new Set(['.', 'D', 'E', 'L', 'S'])

function reachable(map, from) {
  const seen = new Set([`${from.x},${from.y}`])
  const queue = [[from.x, from.y]]
  for (let head = 0; head < queue.length; head++) {
    const [x, y] = queue[head]
    for (const [dx, dy] of [
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
    ]) {
      const nx = x + dx
      const ny = y + dy
      const key = `${nx},${ny}`
      if (seen.has(key)) continue
      if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue
      if (!WALK.has(map.cells[ny][nx])) continue
      seen.add(key)
      queue.push([nx, ny])
    }
  }
  return seen
}

const errorsOf = (issues) => issues.filter((i) => i.level === 'error')
const hasIssue = (issues, level, re) =>
  issues.some((i) => i.level === level && re.test(i.message))

// ---- fixture: a U-shaped corridor around a conference room ----------------
const U_SHAPE = {
  floorAreas: [
    { x: 280, y: 100, w: 40, h: 640, label: 'CORRIDOR', roomId: 'corr' },
    { x: 280, y: 580, w: 420, h: 160, label: 'CORRIDOR', roomId: 'corr' },
    { x: 660, y: 100, w: 60, h: 640, label: 'CORRIDOR', roomId: 'corr' },
    { x: 100, y: 100, w: 180, h: 300, label: 'OFFICE', roomId: '' },
    { x: 100, y: 420, w: 180, h: 320, label: 'OFFICE', roomId: '' },
    { x: 320, y: 100, w: 340, h: 480, label: 'CONFERENCE ROOM', roomId: '' },
    { x: 720, y: 100, w: 180, h: 300, label: 'OFFICE', roomId: '' },
    { x: 720, y: 400, w: 180, h: 340, label: 'OFFICE', roomId: '' },
  ],
  doors: [
    { x: 280, y: 250 },
    { x: 280, y: 580 },
    { x: 320, y: 300 },
    { x: 660, y: 300 },
    { x: 720, y: 250 },
    { x: 720, y: 580 },
  ],
  exits: [
    { id: 'A', x: 480, y: 780, label: 'EXIT' },
    { id: 'B', x: 690, y: 100, label: 'EXIT' },
  ],
  lifts: [],
  stairs: [],
  youAreHere: { x: 500, y: 300 },
  assemblyPoint: null,
  confidence: 0.9,
  warnings: [],
}

test('U-shaped corridor of three rectangles is one connected space and both exits are reachable', () => {
  const { map, issues } = photoToMap(U_SHAPE)
  assert.deepEqual(errorsOf(issues), [])
  assert.equal(map.exits.length, 2)
  const seen = reachable(map, map.youAreHere)
  for (const e of map.exits) {
    assert.ok(seen.has(`${e.x},${e.y}`), `exit ${e.id} reachable`)
  }
  assert.equal(hasIssue(issues, 'warning', /overlap/i), false)
  // corridor cells in all three arms are connected without passing a door
  const W = map.width
  const H = map.height
  const floorOnly = new Set()
  const start = { x: Math.floor(1 + ((400 - 100) / 800) * (W - 2)), y: Math.floor(1 + ((700 - 100) / 680) * (H - 2)) }
  // find a floor cell in the bottom corridor arm near the middle
  let seed = null
  for (let y = 1; y < H - 1 && !seed; y++) {
    for (let x = 1; x < W - 1; x++) {
      const fx = 100 + ((x + 0.5 - 1) / (W - 2)) * 800
      const fy = 100 + ((y + 0.5 - 1) / (H - 2)) * 680
      if (fx > 350 && fx < 450 && fy > 600 && fy < 720 && map.cells[y][x] === '.') {
        seed = { x, y }
        break
      }
    }
  }
  assert.ok(seed, 'bottom corridor floor cell exists')
  const queue = [seed]
  floorOnly.add(`${seed.x},${seed.y}`)
  for (let head = 0; head < queue.length; head++) {
    const p = queue[head]
    for (const [dx, dy] of [
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
    ]) {
      const nx = p.x + dx
      const ny = p.y + dy
      const key = `${nx},${ny}`
      if (floorOnly.has(key) || map.cells[ny]?.[nx] !== '.') continue
      floorOnly.add(key)
      queue.push({ x: nx, y: ny })
    }
  }
  const hasArm = (x0, x1, y0, y1) => {
    for (const key of floorOnly) {
      const [x, y] = key.split(',').map(Number)
      const fx = 100 + ((x + 0.5 - 1) / (W - 2)) * 800
      const fy = 100 + ((y + 0.5 - 1) / (H - 2)) * 680
      if (fx >= x0 && fx <= x1 && fy >= y0 && fy <= y1) return true
    }
    return false
  }
  assert.ok(hasArm(280, 320, 120, 560), 'left corridor arm connected')
  assert.ok(hasArm(660, 720, 120, 560), 'right corridor arm connected')
  assert.ok(start)
})

// ---- fixture: L-shaped room with a shared roomId --------------------------
const L_SHAPE = {
  floorAreas: [
    { x: 100, y: 100, w: 300, h: 320, label: 'OFFICE', roomId: 'office-1' },
    { x: 100, y: 420, w: 800, h: 200, label: 'CORRIDOR', roomId: 'corridor-1' },
    { x: 420, y: 100, w: 240, h: 120, label: 'LUNCHROOM', roomId: 'lunch' },
    { x: 560, y: 100, w: 100, h: 320, label: 'LUNCHROOM', roomId: 'lunch' },
  ],
  doors: [
    { x: 250, y: 420 },
    { x: 480, y: 420 },
    { x: 610, y: 420 },
  ],
  exits: [
    { id: 'A', x: 250, y: 620, label: 'EXIT' },
    { id: 'B', x: 700, y: 620, label: 'EXIT' },
  ],
  lifts: [],
  stairs: [],
  youAreHere: { x: 250, y: 250 },
  assemblyPoint: null,
  confidence: 0.9,
  warnings: [],
}

test('L-shaped room with a shared roomId has no wall inside it', () => {
  const { map, issues } = photoToMap(L_SHAPE)
  assert.deepEqual(errorsOf(issues), [])
  const W = map.width
  const H = map.height
  const bbox = { x0: 100, y0: 100, w: 800, h: 520 }
  const cellOf = (px, py) => ({
    x: Math.floor(1 + ((px - bbox.x0) / bbox.w) * (W - 2)),
    y: Math.floor(1 + ((py - bbox.y0) / bbox.h) * (H - 2)),
  })
  // left arm, overlap corner and lower arm are all floor and connected
  const a = cellOf(480, 160)
  const corner = cellOf(610, 160)
  const b = cellOf(610, 350)
  assert.equal(map.cells[a.y][a.x], '.')
  assert.equal(map.cells[corner.y][corner.x], '.')
  assert.equal(map.cells[b.y][b.x], '.')
  // connected over floor cells inside the L's bounding box, no doors needed
  const x0 = cellOf(421, 101).x
  const x1 = cellOf(659, 101).x
  const y0 = cellOf(480, 101).y
  const y1 = cellOf(480, 419).y
  const seen = new Set([`${a.x},${a.y}`])
  const queue = [a]
  for (let head = 0; head < queue.length; head++) {
    const p = queue[head]
    for (const [dx, dy] of [
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
    ]) {
      const nx = p.x + dx
      const ny = p.y + dy
      const key = `${nx},${ny}`
      if (seen.has(key)) continue
      if (nx < x0 || nx > x1 || ny < y0 || ny > y1) continue
      if (map.cells[ny][nx] !== '.') continue
      seen.add(key)
      queue.push({ x: nx, y: ny })
    }
  }
  assert.ok(seen.has(`${b.x},${b.y}`), 'both arms of the L are one floor space')
  assert.equal(hasIssue(issues, 'warning', /overlap/i), false)
})

// ---- two touching rooms with the same label but no shared roomId ----------
const touchingRooms = (withRoomId) => ({
  floorAreas: [
    {
      x: 100,
      y: 100,
      w: 400,
      h: 500,
      label: 'OFFICE',
      ...(withRoomId ? { roomId: 'office-a' } : {}),
    },
    {
      x: 500,
      y: 100,
      w: 400,
      h: 500,
      label: 'OFFICE',
      ...(withRoomId ? { roomId: 'office-b' } : {}),
    },
  ],
  doors: [],
  exits: [
    { id: 'A', x: 300, y: 600, label: 'EXIT' },
    { id: 'B', x: 700, y: 600, label: 'EXIT' },
  ],
  lifts: [],
  stairs: [],
  youAreHere: { x: 300, y: 300 },
  assemblyPoint: null,
  confidence: 0.9,
  warnings: [],
})

test('two touching rooms with the same label but no shared roomId still have a wall between them', () => {
  const { map, issues } = photoToMap(touchingRooms(false))
  // a wall column separates the two offices, so the second exit is cut off
  let wallBetween = false
  for (let y = 1; y < map.height - 1; y++) {
    for (let x = 1; x < map.width - 1; x++) {
      if (map.cells[y][x] === '#' && map.cells[y][x - 1] !== '#' && map.cells[y][x + 1] !== '#') {
        if (WALK.has(map.cells[y][x - 1]) && WALK.has(map.cells[y][x + 1])) wallBetween = true
      }
    }
  }
  assert.ok(wallBetween, 'a wall separates the two rooms')
  assert.ok(hasIssue(issues, 'error', /not reachable/i))

  // distinct roomIds keep the wall too
  const distinct = photoToMap(touchingRooms(true))
  assert.ok(hasIssue(distinct.issues, 'error', /not reachable/i))

  // the same non-empty roomId removes the wall and both exits become reachable
  const shared = touchingRooms(false)
  shared.floorAreas = shared.floorAreas.map((a, i) => ({ ...a, roomId: 'same' }))
  const joined = photoToMap(shared)
  assert.deepEqual(errorsOf(joined.issues), [])
  assert.equal(hasIssue(joined.issues, 'warning', /overlap/i), false)
  const seen = reachable(joined.map, joined.map.youAreHere)
  for (const e of joined.map.exits) assert.ok(seen.has(`${e.x},${e.y}`))
})

test('no youAreHere: seat stays in the largest room, or moves to a cell that reaches two exits', () => {
  // the big room is cut off (no door); only the small room reaches both exits
  const cutOff = {
    floorAreas: [
      { x: 100, y: 100, w: 400, h: 400, label: 'BIG ROOM', roomId: 'big' },
      { x: 600, y: 100, w: 300, h: 400, label: 'SMALL ROOM', roomId: 'small' },
    ],
    doors: [],
    exits: [
      { id: 'A', x: 750, y: 100 },
      { id: 'B', x: 750, y: 500 },
    ],
    lifts: [],
    stairs: [],
    youAreHere: null,
    assemblyPoint: null,
    confidence: 0.9,
    warnings: [],
  }
  const { map, issues } = photoToMap(cutOff)
  assert.deepEqual(errorsOf(issues), [])
  assert.ok(hasIssue(issues, 'warning', /moved to a cell/i))
  assert.ok(WALK.has(map.cells[map.youAreHere.y][map.youAreHere.x]))
  const seen = reachable(map, map.youAreHere)
  for (const e of map.exits) assert.ok(seen.has(`${e.x},${e.y}`), `exit ${e.id} reachable`)
})
