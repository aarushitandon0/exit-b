// Node tests for mechanics 4, part 2: the coworker who needs help, the area
// of refuge, the floor-warden roll call, the new recorder events and the two
// new debrief checklist items. Run with: npm test

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { NPC, REFUGE } from '../src/game/constants.js'
import {
  createNpcSystem,
  placeNpcs,
  placeHelper,
  chooseRefuge,
  evaluateRollCall,
  rollCallExpected,
  rollCallNeeded,
  rollCallOptionOf,
  teamStateOf,
} from '../src/game/npc.js'
import { createFireSim, findUsualExit } from '../src/game/fire.js'
import { createDoors } from '../src/game/doors.js'
import { createSmokeSim } from '../src/game/smoke.js'
import { createRunLog } from '../src/game/runLog.js'
import { placeAssemblyPoint } from '../src/game/outside.js'
import { furnishMap } from '../src/game/furnish.js'
import { buildChecklist, buildDebrief } from '../src/game/debrief.js'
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

// Open room, 15x9, exits A (5,0) and B (9,0); seat (2,2).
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
const ROOM_ASSEMBLY = { x: 9, y: -3, worldX: 9.5, worldZ: -2.5, radius: 1.5, side: 'north' }

// tiny map with fewer than 4 coworkers -> no helper
const TINY3 = makeMap(['#####', '#E..#', '#####'], {
  exits: [{ id: 'A', x: 1, y: 1 }],
  youAreHere: { x: 2, y: 1 },
})

const WALKABLE = new Set(['.', 'D', 'E', 'L', 'S'])

/** BFS reachability over walkable, unblocked cells (doors passable). */
function reachable(map, blocked, from, to) {
  const W = map.width
  const seen = new Uint8Array(W * map.height)
  if (from.x < 0 || from.y < 0 || from.x >= W || from.y >= map.height) return false
  if (!WALKABLE.has(map.cells[from.y][from.x])) return false
  if (blocked && blocked[from.y * W + from.x]) return false
  const queue = [[from.x, from.y]]
  seen[from.y * W + from.x] = 1
  for (let h = 0; h < queue.length; h++) {
    const [x, y] = queue[h]
    if (x === to.x && y === to.y) return true
    for (const [dx, dy] of [
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
    ]) {
      const nx = x + dx
      const ny = y + dy
      if (nx < 0 || ny < 0 || nx >= W || ny >= map.height) continue
      const i = ny * W + nx
      if (seen[i] || !WALKABLE.has(map.cells[ny][nx])) continue
      if (blocked && blocked[i]) continue
      seen[i] = 1
      queue.push([nx, ny])
    }
  }
  return false
}

const fakeFire = (cells = []) => {
  const set = new Set(cells.map((c) => `${c.x},${c.y}`))
  return { burning: cells.slice(), isFireAt: (x, y) => set.has(`${x},${y}`) }
}
const cleanSmoke = { exposureAt: () => 0, concentrationAt: () => 0 }
const flatSmoke = (value) => ({ exposureAt: () => value, concentrationAt: () => 0 })

function makeCtx({ fire = fakeFire(), smoke = cleanSmoke, doors = null, px = 2.5, pz = 2.5 } = {}) {
  return { fire, smoke, doors, player: { x: px, z: pz }, time: 0 }
}
function run(sys, seconds, ctx, step = 0.05) {
  const n = Math.round(seconds / step)
  for (let i = 0; i < n; i++) {
    ctx.time += step
    sys.update(step, ctx)
  }
}

function makeRoomSystem() {
  const doors = createDoors(ROOM, ROOM.youAreHere)
  const hooks = { start: 0, sheltered: 0, down: 0 }
  const sys = createNpcSystem(ROOM, {
    usualExit: ROOM_USUAL,
    assembly: ROOM_ASSEMBLY,
    seat: ROOM.youAreHere,
    doors,
    hooks: {
      onHelperStart: () => {
        hooks.start += 1
      },
      onHelperSheltered: () => {
        hooks.sheltered += 1
      },
      onDown: () => {
        hooks.down += 1
      },
    },
  })
  return { sys, doors, hooks }
}

// ---------------------------------------------------------------------------
// helper placement + refuge choice: deterministic and reachable on all maps
// ---------------------------------------------------------------------------

