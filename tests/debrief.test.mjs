// Node tests for the debrief (mechanics 5): best route A*, score weights and
// edge cases, safety checklist logic from synthetic recorder data, replay
// data and the new run-recorder timeline events. Run with: npm test

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DEBRIEF, PLAYER, RESULT, ROUND } from '../src/game/constants.js'
import { findBestRoute, isRouteCell } from '../src/game/bestRoute.js'
import { buildDebrief, buildChecklist, actualPathLength, reasonText } from '../src/game/debrief.js'
import { createRunLog } from '../src/game/runLog.js'
import { isOutdoorWalkable, placeAssemblyPoint } from '../src/game/outside.js'
import { findUsualExit } from '../src/game/fire.js'
import { furnishMap } from '../src/game/furnish.js'
import { seatsOf, mapForSeat } from '../src/maps/seats.js'

const readJson = (url) => JSON.parse(readFileSync(url, 'utf8'))

const MAPS = [
  ['office1', readJson(new URL('../src/maps/office1.json', import.meta.url))],
  ['school1', readJson(new URL('../src/maps/school1.json', import.meta.url))],
  ['hostel1', readJson(new URL('../src/maps/hostel1.json', import.meta.url))],
  ['example1', readJson(new URL('../public/examples/1.map.json', import.meta.url))],
  ['example2', readJson(new URL('../public/examples/2.map.json', import.meta.url))],
  ['example3', readJson(new URL('../public/examples/3.map.json', import.meta.url))],
]

const legend = { '#': 'wall', '.': 'floor', D: 'door', E: 'exit', L: 'lift', S: 'stairs' }
const mapOf = (rows, extra = {}) => ({
  width: rows[0].length,
  height: rows.length,
  cells: rows,
  legend,
  exits: [],
  youAreHere: { x: 1, y: 1 },
  ...extra,
})

// Tiny test plan: exit B at (4,0), exit A at (0,3), an interior door at (3,2).
const TINY = mapOf(
  [
    '#######E#',
    '#.......#',
    '#..D.#..#',
    'E.......#',
    '#.......#',
    '#.......#',
    '#########',
  ],
  {
    exits: [
      { id: 'A', x: 0, y: 3 },
      { id: 'B', x: 7, y: 0 },
    ],
    youAreHere: { x: 4, y: 5 },
  },
)

// Open plan with no doors / lifts: exit A near, exit B far on the other side.
const OPEN = mapOf(
  [
    '##############################',
    'E............................#',
    '#............................#',
    '#............................#',
    '#............................#',
    '#............................#',
    '#............................#',
    '#............................#',
    '#............................E',
    '##############################',
  ],
  {
    exits: [
      { id: 'A', x: 0, y: 1 },
      { id: 'B', x: 29, y: 8 },
    ],
    youAreHere: { x: 15, y: 4 },
  },
)

/** Assert a best-route result is a valid 4-neighbour path to the assembly. */
function assertValidRoute(map, route, { from, blocked = null, blockedExitId = null, assembly }) {
  assert.ok(route, 'route exists')
  assert.ok(route.path.length > 1, 'path has steps')
  assert.deepEqual(route.path[0], { x: from.x, y: from.y }, 'starts at seat')
  const last = route.path[route.path.length - 1]
  assert.deepEqual(last, { x: assembly.x, y: assembly.y }, 'ends at assembly cell')
  assert.equal(route.lengthCells, route.path.length - 1)
  assert.ok(Math.abs(route.walkingTime - route.lengthCells / PLAYER.speed) < 1e-9)
  const blockedExit = (map.exits ?? []).find((e) => e.id === blockedExitId) ?? null
  for (let i = 0; i < route.path.length; i++) {
    const c = route.path[i]
    if (i > 0) {
      const p = route.path[i - 1]
      assert.equal(Math.abs(c.x - p.x) + Math.abs(c.y - p.y), 1, '4-neighbour step')
    }
    const inside = c.x >= 0 && c.y >= 0 && c.x < map.width && c.y < map.height
    if (inside) {
      assert.ok(isRouteCell(map, c.x, c.y, blocked, blockedExit), `walkable building cell ${c.x},${c.y}`)
      if (blockedExit) {
        assert.ok(!(c.x === blockedExit.x && c.y === blockedExit.y), 'never enters blocked exit')
      }
    } else {
      assert.ok(isOutdoorWalkable(map, c.x, c.y), `outdoor cell ${c.x},${c.y}`)
    }
  }
}

