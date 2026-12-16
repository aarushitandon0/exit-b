// Node tests for the three hand-made sample buildings and the auto-furnisher
// with every building type. Run with: npm test

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { validateMap } from '../src/maps/photoToMap.js'
import { findUsualExit } from '../src/game/fire.js'
import { seatsOf } from '../src/maps/seats.js'
import { furnishMap } from '../src/game/furnish.js'

const readMap = (name) =>
  JSON.parse(readFileSync(new URL(`../src/maps/${name}`, import.meta.url), 'utf8'))

const SAMPLES = ['office1', 'school1', 'hostel1']
const WALK = new Set(['.', 'D', 'E', 'L', 'S'])

/** BFS over walkable cells, optionally treating one cell (the blocked exit) as blocked. */
function bfs(map, from, blockedCell = null) {
  const dist = new Map([[`${from.x},${from.y}`, 0]])
  const queue = [[from.x, from.y]]
  for (let head = 0; head < queue.length; head++) {
    const [x, y] = queue[head]
    const d = dist.get(`${x},${y}`)
    for (const [dx, dy] of [
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
    ]) {
      const nx = x + dx
      const ny = y + dy
      if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue
      if (!WALK.has(map.cells[ny][nx])) continue
      if (blockedCell && blockedCell.x === nx && blockedCell.y === ny) continue
      const k = `${nx},${ny}`
      if (dist.has(k)) continue
      dist.set(k, d + 1)
      queue.push([nx, ny])
    }
  }
  return dist
}

const countChar = (map, ch) => map.cells.reduce((n, row) => n + [...row].filter((c) => c === ch).length, 0)

test('samples: shapes, exits and buildingType', () => {
  const office = readMap('office1.json')
  const school = readMap('school1.json')
  const hostel = readMap('hostel1.json')

  assert.equal(office.width, 30)
  assert.equal(office.height, 20)
  assert.equal(office.buildingType, 'office')
  assert.equal(seatsOf(office).length, 2)

  assert.ok(school.width >= 36 && school.width <= 44, `school width ${school.width}`)
  assert.ok(school.height >= 22 && school.height <= 26, `school height ${school.height}`)
  assert.equal(school.buildingType, 'school')
  assert.equal(seatsOf(school).length, 2)
  assert.equal(school.exits.length, 3, 'two opposite ends + a side exit')
  assert.equal(countChar(school, 'S'), 1, 'a stairs cell')

  assert.ok(hostel.width >= 32 && hostel.width <= 40, `hostel width ${hostel.width}`)
  assert.ok(hostel.height >= 20 && hostel.height <= 24, `hostel height ${hostel.height}`)
  assert.equal(hostel.buildingType, 'hostel')
  assert.equal(seatsOf(hostel).length, 2)
  assert.equal(hostel.exits.length, 2)
  assert.equal(countChar(hostel, 'S'), 1, 'a stairs cell')
})

test('samples: every sample passes the validator and is solvable from every seat with the usual exit blocked', () => {
  for (const name of SAMPLES) {
    const map = readMap(`${name}.json`)
    const issues = validateMap(map, { twoExits: true })
    assert.deepEqual(issues, [], `${name} issues: ${JSON.stringify(issues)}`)
    const seats = seatsOf(map)
    assert.ok(seats.length >= 2, `${name} has 2 seats`)
    const blockedIds = new Set()
    for (const seat of seats) {
      const usual = findUsualExit(map, seat)
      assert.ok(usual, `${name} seat ${seat.x},${seat.y} has a usual exit`)
      blockedIds.add(usual.id)
      // with the usual exit blocked, another exit must still be reachable
      const dist = bfs(map, seat, usual)
      const alternatives = map.exits
        .filter((e) => e.id !== usual.id)
        .map((e) => ({ id: e.id, d: dist.get(`${e.x},${e.y}`) }))
        .filter((e) => e.d !== undefined)
        .sort((a, b) => a.d - b.d)
      assert.ok(alternatives.length > 0, `${name}: no second way out from ${seat.x},${seat.y}`)
      const best = alternatives[0]
      assert.ok(
        best.d > usual.distance,
        `${name}: alternate exit ${best.id} (${best.d}) should be longer than blocked ${usual.id} (${usual.distance})`,
      )
      console.log(
        `  ${name} seat (${seat.x},${seat.y}): blocked ${usual.id} @ ${usual.distance} cells, ` +
          `second way out ${best.id} @ ${best.d} cells (+${best.d - usual.distance})`,
      )
    }
    assert.ok(blockedIds.size >= 2, `${name}: different seats block different exits`)
  }
})

