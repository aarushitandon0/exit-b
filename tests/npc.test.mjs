// Node tests for mechanics 4, part 1: coworker NPCs.
// Covers deterministic placement and delays, pathing avoiding fire and hot
// doors (and opening cool closed doors), the follower milling at the blocked
// exit and redirecting on shout, the doubter waiting then leaving on shout or
// timeout, shout radius + wall dampening, smoke exposure → NOT RESPONDING,
// SAFE at the assembly point, player–NPC collision and the run recorder.
// Run with: npm test

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { NPC, DOORS, OUTSIDE } from '../src/game/constants.js'
import {
  createNpcSystem,
  placeNpcs,
  inShoutRange,
  lineOfSight,
  teamStateOf,
} from '../src/game/npc.js'
import { createFireSim, findUsualExit } from '../src/game/fire.js'
import { createDoors } from '../src/game/doors.js'
import { createSmokeSim } from '../src/game/smoke.js'
import { createRunLog } from '../src/game/runLog.js'
import { moveWithCollision, circleHitsCircles } from '../src/game/collision.js'
import { placeAssemblyPoint } from '../src/game/outside.js'
import { furnishMap } from '../src/game/furnish.js'

const readJson = (url) => JSON.parse(readFileSync(url, 'utf8'))

const MAPS = [
  ['office1', readJson(new URL('../src/maps/office1.json', import.meta.url))],
  ['school1', readJson(new URL('../src/maps/school1.json', import.meta.url))],
  ['hostel1', readJson(new URL('../src/maps/hostel1.json', import.meta.url))],
  ['example1', readJson(new URL('../public/examples/1.map.json', import.meta.url))],
  ['example2', readJson(new URL('../public/examples/2.map.json', import.meta.url))],
  ['example3', readJson(new URL('../public/examples/3.map.json', import.meta.url))],
]

const LEGEND = { '#': 'wall', '.': 'floor', D: 'door', E: 'exit', L: 'lift', S: 'stairs' }
const makeMap = (rows, extra = {}) => ({
  width: rows[0].length,
  height: rows.length,
  cells: rows,
  legend: LEGEND,
  exits: [],
  youAreHere: { x: 1, y: 1 },
  ...extra,
})

// Open room, 15×9, exits A (5,0) and B (9,0); seat (2,2).
const ROOM = makeMap(
  [
    '#####E###E#####',
    '#.............#',
    '#.............#',
    '#.............#',
    '#.............#',
    '#.............#',
    '#.............#',
    '#.............#',
    '###############',
  ],
  {
    exits: [
      { id: 'A', x: 5, y: 0 },
      { id: 'B', x: 9, y: 0 },
    ],
    youAreHere: { x: 2, y: 2 },
  },
)
const ROOM_USUAL = { id: 'A', x: 5, y: 0 }
// close assembly point just outside exit B (keeps tests fast)
const ROOM_ASSEMBLY = { x: 9, y: -3, worldX: 9.5, worldZ: -2.5, radius: 1.5 }

// Fire that only burns the cell(s) we say (no spreading, deterministic).
const fakeFire = (cells = []) => {
  const set = new Set(cells.map((c) => `${c.x},${c.y}`))
  return {
    burning: cells.slice(),
    isFireAt: (x, y) => set.has(`${x},${y}`),
  }
}
const cleanSmoke = { exposureAt: () => 0, concentrationAt: () => 0 }
const smokySmoke = (value = 0.9) => ({ exposureAt: () => value, concentrationAt: () => 0 })

// Three rooms: bottom (seat), middle, top with two exits. The seat-room door
// (5,6) starts open; the middle/top doors (3,3) and (7,3) start closed.
const TWODOOR = makeMap(
  [
    '####E#E####',
    '#.........#',
    '#.........#',
    '###D###D###',
    '#.........#',
    '#.........#',
    '#####D#####',
    '#.........#',
    '#.........#',
    '#.........#',
    '###########',
  ],
  {
    exits: [
      { id: 'A', x: 4, y: 0 },
      { id: 'B', x: 6, y: 0 },
    ],
    youAreHere: { x: 5, y: 8 },
  },
)
const TWODOOR_USUAL = { id: 'A', x: 4, y: 0 }
const TWODOOR_ASSEMBLY = { x: 6, y: -3, worldX: 6.5, worldZ: -2.5, radius: 1.5 }

