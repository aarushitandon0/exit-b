// Node tests for B3 parts 2 and 3: NPCs no longer circle at the blocked exit
// (they give up the habit when smoke reaches them, and exit choice has
// hysteresis), and the coworker who needs help really follows the player
// (FOLLOWING YOU → SHELTERED / SAFE) with wheelchair rules respected.
// Run with: npm test

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { HUD, NPC, REFUGE } from '../src/game/constants.js'
import { createNpcSystem, chooseRefuge, placeHelper, placeNpcs, rollCallExpected, teamStateOf } from '../src/game/npc.js'
import { createFireSim, findUsualExit } from '../src/game/fire.js'
import { createDoors } from '../src/game/doors.js'
import { createSmokeSim } from '../src/game/smoke.js'
import { placeAssemblyPoint } from '../src/game/outside.js'
import { furnishMap } from '../src/game/furnish.js'
import { buildChecklist } from '../src/game/debrief.js'
import { createRunLog } from '../src/game/runLog.js'
import { DEBRIEF } from '../src/game/constants.js'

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

// Open room 15x9, exits A (5,0), B (9,0), C (13,0); seat (2,2).
const ROOM = makeMap(
  [
    '#####E###E###E#',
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
      { id: 'C', x: 13, y: 0 },
    ],
    youAreHere: { x: 2, y: 2 },
  },
)
const ROOM_USUAL = { id: 'A', x: 5, y: 0 }
const ROOM_ASSEMBLY = { x: 9, y: -3, worldX: 9.5, worldZ: -2.5, radius: 1.5, side: 'north' }

// Two halves split by a wall; the only link is a stairs cell at (5,2).
const STAIRS_GAP = makeMap(
  [
    '###########',
    '#....#....#',
    '#....S....#',
    '#....#....#',
    '###########',
  ],
  {
    exits: [
      { id: 'A', x: 0, y: 1 },
      { id: 'B', x: 10, y: 1 },
    ],
    youAreHere: { x: 1, y: 1 },
  },
)

const fakeFire = (cells = []) => {
  const set = new Set(cells.map((c) => `${c.x},${c.y}`))
  return { burning: cells.slice(), isFireAt: (x, y) => set.has(`${x},${y}`) }
}
const cleanSmoke = { exposureAt: () => 0, concentrationAt: () => 0 }