test('furnish: every building type on every sample keeps exits reachable from every seat, rooms connected, aisles', () => {
  const types = ['office', 'school', 'hostel', 'auto']
  for (const name of SAMPLES) {
    const base = readMap(`${name}.json`)
    for (const type of types) {
      const map = { ...base, buildingType: type }
      const res = furnishMap(map)
      const r = res.report
      assert.equal(r.buildingType, type)
      assert.equal(r.exitsReachable, true, `${name}/${type}: exits reachable from every seat`)
      assert.equal(r.roomsConnected, true, `${name}/${type}: rooms connected`)
      assert.equal(r.aislesKept, true, `${name}/${type}: 1-cell aisle kept`)
      assert.equal(r.seats.length, seatsOf(base).length, `${name}/${type}: checked every seat`)
      for (const seat of r.seats) {
        assert.equal(seat.exitsOk, true, `${name}/${type}: seat (${seat.x},${seat.y}) reaches every exit`)
        assert.equal(seat.reachableExits.length, base.exits.length)
      }
      // deterministic: furnishing the same map again gives the same result
      const again = furnishMap({ ...base, buildingType: type })
      assert.equal(again.items.length, res.items.length)
      assert.deepEqual(again.blocked, res.blocked)
      console.log(
        `  ${name} as ${type}: ${r.placed} items in ${r.rooms} rooms (${JSON.stringify(r.types)}), ` +
          `removed ${r.removed}, exits ${r.exitsReachable}, rooms ${r.roomsConnected}, aisles ${r.aislesKept}`,
      )
    }
  }
})

test('furnish: school props — classroom rows + board + teacher desk, lockers/boards/cooler in corridors', () => {
  const map = readMap('school1.json')
  const res = furnishMap(map)
  const kinds = new Set(res.items.map((i) => i.kind))
  for (const k of ['classDesk', 'teacherDesk', 'locker', 'bench', 'waterCooler']) {
    assert.ok(kinds.has(k), `school is missing ${k}: ${[...kinds].join(',')}`)
  }
  assert.ok(res.wallDecor.some((w) => w.kind === 'board'), 'classroom front boards placed')
  assert.ok(res.wallDecor.filter((w) => w.kind === 'noticeBoard').length >= 2, 'corridor notice boards')
  assert.ok(res.report.types.classroom >= 4, `classrooms: ${JSON.stringify(res.report.types)}`)
  assert.ok(res.report.types.staffRoom >= 1, 'a staff room')
})

test('furnish: hostel props — beds/wardrobes/study desks, sofas + table in common room, shoe racks + cooler in corridor', () => {
  const map = readMap('hostel1.json')
  const res = furnishMap(map)
  const kinds = new Set(res.items.map((i) => i.kind))
  for (const k of ['bed', 'wardrobe', 'studyDesk', 'sofa', 'coffeeTable', 'shoeRack', 'waterCooler']) {
    assert.ok(kinds.has(k), `hostel is missing ${k}: ${[...kinds].join(',')}`)
  }
  assert.ok(res.wallDecor.some((w) => w.kind === 'noticeBoard'), 'corridor notice board')
  assert.equal(res.report.types.hostelRoom, 8, '8 small rooms')
  assert.equal(res.report.types.commonRoom, 1, 'one common room')
  assert.equal(res.report.types.stairwell, 1, 'one stairwell')
})

test('furnish: office type keeps the original guessing on office1', () => {
  const map = readMap('office1.json')
  const res = furnishMap(map)
  assert.equal(res.report.buildingType, 'office')
  assert.ok(res.report.types.openOffice >= 1, `types: ${JSON.stringify(res.report.types)}`)
  assert.ok(res.items.some((i) => i.kind === 'deskPair'), 'desk pairs in open offices')
})