test('helper placement is deterministic, valid and reachable on every sample and traced example', () => {
  for (const [name, rawMap] of MAPS) {
    const furn = furnishMap(rawMap)
    rawMap.furniture = furn
    const seats = seatsOf(rawMap)
    for (let i = 0; i < seats.length; i++) {
      const map = mapForSeat(rawMap, i)
      const seat = map.youAreHere
      const specs = placeNpcs(map, { seat, blocked: furn.blocked, belongings: furn.belongings })
      const a = placeHelper(map, {
        seat,
        blocked: furn.blocked,
        belongings: furn.belongings,
        occupied: specs,
      })
      const b = placeHelper(map, {
        seat,
        blocked: furn.blocked,
        belongings: furn.belongings,
        occupied: specs,
      })
      assert.ok(a, `${name} seat ${i}: helper exists`)
      assert.deepEqual(
        [a.x, a.y, a.name, a.shirt, a.yaw, a.rngSeed],
        [b.x, b.y, b.name, b.shirt, b.yaw, b.rngSeed],
        `${name} seat ${i}: helper placement deterministic`,
      )
      assert.equal(map.cells[a.y][a.x], '.', `${name}: helper on floor, not a door/exit/stairs`)
      assert.equal(furn.blocked[a.y * map.width + a.x], 0, `${name}: helper not on furniture`)
      assert.ok(
        !specs.some((s) => s.x === a.x && s.y === a.y),
        `${name}: helper not on another NPC`,
      )
      assert.ok(!(a.x === seat.x && a.y === seat.y), `${name}: helper not on the seat`)
      assert.equal(a.shirt, REFUGE.helper.shirt)
      assert.ok(!NPC.shirts.includes(a.shirt), `${name}: distinct helper shirt colour`)
      assert.ok(!specs.some((s) => s.name === a.name), `${name}: unique helper name`)
      const dist = Math.hypot(a.cx - (seat.x + 0.5), a.cz - (seat.y + 0.5))
      assert.ok(
        dist <= REFUGE.helper.maxDistanceFromSeat + 0.01,
        `${name} seat ${i}: helper within ${REFUGE.helper.maxDistanceFromSeat} cells (${dist.toFixed(2)})`,
      )
      assert.ok(
        reachable(map, furn.blocked, seat, a),
        `${name} seat ${i}: helper reachable from the seat`,
      )
    }
  }
})

test('refuge choice is deterministic, reachable from the helper and uses stairs / non-blocked exit lobby', () => {
  for (const [name, rawMap] of MAPS) {
    const furn = furnishMap(rawMap)
    rawMap.furniture = furn
    const seats = seatsOf(rawMap)
    const hasStairs = rawMap.cells.some((row) => row.includes('S'))
    for (let i = 0; i < seats.length; i++) {
      const map = mapForSeat(rawMap, i)
      const seat = map.youAreHere
      const usual = findUsualExit(map, seat, furn.blocked)
      const specs = placeNpcs(map, { seat, blocked: furn.blocked, belongings: furn.belongings })
      const helper = placeHelper(map, {
        seat,
        blocked: furn.blocked,
        belongings: furn.belongings,
        occupied: specs,
      })
      const a = chooseRefuge(map, {
        blocked: furn.blocked,
        seat,
        helperStart: helper,
        usualExit: usual,
      })
      const b = chooseRefuge(map, {
        blocked: furn.blocked,
        seat,
        helperStart: helper,
        usualExit: usual,
      })
      assert.ok(a, `${name} seat ${i}: refuge exists`)
      assert.deepEqual(
        [a.x, a.y, a.kind, a.exitId, a.stairs],
        [b.x, b.y, b.kind, b.exitId, b.stairs],
        `${name} seat ${i}: refuge deterministic`,
      )
      assert.equal(map.cells[a.y][a.x], '.', `${name} seat ${i}: refuge on floor`)
      assert.equal(furn.blocked[a.y * map.width + a.x], 0, `${name}: refuge not on furniture`)
      assert.ok(
        reachable(map, furn.blocked, helper, a),
        `${name} seat ${i}: refuge reachable from the helper start`,
      )
      if (hasStairs) {
        assert.equal(a.kind, 'stairs', `${name} seat ${i}: map with stairs uses a stairs cluster`)
        assert.ok(a.stairs, `${name}: stairs cell recorded`)
        const dx = Math.abs(a.x - a.stairs.x)
        const dy = Math.abs(a.y - a.stairs.y)
        assert.ok(
          Math.max(dx, dy) <= REFUGE.choice.stairsFallbackRadius,
          `${name}: refuge next to a stairs cell`,
        )
      } else {
        assert.equal(a.kind, 'exit-lobby', `${name} seat ${i}: no stairs -> non-blocked exit lobby`)
        assert.ok(a.exitId && a.exitId !== usual.id, `${name}: refuge not at the blocked exit`)
        const ex = map.exits.find((e) => e.id === a.exitId)
        const manhattan = Math.abs(a.x - ex.x) + Math.abs(a.y - ex.y)
        assert.ok(manhattan <= 3, `${name}: refuge just inside the exit lobby (d=${manhattan})`)
      }
      // never in the seat room when another choice exists: the chosen refuge
      // is not the seat cell itself, and on these maps it sits in another room
      assert.ok(!(a.x === seat.x && a.y === seat.y), `${name}: refuge not on the seat`)
    }
  }
})

