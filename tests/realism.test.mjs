// Node tests for V1 realism: zones, alarm sounder placement, emergency
// lighting delays, static escape-path guidance, sprinklers + fire.js
// suppression hook, run recorder events, debrief tips and audio helpers.
// Run with: npm test

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DEBRIEF, REALISM } from '../src/game/constants.js'
import {
  EmergencyLighting,
  RealismSystem,
  SprinklerSystem,
  buildZones,
  closedDoorsBetween,
  computeGuidance,
  createRealismSystem,
  nearestActiveHeadDistance,
  nearestSounderInfo,
  placeEmergencyLights,
  placeSounders,
} from '../src/game/realism.js'
import { createFireSim, findUsualExit } from '../src/game/fire.js'
import { createSmokeSim } from '../src/game/smoke.js'
import { createDoors } from '../src/game/doors.js'
import { createRunLog } from '../src/game/runLog.js'
import { buildDebrief } from '../src/game/debrief.js'
import { alarmBurstEnvelope, alarmToneParams } from '../src/game/audio.js'

const readMap = (url) => JSON.parse(readFileSync(url, 'utf8'))
const office1 = readMap(new URL('../src/maps/office1.json', import.meta.url))
const school1 = readMap(new URL('../src/maps/school1.json', import.meta.url))
const hostel1 = readMap(new URL('../src/maps/hostel1.json', import.meta.url))
const example1 = readMap(new URL('../public/examples/1.map.json', import.meta.url))
const example2 = readMap(new URL('../public/examples/2.map.json', import.meta.url))
const example3 = readMap(new URL('../public/examples/3.map.json', import.meta.url))
const ALL_MAPS = [
  ['office1', office1],
  ['school1', school1],
  ['hostel1', hostel1],
  ['example1', example1],
  ['example2', example2],
  ['example3', example3],
]

const mapOf = (rows, extra = {}) => ({
  width: rows[0].length,
  height: rows.length,
  cells: rows,
  legend: { '#': 'wall', '.': 'floor', D: 'door', E: 'exit', L: 'lift', S: 'stairs' },
  exits: [],
  youAreHere: { x: 1, y: 1 },
  ...extra,
})

// Two rooms joined by a door at (3,2) plus an exit at the top of room B.
const TWO_ROOM = [
  '#########',
  '#...D...#',
  '#...D..E#',
  '#########',
]

// A 12x9 open hall with one exit at the top (6,0): fire starts at (6,1).
const HALL = [
  '############',
  '#..........#',
  '#..........#',
  '#..........#',
  '#..........#',
  '#..........#',
  '#..........#',
  '#..........#',
  '############',
]

function seededRng(seed = 12345) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

test('realism: tunables are sane and the sprinkler table is a game assumption', () => {
  assert.equal(REALISM.defaultOn, true)
  assert.ok(REALISM.storageKey.length > 0)
  assert.ok(REALISM.alarm.strobeHz > 0 && REALISM.alarm.strobeHz <= 2, 'strobe never faster than 2 Hz')
  assert.ok(REALISM.alarm.corridorSpacing >= 10 && REALISM.alarm.corridorSpacing <= 12)
  assert.equal(REALISM.sprinkler.byBuildingType.office, true)
  assert.equal(REALISM.sprinkler.byBuildingType.school, true)
  assert.equal(REALISM.sprinkler.byBuildingType.hostel, false)
  assert.ok(REALISM.sprinkler.fireGrowthFactor > 0 && REALISM.sprinkler.fireGrowthFactor < 1)
  assert.ok(REALISM.strings.paCaption.includes('A fire has been reported'))
  assert.ok(REALISM.strings.debriefTips.lighting.includes('Emergency lighting'))
  assert.ok(REALISM.strings.debriefTips.exitSigns.includes('Exit signs show the planned route'))
})

