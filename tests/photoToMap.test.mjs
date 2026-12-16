// Node tests for the pure photo-to-map builder.
// Run with: npm test   (node --test tests/)

import test from 'node:test'
import assert from 'node:assert/strict'
import { photoToMap, GRID, LEGEND } from '../src/maps/photoToMap.js'

const WALK = new Set(['.', 'D', 'E', 'L', 'S'])

function walkable(map, x, y) {
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return false
  return WALK.has(map.cells[y][x])
}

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
      if (seen.has(key) || !walkable(map, nx, ny)) continue
      seen.add(key)
      queue.push([nx, ny])
    }
  }
  return seen
}

function countChar(map, ch) {
  let n = 0
  for (const row of map.cells) for (const c of row) if (c === ch) n++
  return n
}

function assertValidShape(map) {
  assert.deepEqual(Object.keys(map).sort(), [
    'assemblyPoint',
    'cells',
    'exits',
    'height',
    'legend',
    'width',
    'youAreHere',
  ])
  assert.equal(map.cells.length, map.height)
  for (const row of map.cells) assert.equal(row.length, map.width)
  assert.deepEqual(map.legend, LEGEND)
  assert.ok(map.width <= GRID.maxWidth && map.height <= GRID.maxHeight)
  assert.ok(Array.isArray(map.exits))
  assert.ok(map.youAreHere && Number.isInteger(map.youAreHere.x))
  assert.ok(map.assemblyPoint?.near && Number.isInteger(map.assemblyPoint.near.x))
}

const hasIssue = (issues, level, re) =>
  issues.some((i) => i.level === level && re.test(i.message))

// ---- fixture: a clean building ---------------------------------------------
const CLEAN = {
  floorAreas: [
    { x: 100, y: 470, w: 800, h: 120, label: 'Corridor' },
    { x: 100, y: 120, w: 380, h: 350, label: 'Open Office' },
    { x: 480, y: 120, w: 420, h: 350, label: 'Meeting Room' },
    { x: 100, y: 590, w: 380, h: 300, label: 'Open Office' },
    { x: 480, y: 590, w: 420, h: 300, label: 'Storage' },
  ],
  doors: [
    { x: 290, y: 470 },
    { x: 690, y: 470 },
    { x: 290, y: 590 },
    { x: 690, y: 590 },
  ],
  exits: [
    { id: 'A', x: 100, y: 530, label: 'EXIT A' },
    { id: 'B', x: 900, y: 530, label: 'EXIT B' },
  ],
  lifts: [{ x: 180, y: 200 }],
  stairs: [{ x: 820, y: 820 }],
  youAreHere: { x: 690, y: 300 },
  assemblyPoint: { label: 'Car park' },
  confidence: 0.92,
  warnings: [],
}

test('clean reading builds a valid, playable map', () => {
  const { map, issues } = photoToMap(CLEAN)
  assertValidShape(map)
  assert.equal(hasIssue(issues, 'error', /.*/), false, JSON.stringify(issues))

  // grid sized from the plan aspect, longest side ~44, never above 60 x 40
  assert.equal(map.width, 44)
  assert.ok(map.height <= 40 && map.height >= 30)

  // closed to the outside except exits, and both exits are on the border
  for (let x = 0; x < map.width; x++) {
    for (const y of [0, map.height - 1]) {
      assert.ok(['#', 'E'].includes(map.cells[y][x]))
    }
  }
  for (let y = 0; y < map.height; y++) {
    for (const x of [0, map.width - 1]) {
      assert.ok(['#', 'E'].includes(map.cells[y][x]))
    }
  }
  assert.equal(map.exits.length, 2)
  assert.deepEqual(
    map.exits.map((e) => e.id),
    ['A', 'B'],
  )
  for (const e of map.exits) {
    const onBorder = e.x === 0 || e.y === 0 || e.x === map.width - 1 || e.y === map.height - 1
    assert.ok(onBorder, `exit ${e.id} on border`)
    assert.equal(map.cells[e.y][e.x], 'E')
  }

  // seat on a walkable cell and every exit reachable
  assert.ok(walkable(map, map.youAreHere.x, map.youAreHere.y))
  const seen = reachable(map, map.youAreHere)
  for (const e of map.exits) assert.ok(seen.has(`${e.x},${e.y}`), `exit ${e.id} reachable`)

  // doors, lift and stairs placed
  assert.ok(countChar(map, 'D') >= 4, 'doors placed')
  assert.equal(countChar(map, 'L'), 1)
  assert.equal(countChar(map, 'S'), 1)

  // corridor is at least 2 cells wide (rows of floor across the middle)
  const midY = Math.floor(map.height / 2)
  let corridorRun = 0
  for (let y = 0; y < map.height; y++) {
    if (walkable(map, Math.floor(map.width / 2), y) && map.cells[y][Math.floor(map.width / 2)] !== 'D') {
      corridorRun++
    }
  }
  assert.ok(corridorRun >= 2, `corridor width ${corridorRun}`)
  assert.ok(midY > 0)
})

test('missing exit: one exit builds but adds a warning', () => {
  const oneExit = { ...CLEAN, exits: [{ id: 'A', x: 100, y: 530, label: 'EXIT A' }] }
  const { map, issues } = photoToMap(oneExit)
  assertValidShape(map)
  assert.equal(map.exits.length, 1)
  assert.equal(hasIssue(issues, 'error', /.*/), false)
  assert.ok(hasIssue(issues, 'warning', /only one exit/i))
})