test('no helper on very small maps with fewer than 4 coworkers; helper system null-safe', () => {
  assert.equal(
    placeHelper(TINY3, { seat: TINY3.youAreHere, occupied: [] }),
    null,
  )
  const sys = createNpcSystem(TINY3, { seat: TINY3.youAreHere })
  assert.ok(sys.npcs.length < 4)
  assert.equal(sys.helper, null)
  assert.equal(sys.helperPrompt(2.5, 1.5), null)
  assert.equal(sys.toggleHelper(2.5, 1.5, 0), null)
  assert.equal(sys.rollCallPeople().length, sys.npcs.length)
  assert.equal(sys.update, sys.update) // still callable
  const ctx = makeCtx({ px: 2.5, pz: 1.5 })
  run(sys, 0.5, ctx)
})

// ---------------------------------------------------------------------------
// helper behaviour: stays put, follows, "Wait for me!", release
// ---------------------------------------------------------------------------

test('helper stays put without help, shows the help line, and never evacuates alone', () => {
  const { sys, doors } = makeRoomSystem()
  const helper = sys.helper
  assert.ok(helper, 'helper exists on the room map')
  assert.equal(helper.state, 'needs-help')
  assert.equal(helper.teamState, 'help')
  assert.equal(teamStateOf('needs-help'), 'help')
  assert.equal(teamStateOf('guided'), 'following') // team list: FOLLOWING YOU
  assert.equal(teamStateOf('sheltered'), 'sheltered')
  const start = [helper.x, helper.z]
  const ctx = makeCtx({ fire: fakeFire(), doors, px: 2.5, pz: 7.5 })
  let sawHelp = false
  for (let i = 0; i < 100; i++) {
    ctx.time += 0.1
    sys.update(0.1, ctx)
    if (helper.bubbleText === REFUGE.strings.helperHelp) sawHelp = true
  }
  assert.ok(sawHelp, 'helper asks for help in a bubble')
  assert.equal(helper.state, 'needs-help')
  assert.deepEqual([helper.x, helper.z], start, 'helper never moves on its own')
})