test('realism: zones separate rooms by door cells and classify corridors', () => {
  const map = mapOf(TWO_ROOM, { exits: [{ id: 'A', x: 7, y: 2 }] })
  const z = buildZones(map)
  assert.equal(z.zones.length, 2, 'two rooms split by the door column')
  const zA = z.zoneAt[1 * map.width + 1]
  const zB = z.zoneAt[1 * map.width + 5]
  assert.ok(zA >= 0 && zB >= 0 && zA !== zB)
  // door cell joins an adjacent zone
  assert.ok(z.zoneAt[1 * map.width + 4] >= 0)

  // a long thin corridor is a corridor; a square room is not
  const corr = mapOf(['#######', '#.....#', '#######'])
  const zc = buildZones(corr)
  assert.equal(zc.zones[0].corridor, true)
  const room = mapOf(['#####', '#...#', '#...#', '#...#', '#####'])
  assert.equal(buildZones(room).zones[0].corridor, false)
})

test('realism: sounder-strobes are placed in corridors and big rooms, deterministically', () => {
  const a = placeSounders(office1)
  const b = placeSounders(office1)
  assert.deepEqual(a, b, 'deterministic placement')
  assert.ok(a.length > 0)
  const zi = buildZones(office1)
  // every sounder sits on a zone cell
  for (const s of a) {
    assert.ok(zi.zoneAt[s.y * office1.width + s.x] >= 0)
    assert.ok(s.py < 3 && s.py > 2.8, 'ceiling mounted')
  }
  // a small room below roomMinArea gets none; a big room gets at least one
  const small = mapOf(['#####', '#...#', '#...#', '#...#', '#####'])
  assert.equal(placeSounders(small).length, 0)
  const bigRows = ['#########']
  for (let i = 0; i < 7; i++) bigRows.push('#.......#')
  bigRows.push('#########')
  const big = mapOf(bigRows)
  assert.ok(placeSounders(big).length >= 1)

  // a 40-cell corridor gets about one sounder per 10–12 cells
  const rows = ['#'.repeat(42)]
  for (let i = 0; i < 3; i++) rows.push('#' + '.'.repeat(40) + '#')
  rows.push('#'.repeat(42))
  const corridorMap = mapOf(rows)
  const s = placeSounders(corridorMap)
  assert.ok(s.length >= 3 && s.length <= 5, `40-cell corridor sounders: ${s.length}`)
})

test('realism: emergency lighting triggers per zone after a seeded delay, flickers then goes dark', () => {
  const map = mapOf(TWO_ROOM, { exits: [{ id: 'A', x: 7, y: 2 }] })
  const zi = buildZones(map)
  const fire = createFireSim(map, { usualExit: map.exits[0] })
  const el1 = new EmergencyLighting(map, zi, { seed: 7 })
  const el2 = new EmergencyLighting(map, zi, { seed: 7 })
  assert.deepEqual(
    el1.zones.map((z) => z.delay),
    el2.zones.map((z) => z.delay),
    'delays are seeded/deterministic',
  )
  const fireZone = zi.zoneAt[fire.burning[0].y * map.width + fire.burning[0].x]
  const otherZone = el1.zones.find((z) => z.id !== fireZone).id

  // not dark immediately: delay then flicker, then off
  el1.update(0.05, { fire, smoke: null })
  assert.equal(el1.zones[fireZone].triggered, true)
  assert.equal(el1.zoneOff[fireZone], 1, 'still normal during the delay')
  const delay = el1.zones[fireZone].delay
  el1.update(delay + 0.05, { fire, smoke: null })
  assert.ok(el1.zoneOff[fireZone] < 1 && el1.zoneOff[fireZone] >= 0, 'flickering')
  assert.equal(el1.events.length, 0, 'not dark yet')
  el1.update(REALISM.emergency.flickerSeconds + 0.1, { fire, smoke: null })
  assert.equal(el1.zoneOff[fireZone], 0, 'zone power is off')
  assert.equal(el1.events.length, 1, 'one power-cut event')
  assert.equal(el1.events[0].zone, fireZone)
  assert.equal(el1.zoneOff[otherZone], 1, 'far zone stays lit')

  el1.reset()
  assert.equal(el1.zoneOff[fireZone], 1)
  assert.equal(el1.darkenedCount, 0)
})