// Wall column between player and target for the shout range tests.
const WALLED = makeMap([
  '###########',
  '#....#....#',
  '#....#....#',
  '#....#....#',
  '###########',
])
const OPENED = makeMap(
  [
    '###########',
    '#.........#',
    '#.........#',
    '#.........#',
    '###########',
  ],
  { youAreHere: { x: 1, y: 2 } },
)

function makeCtx({ fire = fakeFire(), smoke = cleanSmoke, doors = null, px = 2.5, pz = 2.5 } = {}) {
  return { fire, smoke, doors, player: { x: px, z: pz }, time: 0 }
}

function run(sys, seconds, ctx, step = 0.1) {
  const n = Math.round(seconds / step)
  for (let i = 0; i < n; i++) {
    ctx.time += step
    sys.update(step, ctx)
  }
}

function makeRoomSystem(extra = {}) {
  const doors = createDoors(ROOM, ROOM.youAreHere)
  const hooks = {
    evacuated: 0,
    evacuatedRoles: [],
    safe: 0,
    down: 0,
    startMoves: [],
    alerted: 0,
  }
  const sys = createNpcSystem(ROOM, {
    usualExit: ROOM_USUAL,
    assembly: ROOM_ASSEMBLY,
    seat: ROOM.youAreHere,
    doors,
    hooks: {
      onEvacuate: (npc) => {
        hooks.evacuated += 1
        hooks.evacuatedRoles.push(npc.role)
      },
      onSafe: () => {
        hooks.safe += 1
      },
      onDown: () => {
        hooks.down += 1
      },
      onStartMove: (npc, time) => hooks.startMoves.push({ index: npc.index, time }),
      onAlertedByShout: () => {
        hooks.alerted += 1
      },
    },
    ...extra,
  })
  return { sys, doors, hooks }
}

// ---------------------------------------------------------------------------
// deterministic placement and delays
// ---------------------------------------------------------------------------

test('placement is deterministic per map: same positions, names, shirts, roles and delays', () => {
  for (const [name, map] of MAPS) {
    const a = placeNpcs(map, { seat: map.youAreHere })
    const b = placeNpcs(map, { seat: map.youAreHere })
    assert.deepEqual(
      a.map((n) => [n.role, n.x, n.y, n.name, n.shirt, n.reactionDelay]),
      b.map((n) => [n.role, n.x, n.y, n.name, n.shirt, n.reactionDelay]),
      `${name}: placement must be deterministic`,
    )
    assert.ok(a.length >= NPC.count.base && a.length <= NPC.count.max, `${name}: count ${a.length}`)
    assert.equal(a.filter((n) => n.role === 'doubter').length, 1, `${name}: exactly one doubter`)
    const followers = a.filter((n) => n.role === 'follower').length
    assert.ok(
      followers === NPC.followers.small || followers === NPC.followers.large,
      `${name}: follower count ${followers}`,
    )
    // unique names + shirt colours
    assert.equal(new Set(a.map((n) => n.name)).size, a.length, `${name}: unique names`)
    assert.equal(new Set(a.map((n) => n.shirt)).size, a.length, `${name}: unique shirts`)
    // delays drawn from the seeded spread
    for (const n of a) {
      assert.ok(
        n.reactionDelay >= NPC.reaction.base - 1e-9 &&
          n.reactionDelay <= NPC.reaction.base + NPC.reaction.spread + 1e-9,
        `${name}: delay ${n.reactionDelay}`,
      )
      assert.notEqual(map.cells[n.y][n.x], '#', `${name}: not on a wall`)
      assert.notEqual(map.cells[n.y][n.x], 'D', `${name}: not on a door cell`)
    }
    // different maps give different delays (seeded spread actually varies)
    const delays = a.map((n) => n.reactionDelay)
    assert.ok(new Set(delays.map((d) => d.toFixed(3))).size > 1, `${name}: delays vary per NPC`)
  }
})