test('H starts guiding: helper follows slowly behind; H again releases; far ahead -> "Wait for me!"', () => {
  const { sys, doors, hooks } = makeRoomSystem()
  const helper = sys.helper
  const ctx = makeCtx({ fire: fakeFire(), doors, px: helper.x + 0.5, pz: helper.z })

  // too far to help
  assert.equal(sys.toggleHelper(helper.x + 5, helper.z, 0), null)
  assert.equal(helper.state, 'needs-help')
  const prompt = sys.helperPrompt(helper.x + 1, helper.z)
  assert.ok(prompt && prompt.kind === 'help')
  assert.equal(sys.helperPrompt(helper.x + REFUGE.helper.promptDistance + 0.2, helper.z), null)

  // H within range -> guiding starts
  assert.equal(sys.toggleHelper(helper.x + 1, helper.z, 1.0), 'started')
  assert.equal(helper.state, 'guided')
  assert.equal(hooks.start, 1)

  // move the player slowly along the room; the helper follows behind
  const startX = helper.x
  const startZ = helper.z
  const target = { x: Math.min(12.5, helper.x + 4), z: Math.max(2.5, helper.z - 3) }
  let sawMoving = false
  for (let i = 0; i < 500; i++) {
    ctx.time += 0.05
    // player walks at 0.6 cells/s toward the target (slower than the helper)
    const dx = target.x - ctx.player.x
    const dz = target.z - ctx.player.z
    const d = Math.hypot(dx, dz)
    if (d > 0.05) {
      const stepLen = Math.min(d, 0.6 * 0.05)
      ctx.player.x += (dx / d) * stepLen
      ctx.player.z += (dz / d) * stepLen
    }
    sys.update(0.05, ctx)
    if (helper.moving) {
      sawMoving = true
      assert.ok(
        helper.currentSpeed <= NPC.speed * REFUGE.helper.speedFactor + 1e-6,
        `helper speed ${helper.currentSpeed} <= ${NPC.speed * REFUGE.helper.speedFactor}`,
      )
      assert.ok(helper.currentSpeed > 0)
    }
  }
  assert.ok(sawMoving, 'helper walked while guided')
  const moved = Math.hypot(helper.x - startX, helper.z - startZ)
  assert.ok(moved > 1.0, `helper followed the player (${moved.toFixed(2)} cells)`)
  assert.ok(
    Math.hypot(ctx.player.x - helper.x, ctx.player.z - helper.z) <= REFUGE.helper.guideDistance + 1,
    'helper kept up within the guiding distance',
  )

  // player runs far ahead -> helper stops and says "Wait for me!"
  ctx.player.x = helper.x < 7.5 ? 13.5 : 1.2
  ctx.player.z = helper.z
  const waitPos = [helper.x, helper.z]
  ctx.time += 0.2
  sys.update(0.2, ctx)
  assert.equal(helper.waiting, true)
  assert.equal(helper.bubbleText, REFUGE.strings.waitForMe)
  for (let i = 0; i < 10; i++) {
    ctx.time += 0.05
    sys.update(0.05, ctx)
  }
  assert.deepEqual([helper.x, helper.z], waitPos, 'waiting helper does not move')
  // player comes back within resumeDistance -> helper moves again
  ctx.player.x = helper.x + REFUGE.helper.resumeDistance - 0.5
  ctx.player.z = helper.z
  ctx.time += 0.2
  sys.update(0.2, ctx)
  assert.equal(helper.waiting, false)

  // H again releases them; they stay put
  assert.equal(sys.toggleHelper(helper.x + 0.5, helper.z, ctx.time), 'released')
  assert.equal(helper.state, 'needs-help')
  const relPos = [helper.x, helper.z]
  ctx.player.x = helper.x + 4
  for (let i = 0; i < 20; i++) {
    ctx.time += 0.05
    sys.update(0.05, ctx)
  }
  assert.deepEqual([helper.x, helper.z], relPos, 'released helper stays put')
})

// ---------------------------------------------------------------------------
// helper smoke exposure multiplier
// ---------------------------------------------------------------------------

test('helper exposure builds faster than other NPCs in smoke', () => {
  const { sys, doors } = makeRoomSystem()
  const helper = sys.helper
  // raw exposure 0.25 is under the 0.3 threshold for coworkers, but the
  // helper's multiplier (1.6) pushes them into smoke
  const ctx = makeCtx({ fire: fakeFire(), smoke: flatSmoke(0.25), doors, px: 2.5, pz: 7.5 })
  run(sys, 1.0, ctx)
  assert.equal(helper.inSmoke, true, 'helper in smoke at 0.25 raw exposure')
  assert.ok(
    Math.abs(helper.exposure - 0.25 * REFUGE.helper.smokeExposureMultiplier) < 1e-6,
    `helper exposure ${helper.exposure}`,
  )
  assert.ok(sys.npcs.every((n) => !n.inSmoke), 'coworkers not in smoke at 0.25 raw exposure')
  assert.ok(
    helper.smokeTime >= 1.0 * REFUGE.helper.smokeExposureMultiplier - 0.01,
    `helper smoke timer builds faster (${helper.smokeTime.toFixed(2)})`,
  )

  // heavy smoke: helper collapses sooner than the coworkers
  const sys2 = makeRoomSystem()
  const ctx2 = makeCtx({ fire: fakeFire(), smoke: flatSmoke(0.9), doors: sys2.doors, px: 2.5, pz: 7.5 })
  run(sys2.sys, 4.3, ctx2)
  assert.equal(sys2.sys.helper.state, 'down', 'helper NOT RESPONDING after ~3.75 s')
  assert.ok(
    sys2.sys.npcs.some((n) => n.state !== 'down'),
    'coworkers still standing at 4.3 s (6 s threshold)',
  )
})