test('realism: emergency lighting also triggers on heavy smoke', () => {
  const map = mapOf(TWO_ROOM, { exits: [{ id: 'A', x: 7, y: 2 }] })
  const zi = buildZones(map)
  const smoke = createSmokeSim(map)
  const smokeZone = zi.zoneAt[1 * map.width + 5]
  smoke.concentration[1 * map.width + 5] = REALISM.emergency.smokeThreshold + 0.05
  const el = new EmergencyLighting(map, zi, { seed: 3 })
  el.update(0.05, { fire: null, smoke })
  assert.equal(el.zones[smokeZone].triggered, true)
})

test('realism: static guidance follows the original plan (even to the blocked exit)', () => {
  const map = mapOf(TWO_ROOM, { exits: [{ id: 'A', x: 7, y: 2 }] })
  const zi = buildZones(map)
  const g = computeGuidance(map, zi)
  // cell (1,1) points right (dx +1) toward the exit at (7,2) through the door
  const strip = g.strips.find((s) => s.cellX === 1 && s.cellY === 1)
  assert.ok(strip, 'floor strip exists')
  const sd = g.dist[strip.cellY * map.width + strip.cellX]
  const snd = g.dist[(strip.cellY + strip.dy) * map.width + (strip.cellX + strip.dx)]
  assert.equal(snd, sd - 1, 'strip points one step closer to the exit')
  assert.ok(Number.isFinite(strip.yaw), 'strip yaw is finite')
  assert.ok(Math.abs(-Math.sin(strip.yaw) - strip.dx) < 1e-9)
  assert.ok(Math.abs(-Math.cos(strip.yaw) - strip.dy) < 1e-9)
  assert.equal(g.dist[2 * map.width + 7], 0, 'exit distance 0')

  // corridor map with TWO exits; guidance ignores a "blocked" exit on purpose:
  // computeGuidance has no blocked parameter at all
  const rows = ['#'.repeat(14)]
  for (let i = 0; i < 3; i++) rows.push('#' + '.'.repeat(12) + '#')
  rows.push('#'.repeat(14))
  const corr = mapOf(rows, {
    exits: [
      { id: 'A', x: 0, y: 1 },
      { id: 'B', x: 13, y: 1 },
    ],
  })
  const cg = computeGuidance(corr)
  assert.ok(cg.strips.length > 0)
  assert.ok(cg.doorMarkers.length === 0)
  const mid = cg.strips.find((s) => s.cellX === 6 && s.cellY === 1)
  assert.ok(mid, 'corridor cell has a strip')
  // nearest exit from the middle is the one the static plan says (tie -> A)
  const idx = mid.cellY * corr.width + mid.cellX
  assert.equal(cg.exits[cg.exitIndex[idx]].id, 'A')
  // every strip points to a neighbour one step closer to its nearest exit
  for (const s of cg.strips) {
    const d = cg.dist[s.cellY * corr.width + s.cellX]
    const nd = cg.dist[(s.cellY + s.dy) * corr.width + (s.cellX + s.dx)]
    assert.equal(nd, d - 1)
  }

  // door markers appear at doors
  const dm = computeGuidance(office1)
  assert.ok(dm.doorMarkers.length > 0)
})

test('realism: sprinklers follow the building-type table and cover cells', () => {
  assert.equal(new SprinklerSystem(office1, undefined, { buildingType: 'office' }).enabled, true)
  assert.equal(new SprinklerSystem(school1, undefined, { buildingType: 'school' }).enabled, true)
  const hostel = new SprinklerSystem(hostel1, undefined, { buildingType: 'hostel' })
  assert.equal(hostel.enabled, false)
  assert.equal(hostel.heads.length, 0)
  const sys = createRealismSystem(office1, { buildingType: 'office', seed: 5 })
  assert.ok(sys.sprinklers.heads.length > 5)
  for (const h of sys.sprinklers.heads) {
    assert.ok(h.cover.length >= 1)
    assert.ok(h.cover.includes(h.y * office1.width + h.x), 'head covers its own cell')
  }
})