test('placement: doubter sits at a desk-like spot within ~6 cells of the seat; never on furniture/door cells', () => {
  for (const [name, map] of MAPS) {
    const furnish = furnishMap(map)
    map.furniture = furnish
    const specs = placeNpcs(map, { seat: map.youAreHere, blocked: furnish.blocked })
    const doubter = specs.find((s) => s.role === 'doubter')
    assert.ok(doubter, `${name}: has a doubter`)
    const d = Math.hypot(
      doubter.cx - (map.youAreHere.x + 0.5),
      doubter.cz - (map.youAreHere.y + 0.5),
    )
    assert.ok(d <= NPC.doubter.maxDistanceFromSeat + 1e-6, `${name}: doubter ${d.toFixed(2)} cells from seat`)
    for (const s of specs) {
      assert.equal(map.cells[s.y][s.x], '.', `${name}: NPC ${s.index} on floor`)
      assert.equal(furnish.blocked[s.y * map.width + s.x], 0, `${name}: NPC ${s.index} not on furniture`)
      assert.ok(!(s.x === map.youAreHere.x && s.y === map.youAreHere.y), `${name}: not on the seat`)
    }
  }
})

// ---------------------------------------------------------------------------
// pathing: avoids fire and hot doors; opens cool closed doors
// ---------------------------------------------------------------------------

test('pathing avoids burning cells and routes around fire', () => {
  const doors = createDoors(TWODOOR, TWODOOR.youAreHere)
  const sys = createNpcSystem(TWODOOR, {
    usualExit: TWODOOR_USUAL,
    assembly: TWODOOR_ASSEMBLY,
    seat: TWODOOR.youAreHere,
    doors,
  })
  // burning cell just inside the left door (3,3): that route is blocked
  const fire = fakeFire([{ x: 3, y: 2 }])
  const ctx = makeCtx({ fire, doors, px: 5.5, pz: 8.5 })
  // shout so everyone evacuates immediately, then let the reaction delay pass
  for (const npc of sys.npcs) sys.shout(npc.x, npc.z, 0)
  run(sys, NPC.reaction.base + NPC.reaction.spread + 0.2, ctx)
  for (const npc of sys.npcs) {
    assert.equal(npc.state, 'evacuating')
    assert.ok(npc.path, 'evacuating NPC has a path')
    assert.ok(
      !npc.path.some((c) => c.x === 3 && c.y === 2),
      'path never steps on a burning cell',
    )
    // NPCs below the middle/top wall must use the open right door (7,3)
    if (npc.spec.y >= 4) {
      assert.ok(
        npc.path.some((c) => c.x === 7 && c.y === 3),
        `path uses the open right door, got ${JSON.stringify(npc.path)}`,
      )
    }
  }
})

test('pathing avoids hot doors and never opens them; cool closed doors are opened while passing', () => {
  const doors = createDoors(TWODOOR, TWODOOR.youAreHere)
  // mark the left door (3,3) HOT; right door (7,3) stays closed + cool
  const left = doors.doorAt(3, 3)
  const right = doors.doorAt(7, 3)
  left.hot = true
  left.temperature = DOORS.hot.hotThreshold
  const sys = createNpcSystem(TWODOOR, {
    usualExit: TWODOOR_USUAL,
    assembly: TWODOOR_ASSEMBLY,
    seat: TWODOOR.youAreHere,
    doors,
  })
  const ctx = makeCtx({ fire: fakeFire(), doors, px: 5.5, pz: 8.5 })
  for (const npc of sys.npcs) sys.shout(npc.x, npc.z, 0)
  run(sys, NPC.reaction.base + NPC.reaction.spread + 0.2, ctx)
  for (const npc of sys.npcs) {
    assert.equal(npc.state, 'evacuating')
    assert.ok(npc.path, 'has a path')
    assert.ok(
      !npc.path.some((c) => c.x === 3 && c.y === 3),
      'path avoids the hot door',
    )
  }
  // let them walk: the cool right door must be opened, the hot left door never
  run(sys, 6, ctx)
  assert.equal(left.state, 'closed', 'hot door was never opened')
  assert.equal(right.state, 'open', 'cool closed door was opened while passing')
})

// ---------------------------------------------------------------------------
// crowd-follower: heads for the blocked exit, mills, redirects on shout
// ---------------------------------------------------------------------------