test('floor warden stands at the assembly point, is not a roll-call coworker, and asks "Is everyone here?"', () => {
  const { sys, doors } = makeRoomSystem()
  const w = sys.warden
  assert.ok(w, 'warden exists when there is an assembly point')
  assert.equal(w.name, REFUGE.strings.wardenName)
  const dw = Math.hypot(w.x - ROOM_ASSEMBLY.worldX, w.z - ROOM_ASSEMBLY.worldZ)
  assert.ok(dw <= 2, `warden stands at the assembly point (${dw.toFixed(2)} cells away)`)
  assert.ok(!sys.rollCallPeople().includes(w), 'warden is not listed in the roll call')
  assert.ok(!sys.npcs.includes(w), 'warden is not a coworker NPC')
  // player arrives at the assembly point -> the warden asks
  const ctx = makeCtx({ fire: fakeFire(), doors, px: ROOM_ASSEMBLY.worldX, pz: ROOM_ASSEMBLY.worldZ })
  run(sys, 0.6, ctx)
  assert.equal(w.bubbleText, REFUGE.strings.wardenAsk)
  // far away -> no bubble
  const sys2 = makeRoomSystem()
  const far = makeCtx({ fire: fakeFire(), doors: sys2.doors, px: 2.5, pz: 7.5 })
  run(sys2.sys, 0.6, far)
  assert.equal(sys2.sys.warden.bubbleText, '')
})

test('helper standing in fire collapses (NOT RESPONDING)', () => {
  const { sys, doors } = makeRoomSystem()
  const helper = sys.helper
  const fire = fakeFire([{ x: Math.floor(helper.x), y: Math.floor(helper.z) }])
  const ctx = makeCtx({ fire, doors, px: 2.5, pz: 7.5 })
  run(sys, 0.3, ctx)
  assert.equal(helper.state, 'down')
  assert.equal(helper.teamState, 'silent')
})

// ---------------------------------------------------------------------------
// sheltering at the area of refuge
// ---------------------------------------------------------------------------

test('guided helper waits at the refuge until the player is near, then becomes SHELTERED', () => {
  const { sys, doors, hooks } = makeRoomSystem()
  const helper = sys.helper
  const refuge = sys.refuge
  assert.ok(refuge)
  const ctx = makeCtx({ fire: fakeFire(), doors, px: helper.x + 0.5, pz: helper.z })
  assert.equal(sys.toggleHelper(helper.x + 0.5, helper.z, 0), 'started')
  // put the helper at the refuge, player within guiding distance but > playerNearRefuge
  helper.x = refuge.cx
  helper.z = refuge.cz
  ctx.player.x = refuge.cx - (REFUGE.helper.playerNearRefuge + 1)
  ctx.player.z = refuge.cz
  run(sys, 0.5, ctx)
  assert.equal(helper.state, 'guided', 'not sheltered while the player is still a few cells away')
  assert.equal(helper.atRefuge, true, 'helper waits at the refuge')
  const waitPos = [helper.x, helper.z]

  // player comes within a few cells -> SHELTERED with the line
  ctx.player.x = refuge.cx - 1
  ctx.player.z = refuge.cz
  run(sys, 0.3, ctx)
  assert.equal(helper.state, 'sheltered')
  assert.equal(helper.teamState, 'sheltered')
  assert.equal(helper.bubbleText, REFUGE.strings.sheltered)
  assert.equal(hooks.sheltered, 1)

  // the player continues alone; the sheltered helper stays put
  ctx.player.x = 2.5
  ctx.player.z = 7.5
  run(sys, 1.5, ctx)
  assert.equal(helper.state, 'sheltered')
  assert.deepEqual([helper.x, helper.z], waitPos)
  assert.equal(sys.helperPrompt(ctx.player.x, ctx.player.z), null)
  assert.equal(sys.toggleHelper(ctx.player.x, ctx.player.z, ctx.time), null)
})

// ---------------------------------------------------------------------------
// roll call correctness
// ---------------------------------------------------------------------------

