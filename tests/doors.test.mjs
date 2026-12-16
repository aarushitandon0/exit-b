// Node tests for door mechanics (mechanics 1): door state, hot logic, smoke
// and fire rates through closed vs open doors, collision, addBurst, look-at,
// and the run recorder's door events. Run with: npm test

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DOORS } from '../src/game/constants.js'
import { createDoors, findDoorInFront } from '../src/game/doors.js'
import { createSmokeSim } from '../src/game/smoke.js'
import { createFireSim, findUsualExit } from '../src/game/fire.js'
import { circleHitsSolid, moveWithCollision } from '../src/game/collision.js'
import { createRunLog } from '../src/game/runLog.js'
import { validateMap } from '../src/maps/photoToMap.js'

const mapOf = (rows, extra = {}) => ({
  width: rows[0].length,
  height: rows.length,
  cells: rows,
  legend: { '#': 'wall', '.': 'floor', D: 'door', E: 'exit', L: 'lift', S: 'stairs' },
  exits: [],
  youAreHere: { x: 1, y: 1 },
  ...extra,
})

// Two rooms joined by one door at (3,1): room A (x1..2), room B (x4..5).
const TWO_ROOM = [
  '#######',
  '#..D..#',
  '#.....#',
  '#######',
]

// Three rooms in a row, one-cell deep: A (x1..2) - door0 (3,1) - C (x4..5) -
// door1 (6,1) - B (x7..12). Seat at (12,1) is in room B, so door1 is on the
// seat room (open, never closable) and door0 is an interior door (closed).
const THREE_ROOM = [
  '##############',
  '#..D..D......#',
  '##############',
]

// A seat in a wall gives no seat room: every door is a closed interior door.
// Used only by the sim-rate tests that need a closed door in a tiny map.
const NO_SEAT = { x: 0, y: 0 }

const readJson = (url) => JSON.parse(readFileSync(url, 'utf8'))

test('doors: start states — interior closed, seat-room doors open and never closable', () => {
  const map = mapOf(THREE_ROOM, { youAreHere: { x: 12, y: 1 } })
  const doors = createDoors(map, map.youAreHere)
  assert.equal(doors.doors.length, 2)
  const [interior, seatDoor] = doors.doors
  assert.equal(interior.x, 3)
  assert.equal(interior.state, 'closed')
  assert.equal(interior.openAmount, 0)
  assert.equal(interior.closable, true)
  assert.equal(interior.hot, false)
  assert.equal(interior.feltByPlayer, false)
  assert.equal(seatDoor.x, 6)
  assert.equal(seatDoor.state, 'open')
  assert.equal(seatDoor.openAmount, 1)
  assert.equal(seatDoor.closable, false)
  assert.equal(doors.canClose(seatDoor, 9.5, 1.5, 0.3), false)
  assert.equal(doors.close(seatDoor), false)
  assert.equal(doors.isClosed(3, 1), true)
  assert.equal(doors.isClosed(6, 1), false)
  assert.equal(doors.closedMask[1 * map.width + 3], 1)
  assert.equal(doors.closedMask[1 * map.width + 6], 0)

  // open / close transitions and mask
  assert.equal(doors.open(interior), true)
  assert.equal(doors.open(interior), false)
  assert.equal(doors.isClosed(3, 1), false)
  assert.equal(doors.closedMask[1 * map.width + 3], 0)
  assert.equal(doors.close(interior), true)
  assert.equal(doors.isClosed(3, 1), true)
  assert.equal(doors.closedMask[1 * map.width + 3], 1)

  // reset restores round-start state
  doors.open(interior)
  interior.feltByPlayer = true
  doors.reset()
  assert.equal(interior.state, 'closed')
  assert.equal(interior.openAmount, 0)
  assert.equal(interior.feltByPlayer, false)
  assert.equal(seatDoor.state, 'open')
})

test('doors: canClose rejects closing while the player is in the doorway', () => {
  const map = mapOf(THREE_ROOM, { youAreHere: { x: 12, y: 1 } })
  const doors = createDoors(map, map.youAreHere)
  const door = doors.doors[0]
  doors.open(door)
  assert.equal(doors.canClose(door, 3.5, 1.5, 0.3), false, 'player inside door cell')
  assert.equal(doors.canClose(door, 3.2, 1.5, 0.3), false, 'player circle overlaps doorway')
  assert.equal(doors.canClose(door, 1.5, 1.5, 0.3), true, 'player clear of doorway')
  assert.equal(doors.close(door), true)
})

