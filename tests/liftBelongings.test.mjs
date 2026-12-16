// Node tests for mechanics 3: the lift trap, the belongings temptation and
// the 5 s grab penalty. Run with: npm test

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { BELONGINGS, LIFT, RESULT } from '../src/game/constants.js'
import { Round } from '../src/game/round.js'
import { createFireSim, findUsualExit } from '../src/game/fire.js'
import { createSmokeSim } from '../src/game/smoke.js'
import { createDoors } from '../src/game/doors.js'
import { createRunLog } from '../src/game/runLog.js'
import { furnishMap } from '../src/game/furnish.js'
import { validateMap } from '../src/maps/photoToMap.js'
import { seatsOf } from '../src/maps/seats.js'
import {
  fastForward,
  findLiftTrigger,
  findLookedLift,
  liftCells,
  nearestLiftDistance,
  placeBelongings,
} from '../src/game/liftBelongings.js'

const readMap = (rel) => JSON.parse(readFileSync(new URL(rel, import.meta.url), 'utf8'))
const SAMPLES = [
  ['office1', readMap('../src/maps/office1.json')],
  ['school1', readMap('../src/maps/school1.json')],
  ['hostel1', readMap('../src/maps/hostel1.json')],
]
const EXAMPLES = [
  ['example1', readMap('../public/examples/1.map.json')],
  ['example2', readMap('../public/examples/2.map.json')],
  ['example3', readMap('../public/examples/3.map.json')],
]
const ALL = [...SAMPLES, ...EXAMPLES]
const WALK = new Set(['.', 'D', 'E', 'L', 'S'])

function bfs(map, from, blocked = null, blockedCell = null) {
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
      if (blocked && blocked[ny * map.width + nx]) continue
      if (blockedCell && blockedCell.x === nx && blockedCell.y === ny) continue
      const k = `${nx},${ny}`
      if (dist.has(k)) continue
      dist.set(k, d + 1)
      queue.push([nx, ny])
    }
  }
  return dist
}

test('lift: trigger radius around the lift cell centre', () => {
  const office = readMap('../src/maps/office1.json')
  const lift = liftCells(office)[0]
  assert.deepEqual({ x: lift.x, y: lift.y }, { x: 25, y: 9 })
  // centre and just inside the radius trigger
  assert.ok(findLiftTrigger(office, lift.x + 0.5, lift.y + 0.5))
  assert.ok(findLiftTrigger(office, lift.x + 0.5 + 0.5, lift.y + 0.5))
  // outside the radius does not
  assert.equal(findLiftTrigger(office, lift.x + 0.5 + 0.61, lift.y + 0.5), null)
  // map with no lifts never triggers
  const hostel = readMap('../src/maps/hostel1.json')
  assert.equal(findLiftTrigger(hostel, 3.5, 4.5), null)
  assert.equal(nearestLiftDistance(hostel, 3.5, 4.5), Infinity)
  assert.ok(Math.abs(nearestLiftDistance(office, lift.x + 0.5, lift.y + 0.5) - 0) < 1e-9)
})

test('lift: warning only when close AND looking at the lift', () => {
  const office = readMap('../src/maps/office1.json')
  // stand 2 cells south of the lift at (25, 9), facing north (yaw 0 = -Z)
  assert.ok(findLookedLift(office, 25.5, 11.5, 0))
  // facing south (away) → no warning
  assert.equal(findLookedLift(office, 25.5, 11.5, Math.PI), null)
  // too far → no warning
  assert.equal(findLookedLift(office, 25.5, 11.5 + 0.6, 0), null)
  assert.ok(LIFT.warnDistance >= 2 && LIFT.warnDistance < 2.5)
})

test('lift: Round.takeLift ends the round as lost with endReason lift', () => {
  const round = new Round()
  assert.equal(round.status, 'playing')
  round.update(1, {})
  round.takeLift()
  assert.equal(round.status, 'lost')
  assert.equal(round.endReason, 'lift')
  // no-op once the round already ended
  const won = new Round()
  won.reachExit()
  won.reachAssembly()
  won.takeLift()
  assert.equal(won.status, 'won')
  assert.equal(won.endReason, 'reached-assembly')
  // reset clears it
  round.reset()
  assert.equal(round.status, 'playing')
  assert.equal(round.endReason, null)
})

test('belongings: fastForward is pure and steps in chunks', () => {
  const calls = []
  const res = fastForward(5, 0.25, (dt) => calls.push(dt))
  assert.equal(res.steps, 20)
  assert.equal(res.total, 5)
  assert.equal(calls.length, 20)
  assert.ok(calls.every((dt) => dt === 0.25))
  assert.equal(BELONGINGS.penaltySeconds / BELONGINGS.fastForwardChunk, 20)

  // round timer loses exactly 5 s through the fast-forward
  const round = new Round()
  const out = fastForward(BELONGINGS.penaltySeconds, BELONGINGS.fastForwardChunk, (dt) =>
    round.update(dt, { smoke: 0, crouching: false, burned: false }),
  )
  assert.equal(out.steps, 20)
  assert.equal(round.elapsed, 5)
  assert.ok(Math.abs(round.timeLeft - (60 - 5)) < 1e-9)
})