test('debrief: weights sum to 100', () => {
  const sum = Object.values(DEBRIEF.weights).reduce((a, b) => a + b, 0)
  assert.equal(sum, 100)
})

test('bestRoute: valid path from seat to assembly, blocked exit excluded, length + time', () => {
  const assembly = placeAssemblyPoint(TINY, { blockedExitId: 'B' })
  const route = findBestRoute(TINY, {
    from: TINY.youAreHere,
    blockedExitId: 'B',
    assembly,
  })
  assertValidRoute(TINY, route, {
    from: TINY.youAreHere,
    blockedExitId: 'B',
    assembly,
  })
  assert.equal(route.exit.id, 'A', 'leaves by the other exit')
  assert.ok(route.path.every((c) => !(c.x === 4 && c.y === 0)), 'blocked exit B not on path')
  // blocking A instead sends the route out through B
  const assemblyA = placeAssemblyPoint(TINY, { blockedExitId: 'A' })
  const routeA = findBestRoute(TINY, { from: TINY.youAreHere, blockedExitId: 'A', assembly: assemblyA })
  assertValidRoute(TINY, routeA, { from: TINY.youAreHere, blockedExitId: 'A', assembly: assemblyA })
  assert.equal(routeA.exit.id, 'B')
})

test('bestRoute: furniture cells are blocked and the route detours around them', () => {
  const assembly = placeAssemblyPoint(OPEN, { blockedExitId: 'B' })
  const free = findBestRoute(OPEN, { from: OPEN.youAreHere, blockedExitId: 'B', assembly })
  // block an interior floor cell the free route walks through (clear detour available)
  const interior = free.path
    .slice(1)
    .filter((c) => c.x > 0 && c.y > 0 && c.x < OPEN.width - 1 && c.y < OPEN.height - 1)
  const mid = interior[Math.floor(interior.length / 2)]
  const blocked = new Uint8Array(OPEN.width * OPEN.height)
  blocked[mid.y * OPEN.width + mid.x] = 1
  const detour = findBestRoute(OPEN, {
    from: OPEN.youAreHere,
    blockedExitId: 'B',
    blocked,
    assembly,
  })
  assertValidRoute(OPEN, detour, {
    from: OPEN.youAreHere,
    blocked,
    blockedExitId: 'B',
    assembly,
  })
  assert.ok(
    detour.path.every((c) => !(c.x === mid.x && c.y === mid.y)),
    'detours around the furniture cell',
  )
})

test('bestRoute: every seat of all 3 samples + 3 pre-traced examples has a valid route', () => {
  for (const [name, rawMap] of MAPS) {
    const furn = furnishMap(rawMap)
    const seats = seatsOf(rawMap)
    for (let i = 0; i < seats.length; i++) {
      const map = mapForSeat(rawMap, i)
      const usual = findUsualExit(map, map.youAreHere, furn.blocked)
      assert.ok(usual, `${name} seat ${i}: usual exit found`)
      const assembly = placeAssemblyPoint(map, { blockedExitId: usual.id })
      const route = findBestRoute(map, {
        from: map.youAreHere,
        blockedExitId: usual.id,
        blocked: furn.blocked,
        assembly,
      })
      assertValidRoute(map, route, {
        from: map.youAreHere,
        blocked: furn.blocked,
        blockedExitId: usual.id,
        assembly,
      })
      assert.notEqual(route.exit?.id, usual.id, `${name} seat ${i}: avoids the blocked exit`)
      assert.ok(route.exit?.id, `${name} seat ${i}: leaves by a real exit`)
    }
  }
})

/** Drive the recorder: one sample per 0.25 s step. */
function feed(runLog, samples) {
  for (const s of samples) {
    runLog.update(
      0.25,
      s.t,
      s.x,
      s.z,
      Boolean(s.crouched),
      s.breath ?? 1,
      s.exposure ?? 0,
      RESULT.recorder.noFireDistance,
      Boolean(s.moving),
    )
  }
}