function mulberry32(a) {
  let state = a >>> 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ---------------------------------------------------------------------------
// part 2: no circling, deterministic 60 s runs on all six maps
// ---------------------------------------------------------------------------

test('60 s on all six maps: nobody cycles, followers do not circle or drop at the blocked exit, sim is seed-deterministic', () => {
  for (const [name, raw] of MAPS) {
    const runOnce = () => {
      const map = JSON.parse(JSON.stringify(raw))
      const furnish = furnishMap(map)
      map.furniture = furnish
      const usualExit = findUsualExit(map, map.youAreHere, furnish.blocked)
      const assembly = placeAssemblyPoint(map, { blockedExitId: usualExit.id })
      const doors = createDoors(map, map.youAreHere)
      const fire = createFireSim(map, { usualExit, doors, rng: mulberry32(424242) })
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
      const player = { x: map.youAreHere.x + 0.5, z: map.youAreHere.y + 0.5 }
      const ctx = { fire, smoke, doors, player, time: 0 }
      const people = [...sys.npcs, ...(sys.helper ? [sys.helper] : [])]
      const trace = people.map(() => [])
      const dt = 0.1
      for (let i = 0; i < 600; i++) {
        ctx.time += dt
        doors.update(dt, { fire, smoke, playerX: player.x, playerZ: player.z })
        fire.step(dt)
        smoke.step(dt, fire.burning)
        sys.update(dt, ctx)
        for (let k = 0; k < people.length; k++) {
          const p = people[k]
          trace[k].push(`${p.state}|${Math.floor(p.x)},${Math.floor(p.z)}`)
        }
      }
      return { sys, people, trace, fire }
    }
    const a = runOnce()
    const b = runOnce()
    for (let k = 0; k < a.people.length; k++) {
      assert.deepEqual(a.trace[k], b.trace[k], `${name}: ${a.people[k].name} deterministic with a seed`)
      // count entries into each cell (a transition into a different cell)
      const entries = new Map()
      let prev = null
      let maxEntries = 0
      let topCell = ''
      for (const item of a.trace[k]) {
        const cell = item.slice(item.indexOf('|') + 1)
        if (cell !== prev) {
          const n = (entries.get(cell) || 0) + 1
          entries.set(cell, n)
          if (n > maxEntries) {
            maxEntries = n
            topCell = cell
          }
          prev = cell
        }
      }
      const p = a.people[k]
      assert.ok(
        maxEntries <= NPC.path.maxCellEntries,
        `${name}: ${p.name} (${p.role}) entered cell ${topCell} ${maxEntries} times — cycling`,
      )
      assert.ok(
        ['safe', 'sheltered', 'down', 'evacuating', 'needs-help', 'working', 'alerted'].includes(p.state),
        `${name}: ${p.name} ends in a sane state (${p.state})`,
      )
      assert.ok(!p.milling, `${name}: ${p.name} is not still milling at 60 s`)
      if (p.role === 'follower') {
        assert.notEqual(
          p.state,
          'down',
          `${name}: follower ${p.name} should give up the burning exit, not drop at it`,
        )
        assert.equal(p.redirected, true, `${name}: follower ${p.name} broke the habit`)
      }
    }
  }
})

test('follower breaks the habit when smoke reaches it, but still hesitates in clean air', () => {
  const doors = createDoors(ROOM, ROOM.youAreHere)
  const fire = fakeFire([{ x: 5, y: 1 }]) // usual exit A blocked by fire
  const ctx = {
    fire,
    smoke: cleanSmoke,
    doors,
    player: { x: 2.5, z: 7.5 },
    time: 0,
  }
  const sys = createNpcSystem(ROOM, {
    usualExit: ROOM_USUAL,
    assembly: ROOM_ASSEMBLY,
    seat: ROOM.youAreHere,
    doors,
  })
  const follower = sys.npcs.find((n) => n.role === 'follower')
  for (let i = 0; i < 100; i++) {
    ctx.time += 0.1
    sys.update(0.1, ctx)
  }
  assert.equal(follower.milling, true, 'hesitates at the blockage in clean air')
  assert.equal(follower.redirected, false)
  // thick smoke arrives at the follower's cell: within ~1 s they give up
  const thickSmoke = {
    exposureAt: () => 0,
    concentrationAt: (x, y) => (Math.hypot(x + 0.5 - follower.x, y + 0.5 - follower.z) < 2 ? 0.9 : 0),
  }
  ctx.smoke = thickSmoke
  for (let i = 0; i < 20; i++) {
    ctx.time += 0.1
    sys.update(0.1, ctx)
  }
  assert.equal(follower.redirected, true, 'gave up the usual exit when smoke reached them')
  assert.equal(follower.milling, false)
  assert.notEqual(follower.targetExit?.id, 'A', 'now heading for another exit')
})

test('exit choice has hysteresis: an NPC keeps its exit unless another is clearly closer', () => {
  const makeSys = () => {
    const doors = createDoors(ROOM, ROOM.youAreHere)
    const sys = createNpcSystem(ROOM, {
      usualExit: ROOM_USUAL, // A is blocked; B and C are open
      assembly: ROOM_ASSEMBLY,
      seat: ROOM.youAreHere,
      doors,
    })
    return { sys, doors }
  }
  const ctxFor = (doors, px, pz) => ({
    fire: fakeFire(),
    smoke: cleanSmoke,
    doors,
    player: { x: px, z: pz },
    time: 0,
  })
  // put a coworker exactly between B (9,0) and C (13,0)
  {
    const { sys, doors } = makeSys()
    const npc = sys.npcs.find((n) => n.role === 'coworker')
    for (const n of sys.npcs) if (n !== npc) n.state = 'safe'
    npc.state = 'evacuating'
    npc.teamState = 'evacuating'
    npc.x = 11.5
    npc.z = 5.5
    npc.targetExit = ROOM.exits[2] // C
    const ctx = ctxFor(doors, 2.5, 7.5)
    sys.update(0.2, ctx)
    assert.equal(npc.targetExit.id, 'C', 'kept C when B is no closer')
    // now move well towards B: B beats C by more than the margin -> switch
    npc.x = 9.5
    npc.z = 5.5
    npc.path = null
    npc.replanTimer = 0
    sys.update(0.2, ctx)
    assert.equal(npc.targetExit.id, 'B', 'switched to B once it was clearly closer')
  }
})

// ---------------------------------------------------------------------------
// part 3: helping a coworker really follows
// ---------------------------------------------------------------------------

test('team list shows FOLLOWING YOU while guided, then SHELTERED', () => {
  assert.equal(teamStateOf('guided'), 'following')
  assert.equal(HUD.team.states.following, 'FOLLOWING YOU')
  assert.ok(HUD.team.colors.following)
  assert.equal(HUD.team.states.sheltered, 'SHELTERED')
  assert.equal(HUD.team.states.safe, 'SAFE')
})

test('guided helper follows a walking player to the refuge at its own pace and becomes SHELTERED', () => {
  const doors = createDoors(ROOM, ROOM.youAreHere)
  const sys = createNpcSystem(ROOM, {
    usualExit: ROOM_USUAL,
    assembly: ROOM_ASSEMBLY,
    seat: ROOM.youAreHere,
    doors,
  })
  const helper = sys.helper
  const refuge = sys.refuge
  assert.ok(helper && refuge)
  // the player starts one cell from the helper and walks to the refuge along
  // the grid at the escort pace (helper speed × playerPaceFactor), like a
  // player holding W along the corridor
  const pace = NPC.speed * REFUGE.helper.speedFactor * REFUGE.helper.playerPaceFactor
  const player = { x: helper.x + 1, z: helper.z }
  // BFS cell route from the player's cell to the refuge cell
  const W = ROOM.width
  const prev = new Int32Array(W * ROOM.height).fill(-1)
  const seen = new Uint8Array(W * ROOM.height)
  const startK = Math.floor(player.z) * W + Math.floor(player.x)
  seen[startK] = 1
  const q = [[Math.floor(player.x), Math.floor(player.z)]]
  for (let head = 0; head < q.length; head++) {
    const [x, y] = q[head]
    for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      const nx = x + dx
      const ny = y + dy
      if (nx < 0 || ny < 0 || nx >= W || ny >= ROOM.height) continue
      if (ROOM.cells[ny][nx] !== '.') continue
      const k = ny * W + nx
      if (seen[k]) continue
      seen[k] = 1
      prev[k] = y * W + x
      q.push([nx, ny])
    }
  }
  const route = []
  for (let cur = refuge.y * W + refuge.x; cur !== -1 && cur !== startK; cur = prev[cur]) {
    route.push({ x: (cur % W) + 0.5, y: Math.floor(cur / W) + 0.5 })
  }
  route.reverse()
  route.push({ x: refuge.cx, y: refuge.cz })
  let wi = 0
  const ctx = { fire: fakeFire(), smoke: cleanSmoke, doors, player, time: 0 }
  assert.equal(sys.toggleHelper(player.x, player.z, 0), 'started')
  assert.equal(helper.state, 'guided')
  assert.equal(helper.teamState, 'following')
  const dt = 1 / 30
  let sawWalking = false
  let maxGap = 0
  for (let i = 0; i < 60 / dt; i++) {
    ctx.time += dt
    const wp = route[wi]
    const dx = wp.x - player.x
    const dz = wp.y - player.z
    const d = Math.hypot(dx, dz)
    if (d < 0.05 && wi < route.length - 1) wi++
    else if (d > 0.01) {
      const s = Math.min(d, pace * dt)
      player.x += (dx / d) * s
      player.z += (dz / d) * s
    }
    sys.update(dt, ctx)
    if (helper.moving) {
      sawWalking = true
      assert.ok(
        helper.currentSpeed <= NPC.speed * REFUGE.helper.speedFactor + 1e-6,
        'helper never walks faster than its own (slow) pace',
      )
    }
    maxGap = Math.max(maxGap, Math.hypot(player.x - helper.x, player.z - helper.z))
    if (helper.state === 'sheltered') break
  }
  assert.ok(sawWalking, 'helper actually walked')
  assert.equal(helper.state, 'sheltered', 'helper reached the refuge and sheltered')
  assert.equal(helper.teamState, 'sheltered')
  assert.ok(maxGap <= REFUGE.helper.guideDistance + 1.5, `helper kept up (max gap ${maxGap.toFixed(2)})`)
  // H again has no effect once sheltered; the helper stays put
  const pos = [helper.x, helper.z]
  assert.equal(sys.toggleHelper(helper.x + 0.5, helper.z, ctx.time), null)
  for (let i = 0; i < 20; i++) sys.update(0.1, ctx)
  assert.deepEqual([helper.x, helper.z], pos)
  // roll call: a sheltered helper is missing, at the AREA OF REFUGE
  const expected = rollCallExpected([helper], { map: ROOM, refuge, blockedExit: ROOM_USUAL })
  assert.equal(expected[0].missing, true)
  assert.equal(expected[0].where, 'refuge')
})