test('doors: swing animation eases openAmount over swingSeconds', () => {
  const map = mapOf(THREE_ROOM, { youAreHere: { x: 12, y: 1 } })
  const doors = createDoors(map, map.youAreHere)
  const door = doors.doors[0]
  doors.open(door)
  doors.update(DOORS.open.swingSeconds / 2, {})
  assert.ok(door.openAmount > 0.4 && door.openAmount < 0.6, `half open: ${door.openAmount}`)
  doors.update(DOORS.open.swingSeconds, {})
  assert.equal(door.openAmount, 1)
  doors.close(door)
  doors.update(DOORS.open.swingSeconds / 4, {})
  assert.ok(door.openAmount > 0.7 && door.openAmount < 0.8, `closing: ${door.openAmount}`)
  doors.update(DOORS.open.swingSeconds, {})
  assert.equal(door.openAmount, 0)
})

test('doors: hot when fire or thick smoke is within a few cells on the FAR side only', () => {
  const map = mapOf(THREE_ROOM, { youAreHere: { x: 12, y: 1 } })
  const doors = createDoors(map, map.youAreHere)
  const door = doors.doors[0] // interior door at (3,1)
  const smoke = createSmokeSim(map)
  const fire = createFireSim(map, { doors })
  const PX = 2.5 // player in room A, west of the door
  const PZ = 1.5

  // fire on the player's own side: cool
  fire.ignite(1, 1)
  doors.evaluateHot(fire, smoke, PX, PZ)
  assert.equal(door.hot, false)
  assert.equal(doors.readingFor(door), 'cool')

  // fire on the far side (room C): hot
  fire.ignite(4, 1)
  doors.evaluateHot(fire, smoke, PX, PZ)
  assert.equal(door.hot, true)
  assert.ok(door.temperature >= DOORS.hot.hotThreshold, `temp ${door.temperature}`)
  assert.equal(doors.readingFor(door), 'hot')

  // fire on the far side beyond the scan radius: cool again
  const farFire = createFireSim(map, { doors })
  farFire.ignite(10, 1)
  doors.evaluateHot(farFire, smoke, PX, PZ)
  assert.equal(door.hot, false)

  // smoke above the threshold on the far side: hot
  const smokeSim = createSmokeSim(map)
  smokeSim.addBurst(4, 1, DOORS.hot.smokeThreshold + 0.2)
  doors.evaluateHot(null, smokeSim, PX, PZ)
  assert.equal(door.hot, true)
  assert.ok(door.temperature >= DOORS.hot.hotThreshold)
  // smoke on the player's side only: cool
  const nearSmoke = createSmokeSim(map)
  nearSmoke.addBurst(1, 1, 0.9)
  doors.evaluateHot(null, nearSmoke, PX, PZ)
  assert.equal(door.hot, false)
  // smoke below the threshold on the far side: WARM, not HOT
  const warmSmoke = createSmokeSim(map)
  warmSmoke.addBurst(4, 1, DOORS.hot.smokeThreshold * 0.6)
  doors.evaluateHot(null, warmSmoke, PX, PZ)
  assert.equal(door.hot, false)
  assert.equal(doors.readingFor(door), 'warm')

  // an open door is never "hot"
  doors.open(door)
  doors.evaluateHot(fire, smoke, PX, PZ)
  assert.equal(door.hot, false)
  doors.close(door)

  // re-evaluates about once per second: a door turns hot mid-round
  const d3 = createDoors(map, map.youAreHere)
  const f3 = createFireSim(map, { doors: d3 })
  const s3 = createSmokeSim(map)
  d3.update(0.1, { fire: f3, smoke: s3, playerX: PX, playerZ: PZ })
  assert.equal(d3.doors[0].hot, false)
  f3.ignite(4, 1)
  d3.update(0.5, { fire: f3, smoke: s3, playerX: PX, playerZ: PZ })
  assert.equal(d3.doors[0].hot, false, 'not re-checked yet')
  d3.update(0.6, { fire: f3, smoke: s3, playerX: PX, playerZ: PZ })
  assert.equal(d3.doors[0].hot, true, 're-checked after ~1 s')
})