/** Samples that follow a route's cell centres (one sample per step). */
function samplesAlong(route, startT = 0.5) {
  const out = []
  for (let i = 0; i < route.path.length; i++) {
    const c = route.path[i]
    out.push({ t: startT + i * 0.25, x: c.x + 0.5, z: c.y + 0.5, exposure: 0 })
  }
  return out
}

function goodRunLog(map, route, { withLift = false } = {}) {
  const rl = createRunLog()
  rl.setNpcCount(4)
  rl.startAlarm(0)
  // 1 s crouched in smoke at the desk before moving (crouch item: done)
  feed(rl, [
    { t: 0.25, x: 4.5, z: 5.5, crouched: true, exposure: 0.6 },
    { t: 0.5, x: 4.5, z: 5.5, crouched: true, exposure: 0.6 },
    { t: 0.75, x: 4.5, z: 5.5, crouched: true, exposure: 0.6 },
    { t: 1.0, x: 4.5, z: 5.5, crouched: true, exposure: 0.6 },
  ])
  // first movement at 1.2 s (under quickMoveSeconds 2.0)
  rl.update(0.01, 1.2, 4.5, 5.5, false, 1, 0, 99, true)
  // walk the best route, mostly clean air
  const walk = samplesAlong(route, 1.5)
  feed(rl, walk)
  // a few extra clean samples at the assembly point so the smoke share stays low
  const last = route.path[route.path.length - 1]
  for (let i = 0; i < 8; i++) {
    feed(rl, [{ t: 1.5 + (walk.length + i) * 0.25, x: last.x + 0.5, z: last.y + 0.5, exposure: 0 }])
  }
  // doors: felt, opened, closed behind; no hot doors
  rl.doorFelt(2.0)
  rl.doorOpened(2.2, false)
  rl.doorClosedBehind(3.0)
  // warned others
  rl.shout(1.5)
  rl.npcAlertedByShout()
  rl.npcAlertedByShout()
  rl.npcSafe()
  rl.npcSafe()
  rl.npcSafe()
  rl.exitReached(4.0, 'A')
  rl.assemblyReached(6.0)
  if (withLift) rl.noteLiftDistance(3)
  // replay timeline
  rl.fireIgnited(4, 1, 0)
  rl.fireIgnited(4, 2, 3.5)
  rl.smokeReached(4, 1, 1.1)
  return rl
}

test('debrief: good winning round scores high; checklist all DONE except N/A lift', () => {
  const assembly = placeAssemblyPoint(TINY, { blockedExitId: 'B' })
  const route = findBestRoute(TINY, {
    from: TINY.youAreHere,
    blockedExitId: 'B',
    assembly,
  })
  const rl = goodRunLog(TINY, route)
  const result = {
    status: 'won',
    endReason: 'reached-assembly',
    exitId: 'A',
    timeTaken: 20,
    breathLeft: 1,
    secondsInSmoke: 1,
  }
  const d = buildDebrief({
    map: TINY,
    blockedExitId: 'B',
    assembly,
    result,
    runLog: rl,
    bestRoute: route,
    hasBelongings: true,
    npcTotal: 4,
  })
  assert.equal(d.won, true)
  const byId = Object.fromEntries(d.checklist.map((c) => [c.id, c]))
  assert.equal(byId.lift.status, 'na', 'no lift on this map -> NOT APPLICABLE')
  for (const id of [
    'move',
    'smokeRoute',
    'crouch',
    'felt',
    'hotDoor',
    'closedBehind',
    'belongings',
    'warned',
    'assembly',
    'crowd',
  ]) {
    assert.equal(byId[id].status, 'done', `${id} should be DONE`)
  }
  assert.equal(d.safety.done, 10)
  assert.equal(d.safety.applicable, 10)
  assert.equal(d.parts.find((p) => p.id === 'escaped').earned, 40)
  assert.equal(d.parts.find((p) => p.id === 'route').earned, 15)
  assert.equal(d.parts.find((p) => p.id === 'breath').earned, 10)
  assert.equal(d.parts.find((p) => p.id === 'safety').earned, 15)
  // speed is the ASET/RSET margin (mechanics 5): the dose never reaches the
  // ASET threshold, so ASET = the 60 s round limit; RSET = 6.0 s at assembly;
  // margin 54 s >= 0.5 * 60 -> full 20 points (previously time left minus the
  // still penalty; the STOOD STILL line is now information only).
  const speed = d.parts.find((p) => p.id === 'speed')
  assert.equal(speed.earned, 20)
  assert.equal(d.exposure.aset, ROUND.duration)
  assert.equal(d.exposure.rset, 6.0)
  assert.ok(Math.abs(d.exposure.margin - 54) < 1e-6)
  assert.equal(d.exposure.sentence, 'You escaped 54.0 s before conditions became dangerous.')
  assert.equal(speed.note, d.exposure.sentence)
  assert.ok(d.total >= 90 && d.total <= 100, `total ${d.total}`)
  assert.equal(d.npc.summary, '3 of 4 coworkers reached safety')
  assert.equal(d.reason, 'You reached the assembly point.')
  // replay data
  assert.equal(d.replay.fire.length, 2)
  assert.deepEqual(d.replay.fire[1], { x: 4, y: 2, t: 3.5 })
  assert.equal(d.replay.smoke.length, 1)
  assert.ok(d.replay.path.length > 10)
  assert.ok(d.replay.timestamps.length >= 1)
  assert.equal(d.replay.timestamps[0].t, DEBRIEF.replay.timestampsEvery ?? DEBRIEF.replay.timestampEvery)
  assert.ok(Math.abs(d.route.actualLength - d.route.bestLength) < 1e-6)
  assert.equal(d.route.ratio, 1)
})