test('realism: a sprinkler head opens only after the hot threshold holds for a few seconds', () => {
  const sys = createRealismSystem(office1, { buildingType: 'office', seed: 5 })
  const spr = sys.sprinklers
  const head = spr.heads[0]
  const fire = createFireSim(office1, { usualExit: { id: 'X', x: 0, y: 0 } })
  fire.burning = []
  fire.burningSet.clear()
  fire.ignite(head.x, head.y)
  const smoke = createSmokeSim(office1)
  const dt = 0.1
  const steps = Math.round((REALISM.sprinkler.activateSeconds - 0.5) / dt)
  for (let i = 0; i < steps; i++) spr.update(dt, { fire, smoke, time: i * dt })
  assert.equal(head.active, false, 'not open before the hold time')
  let opened = false
  let sawEvent = false
  for (let i = 0; i < 12; i++) {
    spr.update(dt, { fire, smoke, time: 5 + i * dt })
    if (spr.events.length > 0) sawEvent = true
    if (head.active) opened = true
  }
  assert.equal(opened, true, 'opens after the hold time')
  assert.equal(sawEvent, true, 'activation event emitted on the opening update')
  assert.equal(spr.activeCount, 1)
  assert.ok(Math.abs(spr.suppressor.factorAt(head.x, head.y) - REALISM.sprinkler.fireGrowthFactor) < 1e-6)
  assert.equal(spr.suppressor.factorAt(0, 0), 1, 'uncovered cell normal')
})

test('realism: suppression slows fire growth but never extinguishes it (same seed deterministic)', () => {
  const map = mapOf(HALL, { exits: [{ id: 'A', x: 6, y: 0 }] })
  const usualExit = map.exits[0]
  const run = (suppressed, seed = 99, seconds = 40) => {
    const sim = createFireSim(map, { usualExit, rng: seededRng(seed) })
    if (suppressed) {
      sim.setSuppression({ factorAt: () => REALISM.sprinkler.fireGrowthFactor })
    }
    const dt = 0.1
    for (let i = 0; i < seconds / dt; i++) sim.step(dt)
    return sim.burning.map((c) => `${c.x},${c.y}`)
  }
  const free = run(false)
  const slow = run(true)
  assert.ok(slow.length < free.length, `suppressed ${slow.length} < free ${free.length} cells`)
  assert.ok(slow.length > 1, 'fire still grows under sprinklers')
  // determinism with the same seed
  assert.deepEqual(run(true, 99), slow)
  assert.deepEqual(run(false, 99), free)
  // never extinguished: keeps growing over a long time
  const long = run(true, 99, 160)
  assert.ok(long.length > slow.length, 'still grows over time')
})

test('realism: smoke still spreads while sprinklers are active, and the hot layer cools', () => {
  const sys = createRealismSystem(office1, { buildingType: 'office', seed: 5 })
  const spr = sys.sprinklers
  const head = spr.heads[0]
  const fire = createFireSim(office1, { usualExit: { id: 'X', x: 0, y: 0 } })
  fire.burning = []
  fire.burningSet.clear()
  fire.ignite(head.x, head.y)
  const smoke = createSmokeSim(office1)
  const dt = 0.1
  for (let i = 0; i < 80; i++) {
    spr.update(dt, { fire, smoke, time: i * dt })
    smoke.step(dt, fire.burning)
  }
  assert.equal(head.active, true)
  // smoke spreads out of the burning cell
  const smoky = smoke.smokyCells.length
  assert.ok(smoky > 1, `smoke spreads (${smoky} smoky cells)`)
  // cool the hot layer: layerBottom rises under an active head vs no cooling
  const smoke2 = createSmokeSim(office1)
  const idx = head.cover[0]
  smoke2.concentration[idx] = 0.8
  smoke2.layerBottom[idx] = 0.6
  const before = smoke2.layerBottom[idx]
  spr.update(1.0, { fire: null, smoke: smoke2, time: 100 })
  assert.ok(smoke2.layerBottom[idx] > before, 'hot layer bottom rises (cooler)')
  assert.ok(smoke2.layerBottom[idx] <= 3.0)
})