test('H again releases: helper stays put and goes back to NEEDS HELP', () => {
  const doors = createDoors(ROOM, ROOM.youAreHere)
  const sys = createNpcSystem(ROOM, {
    usualExit: ROOM_USUAL,
    assembly: ROOM_ASSEMBLY,
    seat: ROOM.youAreHere,
    doors,
  })
  const helper = sys.helper
  const ctx = { fire: fakeFire(), smoke: cleanSmoke, doors, player: { x: helper.x + 1, z: helper.z }, time: 0 }
  assert.equal(sys.toggleHelper(helper.x + 1, helper.z, 0), 'started')
  assert.equal(helper.teamState, 'following')
  ctx.player.x = helper.x + 4
  for (let i = 0; i < 20; i++) {
    ctx.time += 0.1
    sys.update(0.1, ctx)
  }
  assert.equal(sys.toggleHelper(helper.x + 0.5, helper.z, ctx.time), 'released')
  assert.equal(helper.state, 'needs-help')
  assert.equal(helper.teamState, 'help')
  const pos = [helper.x, helper.z]
  for (let i = 0; i < 30; i++) {
    ctx.time += 0.1
    sys.update(0.1, ctx)
  }
  assert.deepEqual([helper.x, helper.z], pos, 'released helper stays put')
})