test('debrief: bad round — every checklist item MISSED, failed round earns 0 ESCAPED + SPEED', () => {
  const map = mapOf(
    [
      '####E####',
      '#.......#',
      '#..D.#..#',
      'E...L...#',
      '#.......#',
      '#.......#',
      '#########',
    ],
    {
      exits: [
        { id: 'A', x: 0, y: 3 },
        { id: 'B', x: 4, y: 0 },
      ],
      youAreHere: { x: 4, y: 5 },
    },
  )
  const assembly = placeAssemblyPoint(map, { blockedExitId: 'B' })
  const route = findBestRoute(map, { from: map.youAreHere, blockedExitId: 'B', assembly })
  const rl = createRunLog()
  rl.setNpcCount(4)
  rl.startAlarm(0)
  // never moved, stood in smoke the whole time, walked right up to the blocked exit
  feed(rl, [
    { t: 0.25, x: 4.5, z: 5.5, exposure: 0.7 },
    { t: 0.5, x: 4.5, z: 5.5, exposure: 0.7 },
    { t: 0.75, x: 4.5, z: 1.0, exposure: 0.7 },
    { t: 1.0, x: 4.5, z: 1.0, exposure: 0.7 },
  ])
  rl.update(0.25, 1.25, 4.5, 1.0, false, 0.5, 0.7, 1, false) // standing in smoke
  rl.doorOpened(2.0, false)
  rl.doorOpened(2.5, true) // hot door opened, never felt
  rl.liftEntered(3.0)
  rl.belongingsGrabbed(1.5)
  const result = {
    status: 'lost',
    endReason: 'lift',
    exitId: null,
    timeTaken: 12,
    breathLeft: 0.5,
    secondsInSmoke: 2,
  }
  const d = buildDebrief({
    map,
    blockedExitId: 'B',
    assembly,
    result,
    runLog: rl,
    bestRoute: route,
    hasBelongings: true,
    npcTotal: 4,
  })
  assert.equal(d.won, false)
  assert.equal(d.parts.find((p) => p.id === 'escaped').earned, 0)
  assert.equal(d.parts.find((p) => p.id === 'speed').earned, 0)
  assert.equal(d.parts.find((p) => p.id === 'breath').earned, 5)
  assert.equal(d.parts.find((p) => p.id === 'safety').earned, 0)
  for (const item of d.checklist) {
    assert.equal(item.status, 'missed', `${item.id} should be MISSED (${item.detail})`)
  }
  assert.equal(d.safety.done, 0)
  assert.equal(d.safety.applicable, 11)
  assert.equal(d.reason, 'You took the lift. Lifts can stop working or open onto the fire. Always use the stairs.')
  assert.ok(d.parts.find((p) => p.id === 'route').earned > 0)
  // a short path still gets full ROUTE credit (best / actual is capped at 1)
  assert.equal(d.parts.find((p) => p.id === 'route').earned, 15)
  assert.ok(d.total <= 20)
})