test('smoke: a closed door passes smoke at a small fraction of the open rate', () => {
  const map = mapOf(TWO_ROOM)
  const closed = createDoors(map, NO_SEAT)
  const open = createDoors(map, NO_SEAT)
  open.open(open.doors[0])
  assert.equal(closed.isClosed(3, 1), true)
  assert.equal(open.isClosed(3, 1), false)

  const sClosed = createSmokeSim(map)
  const sOpen = createSmokeSim(map)
  sClosed.setDoors(closed)
  sOpen.setDoors(open)
  // smoke on the room A side of the door
  sClosed.concentration[1 * map.width + 2] = 0.9
  sOpen.concentration[1 * map.width + 2] = 0.9
  sClosed.spreadRing()
  sOpen.spreadRing()
  const throughClosed = sClosed.concentrationAt(3, 1)
  const throughOpen = sOpen.concentrationAt(3, 1)
  sClosed.spreadRing()
  sOpen.spreadRing()
  assert.ok(throughOpen > 0.3, `open door passes smoke: ${throughOpen}`)
  assert.ok(throughClosed > 0, 'closed door still leaks a little')
  assert.ok(
    throughClosed < throughOpen * 0.2,
    `closed ${throughClosed.toFixed(3)} vs open ${throughOpen.toFixed(3)}`,
  )
  // and it does not rush out the far side of the closed doorway either
  const farClosed = sClosed.concentrationAt(4, 1)
  const farOpen = sOpen.concentrationAt(4, 1)
  assert.ok(farClosed < farOpen * 0.2, `far side closed ${farClosed} vs open ${farOpen}`)
})

test('smoke: addBurst raises concentration in the existing grid (breath/exposure unchanged)', () => {
  const map = mapOf(['#####', '#...#', '#...#', '#####'])
  const smoke = createSmokeSim(map)
  assert.equal(smoke.concentrationAt(1, 1), 0)
  smoke.addBurst(1, 1, 0.4)
  assert.ok(Math.abs(smoke.concentrationAt(1, 1) - 0.4) < 1e-6)
  smoke.addBurst(1, 1, 0.9) // clamped to 1
  assert.equal(smoke.concentrationAt(1, 1), 1)
  smoke.addBurst(0, 0, 0.5) // wall: ignored
  assert.equal(smoke.concentrationAt(0, 0), 0)
  smoke.reset()
  assert.equal(smoke.concentrationAt(1, 1), 0)
})

test('fire: spreads into/through a closed door at a small fraction of the normal rate', () => {
  const map = mapOf(['#####', '#.D.#', '#...#', '#####'])
  // burning cell (1,1) has two neighbours: floor (1,2) and the door (2,1)
  const make = (doorSystem, rng) => {
    const sim = createFireSim(map, { doors: doorSystem, rng })
    sim.ignite(1, 1)
    return sim
  }
  // door open: uniform weights [floor, door]; rng 0.5 picks the door (index 1)
  const openDoors = createDoors(map, NO_SEAT)
  openDoors.open(openDoors.doors[0])
  const openPick = make(openDoors, () => 0.5).spreadOnce()
  assert.deepEqual(openPick, { x: 2, y: 1 }, 'open door is a normal candidate')

  // door closed: door weight is closedDoorFireFraction; rng 0.5 picks the floor
  const closedDoors = createDoors(map, NO_SEAT)
  assert.equal(closedDoors.doors[0].state, 'closed')
  const closedPick = make(closedDoors, () => 0.5).spreadOnce()
  assert.deepEqual(closedPick, { x: 1, y: 2 }, 'closed door is down-weighted')

  // statistically: over many rolls the closed door is chosen at ~its fraction
  const frac = DOORS.spread.closedDoorFireFraction
  let doorHits = 0
  const N = 2000
  let seed = 12345
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 4294967296
  }
  for (let i = 0; i < N; i++) {
    const d = createDoors(map, NO_SEAT)
    const pick = make(d, rng).spreadOnce()
    if (pick.x === 2 && pick.y === 1) doorHits++
  }
  const share = doorHits / N
  const expected = frac / (1 + frac)
  assert.ok(
    Math.abs(share - expected) < 0.03,
    `closed door chosen ${(share * 100).toFixed(1)}% (expected ${(expected * 100).toFixed(1)}%)`,
  )
})