test('follower goes to the blocked exit, mills near the blockage, and redirects on shout → SAFE', () => {
  const { sys, doors, hooks } = makeRoomSystem()
  const follower = sys.npcs.find((n) => n.role === 'follower')
  assert.ok(follower, 'map has a follower')
  const fire = fakeFire([{ x: 5, y: 1 }]) // usual exit A is blocked by fire
  const ctx = makeCtx({ fire, doors, px: 2.5, pz: 7.5 })
  const seenBubbles = new Set()
  const step = 0.1
  for (let i = 0; i < 150; i++) {
    ctx.time += step
    sys.update(step, ctx)
    if (follower.bubbleText) seenBubbles.add(follower.bubbleText)
  }
  assert.equal(follower.state, 'evacuating')
  assert.equal(follower.milling, true, 'follower mills when the usual exit is blocked')
  assert.equal(follower.targetExit.id, 'A', 'follower still targets the blocked usual exit')
  const distToExit = Math.hypot(follower.x - 5.5, follower.z - 0.5)
  assert.ok(distToExit < 5, `mills near the blocked exit (${distToExit.toFixed(2)} cells away)`)
  assert.ok(
    [...seenBubbles].some((t) => NPC.strings.habit.includes(t)),
    `habit bubble shown, saw ${JSON.stringify([...seenBubbles])}`,
  )

  // shout from near the follower: ALERTED with "Fire?!", then EVACUATING to a safe exit
  const alerted = sys.shout(follower.x + 1, follower.z, ctx.time)
  assert.ok(alerted >= 1)
  assert.equal(follower.state, 'alerted')
  assert.equal(follower.bubbleText, NPC.strings.alert)
  run(sys, follower.reactionDelay + 0.3, ctx)
  assert.equal(follower.state, 'evacuating')
  assert.equal(follower.redirected, true)
  assert.equal(follower.milling, false)
  assert.notEqual(follower.targetExit?.id, 'A', 'redirected away from the blocked usual exit')
  assert.ok(hooks.alerted >= 1)

  // walks out via B and stands at the assembly point → SAFE
  run(sys, 30, ctx)
  assert.equal(follower.state, 'safe')
  const d = Math.hypot(follower.x - ROOM_ASSEMBLY.worldX, follower.z - ROOM_ASSEMBLY.worldZ)
  assert.ok(d <= NPC.assembly.standRadius + 0.05, `stands near assembly (${d.toFixed(2)})`)
  assert.ok(hooks.safe >= 1)
})

test('follower redirects after the long timeout without a shout', () => {
  const { sys, doors } = makeRoomSystem()
  const follower = sys.npcs.find((n) => n.role === 'follower')
  const fire = fakeFire([{ x: 5, y: 1 }])
  const ctx = makeCtx({ fire, doors, px: 2.5, pz: 7.5 })
  run(sys, 10, ctx)
  assert.equal(follower.milling, true, 'still milling before the timeout')
  // jump past the timeout (no shout)
  run(sys, NPC.follower.timeoutSeconds + 2, ctx)
  assert.equal(follower.redirected, true, 'redirected after the long timeout')
  assert.notEqual(follower.targetExit?.id, 'A')
})

// ---------------------------------------------------------------------------
// doubter: waits, leaves on shout or after the long timeout
// ---------------------------------------------------------------------------

test('doubter stays WORKING with the doubt bubble, then leaves on shout', () => {
  const { sys, doors, hooks } = makeRoomSystem()
  const doubter = sys.npcs.find((n) => n.role === 'doubter')
  const ctx = makeCtx({ fire: fakeFire(), doors, px: 2.5, pz: 7.5 })
  const seen = new Set()
  for (let i = 0; i < 60; i++) {
    ctx.time += 0.1
    sys.update(0.1, ctx)
    if (doubter.bubbleText) seen.add(doubter.bubbleText)
  }
  assert.equal(doubter.state, 'working')
  assert.ok(seen.has(NPC.strings.doubt), `shows the doubt line, saw ${JSON.stringify([...seen])}`)
  assert.equal(doubter.moving, false)

  // shout from beside the doubter
  const n = sys.shout(doubter.x + 1, doubter.z, ctx.time)
  assert.ok(n >= 1)
  assert.equal(doubter.state, 'alerted')
  assert.equal(doubter.bubbleText, NPC.strings.alert)
  run(sys, doubter.reactionDelay + 0.2, ctx)
  assert.equal(doubter.state, 'evacuating')
  assert.ok(hooks.evacuated >= 1)
  run(sys, 30, ctx)
  assert.equal(doubter.state, 'safe')
})