test('realism: reset clears sprinklers, suppression grid and emergency state', () => {
  const sys = createRealismSystem(office1, { buildingType: 'office', seed: 5 })
  const head = sys.sprinklers.heads[0]
  sys.sprinklers.activate(head, 1)
  assert.equal(sys.sprinklers.activeCount, 1)
  assert.ok(sys.suppressor.factorAt(head.x, head.y) < 1)
  sys.emergency.trigger(0)
  sys.emergency.update(10, {})
  sys.reset()
  assert.equal(sys.sprinklers.activeCount, 0)
  assert.equal(sys.suppressor.factorAt(head.x, head.y), 1)
  assert.equal(sys.emergency.darkenedCount, 0)
})

test('realism: run recorder stores zone-dark and sprinkler events and reset clears them', () => {
  const log = createRunLog()
  log.zoneDarkened()
  log.sprinklerActivated(3, 4, 12.5)
  log.sprinklerActivated(5, 6, 14)
  assert.equal(log.events.zonesDarkened, 1)
  assert.equal(log.events.sprinklersActivated, 2)
  assert.equal(log.events.sprinklerX[0], 3)
  assert.equal(log.events.sprinklerY[1], 6)
  assert.equal(log.events.sprinklerTimes[0], 12.5)
  log.reset()
  assert.equal(log.events.zonesDarkened, 0)
  assert.equal(log.events.sprinklersActivated, 0)
})

test('realism: debrief tips appear only when relevant and realism is on', () => {
  const map = office1
  const usual = findUsualExit(map, map.youAreHere)
  const runLog = createRunLog()
  runLog.startAlarm(0)
  runLog.update(0.25, 1, 1.5, 1.5, false, 1, 0, 99, true)
  runLog.zoneDarkened()
  runLog.sprinklerActivated(4, 4, 3.5)
  const base = {
    map,
    blockedExitId: usual.id,
    assembly: { x: 0, y: 0 },
    result: { status: 'won', endReason: 'reached-assembly', exitId: 'A', timeTaken: 10, breathLeft: 0.8, secondsInSmoke: 0 },
    runLog,
    bestRoute: null,
  }
  const on = buildDebrief({ ...base, realism: true })
  assert.equal(on.tips.items.length, 2)
  assert.ok(on.tips.items[0].includes('Emergency lighting'))
  assert.ok(on.tips.items[1].includes('Exit signs'))
  assert.equal(on.replay.sprinklers.length, 1)
  assert.equal(on.replay.sprinklers[0].t, 3.5)

  const noDark = createRunLog()
  noDark.startAlarm(0)
  const onlySign = buildDebrief({ ...base, runLog: noDark, realism: true })
  assert.equal(onlySign.tips.items.length, 1)
  assert.ok(onlySign.tips.items[0].includes('Exit signs'))

  const off = buildDebrief({ ...base, realism: false })
  assert.equal(off.tips, null)
})

test('realism: audio helpers — three bursts then a pause, distance and doors muffle', () => {
  const A = REALISM.audio.alarm
  const cycle = A.bursts * A.burstSeconds + (A.bursts - 1) * A.gapSeconds + A.pauseSeconds
  let on = 0
  let off = 0
  for (let t = 0; t < cycle; t += 0.005) {
    if (alarmBurstEnvelope(t) > 0.5) on += 1
    else off += 1
  }
  const expectedOn = (A.bursts * A.burstSeconds) / 0.005
  assert.ok(Math.abs(on - expectedOn) <= 2, `three bursts on: ${on} vs ${expectedOn}`)
  assert.ok(off > 0)
  // repeats every cycle
  assert.equal(alarmBurstEnvelope(0.05), alarmBurstEnvelope(cycle + 0.05))

  const near = alarmToneParams(0, 0, 0)
  const far = alarmToneParams(A.audibleDistance, 0, 0)
  const door = alarmToneParams(0, 1, 0)
  assert.ok(far.cutoff < near.cutoff && far.gain < near.gain, 'distance muffles')
  assert.ok(door.cutoff < near.cutoff && door.gain < near.gain, 'closed doors muffle')
  assert.ok(alarmToneParams(0, 0, 1).gain < near.gain, 'outdoors quieter')
})