test('debrief: NOT APPLICABLE items are excluded from the safety score', () => {
  const assembly = placeAssemblyPoint(OPEN, { blockedExitId: 'B' })
  const route = findBestRoute(OPEN, { from: OPEN.youAreHere, blockedExitId: 'B', assembly })
  const rl = createRunLog()
  rl.setNpcCount(0)
  rl.startAlarm(0)
  rl.update(0.01, 0.5, 1.5, 1.5, false, 1, 0, 99, true)
  feed(rl, samplesAlong(route, 0.75))
  rl.exitReached(3.0, 'A')
  rl.assemblyReached(5.0)
  const d = buildDebrief({
    map: OPEN,
    blockedExitId: 'B',
    assembly,
    result: {
      status: 'won',
      endReason: 'reached-assembly',
      exitId: 'A',
      timeTaken: 10,
      breathLeft: 1,
      secondsInSmoke: 0,
    },
    runLog: rl,
    bestRoute: route,
    hasBelongings: false,
    npcTotal: 0,
  })
  const byId = Object.fromEntries(d.checklist.map((c) => [c.id, c]))
  for (const id of ['crouch', 'felt', 'hotDoor', 'closedBehind', 'lift', 'belongings', 'warned', 'crowd']) {
    assert.equal(byId[id].status, 'na', `${id} should be NOT APPLICABLE`)
  }
  for (const id of ['move', 'smokeRoute', 'assembly']) {
    assert.equal(byId[id].status, 'done', `${id} should be DONE`)
  }
  assert.equal(d.safety.applicable, 3)
  assert.equal(d.safety.done, 3)
  assert.equal(d.parts.find((p) => p.id === 'safety').earned, 15)
  assert.equal(d.npc.summary, null)
})

test('debrief: checklist N/A vs MISSED edge cases from synthetic recorder data', () => {
  const base = {
    map: TINY,
    blockedExitId: 'B',
    result: { status: 'won', endReason: 'reached-assembly', exitId: 'A', timeTaken: 10, breathLeft: 1, secondsInSmoke: 0 },
    hasBelongings: true,
    npcTotal: 4,
  }
  const run = (mutate) => {
    const rl = createRunLog()
    rl.setNpcCount(4)
    rl.startAlarm(0)
    feed(rl, [
      { t: 0.25, x: 4.5, z: 5.5 },
      { t: 0.5, x: 4.5, z: 5.5 },
    ])
    mutate(rl)
    const items = buildChecklist({ ...base, runLog: rl })
    return Object.fromEntries(items.map((c) => [c.id, c]))
  }

  // never moved -> move MISSED; shout with nobody alerted -> warned MISSED; re-entered -> assembly MISSED
  let byId = run((rl) => {
    rl.shout(1)
    rl.markReEntered()
  })
  assert.equal(byId.move.status, 'missed')
  assert.equal(byId.warned.status, 'missed')
  assert.equal(byId.assembly.status, 'missed')
  assert.equal(byId.felt.status, 'na', 'opened no doors -> N/A')
  assert.equal(byId.closedBehind.status, 'na')
  assert.equal(byId.crouch.status, 'na', 'never in smoke -> N/A')

  // felt doors but never closed one behind -> felt DONE, closedBehind MISSED
  byId = run((rl) => {
    rl.doorFelt(1)
    rl.doorOpened(1.1, false)
  })
  assert.equal(byId.felt.status, 'done')
  assert.equal(byId.hotDoor.status, 'done')
  assert.equal(byId.closedBehind.status, 'missed')

  // slow start (over quickMoveSeconds) -> move MISSED
  byId = run((rl) => {
    rl.update(0.01, 2.5, 4.5, 5.5, false, 1, 0, 99, true)
  })
  assert.equal(byId.move.status, 'missed')
  assert.match(byId.move.detail, /2\.5/)

  // crouched less than half the smoke time -> MISSED
  byId = run((rl) => {
    rl.update(1.0, 1.0, 4.5, 5.5, true, 1, 0.6, 99, false) // 1 s crouched (dt 1 → 4 samples)
    rl.update(2.0, 2.0, 4.5, 5.5, false, 1, 0.6, 99, false) // 2 s standing
  })
  assert.equal(byId.crouch.status, 'missed')
  assert.match(byId.crouch.detail, /Crouched 1\.0 s, stood 2\.0 s/)

  // blocked exit far from seat -> crowd N/A (OPEN map, blocked exit B at (29,8), seat (1,1))
  const rl2 = createRunLog()
  rl2.startAlarm(0)
  const openItems = buildChecklist({
    map: OPEN,
    blockedExitId: 'B',
    result: base.result,
    runLog: rl2,
    hasBelongings: false,
    npcTotal: 0,
  })
  assert.equal(openItems.find((c) => c.id === 'crowd').status, 'na')
})

