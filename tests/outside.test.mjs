// Node tests for mechanics 2: outdoor area, assembly point, stay-out rule.
// Covers round phase transitions, deterministic assembly placement, outdoor
// reachability from every exit, fire/smoke ignoring outdoor cells, outdoor
// collision and the run recorder's exit / assembly / re-entry events.
// Run with: npm test

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { OUTSIDE } from '../src/game/constants.js'
import { Round } from '../src/game/round.js'
import {
  outsideBounds,
  isOutsideArea,
  isFenceCell,
  isOutdoorWalkable,
  placeAssemblyPoint,
  outdoorWalkDistance,
  exitSide,
} from '../src/game/outside.js'
import { createFireSim, findUsualExit } from '../src/game/fire.js'
import { createSmokeSim } from '../src/game/smoke.js'
import { isSolid, circleHitsSolid, moveWithCollision } from '../src/game/collision.js'
import { createRunLog } from '../src/game/runLog.js'
import { seatsOf } from '../src/maps/seats.js'

const readJson = (url) => JSON.parse(readFileSync(url, 'utf8'))

const MAPS = [
  ['office1', readJson(new URL('../src/maps/office1.json', import.meta.url))],
  ['school1', readJson(new URL('../src/maps/school1.json', import.meta.url))],
  ['hostel1', readJson(new URL('../src/maps/hostel1.json', import.meta.url))],
  ['example1', readJson(new URL('../public/examples/1.map.json', import.meta.url))],
  ['example2', readJson(new URL('../public/examples/2.map.json', import.meta.url))],
  ['example3', readJson(new URL('../public/examples/3.map.json', import.meta.url))],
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

// ---------------------------------------------------------------------------
// round phase transitions
// ---------------------------------------------------------------------------

test('round: reaching an exit starts the outside phase and does not win; the assembly point wins', () => {
  const round = new Round()
  assert.equal(round.phase, 'inside')
  round.update(0.1, {})
  assert.equal(round.status, 'playing')

  round.reachExit()
  assert.equal(round.phase, 'outside')
  assert.equal(round.status, 'playing')
  assert.equal(round.endReason, null)

  // calling reachExit again while outside changes nothing
  round.reachExit()
  assert.equal(round.status, 'playing')

  round.update(0.5, {})
  assert.equal(round.status, 'playing', 'timer keeps running outside')
  assert.ok(round.elapsed > 0.5, `elapsed keeps counting: ${round.elapsed}`)

  round.reachAssembly()
  assert.equal(round.status, 'won')
  assert.equal(round.endReason, 'reached-assembly')
})

test('round: assembly before exiting does nothing; re-entering before exiting does nothing', () => {
  const round = new Round()
  round.reachAssembly()
  assert.equal(round.status, 'playing')
  assert.equal(round.endReason, null)
  round.reenter()
  assert.equal(round.status, 'playing')
  assert.equal(round.endReason, null)
  assert.equal(round.phase, 'inside')
})

test('round: outside then re-enter fails with re-entered', () => {
  const round = new Round()
  round.reachExit()
  round.update(0.2, {})
  round.reenter()
  assert.equal(round.status, 'lost')
  assert.equal(round.endReason, 're-entered')
})

test('round: time-up outside still ends the round with time-up', () => {
  const round = new Round()
  round.reachExit()
  round.update(60, {})
  assert.equal(round.status, 'lost')
  assert.equal(round.endReason, 'time-up')
  // and once ended, the assembly point cannot win it back
  round.reachAssembly()
  assert.equal(round.status, 'lost')
  assert.equal(round.endReason, 'time-up')
})

test('round: reset returns to the inside phase with a clean status', () => {
  const round = new Round()
  round.reachExit()
  round.reachAssembly()
  round.reset()
  assert.equal(round.phase, 'inside')
  assert.equal(round.status, 'playing')
  assert.equal(round.endReason, null)
  assert.equal(round.timeLeft, 60)
})

// ---------------------------------------------------------------------------
// assembly placement
// ---------------------------------------------------------------------------

test('outside: assembly placement is deterministic, in range, not at the blocked exit, reachable from every exit', () => {
  for (const [name, map] of MAPS) {
    const seats = seatsOf(map)
    for (const seat of seats) {
      const usual = findUsualExit(map, seat)
      assert.ok(usual, `${name} seat (${seat.x},${seat.y}) has a usual exit`)
      const a = placeAssemblyPoint(map, { blockedExitId: usual.id })
      const b = placeAssemblyPoint(map, { blockedExitId: usual.id })
      assert.deepEqual(a, b, `${name} seat (${seat.x},${seat.y}): deterministic`)

      // within range of the building edge (8..12 cells)
      const distFromEdge = a.distanceFromEdge
      assert.ok(
        distFromEdge >= OUTSIDE.assembly.minDistance && distFromEdge <= OUTSIDE.assembly.maxDistance,
        `${name} seat (${seat.x},${seat.y}): distance from edge ${distFromEdge}`,
      )
      // sits on an outdoor walkable cell, inside the margin, not on the fence
      assert.equal(isOutdoorWalkable(map, a.x, a.y), true, `${name}: assembly cell is outdoor walkable`)
      assert.equal(isOutsideArea(map, a.x, a.y), true)
      assert.equal(isFenceCell(map, a.x, a.y), false)

      // not directly outside the blocked usual exit
      const blockedSide = exitSide(map, usual)
      const blockedDist = Math.hypot(a.worldX - (usual.x + 0.5), a.worldZ - (usual.y + 0.5))
      assert.ok(
        a.side !== blockedSide || blockedDist >= OUTSIDE.assembly.blockedClearance,
        `${name} seat (${seat.x},${seat.y}): assembly on blocked side ${blockedSide} too close (${blockedDist.toFixed(1)})`,
      )
      assert.ok(
        blockedDist >= OUTSIDE.assembly.blockedClearance,
        `${name} seat (${seat.x},${seat.y}): too close to blocked exit (${blockedDist.toFixed(1)} cells)`,
      )

      // reachable from EVERY exit by walking outdoors, never crossing the building
      for (const exit of map.exits) {
        const walk = outdoorWalkDistance(map, exit, a)
        assert.notEqual(walk, null, `${name} seat (${seat.x},${seat.y}): exit ${exit.id} cannot reach assembly outdoors`)
        assert.ok(walk > 0)
        const straight = Math.hypot(a.worldX - (exit.x + 0.5), a.worldZ - (exit.y + 0.5))
        if (exit.id === usual.id) {
          console.log(
            `  ${name} seat (${seat.x},${seat.y}) blocked ${usual.id}: assembly (${a.x},${a.y}) side ${a.side}, ` +
              `${distFromEdge.toFixed(1)} from edge; outdoor walk from every exit: ` +
              map.exits
                .map((e) => {
                  const w = outdoorWalkDistance(map, e, a)
                  const s = Math.hypot(a.worldX - (e.x + 0.5), a.worldZ - (e.y + 0.5))
                  return `${e.id} walk ${w} / straight ${s.toFixed(1)}`
                })
                .join(', '),
          )
        }
        assert.ok(straight > 0)
      }
    }
  }
})

test('outside: placement prefers the side of the exit named by assemblyPoint.near when it is not blocked', () => {
  // office1 seat 0 (24,6): usual exit B south (blocked); near names A (north)
  const office = MAPS[0][1]
  const officeA = placeAssemblyPoint(office, { blockedExitId: 'B' })
  assert.equal(officeA.side, 'north')
  // office1 seat 1 (4,6): usual exit A north (blocked); hint names A, so fall back off north
  const officeB = placeAssemblyPoint(office, { blockedExitId: 'A' })
  assert.notEqual(officeB.side, 'north')

  // school1 seat 0 (15,4): usual exit C north (blocked); near names A (west)
  const school = MAPS[1][1]
  const schoolA = placeAssemblyPoint(school, { blockedExitId: 'C' })
  assert.equal(schoolA.side, 'west')

  // hostel1 seat 1 (21,16): usual exit B east (blocked); near names A (west)
  const hostel = MAPS[2][1]
  const hostelB = placeAssemblyPoint(hostel, { blockedExitId: 'B' })
  assert.equal(hostelB.side, 'west')
})

test('outside: with no hint, placement picks the side with the most free space', () => {
  const map = mapOf(
    [
      '########',
      '#......#',
      '#......#',
      '#......#',
      '########',
    ],
    {
      exits: [
        { id: 'A', x: 0, y: 2 },
        { id: 'B', x: 7, y: 2 },
      ],
    },
  )
  // width 8 > height 5 → north/south sides have the most outdoor free space
  const a = placeAssemblyPoint(map, { blockedExitId: 'A' })
  assert.ok(a.side === 'north' || a.side === 'south', `side ${a.side}`)
  const b = placeAssemblyPoint(map, { blockedExitId: 'B' })
  assert.ok(b.side === 'north' || b.side === 'south', `side ${b.side}`)
})

test('outside: bounds, fence ring and outdoor walkability', () => {
  const map = MAPS[0][1] // 30 x 20
  const b = outsideBounds(map)
  assert.equal(b.minX, -OUTSIDE.margin)
  assert.equal(b.minY, -OUTSIDE.margin)
  assert.equal(b.maxX, 30 - 1 + OUTSIDE.margin)
  assert.equal(b.maxY, 20 - 1 + OUTSIDE.margin)

  // a cell just outside the building is outdoor and walkable
  assert.equal(isOutdoorWalkable(map, -1, 10), true)
  assert.equal(isOutdoorWalkable(map, 30, 10), true)
  assert.equal(isOutdoorWalkable(map, 15, -1), true)
  assert.equal(isOutdoorWalkable(map, 15, 20), true)
  // building cells are never outdoor
  assert.equal(isOutsideArea(map, 0, 0), false)
  assert.equal(isOutdoorWalkable(map, 15, 10), false)
  // the outer ring of the margin is fence: solid, not walkable
  assert.equal(isFenceCell(map, b.minX, 10), true)
  assert.equal(isOutdoorWalkable(map, b.minX, 10), false)
  assert.equal(isFenceCell(map, b.maxX, 10), true)
  assert.equal(isFenceCell(map, 10, b.minY), true)
  assert.equal(isFenceCell(map, 10, b.maxY), true)
  // beyond the margin is not outside area
  assert.equal(isOutsideArea(map, b.minX - 1, 10), false)
})

// ---------------------------------------------------------------------------
// collision
// ---------------------------------------------------------------------------

test('collision: outdoor cells are walkable with the outside option, fence and walls stay solid', () => {
  // exit A at (4,2) sits on the east outer wall and opens onto the margin
  const map = mapOf(
    [
      '#####',
      '#...#',
      '#..#E',
      '#####',
    ],
    { exits: [{ id: 'A', x: 4, y: 2 }] },
  )
  const outside = { margin: OUTSIDE.margin }
  const r = 0.3
  // without the option, out-of-grid is solid (original behaviour unchanged)
  assert.equal(isSolid(map, 5, 2), true)
  assert.equal(isSolid(map, 5, 2, null, null, outside), false, 'outdoor cell walkable')
  // fence ring is solid
  const fenceX = map.width + OUTSIDE.margin - 1
  assert.equal(isSolid(map, fenceX, 2, null, null, outside), true)
  assert.equal(circleHitsSolid(map, fenceX + 0.5, 2.5, r, null, null, outside), true)
  // beyond the margin is solid
  assert.equal(isSolid(map, fenceX + 1, 2, null, null, outside), true)
  // building walls stay solid
  assert.equal(isSolid(map, 0, 2, null, null, outside), true)
  // walking out of the exit onto the pavement works and stops at the fence
  const walked = moveWithCollision(map, 4.5, 2.5, 1.5, 0, r, null, null, outside)
  assert.ok(walked.x > 5.5, `walked out to x=${walked.x}`)
  const stopped = moveWithCollision(map, fenceX - 0.7, 2.5, 2, 0, r, null, null, outside)
  assert.ok(stopped.x < fenceX, `fence stops the player at x=${stopped.x}`)
  // walking from outside into the exit / building is allowed by collision (the round handles stay-out)
  const inside = moveWithCollision(map, 5.5, 2.5, -1.2, 0, r, null, null, outside)
  assert.ok(inside.x < 4.6, `can walk back toward the exit: x=${inside.x}`)
})

// ---------------------------------------------------------------------------
// fire and smoke ignore outdoor cells
// ---------------------------------------------------------------------------

test('fire: never ignites or spreads outdoors, even through an exit', () => {
  // exit A at (4,2) sits on the east outer wall and opens onto the margin
  const map = mapOf(
    [
      '#####',
      '#...#',
      '#..#E',
      '#####',
    ],
    { exits: [{ id: 'A', x: 4, y: 2 }] },
  )
  const fire = createFireSim(map, { rng: () => 0.5 })
  fire.ignite(3, 2)
  for (let i = 0; i < 100; i++) fire.step(1)
  assert.ok(fire.burning.length > 0)
  for (const c of fire.burning) {
    assert.ok(c.x >= 0 && c.y >= 0 && c.x < map.width && c.y < map.height, `burning cell in grid: ${c.x},${c.y}`)
  }
  // no fire outside the grid, including beyond the exit and all around the map
  assert.equal(fire.isFireAt(-1, 2), false)
  assert.equal(fire.isFireAt(5, 2), false)
  assert.equal(fire.isFireAt(4, 3), false)
  assert.equal(fire.isFireAt(4, -1), false)
  // fire spread never creates cells beyond the grid
  for (let i = 0; i < 50; i++) {
    const pick = fire.spreadOnce()
    if (pick) {
      assert.ok(pick.x >= 0 && pick.x < map.width && pick.y >= 0 && pick.y < map.height)
    }
  }
  assert.equal(fire.checkPlayer(5.5, 2.5), false)
})

test('smoke: never enters outdoor cells, outdoor exposure is zero, spill is visual-only on the first 2 cells', () => {
  // exit A at (4,2) sits on the east outer wall and opens onto the margin
  const map = mapOf(
    [
      '#####',
      '#...#',
      '#..#E',
      '#####',
    ],
    { exits: [{ id: 'A', x: 4, y: 2 }] },
  )
  const smoke = createSmokeSim(map)
  smoke.addBurst(4, 2, 0.9) // smoke at the exit cell
  for (let i = 0; i < 40; i++) smoke.step(1, [{ x: 3, y: 2 }])

  // no concentration outside the building grid
  assert.equal(smoke.concentrationAt(-1, 2), 0)
  assert.equal(smoke.concentrationAt(5, 2), 0)
  assert.equal(smoke.concentrationAt(4, 3), 0)
  assert.equal(smoke.concentrationAt(4, -1), 0)
  // outdoor world positions never expose the player
  assert.equal(smoke.exposureAt(5.5, 2.5, 1.6), 0)
  assert.equal(smoke.exposureAt(6.5, 2.5, 1.0), 0)
  // addBurst outdoors is ignored
  smoke.addBurst(5, 2, 0.8)
  assert.equal(smoke.concentrationAt(5, 2), 0)

  // visual-only spill: first outdoor cell = exit concentration * falloff, second = falloff^2, third = 0
  const exitC = smoke.concentrationAt(4, 2)
  assert.ok(exitC > 0.1, `exit cell smoky: ${exitC}`)
  const spill1 = smoke.spillAt(5, 2)
  const spill2 = smoke.spillAt(6, 2)
  assert.ok(Math.abs(spill1 - exitC * OUTSIDE.spill.falloff) < 1e-5, `spill1 ${spill1}`)
  assert.ok(Math.abs(spill2 - exitC * OUTSIDE.spill.falloff ** 2) < 1e-5, `spill2 ${spill2}`)
  assert.equal(smoke.spillAt(7, 2), 0, 'only the first 2 outdoor cells')
  assert.equal(smoke.spillAt(5, 1), 0, 'not a straight continuation of the exit')
  // spill never feeds back into breath/exposure
  assert.equal(smoke.exposureAt(5.5, 2.5, 1.6), 0)
  // a clean exit has no spill
  smoke.reset()
  assert.equal(smoke.spillAt(5, 2), 0)
})

// ---------------------------------------------------------------------------
// run recorder
// ---------------------------------------------------------------------------

test('runLog: exit, assembly and re-enter events record and reset', () => {
  const log = createRunLog()
  assert.equal(log.events.timeOfExit, null)
  assert.equal(log.events.exitIdUsed, null)
  assert.equal(log.events.timeToAssembly, null)
  assert.equal(log.events.reEntered, false)

  log.exitReached(12.5, 'B')
  log.assemblyReached(19.25)
  log.markReEntered()
  assert.equal(log.events.timeOfExit, 12.5)
  assert.equal(log.events.exitIdUsed, 'B')
  assert.ok(Math.abs(log.events.timeToAssembly - 6.75) < 1e-6)
  assert.equal(log.events.reEntered, true)

  log.reset()
  assert.equal(log.events.timeOfExit, null)
  assert.equal(log.events.exitIdUsed, null)
  assert.equal(log.events.timeToAssembly, null)
  assert.equal(log.events.reEntered, false)
})