test('doubter leaves after its own long timeout even without a shout', () => {
  const { sys, doors } = makeRoomSystem()
  const doubter = sys.npcs.find((n) => n.role === 'doubter')
  const ctx = makeCtx({ fire: fakeFire(), doors, px: 2.5, pz: 7.5 })
  // time just before the timeout: still working
  ctx.time = NPC.doubter.timeoutSeconds - 1
  sys.update(0.1, ctx)
  assert.equal(doubter.state, 'working')
  // cross the timeout
  ctx.time = NPC.doubter.timeoutSeconds + 0.1
  sys.update(0.1, ctx)
  assert.equal(doubter.state, 'alerted')
  run(sys, doubter.reactionDelay + 0.3, ctx)
  assert.equal(doubter.state, 'evacuating')
  assert.ok(doubter.startedMoving)
})

// ---------------------------------------------------------------------------
// shout radius and wall dampening
// ---------------------------------------------------------------------------

test('shout radius: in range inside the radius, out beyond it; walls dampen; open doors do not', () => {
  // open room: radius 6
  assert.equal(inShoutRange(ROOM, null, 1.5, 4.5, 6.5, 4.5), true, '5 cells open room in range')
  assert.equal(inShoutRange(ROOM, null, 1.5, 4.5, 8.5, 4.5), false, '7 cells out of range')

  // wall column at x=5: distance 5 without a wall is in range, with the wall it is not
  assert.equal(inShoutRange(OPENED, null, 2.5, 2.5, 7.5, 2.5), true, '5 cells, no wall: in range')
  assert.equal(inShoutRange(WALLED, null, 2.5, 2.5, 7.5, 2.5), false, '5 cells behind a wall: dampened out')
  // 4 cells behind a wall: 4 × 1.5 = 6 ≤ 6 → still heard
  assert.equal(inShoutRange(WALLED, null, 2.5, 2.5, 6.5, 2.5), true, '4 cells behind one wall: in range')

  // closed door acts like a wall; open door lets the shout through
  const doorMap = makeMap(
    [
      '###########',
      '#....D....#',
      '#....D....#',
      '#....D....#',
      '###########',
    ],
    { youAreHere: { x: 1, y: 2 } },
  )
  const doors = createDoors(doorMap, doorMap.youAreHere)
  // the door column touches the seat room, so createDoors starts it open; close it for this test
  for (const d of doors.doors) d.state = 'closed'
  assert.equal(inShoutRange(doorMap, doors, 2.5, 2.5, 7.5, 2.5), false, 'closed door dampens')
  for (const d of doors.doors) doors.open(d)
  assert.equal(inShoutRange(doorMap, doors, 2.5, 2.5, 7.5, 2.5), true, 'open door passes the shout')
})

test('shout alerts only WORKING / milling NPCs in range and counts them', () => {
  const { sys, doors, hooks } = makeRoomSystem()
  const ctx = makeCtx({ fire: fakeFire([{ x: 5, y: 1 }]), doors, px: 2.5, pz: 7.5 })
  run(sys, 10, ctx) // follower is now milling near A; others evacuating
  const follower = sys.npcs.find((n) => n.role === 'follower')
  assert.equal(follower.milling, true)
  // shout from far away (outside radius): nobody alerted
  assert.equal(sys.shout(0, 8, ctx.time), 0)
  // shout next to the follower: the follower is alerted, hooks count it
  const alerted = sys.shout(follower.x + 0.5, follower.z, ctx.time)
  assert.ok(alerted >= 1)
  assert.equal(follower.state, 'alerted')
  assert.ok(hooks.alerted >= 1)

  // prompt helper on a fresh system: the doubter is unalerted and in range
  const fresh = makeRoomSystem()
  const fctx = makeCtx({ fire: fakeFire(), doors: fresh.doors, px: 2.5, pz: 7.5 })
  run(fresh.sys, 1, fctx)
  const doubter = fresh.sys.npcs.find((n) => n.role === 'doubter')
  assert.equal(doubter.state, 'working')
  const near = fresh.sys.unalertedInRange(doubter.x + 0.5, doubter.z)
  assert.ok(near && near.count >= 1)
  assert.ok(fresh.sys.shout(doubter.x + 0.5, doubter.z, fctx.time) >= 1)
  assert.equal(doubter.state, 'alerted')
  assert.equal(fresh.sys.unalertedInRange(doubter.x + 0.5, doubter.z), null)
})

// ---------------------------------------------------------------------------
// smoke exposure → NOT RESPONDING; coughing slows them
// ---------------------------------------------------------------------------

