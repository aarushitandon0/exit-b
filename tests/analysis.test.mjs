// Node tests for mechanics 5: building graph analysis (critical exit, loads,
// dead ends, farthest point, single-exit zones), the exposure dose model
// (ASET vs RSET) and the margin-based speed score. Run with: npm test

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ANALYSIS, DEBRIEF, RESULT, ROUND } from '../src/game/constants.js'
import { analyzeBuilding } from '../src/game/buildingAnalysis.js'
import {
  createDoseTracker,
  doseTimeline,
  exposureFromRunLog,
  exposureOutcome,
  marginScoreFraction,
} from '../src/game/exposure.js'
import { buildDebrief } from '../src/game/debrief.js'
import { findBestRoute } from '../src/game/bestRoute.js'
import { createRunLog } from '../src/game/runLog.js'
import { placeAssemblyPoint } from '../src/game/outside.js'
import { furnishMap } from '../src/game/furnish.js'

const readJson = (url) => JSON.parse(readFileSync(url, 'utf8'))
const legend = { '#': 'wall', '.': 'floor', D: 'door', E: 'exit', L: 'lift', S: 'stairs' }

const mapOf = (rows, exits, seat = { x: 1, y: 1 }) => ({
  width: rows[0].length,
  height: rows.length,
  cells: rows,
  legend,
  exits,
  youAreHere: seat,
})

// Simple 9x5 room, exits A (left middle) and B (right middle).
const SYM = mapOf(
  [
    '#########',
    '#.......#',
    'E.......E',
    '#.......#',
    '#########',
  ],
  [
    { id: 'A', x: 0, y: 2 },
    { id: 'B', x: 8, y: 2 },
  ],
  { x: 4, y: 2 },
)

// Big left wing (7 cols) + smaller right wing (5 cols) joined at the top row:
// removing A (the left exit) hurts the average much more than removing B.
const WINGS = mapOf(
  [
    '###############',
    '#.............#',
    '#.......#.....#',
    '#.......#.....#',
    '#.......#.....#',
    '#.......#.....#',
    '#.......#.....#',
    '#.......#.....#',
    '#.......#.....#',
    '#.......#.....#',
    'E.......#.....E',
    '###############',
  ],
  [
    { id: 'A', x: 0, y: 10 },
    { id: 'B', x: 14, y: 10 },
  ],
  { x: 3, y: 5 },
)

// Two wings with no connection except through the exits: removing A cuts the
// whole left wing off from every exit.
const SPLIT = mapOf(
  [
    '#########',
    '#...#...#',
    '#...#...#',
    '#...#...#',
    'E...#...E',
    '#########',
  ],
  [
    { id: 'A', x: 0, y: 4 },
    { id: 'B', x: 8, y: 4 },
  ],
  { x: 2, y: 2 },
)

// Exit A at the left end of a corridor with a 6-cell dead-end branch down from
// (12,1) and a 2-cell stub to its right.
const DEADEND = mapOf(
  [
    '###############',
    'E.............#',
    '############.##',
    '############.##',
    '############.##',
    '############.##',
    '############.##',
    '###############',
  ],
  [{ id: 'A', x: 0, y: 1 }],
  { x: 3, y: 1 },
)

// A room whose cells on the left half rely on A alone: B is far away through
// a narrow neck.
const ZONE = mapOf(
  [
    '####################',
    'E..................#',
    '#..................#',
    '#..................#',
    '#..................#',
    '#..................#',
    '#..................#',
    '#..................#',
    '#..................E',
    '####################',
  ],
  [
    { id: 'A', x: 0, y: 1 },
    { id: 'B', x: 19, y: 8 },
  ],
  { x: 10, y: 4 },
)

test('analysis: BFS safety distances on a tiny grid have the known answers', () => {
  const a = analyzeBuilding(SYM)
  const d = (x, y) => a.safetyDistance[y * SYM.width + x]
  const ex = (x, y) => a.nearestExit[y * SYM.width + x]
  // exit cells are distance 0
  assert.equal(d(0, 2), 0)
  assert.equal(d(8, 2), 0)
  // middle row: 1..7 from A, 1..7 from B, tie at x=4 goes to the first exit
  assert.equal(d(1, 2), 1)
  assert.equal(d(4, 2), 4)
  assert.equal(ex(4, 2), 0)
  assert.equal(d(5, 2), 3)
  assert.equal(ex(5, 2), 1)
  // top-left corner cell is 2 from A
  assert.equal(d(1, 1), 2)
  assert.equal(ex(1, 1), 0)
  // walls / exit cells are not floor: nearestExit -1 on walls
  assert.equal(ex(0, 0), -1)
  // known mean: (23 + 16 + 23) / 21
  assert.ok(Math.abs(a.averageDistance - 62 / 21) < 1e-9)
  assert.equal(a.floorCells, 21)
  assert.equal(a.maxDistance, 5)
})