test('realism: helpers — nearest sounder, closed doors between, nearest active head', () => {
  const map = mapOf(TWO_ROOM, { exits: [{ id: 'A', x: 7, y: 2 }] })
  const doors = createDoors(map, { x: 0, y: 0 }) // no seat room: all doors closed
  const sounders = [{ cx: 7.5, cz: 1.5 }, { cx: 1.5, cz: 1.5 }]
  const info = nearestSounderInfo(sounders, 1.5, 1.5, map, doors)
  assert.ok(Math.abs(info.dist - 0) < 1e-6)
  const across = closedDoorsBetween(map, doors, 1.5, 1.5, 7.5, 1.5)
  assert.equal(across, 1, 'one closed door cell crossed')
  const heads = [
    { cx: 2, cz: 2, active: false },
    { cx: 5, cz: 5, active: true },
  ]
  assert.ok(Math.abs(nearestActiveHeadDistance(heads, 5, 5) - 0) < 1e-6)
  assert.equal(nearestActiveHeadDistance([], 0, 0), Infinity)
})

test('realism: all six maps (3 samples + 3 pre-traced examples) build sane systems deterministically', () => {
  for (const [name, map] of ALL_MAPS) {
    const bt = map.buildingType || 'auto'
    const a = createRealismSystem(map, { buildingType: bt, seed: 11 })
    const b = createRealismSystem(map, { buildingType: bt, seed: 11 })
    assert.ok(a.sounders.length > 0, `${name}: sounders`)
    assert.ok(a.emergencyLights.length > 0, `${name}: emergency lights`)
    assert.ok(a.guidance.strips.length > 0, `${name}: floor strips`)
    assert.ok(a.guidance.doorMarkers.length > 0, `${name}: door markers`)
    assert.deepEqual(a.sounders, b.sounders, `${name}: deterministic sounders`)
    assert.deepEqual(a.guidance.strips, b.guidance.strips, `${name}: deterministic guidance`)
    assert.deepEqual(
      a.sprinklers.heads.map((h) => [h.x, h.y, h.cover.length]),
      b.sprinklers.heads.map((h) => [h.x, h.y, h.cover.length]),
      `${name}: deterministic sprinkler heads`,
    )
    assert.deepEqual(
      a.emergency.zones.map((z) => z.delay),
      b.emergency.zones.map((z) => z.delay),
      `${name}: deterministic emergency delays`,
    )
    assert.equal(a.sprinklers.enabled, bt !== 'hostel', `${name}: sprinkler table`)
    if (a.sprinklers.enabled) assert.ok(a.sprinklers.heads.length > 0, `${name}: heads`)

    // run 5 s of real sims with the realism system + fire hook
    const usual = findUsualExit(map, map.youAreHere)
    const fire = createFireSim(map, { usualExit: usual, rng: seededRng(7) })
    const smoke = createSmokeSim(map)
    fire.setSuppression(a.suppressor)
    const before = smoke.smokyCells.length
    for (let i = 0; i < 50; i++) {
      fire.step(0.1)
      smoke.step(0.1, fire.burning)
      a.update(0.1, { fire, smoke, time: i * 0.1 })
    }
    assert.ok(fire.burning.length > 0, `${name}: fire still burns`)
    assert.ok(smoke.smokyCells.length > before, `${name}: smoke still spreads`)
  }
})