test('overlapping rectangles: overlap is resolved with a warning', () => {
  const overlapping = {
    ...CLEAN,
    floorAreas: [
      ...CLEAN.floorAreas,
      { x: 400, y: 200, w: 200, h: 200, label: 'Duplicate' },
    ],
  }
  const { map, issues } = photoToMap(overlapping)
  assertValidShape(map)
  assert.ok(hasIssue(issues, 'warning', /overlap/i))
  assert.equal(hasIssue(issues, 'error', /.*/), false)
  const seen = reachable(map, map.youAreHere)
  for (const e of map.exits) assert.ok(seen.has(`${e.x},${e.y}`))
})

test('seat in a wall: snapped to the nearest floor cell with a warning', () => {
  // (600, 455) is the wall between the top-right room and the corridor
  const wallSeat = { ...CLEAN, youAreHere: { x: 600, y: 455 } }
  const { map, issues } = photoToMap(wallSeat)
  assertValidShape(map)
  assert.ok(hasIssue(issues, 'warning', /in a wall/i))
  assert.ok(walkable(map, map.youAreHere.x, map.youAreHere.y))
  assert.equal(hasIssue(issues, 'error', /.*/), false)
  const seen = reachable(map, map.youAreHere)
  for (const e of map.exits) assert.ok(seen.has(`${e.x},${e.y}`))
})

test('null youAreHere: seat goes to the largest room with a warning', () => {
  const { map, issues } = photoToMap({ ...CLEAN, youAreHere: null })
  assertValidShape(map)
  assert.ok(hasIssue(issues, 'warning', /you are here/i))
  assert.ok(walkable(map, map.youAreHere.x, map.youAreHere.y))
  assert.equal(hasIssue(issues, 'error', /.*/), false)
})

test('thin corridor is widened to at least 2 cells', () => {
  // corridor only 10/1000 of the plan height -> 1 cell before widening
  const thin = {
    ...CLEAN,
    floorAreas: [
      { x: 100, y: 493, w: 800, h: 10, label: 'Corridor' },
      { x: 100, y: 120, w: 380, h: 373, label: 'Open Office' },
      { x: 480, y: 120, w: 420, h: 373, label: 'Meeting Room' },
      { x: 100, y: 503, w: 380, h: 387, label: 'Open Office' },
      { x: 480, y: 503, w: 420, h: 387, label: 'Storage' },
    ],
    doors: [
      { x: 290, y: 493 },
      { x: 690, y: 493 },
      { x: 290, y: 503 },
      { x: 690, y: 503 },
    ],
    exits: [
      { id: 'A', x: 100, y: 498, label: 'EXIT A' },
      { id: 'B', x: 900, y: 498, label: 'EXIT B' },
    ],
    lifts: [],
    stairs: [],
  }
  const { map, issues } = photoToMap(thin)
  assertValidShape(map)
  assert.ok(hasIssue(issues, 'warning', /widen/i))
  const midX = Math.floor(map.width / 2)
  let run = 0
  for (let y = 1; y < map.height - 1; y++) {
    const ch = map.cells[y][midX]
    if (ch !== '#' && ch !== 'E') run++
  }
  assert.ok(run >= 2, `widened corridor run ${run}`)
})

test('unreachable exit is a blocking error', () => {
  // two detached rooms; exit B sits on the second room which the seat cannot reach
  const detached = {
    floorAreas: [
      { x: 50, y: 100, w: 300, h: 300, label: 'Office' },
      { x: 600, y: 100, w: 300, h: 300, label: 'Storage' },
    ],
    doors: [],
    exits: [
      { id: 'A', x: 50, y: 250, label: 'EXIT A' },
      { id: 'B', x: 900, y: 250, label: 'EXIT B' },
    ],
    lifts: [],
    stairs: [],
    youAreHere: { x: 200, y: 250 },
    assemblyPoint: null,
    confidence: 0.8,
    warnings: [],
  }
  const { map, issues } = photoToMap(detached)
  assertValidShape(map)
  assert.equal(map.exits.length, 2)
  assert.ok(hasIssue(issues, 'error', /not reachable/i))
})

test('no exits is a blocking error', () => {
  const { map, issues } = photoToMap({ ...CLEAN, exits: [] })
  assertValidShape(map)
  assert.equal(map.exits.length, 0)
  assert.ok(hasIssue(issues, 'error', /no exits/i))
})

test('model warnings are carried through', () => {
  const { issues } = photoToMap({ ...CLEAN, warnings: ['Glare over the north wing'] })
  assert.ok(issues.some((i) => i.level === 'warning' && i.message.includes('Glare')))
})

test('grid stays within 60 x 40 for extreme aspects', () => {
  for (const aspect of [0.05, 0.5, 1, 1.5, 4, 12]) {
    const { map } = photoToMap(CLEAN, { aspect })
    assert.ok(map.width <= 60, `width ${map.width} for aspect ${aspect}`)
    assert.ok(map.height <= 40, `height ${map.height} for aspect ${aspect}`)
    assert.ok(map.width >= GRID.minSide && map.height >= GRID.minSide)
  }
})