test('roll call: selected set + WHERE options, including NOT RESPONDING and no helper', () => {
  const { sys } = makeRoomSystem()
  const refuge = sys.refuge
  const blockedExit = ROOM_USUAL
  const ctx = { map: ROOM, refuge, blockedExit }
  const people = [
    { id: 'a', name: 'A SAFE', state: 'safe', x: 2.5, z: 2.5 },
    { id: 'b', name: 'B DOWN', state: 'down', x: 5.5, z: 5.5 }, // inside -> desk
    { id: 'c', name: 'C CROWD', state: 'evacuating', x: blockedExit.x + 0.5, z: blockedExit.y + 0.5 },
    { id: 'd', name: 'D DOWN-EXIT', state: 'down', x: blockedExit.x + 1.5, z: blockedExit.y + 0.5 },
    { id: 'h', name: 'H HELPER', state: 'sheltered', x: refuge.cx, z: refuge.cz },
  ]
  assert.equal(rollCallNeeded(people), true)
  assert.equal(rollCallNeeded([{ state: 'safe' }]), false)

  const expected = rollCallExpected(people, ctx)
  assert.deepEqual(
    expected.map((e) => [e.id, e.missing, e.where]),
    [
      ['a', false, null],
      ['b', true, 'desk'],
      ['c', true, 'blocked-exit'],
      ['d', true, 'blocked-exit'],
      ['h', true, 'refuge'],
    ],
  )
  // a NOT RESPONDING coworker maps to where they were last
  assert.equal(rollCallOptionOf({ state: 'down', x: 5.5, z: 5.5 }, ctx), 'desk')
  assert.equal(rollCallOptionOf({ state: 'down', x: -2, z: -2 }, ctx), 'unknown')

  const good = evaluateRollCall(
    people,
    {
      selected: ['b', 'c', 'd', 'h'],
      where: { b: 'desk', c: 'blocked-exit', d: 'blocked-exit', h: 'refuge' },
    },
    ctx,
  )
  assert.equal(good.correct, true)
  assert.equal(good.partial, 1)
  assert.equal(good.earned, good.total)

  // selecting a SAFE coworker is wrong
  const extra = evaluateRollCall(
    people,
    {
      selected: ['a', 'b', 'c', 'd', 'h'],
      where: { b: 'desk', c: 'blocked-exit', d: 'blocked-exit', h: 'refuge' },
    },
    ctx,
  )
  assert.equal(extra.correct, false)
  assert.ok(extra.partial < 1 && extra.partial > 0, `partial ${extra.partial}`)

  // sheltered helper must be reported at AREA OF REFUGE
  const wrongWhere = evaluateRollCall(
    people,
    {
      selected: ['b', 'c', 'd', 'h'],
      where: { b: 'desk', c: 'blocked-exit', d: 'blocked-exit', h: 'desk' },
    },
    ctx,
  )
  assert.equal(wrongWhere.correct, false)
  assert.ok(wrongWhere.partial > 0.8 && wrongWhere.partial < 1)

  // missing one person -> partial credit, not correct
  const missingOne = evaluateRollCall(
    people,
    {
      selected: ['b', 'c', 'h'],
      where: { b: 'desk', c: 'blocked-exit', h: 'refuge' },
    },
    ctx,
  )
  assert.equal(missingOne.correct, false)
  assert.ok(missingOne.partial > 0 && missingOne.partial < 1)
  assert.ok(Math.abs(missingOne.partial - missingOne.earned / missingOne.total) < 1e-9)

  // no helper on the map (coworkers only)
  const noHelper = [
    { id: 'x', name: 'X', state: 'safe', x: 2.5, z: 2.5 },
    { id: 'y', name: 'Y', state: 'down', x: 4.5, z: 4.5 },
  ]
  const nh = evaluateRollCall(noHelper, { selected: ['y'], where: { y: 'desk' } }, ctx)
  assert.equal(nh.correct, true)

  // everyone SAFE: empty selection is correct; no roll call needed
  const allSafe = [
    { id: 'x', name: 'X', state: 'safe', x: 2.5, z: 2.5 },
    { id: 'y', name: 'Y', state: 'safe', x: 4.5, z: 4.5 },
  ]
  assert.equal(rollCallNeeded(allSafe), false)
  assert.equal(evaluateRollCall(allSafe, { selected: [], where: {} }, ctx).correct, true)
})

// ---------------------------------------------------------------------------
// recorder events
// ---------------------------------------------------------------------------