test('belongings: the sim fast-forward advances fire and smoke by the same 5 s', () => {
  const map = readMap('../src/maps/office1.json')
  const usualExit = findUsualExit(map, map.youAreHere)
  const makeSim = () => {
    const doors = createDoors(map, map.youAreHere)
    const fire = createFireSim(map, { usualExit, doors, rng: () => 0.5 })
    const smoke = createSmokeSim(map)
    smoke.setDoors(doors)
    return { doors, fire, smoke }
  }
  const a = makeSim()
  const b = makeSim()
  const round = new Round()
  // A: the grab path — fast-forward in 0.25 s chunks through fastForward()
  fastForward(BELONGINGS.penaltySeconds, BELONGINGS.fastForwardChunk, (dt) => {
    a.doors.update(dt, { fire: a.fire, smoke: a.smoke, playerX: 24.5, playerZ: 6.5 })
    a.fire.step(dt)
    a.smoke.step(dt, a.fire.burning)
    round.update(dt, { smoke: 0, crouching: false, burned: false })
  })
  // B: the same 5 s of normal stepping, 0.25 s at a time
  for (let i = 0; i < 20; i++) {
    b.doors.update(0.25, { fire: b.fire, smoke: b.smoke, playerX: 24.5, playerZ: 6.5 })
    b.fire.step(0.25)
    b.smoke.step(0.25, b.fire.burning)
  }
  assert.equal(round.elapsed, 5)
  assert.equal(a.fire.burning.length, b.fire.burning.length)
  assert.ok(a.fire.burning.length > 0, 'fire spread during the penalty')
  let sumA = 0
  let sumB = 0
  for (let i = 0; i < a.smoke.concentration.length; i++) {
    sumA += a.smoke.concentration[i]
    sumB += b.smoke.concentration[i]
  }
  assert.ok(sumA > 0, 'smoke advanced during the penalty')
  assert.ok(Math.abs(sumA - sumB) < 1e-6, `smoke totals differ: ${sumA} vs ${sumB}`)
})

test('belongings: run recorder events are one-time and reset cleanly', () => {
  const log = createRunLog()
  assert.equal(log.events.belongingsGrabbed, false)
  assert.equal(log.events.timeOfGrab, null)
  assert.equal(log.events.liftEntered, false)
  assert.equal(log.events.closestLiftDistance, RESULT.recorder.noLiftDistance)
  log.belongingsGrabbed(12.5)
  log.belongingsGrabbed(30) // second call is ignored: one-time grab
  assert.equal(log.events.belongingsGrabbed, true)
  assert.equal(log.events.timeOfGrab, 12.5)
  log.liftEntered(40)
  assert.equal(log.events.liftEntered, true)
  log.noteLiftDistance(4)
  log.noteLiftDistance(1.5)
  log.noteLiftDistance(2.5) // not closer
  assert.equal(log.events.closestLiftDistance, 1.5)
  log.reset()
  assert.equal(log.events.belongingsGrabbed, false)
  assert.equal(log.events.timeOfGrab, null)
  assert.equal(log.events.liftEntered, false)
  assert.equal(log.events.closestLiftDistance, RESULT.recorder.noLiftDistance)
})

test('belongings: placed deterministically beside the seat on every sample and traced example; routes stay open', () => {
  for (const [name, base] of ALL) {
    const res = furnishMap(base)
    const res2 = furnishMap(base)
    const b = res.belongings
    assert.ok(b, `${name}: belongings placed`)
    assert.deepEqual(b, res2.belongings, `${name}: deterministic placement`)
    assert.deepEqual(res.blocked, res2.blocked, `${name}: deterministic blocked mask`)
    const seat = seatsOf(base)[0]
    const manhattan = Math.abs(b.x - seat.x) + Math.abs(b.y - seat.y)
    assert.ok(
      manhattan === 1 || (b.kind === 'floor' && manhattan === 0),
      `${name}: belongings next to the seat (${b.x},${b.y} vs seat ${seat.x},${seat.y})`,
    )
    assert.ok(b.kind === 'desk' || b.kind === 'floor')
    const idx = b.y * base.width + b.x
    assert.equal(Boolean(res.blocked[idx]), b.kind === 'desk', `${name}: desk blocks, floor clutter does not`)
    // reachability still holds: every exit from every seat, all floor reachable
    for (const s of seatsOf(base)) {
      const dist = bfs(base, s, res.blocked)
      for (const e of base.exits) {
        assert.ok(dist.has(`${e.x},${e.y}`), `${name}: exit ${e.id} reachable from seat ${s.x},${s.y}`)
      }
    }
    // placing the belongings never removes a route that was open before:
    // every cell reachable with the furniture mask (minus the belongings cell)
    // is still reachable with the belongings cell blocked
    const before = Uint8Array.from(res.blocked)
    before[idx] = 0
    const reachBefore = bfs(base, seat, before)
    const reachAfter = bfs(base, seat, res.blocked)
    for (const key of reachBefore.keys()) {
      const [cx, cy] = key.split(',').map(Number)
      if (b.kind === 'desk' && cx === b.x && cy === b.y) continue
      assert.ok(reachAfter.has(key), `${name}: cell (${cx},${cy}) still reachable after placing belongings`)
    }
    assert.deepEqual(res.report.belongings, { kind: b.kind, x: b.x, y: b.y })
    console.log(
      `  ${name}: belongings ${b.kind} at (${b.x},${b.y}) beside seat (${seat.x},${seat.y}), routes intact`,
    )
  }
})