test('analysis: exit loads sum to 1 and match the served cells', () => {
  const a = analyzeBuilding(SYM)
  assert.equal(a.exitCount, 2)
  const sum = a.exits.reduce((s, e) => s + e.load, 0)
  assert.ok(Math.abs(sum - 1) < 1e-9)
  const A = a.exits.find((e) => e.id === 'A')
  const B = a.exits.find((e) => e.id === 'B')
  // x = 4 is a tie all the way down the column -> goes to the first exit (A)
  assert.equal(A.servedCells, 12)
  assert.equal(B.servedCells, 9)
  assert.ok(Math.abs(A.load - 12 / 21) < 1e-9)
  assert.ok(Math.abs(B.load - 9 / 21) < 1e-9)
})

test('analysis: exit removal — critical exit, mean/max increase, unreachable counts', () => {
  // WINGS: the bigger left wing makes A the critical exit
  const w = analyzeBuilding(WINGS)
  assert.equal(w.criticalExitId, 'A')
  const wa = w.exits.find((e) => e.id === 'A')
  const wb = w.exits.find((e) => e.id === 'B')
  assert.ok(wa.meanIncrease > wb.meanIncrease, 'removing A raises the mean more')
  assert.ok(wa.growthPct > 0)
  assert.equal(wa.unreachable, 0, 'the top row still connects both wings')
  assert.equal(wb.unreachable, 0)
  assert.ok(wa.load > wb.load, 'A carries more of the floor')
  assert.ok(Math.abs(wa.load + wb.load - 1) < 1e-9)
  assert.ok(w.findings[0].startsWith('Exit A carries'), w.findings[0])
  assert.match(w.findings[0], /average walk to safety grows by \d+%/)

  // SYM: symmetric room -> mean and max increases tie -> first exit (A)
  const s = analyzeBuilding(SYM)
  const sa = s.exits.find((e) => e.id === 'A')
  const sb = s.exits.find((e) => e.id === 'B')
  assert.ok(Math.abs(sa.meanIncrease - sb.meanIncrease) < 1e-9)
  assert.equal(sa.maxIncrease, 6) // corner (1,1): 2 -> 8
  assert.equal(sa.unreachable, 0)
  assert.equal(s.criticalExitId, 'A')

  // SPLIT: removing A cuts the left wing (3 x 4 = 12 cells) off completely
  const sp = analyzeBuilding(SPLIT)
  assert.equal(sp.criticalExitId, 'A')
  const spa = sp.exits.find((e) => e.id === 'A')
  const spb = sp.exits.find((e) => e.id === 'B')
  assert.equal(spa.unreachable, 12)
  assert.equal(spb.unreachable, 12)
  assert.equal(spa.meanIncrease, Infinity)
  assert.equal(sp.unreachableCells, 0, 'baseline: every floor cell reaches an exit')
  assert.match(sp.findings[0], /cut off from every exit/)
})

test('analysis: farthest point and dead-end corridors', () => {
  const a = analyzeBuilding(DEADEND)
  assert.equal(a.maxDistance, 17)
  assert.deepEqual(a.farthest, { x: 12, y: 6, distance: 17 })
  assert.match(a.findings.find((f) => f.startsWith('The farthest point')), /17 cells/)
  // the 6-cell branch down from (12,1) is a dead end
  const branch = a.deadEnds.find((d) => d.x === 12 && d.y === 6)
  assert.ok(branch, 'branch tip found')
  assert.equal(branch.length, 6)
  assert.equal(branch.distanceToExit, 17)
  // the 2-cell stub to the right of the T-junction is also a dead end
  const stub = a.deadEnds.find((d) => d.x === 13 && d.y === 1)
  assert.ok(stub)
  assert.equal(stub.length, 2)
  // the main corridor tip is close to the exit (13 cells? no: it is past the
  // junction, flagged above); a plain room has no dead ends at all
  assert.equal(analyzeBuilding(SYM).deadEnds.length, 0)
  assert.ok(analyzeBuilding(SYM).findings.includes('No dead-end corridors.'))
  assert.match(a.findings.find((f) => /dead-end/.test(f)), /dead-end corridor/)
})