test('wheelchair helper never uses stairs or lifts, and every map has a refuge it can reach without them', () => {
  // synthetic: the only link between the halves is a stairs cell — the helper
  // must not cross it while following the player
  {
    const doors = createDoors(STAIRS_GAP, STAIRS_GAP.youAreHere)
    const sys = createNpcSystem(STAIRS_GAP, {
      usualExit: STAIRS_GAP.exits[0],
      seat: STAIRS_GAP.youAreHere,
      doors,
    })
    const helper = sys.helper
    assert.ok(helper, 'helper exists on the synthetic map')
    // put the helper on the left half (the seat's side) and the player on the right
    helper.x = 3.5
    helper.z = 2.5
    const ctx = {
      fire: fakeFire(),
      smoke: cleanSmoke,
      doors,
      player: { x: 4.5, z: 2.5 },
      time: 0,
    }
    assert.equal(sys.toggleHelper(ctx.player.x, ctx.player.z, 0), 'started')
    // player moves to the right half, across the stairs cell
    ctx.player.x = 8.5
    ctx.player.z = 2.5
    for (let i = 0; i < 300; i++) {
      ctx.time += 0.1
      sys.update(0.1, ctx)
    }
    const hx = Math.floor(helper.x)
    const hy = Math.floor(helper.z)
    assert.notEqual(STAIRS_GAP.cells[hy][hx], 'S', 'helper never stands on the stairs cell')
    assert.ok(hx < 5, `helper stays on its own side of the stairs (x=${helper.x.toFixed(2)})`)
  }
  // all six real maps: the chosen refuge is reachable from the helper start
  // over floor / door / exit cells only (no stairs, no lifts)
  for (const [name, raw] of MAPS) {
    const map = JSON.parse(JSON.stringify(raw))
    const furn = furnishMap(map)
    map.furniture = furn
    const seat = map.youAreHere
    const usualExit = findUsualExit(map, seat, furn.blocked)
    const specs = placeNpcs(map, { seat, blocked: furn.blocked, belongings: furn.belongings })
    const helper = placeHelper(map, { seat, blocked: furn.blocked, belongings: furn.belongings, occupied: specs })
    const refuge = chooseRefuge(map, { blocked: furn.blocked, seat, helperStart: helper, usualExit })
    assert.ok(refuge, `${name}: refuge exists`)
    const W = map.width
    const H = map.height
    const seen = new Uint8Array(W * H)
    const q = [[helper.x, helper.y]]
    seen[helper.y * W + helper.x] = 1
    for (let head = 0; head < q.length; head++) {
      const [x, y] = q[head]
      for (const [dx, dy] of [
        [0, 1],
        [0, -1],
        [1, 0],
        [-1, 0],
      ]) {
        const nx = x + dx
        const ny = y + dy
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue
        const ch = map.cells[ny][nx]
        if (ch !== '.' && ch !== 'D' && ch !== 'E') continue // no stairs, no lifts
        const k = ny * W + nx
        if (seen[k] || furn.blocked[k]) continue
        seen[k] = 1
        q.push([nx, ny])
      }
    }
    assert.ok(
      seen[refuge.y * W + refuge.x],
      `${name}: wheelchair helper can reach the refuge (${refuge.x},${refuge.y}) without stairs or lifts`,
    )
  }
})