test('high smoke exposure slows NPCs and turns them NOT RESPONDING (down)', () => {
  const { sys, doors, hooks } = makeRoomSystem()
  const ctx = makeCtx({ fire: fakeFire(), smoke: smokySmoke(0.9), doors, px: 2.5, pz: 7.5 })
  let sawCough = false
  for (let i = 0; i < 30; i++) {
    ctx.time += 0.1
    sys.update(0.1, ctx)
    if (sys.npcs.some((n) => n.coughing)) sawCough = true
  }
  const moving = sys.npcs.filter((n) => n.state === 'evacuating' && n.moving)
  assert.ok(moving.length > 0, 'some NPCs started evacuating')
  for (const n of moving) {
    assert.ok(
      n.currentSpeed <= NPC.speed * NPC.smoke.slowFactor + 1e-6,
      `slowed in smoke: ${n.currentSpeed}`,
    )
  }
  assert.ok(sawCough, 'NPCs cough inside smoke')
  run(sys, NPC.smoke.downSeconds + 2, ctx)
  const down = sys.npcs.filter((n) => n.state === 'down')
  assert.ok(down.length > 0, 'NPCs become NOT RESPONDING after sustained exposure')
  assert.ok(hooks.down >= 1)
  assert.equal(teamStateOf('down'), 'silent')
  // down NPCs stop moving
  const pos = down.map((n) => [n.x, n.z])
  run(sys, 1, ctx)
  down.forEach((n, i) => {
    assert.equal(n.x, pos[i][0])
    assert.equal(n.z, pos[i][1])
  })
})

test('NPCs standing in fire collapse (NOT RESPONDING)', () => {
  const { sys, doors, hooks } = makeRoomSystem()
  const npc = sys.npcs.find((n) => n.role === 'doubter')
  const fire = fakeFire([{ x: Math.floor(npc.x), y: Math.floor(npc.z) }])
  const ctx = makeCtx({ fire, doors, px: 2.5, pz: 7.5 })
  run(sys, 0.3, ctx)
  assert.equal(npc.state, 'down')
  assert.ok(hooks.down >= 1)
})

// ---------------------------------------------------------------------------
// SAFE after the assembly point; team state mapping
// ---------------------------------------------------------------------------

test('coworkers walk out, reach the assembly point and become SAFE', () => {
  const { sys, doors, hooks } = makeRoomSystem()
  const ctx = makeCtx({ fire: fakeFire(), doors, px: 2.5, pz: 7.5 })
  run(sys, 45, ctx)
  const safe = sys.npcs.filter((n) => n.state === 'safe')
  assert.ok(safe.length >= 1, 'at least one NPC reached the assembly point')
  for (const n of safe) {
    const d = Math.hypot(n.x - ROOM_ASSEMBLY.worldX, n.z - ROOM_ASSEMBLY.worldZ)
    assert.ok(d <= NPC.assembly.standRadius + 0.1, `safe NPC stands near assembly (${d.toFixed(2)})`)
  }
  assert.equal(hooks.safe, safe.length)
  assert.equal(teamStateOf('evacuating'), 'evacuating')
  assert.equal(teamStateOf('working'), 'working')
  assert.equal(teamStateOf('safe'), 'safe')
})

// ---------------------------------------------------------------------------
// player–NPC collision and bump
// ---------------------------------------------------------------------------

test('player cannot walk through an NPC circle; bump slows the NPC', () => {
  const npc = { x: 3.5, z: 3.5, radius: NPC.radius }
  assert.equal(circleHitsCircles(3.5, 3.5, 0.3, [npc]), true)
  const moved = moveWithCollision(ROOM, 2.5, 3.5, 3, 0, 0.3, null, null, null, [npc])
  assert.ok(moved.x < 3.5 - NPC.radius - 0.3 + 0.05, `blocked before the NPC, x=${moved.x}`)
  // without the circle the same move goes through
  const free = moveWithCollision(ROOM, 2.5, 3.5, 3, 0, 0.3, null, null, null, null)
  assert.ok(free.x > 5)

  const { sys } = makeRoomSystem()
  const target = sys.npcs[0]
  assert.equal(sys.bump(target), true)
  assert.equal(target.bumpTimer, NPC.bump.slowSeconds)
  assert.equal(sys.bump(target), false, 'cooldown prevents a second bump immediately')
})