test('analysis: single-exit zones are connected regions with a large gap to the second exit', () => {
  const z = analyzeBuilding(ZONE)
  assert.ok(z.singleExitZones.length >= 1)
  const total = z.singleExitZones.reduce((s, r) => s + r.cells, 0)
  assert.ok(total >= ANALYSIS.findings.singleExitZone.minCells)
  assert.ok(z.singleExitZones.some((r) => r.exitId === 'A'))
  assert.ok(z.singleExitZones.every((r) => r.exitId === 'A' || r.exitId === 'B'))
  assert.match(z.findings.find((f) => /single-exit/.test(f)), /Exit A alone/)
  // a small symmetric room has none
  assert.equal(analyzeBuilding(SYM).singleExitZones.length, 0)
  assert.ok(analyzeBuilding(SYM).findings.includes('No single-exit zones.'))
})

test('analysis: deterministic across runs', () => {
  for (const map of [SYM, WINGS, SPLIT, DEADEND, ZONE]) {
    const a = analyzeBuilding(map)
    const b = analyzeBuilding(map)
    assert.deepEqual(a.exits, b.exits)
    assert.equal(a.criticalExitId, b.criticalExitId)
    assert.deepEqual(a.farthest, b.farthest)
    assert.deepEqual(a.deadEnds, b.deadEnds)
    assert.deepEqual(a.singleExitZones, b.singleExitZones)
    assert.deepEqual(a.findings, b.findings)
    assert.deepEqual(Array.from(a.safetyDistance), Array.from(b.safetyDistance))
  }
})

test('analysis: all 3 samples + 3 pre-traced examples (report critical exit, farthest, findings)', () => {
  const maps = [
    ['office1', readJson(new URL('../src/maps/office1.json', import.meta.url))],
    ['school1', readJson(new URL('../src/maps/school1.json', import.meta.url))],
    ['hostel1', readJson(new URL('../src/maps/hostel1.json', import.meta.url))],
    ['example1', readJson(new URL('../public/examples/1.map.json', import.meta.url))],
    ['example2', readJson(new URL('../public/examples/2.map.json', import.meta.url))],
    ['example3', readJson(new URL('../public/examples/3.map.json', import.meta.url))],
  ]
  for (const [name, map] of maps) {
    const furn = furnishMap(map)
    const a = analyzeBuilding(map, { blocked: furn.blocked })
    console.log(
      `[analysis] ${name}: critical ${a.criticalExitId} · farthest ${a.farthest?.distance} cells ` +
        `· avg ${a.averageDistance.toFixed(1)} · dead ends ${a.deadEnds.length} · ` +
        `single-exit zones ${a.singleExitZones.length}\n  ${a.findings.join('\n  ')}`,
    )
    assert.equal(a.exitCount, (map.exits ?? []).length, `${name}: every exit analysed`)
    assert.ok(a.criticalExitId, `${name}: critical exit exists`)
    assert.ok((map.exits ?? []).some((e) => e.id === a.criticalExitId), `${name}: valid critical id`)
    const loadSum = a.exits.reduce((s, e) => s + e.load, 0)
    assert.ok(Math.abs(loadSum - 1) < 1e-9, `${name}: loads sum to 1`)
    assert.ok(a.farthest && a.farthest.distance > 0, `${name}: farthest point`)
    assert.ok(a.findings.length >= 5, `${name}: findings list`)
    for (const f of a.findings) assert.equal(typeof f, 'string')
    // plain (unfurnished) analysis also works
    const plain = analyzeBuilding(map)
    assert.ok(plain.criticalExitId)
  }
})

test('analysis: timing on a 60 x 40 grid is under 20 ms', () => {
  const rows = []
  for (let y = 0; y < 40; y++) {
    let row = ''
    for (let x = 0; x < 60; x++) {
      const border = x === 0 || y === 0 || x === 59 || y === 39
      const innerWall = (x === 20 || x === 40) && y > 2 && y < 37 && y % 7 !== 0
      row += border || innerWall ? '#' : '.'
    }
    rows.push(row)
  }
  const map = mapOf(
    rows,
    [
      { id: 'A', x: 0, y: 5 },
      { id: 'B', x: 0, y: 30 },
      { id: 'C', x: 59, y: 10 },
      { id: 'D', x: 30, y: 0 },
      { id: 'E', x: 59, y: 32 },
    ],
    { x: 30, y: 20 },
  )
  analyzeBuilding(map) // warm up the JIT
  let best = Infinity
  for (let i = 0; i < 3; i++) {
    const t0 = performance.now()
    analyzeBuilding(map)
    best = Math.min(best, performance.now() - t0)
  }
  console.log(`[analysis] 60x40 grid, 5 exits: ${best.toFixed(2)} ms`)
  assert.ok(best < 20, `analysis took ${best.toFixed(2)} ms`)
})