test('runLog records helper and roll call events; reset clears them', () => {
  const log = createRunLog()
  log.helperStarted(1.2)
  log.helperStarted(9.9) // one-shot
  log.helperGuided(0.5)
  log.helperGuided(0.25)
  log.helperSheltered(4.5)
  log.helperSheltered(9.9) // one-shot
  log.rollCallSubmit(false)
  assert.equal(log.events.rollCallSubmitted, true)
  assert.equal(log.events.rollCallCorrect, false)
  assert.equal(log.events.rollCallAttempts, 1)
  log.rollCallSubmit(true)
  assert.equal(log.events.rollCallCorrect, true)
  assert.equal(log.events.rollCallAttempts, 2)
  assert.equal(log.events.helperStartedAt, 1.2)
  assert.ok(Math.abs(log.events.helperGuidedSeconds - 0.75) < 1e-6)
  assert.equal(log.events.helperShelteredAt, 4.5)
  log.reset()
  assert.equal(log.events.helperStartedAt, null)
  assert.equal(log.events.helperGuidedSeconds, 0)
  assert.equal(log.events.helperShelteredAt, null)
  assert.equal(log.events.rollCallSubmitted, false)
  assert.equal(log.events.rollCallCorrect, false)
  assert.equal(log.events.rollCallAttempts, 0)
})

// ---------------------------------------------------------------------------
// debrief checklist items + NPC line
// ---------------------------------------------------------------------------

test('debrief checklist: helped + roll call are DONE, MISSED and NOT APPLICABLE', () => {
  const base = {
    map: ROOM,
    blockedExitId: 'A',
    result: { status: 'won', endReason: 'reached-assembly', exitId: 'B', timeTaken: 20, breathLeft: 1, secondsInSmoke: 0 },
    hasBelongings: false,
    npcTotal: 5,
  }
  const check = (helper, rollCall) => {
    const rl = createRunLog()
    rl.startAlarm(0)
    const items = buildChecklist({ ...base, runLog: rl, helper, rollCall })
    return Object.fromEntries(items.map((c) => [c.id, c]))
  }
  // both done
  let byId = check(
    { present: true, sheltered: true },
    { applicable: true, submitted: true, correct: true, attempts: 1, partial: 1, earned: 7, total: 7 },
  )
  assert.equal(byId.helped.status, 'done')
  assert.equal(byId.rollCall.status, 'done')
  assert.match(byId.helped.why, /area of refuge/)
  assert.match(byId.rollCall.why, /Responders risk their lives/)
  // helper missed, roll call partial -> missed with partial credit text
  byId = check(
    { present: true, sheltered: false },
    { applicable: true, submitted: true, correct: false, attempts: 2, partial: 5 / 7, earned: 5, total: 7 },
  )
  assert.equal(byId.helped.status, 'missed')
  assert.equal(byId.rollCall.status, 'missed')
  assert.match(byId.rollCall.detail, /71% correct \(5 of 7 answers\)/)
  // no helper / everyone safe -> both NOT APPLICABLE
  byId = check({ present: false, sheltered: false }, { applicable: false, submitted: false, correct: false, attempts: 0, partial: 0, earned: 0, total: 0 })
  assert.equal(byId.helped.status, 'na')
  assert.equal(byId.rollCall.status, 'na')
  // legacy callers (no helper / rollCall info) keep the old 11-item checklist
  const rl = createRunLog()
  const legacy = buildChecklist({ ...base, runLog: rl })
  assert.equal(legacy.length, 11)
  assert.equal(legacy.find((c) => c.id === 'helped'), undefined)
  assert.equal(legacy.find((c) => c.id === 'rollCall'), undefined)
})

test('debrief NPC line shows sheltered count when helper info is provided', () => {
  const { sys } = makeRoomSystem()
  const rl = createRunLog()
  rl.setNpcCount(5)
  rl.npcSafe()
  rl.npcSafe()
  const result = {
    status: 'won',
    endReason: 'reached-assembly',
    exitId: 'B',
    timeTaken: 20,
    breathLeft: 1,
    secondsInSmoke: 0,
  }
  const d = buildDebrief({
    map: ROOM,
    blockedExitId: 'A',
    assembly: ROOM_ASSEMBLY,
    result,
    runLog: rl,
    npcTotal: 5,
    helper: { present: true, sheltered: true },
    rollCall: { applicable: true, submitted: true, correct: true, attempts: 1, partial: 1, earned: 7, total: 7 },
  })
  assert.equal(d.npc.sheltered, 1)
  assert.equal(d.npc.summary, '2 of 5 coworkers reached safety, 1 sheltered')
  assert.equal(d.checklist.find((c) => c.id === 'helped').status, 'done')
  assert.equal(d.checklist.find((c) => c.id === 'rollCall').status, 'done')
  assert.equal(sys.helper.teamState, 'help')
})