test('a helper who can walk is guided out to the assembly point → SAFE, debrief marks it DONE', () => {
  const doors = createDoors(ROOM, ROOM.youAreHere)
  const hooks = { safe: 0 }
  const sys = createNpcSystem(ROOM, {
    usualExit: ROOM_USUAL,
    assembly: ROOM_ASSEMBLY,
    seat: ROOM.youAreHere,
    doors,
    helperCanWalk: true,
    hooks: { onSafe: (n) => { if (n.role === 'helper') hooks.safe += 1 } },
  })
  const helper = sys.helper
  assert.equal(helper.canWalk, true)
  assert.equal(sys.refuge?.kind === 'exit-lobby' || sys.refuge?.kind === 'stairs', true)
  const ctx = { fire: fakeFire(), smoke: cleanSmoke, doors, player: { x: helper.x + 1, z: helper.z }, time: 0 }
  assert.equal(sys.toggleHelper(ctx.player.x, ctx.player.z, 0), 'started')
  assert.equal(helper.teamState, 'following')
  for (let i = 0; i < 600 && helper.state !== 'safe'; i++) {
    ctx.time += 0.1
    sys.update(0.1, ctx)
  }
  assert.equal(helper.state, 'safe', 'walking helper reached the assembly point')
  assert.equal(helper.teamState, 'safe')
  assert.ok(hooks.safe >= 1)
  // roll call: a SAFE helper is not missing
  const expected = rollCallExpected([helper], { map: ROOM, refuge: sys.refuge, blockedExit: ROOM_USUAL })
  assert.equal(expected[0].missing, false)
  // debrief checklist: helped = DONE
  const rl = createRunLog()
  rl.startAlarm(0)
  const items = buildChecklist({
    map: ROOM,
    blockedExitId: 'A',
    result: {
      status: 'won',
      endReason: 'reached-assembly',
      exitId: 'B',
      timeTaken: 30,
      breathLeft: 1,
      secondsInSmoke: 0,
    },
    runLog: rl,
    hasBelongings: false,
    npcTotal: 5,
    helper: { present: true, sheltered: false, safe: true },
  })
  const helped = items.find((i) => i.id === 'helped')
  assert.equal(helped.status, 'done')
  assert.equal(helped.detail, DEBRIEF.strings.checklist.items.helped.doneSafe)
})