test('analysis: map with no exits returns an empty, safe result', () => {
  const a = analyzeBuilding(mapOf(['#####', '#...#', '#####'], [], { x: 2, y: 1 }))
  assert.equal(a.exitCount, 0)
  assert.equal(a.criticalExitId, null)
  assert.equal(a.farthest, null)
  assert.ok(a.findings.length === 1)
})

// ---- exposure dose, ASET / RSET -------------------------------------------

test('exposure: dose model and ASET / RSET on synthetic timelines', () => {
  const k = ANALYSIS.dose.k
  // never reaches the ASET threshold: low exposure for the whole round
  const low = doseTimeline(Array.from({ length: 60 }, (_, i) => ({ t: i + 1, exposure: 0.05 })))
  const lowOut = exposureOutcome({ series: low, rset: 20 })
  assert.equal(lowOut.asetReached, false)
  assert.equal(lowOut.aset, ROUND.duration, 'ASET falls back to the round time limit')
  assert.ok(Math.abs(lowOut.finalDose - k * 0.05 * 60) < 1e-9)
  assert.equal(lowOut.failureTime, null)
  assert.ok(Math.abs(lowOut.margin - (ROUND.duration - 20)) < 1e-9)

  // reaches the ASET threshold early: exposure 1.0 -> 0.3 at t = 6 s
  const high = doseTimeline(Array.from({ length: 25 }, (_, i) => ({ t: i + 1, exposure: 1 })))
  const early = exposureOutcome({ series: high, rset: 4 })
  assert.equal(early.asetReached, true)
  assert.ok(Math.abs(early.aset - 0.3 / k) < 1e-9)
  assert.equal(early.aset, 6)
  assert.equal(early.failureTime, 20) // 1.0 / (k * 1) = 20 s
  assert.ok(Math.abs(early.margin - 2) < 1e-9, 'positive margin: escaped before danger')

  // reached safety late -> negative margin
  const late = exposureOutcome({ series: high, rset: 14 })
  assert.ok(Math.abs(late.margin - -8) < 1e-9)
  assert.ok(late.margin < 0)

  // never reached assembly -> no margin
  const never = exposureOutcome({ series: high, rset: null })
  assert.equal(never.margin, null)
})

test('exposure: live dose tracker matches the sampled timeline', () => {
  const tracker = createDoseTracker()
  for (let i = 0; i < 100; i++) tracker.step(0.1, 0.5)
  const series = doseTimeline(Array.from({ length: 100 }, (_, i) => ({ t: (i + 1) * 0.1, exposure: 0.5 })))
  assert.ok(Math.abs(tracker.dose - series[series.length - 1].dose) < 1e-9)
  assert.ok(Math.abs(tracker.dose - ANALYSIS.dose.k * 0.5 * 10) < 1e-9)
  tracker.reset()
  assert.equal(tracker.dose, 0)
})

test('exposure: runLog records the dose timeline and the assembly clock (RSET)', () => {
  const rl = createRunLog()
  rl.startAlarm(0)
  const samples = Array.from({ length: 40 }, (_, i) => ({ t: (i + 1) * 0.25, exposure: 0.6 }))
  const doses = doseTimeline(samples)
  samples.forEach((s, i) => {
    rl.update(0.25, s.t, 1.5, 1.5, false, 1, s.exposure, RESULT.recorder.noFireDistance, false, doses[i].dose)
  })
  rl.exitReached(8, 'A')
  rl.assemblyReached(12)
  assert.equal(rl.events.timeOfAssemblyClock, 12)
  assert.equal(rl.events.timeToAssembly, 4)
  const ex = exposureFromRunLog(rl)
  assert.equal(ex.rset, 12)
  assert.equal(ex.asetReached, true)
  assert.ok(Math.abs(ex.aset - 10) < 1e-6) // 0.3 / (0.05 * 0.6) = 10 s
  assert.ok(Math.abs(ex.margin - -2) < 1e-6)
  // reset clears the clock and the timeline
  rl.reset()
  assert.equal(rl.events.timeOfAssemblyClock, null)
  assert.equal(exposureFromRunLog(rl).rset, null)
  assert.equal(rl.arrays.dose.length, RESULT.recorder.maxSamples)
})