test('belongings: falls back to non-blocking floor clutter when no adjacent cell is safe', () => {
  // 1-cell-wide corridor with an exit at each end: blocking either neighbour
  // would cut a route, so the items go on the floor beside the seat.
  const map = {
    width: 7,
    height: 3,
    cells: ['#######', 'E.....E', '#######'],
    legend: { '#': 'wall', '.': 'floor', E: 'exit' },
    exits: [
      { id: 'A', x: 0, y: 1 },
      { id: 'B', x: 6, y: 1 },
    ],
    youAreHere: { x: 3, y: 1 },
  }
  const blocked = new Uint8Array(map.width * map.height)
  const b = placeBelongings(map, blocked)
  assert.equal(b.kind, 'floor')
  assert.equal(b.blocks, false)
  assert.ok(Math.abs(b.x - 3) + Math.abs(b.y - 1) === 1, 'beside the seat')
  assert.equal(blocked[b.y * map.width + b.x], 0, 'not blocking')
  // and the desk path is chosen when a safe cell exists (office1)
  const office = readMap('../src/maps/office1.json')
  const desk = placeBelongings(office, new Uint8Array(office.width * office.height))
  assert.equal(desk.kind, 'desk')
  assert.equal(desk.blocks, true)
})

test('lift: changed samples keep exactly one L cell in the corridor near an exit, validate and stay solvable', () => {
  const office = readMap('../src/maps/office1.json')
  const school = readMap('../src/maps/school1.json')
  const hostel = readMap('../src/maps/hostel1.json')

  assert.deepEqual(liftCells(office), [{ x: 25, y: 9 }])
  assert.deepEqual(liftCells(school), [{ x: 37, y: 11 }])
  assert.deepEqual(liftCells(hostel), [])

  // both lifts sit in a corridor row (2-wide corridor) close to an exit
  assert.ok(office.cells[9][25] === 'L' && office.cells[8][25] === '#', 'office lift backs onto corridor wall')
  assert.ok(school.cells[11][37] === 'L' && school.cells[12][37] === '#', 'school lift backs onto corridor wall')
  const schoolExitB = school.exits.find((e) => e.id === 'B')
  assert.ok(
    Math.abs(schoolExitB.x - 37) + Math.abs(schoolExitB.y - 11) <= 3,
    'school lift is close to exit B',
  )
  const officeExitB = office.exits.find((e) => e.id === 'B')
  assert.ok(
    Math.abs(officeExitB.x - 25) + Math.abs(officeExitB.y - 9) <= 12,
    'office lift is on the corridor side of exit B',
  )

  // validator + solvable from every seat with the usual exit blocked
  for (const [name, map] of SAMPLES) {
    assert.deepEqual(validateMap(map, { twoExits: true }), [], `${name} validates`)
    for (const seat of seatsOf(map)) {
      const usual = findUsualExit(map, seat)
      const dist = bfs(map, seat, null, usual)
      const alt = map.exits.filter((e) => e.id !== usual.id && dist.has(`${e.x},${e.y}`))
      assert.ok(alt.length > 0, `${name}: seat (${seat.x},${seat.y}) has a way out with ${usual.id} blocked`)
    }
    // furnishing with every building type still keeps exits reachable
    for (const type of ['office', 'school', 'hostel', 'auto']) {
      const res = furnishMap({ ...map, buildingType: type })
      assert.equal(res.report.exitsReachable, true, `${name}/${type}: exits reachable`)
      assert.equal(res.report.roomsConnected, true, `${name}/${type}: rooms connected`)
      assert.equal(res.report.aislesKept, true, `${name}/${type}: aisles kept`)
    }
  }
})

test('lift: trap works on a traced example once an L cell is present', () => {
  // pre-traced examples are not changed: they have no L cells today
  for (const [name, map] of EXAMPLES) {
    assert.deepEqual(liftCells(map), [], `${name} has no lift cells`)
  }
  // paint a lift into example3's corridor in memory and check trigger + furnish
  const ex = readMap('../public/examples/3.map.json')
  const y = 11
  const row = ex.cells[y]
  const x = row.indexOf('.')
  assert.ok(x > 0)
  const patched = {
    ...ex,
    cells: [...ex.cells.slice(0, y), row.slice(0, x) + 'L' + row.slice(x + 1), ...ex.cells.slice(y + 1)],
  }
  assert.deepEqual(liftCells(patched), [{ x, y }])
  assert.ok(findLiftTrigger(patched, x + 0.5, y + 0.5))
  const res = furnishMap(patched)
  assert.equal(res.report.exitsReachable, true)
  assert.ok(res.belongings)
})