test('debrief: STOOD STILL line is information only; SPEED comes from the ASET/RSET margin', () => {
  const assembly = placeAssemblyPoint(OPEN, { blockedExitId: 'B' })
  const route = findBestRoute(OPEN, { from: OPEN.youAreHere, blockedExitId: 'B', assembly })
  const rl = createRunLog()
  rl.startAlarm(0)
  rl.update(0.01, 8, 1.5, 1.5, false, 1, 0, 99, true) // stood still 8 s
  feed(rl, samplesAlong(route, 8.25))
  rl.exitReached(28, 'A')
  rl.assemblyReached(30)
  const d = buildDebrief({
    map: OPEN,
    blockedExitId: 'B',
    assembly,
    result: {
      status: 'won',
      endReason: 'reached-assembly',
      exitId: 'A',
      timeTaken: 30,
      breathLeft: 0.5,
      secondsInSmoke: 0,
    },
    runLog: rl,
    bestRoute: route,
    hasBelongings: false,
    npcTotal: 0,
  })
  const speed = d.parts.find((p) => p.id === 'speed')
  // mechanics 5: no dose -> ASET 60 s, RSET 30.0 s, margin 30 s = 0.5 * ASET -> full 20
  assert.equal(speed.earned, 20)
  assert.equal(speed.subnote, 'STOOD STILL FOR 8.0 s', 'no points deducted any more')
  assert.equal(d.exposure.aset, ROUND.duration)
  assert.equal(d.exposure.rset, 30)
  assert.equal(d.checklist.find((c) => c.id === 'move').status, 'missed')
})

test('debrief: actual path length follows the recorded samples from the seat', () => {
  const rl = createRunLog()
  feed(rl, [
    { t: 0.25, x: 2.5, z: 1.5 }, // 1 cell east of seat (1.5,1.5)
    { t: 0.5, x: 2.5, z: 3.5 }, // 2 cells south
  ])
  assert.ok(Math.abs(actualPathLength(rl, { x: 1, y: 1 }) - 3) < 1e-6)
  assert.equal(actualPathLength(createRunLog(), { x: 1, y: 1 }), 0)
})

test('runLog: fire/smoke timeline events + npc count are recorded and cleared by reset', () => {
  const rl = createRunLog()
  rl.setNpcCount(5)
  rl.fireIgnited(3, 4, 0)
  rl.fireIgnited(3, 5, 3.5)
  rl.smokeReached(3, 4, 1.2)
  const ev = rl.events
  assert.equal(ev.npcTotal, 5)
  assert.equal(ev.fireCells, 2)
  assert.equal(ev.fireCellX[1], 3)
  assert.equal(ev.fireCellY[1], 5)
  assert.equal(ev.fireCellTime[1], 3.5)
  assert.equal(ev.smokeCells, 1)
  assert.equal(ev.smokeCellX[0], 3)
  assert.equal(ev.smokeCellY[0], 4)
  assert.ok(Math.abs(ev.smokeCellTime[0] - 1.2) < 1e-6)
  rl.reset()
  assert.equal(ev.npcTotal, 0)
  assert.equal(ev.fireCells, 0)
  assert.equal(ev.smokeCells, 0)
})

test('debrief: reasonText covers every ending', () => {
  assert.equal(reasonText({ endReason: 'reached-assembly' }), 'You reached the assembly point.')
  assert.equal(reasonText({ endReason: 're-entered' }), 'You went back into the building.')
  assert.match(reasonText({ endReason: 'lift' }), /took the lift/)
  assert.equal(reasonText({ endReason: 'burned' }), 'Fire reached you.')
  assert.equal(reasonText({ endReason: 'no-breath' }), 'You ran out of breath in the smoke.')
  assert.equal(reasonText({ endReason: 'time-up' }), 'Time ran out.')
})