// ---------------------------------------------------------------------------
// run recorder events
// ---------------------------------------------------------------------------

test('runLog records NPC events and reset clears them', () => {
  const log = createRunLog()
  log.shout(1.5)
  log.shout(4.5)
  log.npcAlertedByShout()
  log.npcAlertedByShout()
  log.npcEvacuated()
  log.npcSafe()
  log.npcDown()
  log.bump()
  log.npcStartedMoving(0, 1.2)
  log.npcStartedMoving(0, 9.9) // one-shot per NPC
  log.npcStartedMoving(2, 2.4)
  const e = log.events
  assert.equal(e.shoutsCount, 2)
  assert.equal(e.timeOfFirstShout, 1.5)
  assert.equal(e.npcsAlertedByShout, 2)
  assert.equal(e.npcsEvacuated, 1)
  assert.equal(e.npcsSafe, 1)
  assert.equal(e.npcsDown, 1)
  assert.equal(e.bumps, 1)
  assert.ok(Math.abs(e.npcStartMoveTimes[0] - 1.2) < 1e-5)
  assert.ok(Math.abs(e.npcStartMoveTimes[2] - 2.4) < 1e-5)
  assert.equal(e.npcStartMoveTimes[1], -1)
  log.reset()
  assert.equal(e.shoutsCount, 0)
  assert.equal(e.timeOfFirstShout, null)
  assert.equal(e.npcsAlertedByShout, 0)
  assert.equal(e.npcsEvacuated, 0)
  assert.equal(e.npcsSafe, 0)
  assert.equal(e.npcsDown, 0)
  assert.equal(e.bumps, 0)
  assert.equal(e.npcStartMoveTimes[0], -1)
})

// ---------------------------------------------------------------------------
// real maps: all 6 samples/examples stay sane under the real sims
// ---------------------------------------------------------------------------

test('all samples and traced examples: placement, determinism, 5 s with real fire/smoke/doors stays sane', () => {
  for (const [name, map] of MAPS) {
    const furnish = furnishMap(map)
    map.furniture = furnish
    // find the usual exit the same way Game does
    const usualExit = findUsualExit(map, map.youAreHere, furnish.blocked)
    assert.ok(usualExit, `${name}: has a usual exit`)
    const assembly = placeAssemblyPoint(map, { blockedExitId: usualExit.id })
    const doors = createDoors(map, map.youAreHere)
    const fire = createFireSim(map, { usualExit, doors })
    const smoke = createSmokeSim(map)
    smoke.setDoors(doors)
    const sys = createNpcSystem(map, {
      blocked: furnish.blocked,
      usualExit,
      assembly,
      seat: map.youAreHere,
      doors,
      belongings: furnish.belongings,
    })
    const sys2 = createNpcSystem(map, {
      blocked: furnish.blocked,
      usualExit,
      assembly,
      seat: map.youAreHere,
      doors,
      belongings: furnish.belongings,
    })
    assert.deepEqual(
      sys.npcs.map((n) => [n.role, n.x, n.z, n.name]),
      sys2.npcs.map((n) => [n.role, n.x, n.z, n.name]),
      `${name}: runtime system deterministic`,
    )
    assert.ok(sys.npcs.length >= 4 && sys.npcs.length <= 6, `${name}: count ${sys.npcs.length}`)
    const ctx = { fire, smoke, doors, player: { x: map.youAreHere.x + 0.5, z: map.youAreHere.y + 0.5 }, time: 0 }
    for (let i = 0; i < 50; i++) {
      ctx.time += 0.1
      doors.update(0.1, { fire, smoke, playerX: ctx.player.x, playerZ: ctx.player.z })
      fire.step(0.1)
      smoke.step(0.1, fire.burning)
      sys.update(0.1, ctx)
    }
    for (const n of sys.npcs) {
      assert.ok(Number.isFinite(n.x) && Number.isFinite(n.z), `${name}: finite position`)
      const cx = Math.floor(n.x)
      const cy = Math.floor(n.z)
      if (cx >= 0 && cy >= 0 && cx < map.width && cy < map.height) {
        assert.notEqual(map.cells[cy][cx], '#', `${name}: NPC ${n.index} not inside a wall`)
        assert.equal(fire.isFireAt(cx, cy), false, `${name}: NPC ${n.index} not standing in fire`)
      }
    }
  }
})