test('collision: closed door cells block walking like walls, open doors walk through', () => {
  const map = mapOf(TWO_ROOM)
  const doors = createDoors(map, NO_SEAT)
  const door = doors.doors[0]
  const radius = 0.3
  assert.equal(circleHitsSolid(map, 3.5, 1.5, radius, null, doors.closedMask), true)
  // walking east from room A into the closed door: blocked before the doorway
  const blocked = moveWithCollision(map, 2.6, 1.5, 1.2, 0, radius, null, doors.closedMask)
  assert.ok(blocked.x < 3, `closed door blocks at x=${blocked.x}`)
  // open it: the same move passes through the doorway
  doors.open(door)
  assert.equal(circleHitsSolid(map, 3.5, 1.5, radius, null, doors.closedMask), false)
  const through = moveWithCollision(map, 2.6, 1.5, 1.2, 0, radius, null, doors.closedMask)
  assert.ok(through.x > 3.4, `open door lets the player through: x=${through.x}`)
  // closing again blocks it
  doors.close(door)
  assert.equal(circleHitsSolid(map, 3.5, 1.5, radius, null, doors.closedMask), true)
})

test('look-at: finds the door nearest the crosshair within reach, null otherwise', () => {
  const map = mapOf(TWO_ROOM)
  const doors = createDoors(map, NO_SEAT)
  // standing at (2.5, 1.5) facing east (yaw = -PI/2 → forward +X)
  assert.equal(findDoorInFront(doors, 2.5, 1.5, -Math.PI / 2)?.key, '3,1')
  // facing west, away from the door
  assert.equal(findDoorInFront(doors, 2.5, 1.5, Math.PI / 2), null)
  // too far (more than DOORS.interact.maxDistance)
  assert.equal(findDoorInFront(doors, 1.1, 1.5, -Math.PI / 2), null)
})

test('runLog: door events record counts and times, reset clears them', () => {
  const log = createRunLog()
  log.doorFelt(1.5)
  log.doorOpened(2.0, false)
  log.doorOpened(4.0, true)
  log.doorClosedBehind(5.5)
  assert.equal(log.events.doorsFelt, 1)
  assert.equal(log.events.doorsOpened, 2)
  assert.equal(log.events.hotDoorsOpened, 1)
  assert.equal(log.events.doorsClosedBehind, 1)
  assert.equal(log.events.doorFeltTimes[0], 1.5)
  assert.equal(log.events.doorOpenedTimes[0], 2.0)
  assert.equal(log.events.doorOpenedTimes[1], 4.0)
  assert.equal(log.events.hotDoorOpenedTimes[0], 4.0)
  assert.equal(log.events.doorClosedBehindTimes[0], 5.5)
  log.reset()
  assert.equal(log.events.doorsFelt, 0)
  assert.equal(log.events.doorsOpened, 0)
  assert.equal(log.events.hotDoorsOpened, 0)
  assert.equal(log.events.doorsClosedBehind, 0)
})

test('doors: samples and pre-traced maps still validate and every exit is reachable with doors', () => {
  const files = [
    ['office1', new URL('../src/maps/office1.json', import.meta.url)],
    ['school1', new URL('../src/maps/school1.json', import.meta.url)],
    ['hostel1', new URL('../src/maps/hostel1.json', import.meta.url)],
    ['example1', new URL('../public/examples/1.map.json', import.meta.url)],
    ['example2', new URL('../public/examples/2.map.json', import.meta.url)],
    ['example3', new URL('../public/examples/3.map.json', import.meta.url)],
  ]
  for (const [name, url] of files) {
    const map = readJson(url)
    const doors = createDoors(map, map.youAreHere)
    assert.ok(doors.doors.length > 0, `${name} has D cells`)
    // D cells stay walkable for BFS/validator: findUsualExit still works
    const usual = findUsualExit(map, map.youAreHere)
    assert.ok(usual, `${name} has a usual exit with doors present`)
    const issues = validateMap(map)
    assert.deepEqual(issues, [], `${name} validates: ${JSON.stringify(issues)}`)
    // seat-room doors are open and never closable; the rest start closed
    for (const d of doors.doors) {
      if (d.closable) assert.equal(d.state, 'closed', `${name} interior door (${d.x},${d.y}) closed`)
      else assert.equal(d.state, 'open', `${name} seat-room door (${d.x},${d.y}) open`)
    }
  }
})