test('exposure: speed-score margin fraction', () => {
  const share = ANALYSIS.score.marginShare
  assert.equal(marginScoreFraction(share * 10, 10), 1)
  assert.equal(marginScoreFraction(share * 20, 10), 1, 'capped at full points')
  assert.ok(Math.abs(marginScoreFraction(share * 5, 10) - 0.5) < 1e-9)
  assert.equal(marginScoreFraction(0, 10), 0)
  assert.equal(marginScoreFraction(-4, 10), 0)
  assert.equal(marginScoreFraction(null, 10), 0)
})

test('debrief: speed score is the margin (full, scaled, zero, negative, failed)', () => {
  const assembly = placeAssemblyPoint(SYM, { blockedExitId: 'B' })
  const route = findBestRoute(SYM, { from: SYM.youAreHere, blockedExitId: 'B', assembly })
  const makeRun = (exposureSeconds, rset, status = 'won') => {
    const rl = createRunLog()
    rl.startAlarm(0)
    const samples = Array.from({ length: 80 }, (_, i) => ({
      t: (i + 1) * 0.25,
      exposure: i * 0.25 < exposureSeconds ? 0.6 : 0,
    }))
    const doses = doseTimeline(samples)
    samples.forEach((s, i) => {
      rl.update(0.25, s.t, 4.5, 2.5, false, 1, s.exposure, RESULT.recorder.noFireDistance, false, doses[i].dose)
    })
    rl.exitReached(rset - 1, 'A')
    rl.assemblyReached(rset)
    const result = {
      status,
      endReason: status === 'won' ? 'reached-assembly' : 'time-up',
      exitId: 'A',
      timeTaken: rset,
      breathLeft: 1,
      secondsInSmoke: exposureSeconds,
    }
    return buildDebrief({
      map: SYM,
      blockedExitId: 'B',
      assembly,
      result,
      runLog: rl,
      bestRoute: route,
      hasBelongings: false,
      npcTotal: 0,
    })
  }
  const speedOf = (d) => d.parts.find((p) => p.id === 'speed')

  // 10 s at exposure 0.6 -> ASET 10 s; RSET 4 -> margin 6 >= 0.5*10 -> full 20
  const good = makeRun(10, 4)
  assert.ok(Math.abs(good.exposure.aset - 10) < 1e-6)
  assert.equal(speedOf(good).earned, DEBRIEF.weights.speed)
  assert.equal(speedOf(good).note, good.exposure.sentence)
  assert.match(good.exposure.sentence, /You escaped 6\.0 s before conditions became dangerous\./)

  // RSET 8 -> margin 2, full margin = 0.5 * 10 = 5 -> 20 * 2/5 = 8 points
  const scaled = makeRun(10, 8)
  assert.ok(Math.abs(speedOf(scaled).earned - 8) < 1e-6)
  assert.match(scaled.exposure.sentence, /You escaped 2\.0 s before conditions became dangerous\./)

  // RSET 10 -> margin 0 -> 0 points
  const zero = makeRun(10, 10)
  assert.ok(Math.abs(zero.exposure.margin) < 1e-6)
  assert.equal(speedOf(zero).earned, 0)
  assert.equal(zero.exposure.sentence, ANALYSIS.exposure.marginZero)

  // RSET 14 -> margin -4 -> 0 points and the late sentence
  const late = makeRun(10, 14)
  assert.ok(Math.abs(late.exposure.margin - -4) < 1e-6)
  assert.equal(speedOf(late).earned, 0)
  assert.match(late.exposure.sentence, /Conditions became dangerous 4\.0 s before you reached safety\./)

  // failed round -> 0 speed points regardless of the margin
  const failed = makeRun(10, 4, 'lost')
  assert.equal(speedOf(failed).earned, 0)
  assert.equal(speedOf(failed).note, DEBRIEF.strings.scoreNotes.speedFailed)

  // the building report is part of the debrief data
  assert.ok(good.analysis)
  assert.equal(good.analysis.exitCount, 2)
  assert.ok(good.analysis.findings.length >= 5)
  assert.equal(typeof good.analysisMs, 'number')
})
