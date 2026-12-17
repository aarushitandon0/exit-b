// Coworker NPCs (mechanics 4, part 1): pure logic, no Three.js, no DOM.
// Node-testable. NPCs are created at runtime from any map — nothing about them
// is stored in map JSON.
//
// States: WORKING → ALERTED → EVACUATING → SAFE, plus NOT RESPONDING ('down').
// Roles:
//   follower — heads for the player's usual (blocked) exit out of habit, mills
//              near the blockage, and only redirects on a shout or after the
//              long timeout.
//   doubter  — stays WORKING at a desk until shouted at or the long delay
//              expires, then evacuates to the nearest open exit by safe path.
//   coworker — reacts to the alarm after its seeded reaction delay and walks
//              to the nearest open exit by safe path.
//
// fire.js and smoke.js are read-only here: we only call isFireAt /
// concentrationAt / exposureAt. Doors are opened through DoorSystem.open()
// (never hot doors) so the existing leaf swing animates.

import { DOORS, NPC, OUTSIDE, PLAYER, REFUGE } from './constants.js'
import { isWalkable } from './fire.js'
import { isOutdoorWalkable } from './outside.js'
import { moveWithCollision } from './collision.js'
import { seatsOf } from '../maps/seats.js'

const WALKABLE = new Set(['.', 'D', 'E', 'L', 'S'])
const DIRS4 = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
]
const TAU = Math.PI * 2

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)

function hashString(str) {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function mulberry32(a) {
  let state = a >>> 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function mapSeedKey(map) {
  const exits = (map.exits ?? []).map((e) => `${e.id}:${e.x},${e.y}`).join(';')
  const seats = seatsOf(map)
    .map((s) => `${s.x},${s.y}`)
    .join(';')
  return `${map.width}x${map.height}|${map.cells.join('/')}|${exits}|${seats}`
}

const idx = (map, x, y) => y * map.width + x
const inBounds = (map, x, y) => x >= 0 && y >= 0 && x < map.width && y < map.height

// ---------------------------------------------------------------------------
// placement (deterministic, seeded by the map)
// ---------------------------------------------------------------------------

/** Flood-fill rooms: floor cells separated by door cells ('D'), like furnish.js. */
function detectRooms(map) {
  const W = map.width
  const H = map.height
  const cells = map.cells
  const seen = new Uint8Array(W * H)
  const roomOf = new Int16Array(W * H).fill(-1)
  const rooms = []
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const ch = cells[y][x]
      if (!WALKABLE.has(ch) || ch === 'D' || seen[y * W + x]) continue
      const id = rooms.length
      const room = { id, cells: [] }
      const queue = [[x, y]]
      seen[y * W + x] = 1
      roomOf[y * W + x] = id
      for (let head = 0; head < queue.length; head++) {
        const [cx, cy] = queue[head]
        room.cells.push({ x: cx, y: cy })
        for (const [dx, dy] of DIRS4) {
          const nx = cx + dx
          const ny = cy + dy
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue
          const nch = cells[ny][nx]
          if (!WALKABLE.has(nch) || nch === 'D') continue
          const ni = ny * W + nx
          if (seen[ni]) continue
          seen[ni] = 1
          roomOf[ni] = id
          queue.push([nx, ny])
        }
      }
      rooms.push(room)
    }
  }
  return { rooms, roomOf }
}

/** Walkable + unblocked reach mask from one cell (doors passable). */
function reachFrom(map, blocked, sx, sy) {
  const W = map.width
  const H = map.height
  const cells = map.cells
  const seen = new Uint8Array(W * H)
  if (!inBounds(map, sx, sy) || !WALKABLE.has(cells[sy][sx])) return seen
  if (blocked && blocked[sy * W + sx]) return seen
  const queue = [[sx, sy]]
  seen[sy * W + sx] = 1
  for (let head = 0; head < queue.length; head++) {
    const [x, y] = queue[head]
    for (const [dx, dy] of DIRS4) {
      const nx = x + dx
      const ny = y + dy
      if (!inBounds(map, nx, ny) || !WALKABLE.has(cells[ny][nx])) continue
      const i = ny * W + nx
      if (seen[i] || (blocked && blocked[i])) continue
      seen[i] = 1
      queue.push([nx, ny])
    }
  }
  return seen
}

/** How desk-like a floor cell is: next to a wall (2) or furniture / doorway (1). */
function deskScore(map, blocked, x, y) {
  let score = 0
  for (const [dx, dy] of DIRS4) {
    const nx = x + dx
    const ny = y + dy
    if (!inBounds(map, nx, ny)) continue
    const ch = map.cells[ny][nx]
    if (ch === '#') score += 2
    else if (ch === 'D') score += 1
    else if (blocked && blocked[idx(map, nx, ny)]) score += 1
  }
  return score
}

function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const t = arr[i]
    arr[i] = arr[j]
    arr[j] = t
  }
  return arr
}

/**
 * Deterministic NPC placement for a map. Returns an array of specs:
 * { index, id, name, shirt, role, x, y, cx, cz, yaw, reactionDelay, rngSeed }.
 * `opts`: { blocked, seat, belongings, seed }
 */
export function placeNpcs(map, opts = {}) {
  const { blocked = null, belongings = null, seed = NPC.seed } = opts
  const seat = opts.seat ?? map.youAreHere ?? seatsOf(map)[0] ?? null
  const { rooms, roomOf } = detectRooms(map)
  const rng = mulberry32((hashString(mapSeedKey(map)) ^ seed) >>> 0)
  const W = map.width
  const H = map.height
  const cells = map.cells

  // count: 4 on small maps, +1 per roomsPerExtra rooms above base, capped at max
  const roomCount = Math.max(1, rooms.length)
  const wanted = Math.min(
    NPC.count.max,
    NPC.count.base + Math.floor(Math.max(0, roomCount - NPC.count.base) / NPC.count.roomsPerExtra),
  )

  const excluded = new Set()
  const excludeCell = (x, y) => {
    if (inBounds(map, x, y)) excluded.add(idx(map, x, y))
  }
  if (seat) excludeCell(seat.x, seat.y)
  if (belongings) excludeCell(belongings.x, belongings.y)
  for (const ex of map.exits ?? []) excludeCell(ex.x, ex.y)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const ch = cells[y][x]
      if (ch === 'L' || ch === 'S' || ch === 'D') excludeCell(x, y)
    }
  }

  const reach = seat ? reachFrom(map, blocked, seat.x, seat.y) : null
  const valid = []
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (cells[y][x] !== '.') continue
      const i = y * W + x
      if (excluded.has(i)) continue
      if (blocked && blocked[i]) continue
      if (reach && !reach[i]) continue
      valid.push({ x, y, i })
    }
  }

  const seatRoom = seat && inBounds(map, seat.x, seat.y) ? roomOf[idx(map, seat.x, seat.y)] : -1
  const seatX = seat ? seat.x + 0.5 : 0
  const seatZ = seat ? seat.y + 0.5 : 0

  const placed = []

  // ---- doubter: desk-like spot within ~maxDistanceFromSeat cells of the seat
  if (seat && valid.length > 0) {
    const D = NPC.doubter
    const withDist = valid.map((c) => {
      const d = Math.hypot(c.x + 0.5 - seatX, c.y + 0.5 - seatZ)
      return { ...c, d, desk: deskScore(map, blocked, c.x, c.y) }
    })
    let cands = withDist.filter((c) => c.d >= D.minDistanceFromSeat && c.d <= D.maxDistanceFromSeat)
    if (cands.length === 0) cands = withDist.filter((c) => c.d >= D.minDistanceFromSeat)
    if (cands.length === 0) cands = withDist
    const bestDesk = Math.max(...cands.map((c) => c.desk))
    // prefer genuinely desk-like spots (next to a wall / furniture) when any exist
    let pool = bestDesk > 0 ? cands.filter((c) => c.desk === bestDesk) : cands
    pool = pool.slice().sort((a, b) => a.d - b.d || a.y - b.y || a.x - b.x)
    const top = pool.slice(0, Math.min(3, pool.length))
    const pick = top[Math.floor(rng() * top.length)]
    placed.push({ x: pick.x, y: pick.y, role: 'doubter' })
  }

  // ---- the others: preferably in rooms other than the seat room, spread out
  const minDist = (c, dist) =>
    placed.every((p) => Math.hypot(p.x - c.x, p.y - c.y) >= dist)
  const order = shuffle(valid.slice(), rng)
  const passes = [
    (c) => roomOf[c.i] !== seatRoom,
    () => true,
  ]
  for (const pass of passes) {
    if (placed.length >= wanted) break
    for (const c of order) {
      if (placed.length >= wanted) break
      if (!pass(c)) continue
      if (placed.some((p) => p.x === c.x && p.y === c.y)) continue
      if (!minDist(c, 2.0)) continue
      placed.push({ x: c.x, y: c.y, role: 'coworker' })
    }
  }
  // last resort: relax spacing so we still reach the wanted count when possible
  if (placed.length < wanted) {
    for (const c of order) {
      if (placed.length >= wanted) break
      if (placed.some((p) => p.x === c.x && p.y === c.y)) continue
      if (!minDist(c, 1.0)) continue
      placed.push({ x: c.x, y: c.y, role: 'coworker' })
    }
  }

  // ---- roles: placed[0] is the doubter, next 1-2 are crowd-followers
  const total = placed.length
  const followerCount =
    total >= NPC.followers.largeAtCount ? NPC.followers.large : NPC.followers.small
  let followersLeft = followerCount
  for (let i = 0; i < total; i++) {
    if (placed[i].role === 'doubter') continue
    if (followersLeft > 0) {
      placed[i].role = 'follower'
      followersLeft -= 1
    } else {
      placed[i].role = 'coworker'
    }
  }

  const names = shuffle(NPC.names.slice(), rng)
  const shirts = shuffle(NPC.shirts.slice(), rng)

  return placed.map((p, i) => {
    const cx = p.x + 0.5
    const cz = p.y + 0.5
    // seated people face the nearest wall / desk edge; walkers face -Z at spawn
    let yaw = rng() * TAU
    if (p.role === 'doubter') {
      let best = null
      let bestScore = -1
      for (const [dx, dy] of DIRS4) {
        const nx = p.x + dx
        const ny = p.y + dy
        if (!inBounds(map, nx, ny)) continue
        let s = 0
        if (cells[ny][nx] === '#') s = 2
        else if (blocked && blocked[idx(map, nx, ny)]) s = 1
        else if (cells[ny][nx] === 'D') s = 1
        if (s > bestScore) {
          bestScore = s
          best = [dx, dy]
        }
      }
      if (best) yaw = Math.atan2(-best[0], -best[1])
    }
    return {
      index: i,
      id: `npc-${i + 1}`,
      name: names[i % names.length],
      shirt: shirts[i % shirts.length],
      role: p.role,
      x: p.x,
      y: p.y,
      cx,
      cz,
      yaw,
      reactionDelay: NPC.reaction.base + rng() * NPC.reaction.spread,
      rngSeed: (hashString(`${p.x},${p.y},${i}`) ^ seed ^ (i * 7919)) >>> 0,
    }
  })
}

// ---------------------------------------------------------------------------
// mechanics 4, part 2: helper placement, area of refuge, roll call (pure)
// ---------------------------------------------------------------------------

/**
 * Deterministic placement for the coworker who needs help (wheelchair).
 * One per map, none on very small maps with fewer than REFUGE.helper.minNpcs
 * coworkers. Prefers a floor cell in a room away from exits, within about
 * REFUGE.helper.maxDistanceFromSeat cells of the seat, never on furniture,
 * door, exit, lift, stairs or another person. Returns a spec like placeNpcs
 * entries (role 'helper') or null.
 */
export function placeHelper(map, opts = {}) {
  const { blocked = null, belongings = null, occupied = [], seed = NPC.seed } = opts
  const seat = opts.seat ?? map.youAreHere ?? seatsOf(map)[0] ?? null
  const H = REFUGE.helper
  if (occupied.length < H.minNpcs) return null
  const W = map.width
  const cells = map.cells
  const { rooms, roomOf } = detectRooms(map)
  const rng = mulberry32((hashString(mapSeedKey(map)) ^ seed ^ 0x51f7) >>> 0)
  const reach = seat ? reachFrom(map, blocked, seat.x, seat.y) : null
  const seatRoom = seat && inBounds(map, seat.x, seat.y) ? roomOf[idx(map, seat.x, seat.y)] : -1
  const exits = map.exits ?? []
  const roomHasExit = new Uint8Array(Math.max(1, rooms.length))
  for (const ex of exits) {
    if (!inBounds(map, ex.x, ex.y)) continue
    const r = roomOf[idx(map, ex.x, ex.y)]
    if (r >= 0) roomHasExit[r] = 1
  }
  const occupiedSet = new Set(occupied.map((p) => idx(map, p.x, p.y)))
  if (seat) occupiedSet.add(idx(map, seat.x, seat.y))
  if (belongings) occupiedSet.add(idx(map, belongings.x, belongings.y))
  const seatX = seat ? seat.x + 0.5 : 0
  const seatZ = seat ? seat.y + 0.5 : 0

  const cands = []
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < W; x++) {
      if (cells[y][x] !== '.') continue // never a wall, door, exit, lift or stairs cell
      const i = y * W + x
      if (occupiedSet.has(i)) continue
      if (blocked && blocked[i]) continue
      if (reach && !reach[i]) continue
      const cx = x + 0.5
      const cz = y + 0.5
      const distSeat = Math.hypot(cx - seatX, cz - seatZ)
      let distExit = Infinity
      for (const ex of exits) {
        const d = Math.hypot(cx - (ex.x + 0.5), cz - (ex.y + 0.5))
        if (d < distExit) distExit = d
      }
      const room = roomOf[i]
      cands.push({
        x,
        y,
        i,
        distSeat,
        distExit,
        room,
        inExitRoom: room >= 0 && roomHasExit[room] === 1,
        desk: deskScore(map, blocked, x, y),
      })
    }
  }
  if (cands.length === 0) return null

  // preference tiers: near the seat, away from exits, not in an exit room
  const tiers = [
    (c) =>
      c.distSeat <= H.maxDistanceFromSeat &&
      c.distExit >= H.minExitDistance &&
      !c.inExitRoom &&
      c.room !== seatRoom,
    (c) => c.distSeat <= H.maxDistanceFromSeat && c.distExit >= H.minExitDistance && !c.inExitRoom,
    (c) => c.distSeat <= H.maxDistanceFromSeat && c.distExit >= H.minExitDistance,
    (c) => c.distSeat <= H.maxDistanceFromSeat,
    () => true,
  ]
  let pool = []
  for (const pass of tiers) {
    pool = cands.filter(pass)
    if (pool.length > 0) break
  }
  pool = pool.slice().sort((a, b) => {
    const sa = a.distExit + (a.room !== seatRoom ? 2 : 0) + a.desk * 0.15
    const sb = b.distExit + (b.room !== seatRoom ? 2 : 0) + b.desk * 0.15
    return sb - sa || a.y - b.y || a.x - b.x
  })
  const top = pool.slice(0, Math.min(H.candidatePool, pool.length))
  const pick = top[Math.floor(rng() * top.length)]

  const usedNames = new Set(occupied.map((p) => p.name))
  const name = NPC.names.find((n) => !usedNames.has(n)) ?? 'HELPER'
  return {
    index: occupied.length,
    id: 'npc-helper',
    name,
    shirt: H.shirt,
    role: 'helper',
    x: pick.x,
    y: pick.y,
    cx: pick.x + 0.5,
    cz: pick.y + 0.5,
    yaw: rng() * TAU,
    reactionDelay: 0,
    rngSeed: (hashString(`${pick.x},${pick.y},helper`) ^ seed ^ 0x9e37) >>> 0,
  }
}

/**
 * Deterministic area-of-refuge choice for a map.
 * - If the map has stairs (S cells): the floor cell cluster next to the stairs
 *   cell that is farthest from the fire start (walkable cells inside the
 *   blocked usual exit, like fire.js), never the blocked exit.
 * - Otherwise: a floor spot just inside a NON-blocked exit lobby, farthest
 *   from the fire start.
 * - Never in the seat room when another choice exists, and always reachable
 *   from the helper's start (or the seat when there is no helper).
 * Returns { x, y, cx, cz, kind, room, exitId, stairs, fireDistance } or null.
 */
export function chooseRefuge(map, opts = {}) {
  const { blocked = null, wheelchair = true } = opts
  const seat = opts.seat ?? map.youAreHere ?? seatsOf(map)[0] ?? null
  const start = opts.helperStart ?? seat
  const usualExit = opts.usualExit ?? null
  const W = map.width
  const H = map.height
  const cells = map.cells
  const C = REFUGE.choice
  const { rooms, roomOf } = detectRooms(map)
  const seatRoom = seat && inBounds(map, seat.x, seat.y) ? roomOf[idx(map, seat.x, seat.y)] : -1

  // A wheelchair user cannot use stairs or lifts: the refuge must be reachable
  // from the helper's start over floor / door / exit cells only.
  let wheelReach = null
  if (wheelchair && start) {
    wheelReach = new Uint8Array(W * H)
    if (inBounds(map, start.x, start.y)) {
      const q = [[start.x, start.y]]
      wheelReach[start.y * W + start.x] = 1
      for (let head = 0; head < q.length; head++) {
        const [cx, cy] = q[head]
        for (const [dx, dy] of DIRS4) {
          const nx = cx + dx
          const ny = cy + dy
          if (!inBounds(map, nx, ny)) continue
          const ch = cells[ny][nx]
          if (ch !== '.' && ch !== 'D' && ch !== 'E') continue
          const ni = ny * W + nx
          if (wheelReach[ni] || (blocked && blocked[ni])) continue
          wheelReach[ni] = 1
          q.push([nx, ny])
        }
      }
    }
  }

  // fire start: walkable neighbours of the usual (blocked) exit, like fire.js
  const fireCells = []
  if (usualExit) {
    for (const [dx, dy] of DIRS4) {
      const x = usualExit.x + dx
      const y = usualExit.y + dy
      if (inBounds(map, x, y) && WALKABLE.has(cells[y][x])) fireCells.push({ x, y })
    }
    if (fireCells.length === 0) fireCells.push({ x: usualExit.x, y: usualExit.y })
  } else if (seat) {
    fireCells.push({ x: seat.x, y: seat.y })
  }
  const distToFire = (x, y) => {
    let best = Infinity
    for (const f of fireCells) {
      const d = Math.hypot(x + 0.5 - (f.x + 0.5), y + 0.5 - (f.y + 0.5))
      if (d < best) best = d
    }
    return Number.isFinite(best) ? best : 0
  }

  const reach = start ? reachFrom(map, blocked, start.x, start.y) : null
  const usable = (x, y) => {
    if (!inBounds(map, x, y)) return false
    if (cells[y][x] !== '.') return false
    const i = y * W + x
    if (blocked && blocked[i]) return false
    if (reach && !reach[i]) return false
    if (wheelReach && !wheelReach[i]) return false
    if (seat && x === seat.x && y === seat.y) return false
    return true
  }
  const seatRoomFilter = (list) => {
    if (list.length === 0) return list
    const outside = list.filter((c) => roomOf[idx(map, c.x, c.y)] !== seatRoom)
    return outside.length > 0 ? outside : list
  }

  // ---- stairs clusters -----------------------------------------------------
  const stairsCells = []
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (cells[y][x] === 'S') stairsCells.push({ x, y })
    }
  }
  const stairCandidates = []
  for (const s of stairsCells) {
    let cluster = []
    for (const radius of [C.stairsClusterRadius, C.stairsFallbackRadius]) {
      cluster = []
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (dx === 0 && dy === 0) continue
          const x = s.x + dx
          const y = s.y + dy
          if (usable(x, y)) cluster.push({ x, y })
        }
      }
      if (cluster.length > 0) break
    }
    if (cluster.length === 0) continue
    cluster.sort((a, b) => {
      const da = Math.abs(a.x - s.x) + Math.abs(a.y - s.y)
      const db = Math.abs(b.x - s.x) + Math.abs(b.y - s.y)
      return da - db || b.x - a.x || b.y - a.y
    })
    stairCandidates.push({
      ...cluster[0],
      kind: 'stairs',
      stairs: s,
      fireDist: distToFire(s.x, s.y),
    })
  }

  // ---- non-blocked exit lobby spots ---------------------------------------
  const lobbyCandidates = []
  const exits = map.exits ?? []
  for (const ex of exits) {
    if (usualExit && ex.id === usualExit.id) continue // blocked exit is never the refuge
    const before = lobbyCandidates.length
    for (let dy = -C.exitLobbyRadius; dy <= C.exitLobbyRadius; dy++) {
      for (let dx = -C.exitLobbyRadius; dx <= C.exitLobbyRadius; dx++) {
        if (Math.abs(dx) + Math.abs(dy) !== C.exitLobbyRadius) continue
        const x = ex.x + dx
        const y = ex.y + dy
        if (usable(x, y)) {
          lobbyCandidates.push({ x, y, kind: 'exit-lobby', exitId: ex.id, fireDist: distToFire(x, y) })
        }
      }
    }
    // widen the search if the immediate lobby ring had no usable floor cell
    for (let r = C.exitLobbyRadius + 1; r <= 3 && lobbyCandidates.length === before; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) + Math.abs(dy) !== r) continue
          const x = ex.x + dx
          const y = ex.y + dy
          if (usable(x, y)) {
            lobbyCandidates.push({ x, y, kind: 'exit-lobby', exitId: ex.id, fireDist: distToFire(x, y) })
          }
        }
      }
    }
  }

  // ---- pick: stairs if the map has any usable stairs cluster, else lobby --
  const pickFarthestFromFire = (list) => {
    const pool = seatRoomFilter(list)
    return pool
      .slice()
      .sort((a, b) => b.fireDist - a.fireDist || a.y - b.y || a.x - b.x)[0]
  }
  let chosen = null
  if (stairsCells.length > 0) {
    chosen = pickFarthestFromFire(stairCandidates)
    if (!chosen) chosen = pickFarthestFromFire(lobbyCandidates)
  } else {
    chosen = pickFarthestFromFire(lobbyCandidates)
  }
  if (!chosen) {
    const fallback = []
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (usable(x, y)) fallback.push({ x, y, kind: 'floor', fireDist: distToFire(x, y) })
      }
    }
    chosen = pickFarthestFromFire(fallback)
    if (!chosen && start) chosen = { x: start.x, y: start.y, kind: 'floor', fireDist: 0 }
  }
  if (!chosen) return null
  return {
    x: chosen.x,
    y: chosen.y,
    cx: chosen.x + 0.5,
    cz: chosen.y + 0.5,
    kind: chosen.kind,
    room: roomOf[idx(map, chosen.x, chosen.y)],
    exitId: chosen.exitId ?? null,
    stairs: chosen.stairs ?? null,
    fireDistance: chosen.fireDist,
  }
}

/** WHERE? option for one non-SAFE person, from their state and last location. */
export function rollCallOptionOf(person, ctx = {}) {
  const { map, refuge, blockedExit } = ctx
  if (person.state === 'sheltered') return 'refuge'
  if (
    refuge &&
    Math.hypot(person.x - refuge.cx, person.z - refuge.cz) <= REFUGE.rollCall.refugeRadius
  ) {
    return 'refuge'
  }
  if (
    blockedExit &&
    Math.hypot(person.x - (blockedExit.x + 0.5), person.z - (blockedExit.y + 0.5)) <=
      REFUGE.rollCall.blockedExitRadius
  ) {
    return 'blocked-exit'
  }
  if (map) {
    const cx = Math.floor(person.x)
    const cy = Math.floor(person.z)
    if (cx >= 0 && cy >= 0 && cx < map.width && cy < map.height) return 'desk'
    return 'unknown'
  }
  return 'unknown'
}

/** Expected roll call answer per person: missing = not SAFE (sheltered counts as missing). */
export function rollCallExpected(people, ctx = {}) {
  return people.map((p) => {
    const missing = p.state !== 'safe'
    return {
      id: p.id,
      name: p.name,
      state: p.state,
      missing,
      where: missing ? rollCallOptionOf(p, ctx) : null,
    }
  })
}

/** Roll call is needed on a win when at least one coworker is not SAFE. */
export function rollCallNeeded(people) {
  return people.some((p) => p.state !== 'safe')
}

/**
 * Score a roll call submission. selection: { selected: [ids], where: { id: option } }.
 * Correct when the selected set equals the non-SAFE set AND every non-SAFE
 * person's WHERE matches their expected option (sheltered helper -> refuge;
 * NOT RESPONDING -> last location mapped to an option). Returns
 * { correct, partial (0..1), earned, total, rows }.
 */
export function evaluateRollCall(people, selection = {}, ctx = {}) {
  const expected = rollCallExpected(people, ctx)
  const selectedSet = new Set(selection.selected ?? [])
  const where = selection.where ?? {}
  let selectionCorrect = 0
  let whereCorrect = 0
  let missingCount = 0
  const rows = expected.map((e) => {
    const selected = selectedSet.has(e.id)
    const choice = where[e.id] ?? null
    const selectionOk = selected === e.missing
    const whereOk = e.missing ? selected && choice === e.where : true
    if (selectionOk) selectionCorrect += 1
    if (e.missing) {
      missingCount += 1
      if (whereOk) whereCorrect += 1
    }
    return { ...e, selected, choice, selectionOk, whereOk }
  })
  const total = expected.length + missingCount
  const earned = selectionCorrect + whereCorrect
  return {
    correct: selectionCorrect === expected.length && whereCorrect === missingCount,
    partial: total > 0 ? earned / total : 1,
    earned,
    total,
    selectionCorrect,
    whereCorrect,
    missingCount,
    rows,
  }
}

// ---------------------------------------------------------------------------
// pure helpers: line of sight, shout range, team state
// ---------------------------------------------------------------------------

/** Closed doors and walls block sight; open doors do not. */
export function lineOfSight(map, doors, x0, z0, x1, z1) {
  const dx = x1 - x0
  const dz = z1 - z0
  const dist = Math.hypot(dx, dz)
  const steps = Math.max(1, Math.ceil(dist / 0.2))
  const tx = Math.floor(x1)
  const ty = Math.floor(z1)
  const sx = Math.floor(x0)
  const sy = Math.floor(z0)
  for (let i = 1; i < steps; i++) {
    const t = i / steps
    const x = Math.floor(x0 + dx * t)
    const y = Math.floor(z0 + dz * t)
    if (x === tx && y === ty) continue
    if (x === sx && y === sy) continue
    if (!inBounds(map, x, y)) continue
    if (map.cells[y][x] === '#') return false
    if (map.cells[y][x] === 'D' && doors) {
      const door = doors.doorAt ? doors.doorAt(x, y) : null
      if (door && door.state === 'closed') return false
    }
  }
  return true
}

/** Count distinct wall cells (and closed doors) crossed by the straight segment. */
export function countWallsBetween(map, doors, x0, z0, x1, z1) {
  const dx = x1 - x0
  const dz = z1 - z0
  const dist = Math.hypot(dx, dz)
  const steps = Math.max(1, Math.ceil(dist / 0.2))
  let walls = 0
  let lastKey = -1
  for (let i = 1; i < steps; i++) {
    const t = i / steps
    const x = Math.floor(x0 + dx * t)
    const y = Math.floor(z0 + dz * t)
    if (!inBounds(map, x, y)) continue
    const ch = map.cells[y][x]
    let solid = ch === '#'
    if (!solid && ch === 'D' && doors) {
      const door = doors.doorAt ? doors.doorAt(x, y) : null
      if (door && door.state === 'closed') solid = true
    }
    if (!solid) {
      lastKey = -1
      continue
    }
    const k = y * map.width + x
    if (k !== lastKey) {
      walls += 1
      lastKey = k
    }
  }
  return walls
}

/**
 * Is a point (tx, tz) reached by a shout from (px, pz)? Base radius
 * NPC.shout.radius; walls and closed doors dampen the shout — each wall cell
 * crossed multiplies the straight distance by (1 + wallDampen) = 1.5, so one
 * wall means the straight path must be within radius / 1.5. Open doors do not
 * block it, and no line of sight is required through open doors.
 */
export function inShoutRange(map, doors, px, pz, tx, tz) {
  const dist = Math.hypot(tx - px, tz - pz)
  if (dist > NPC.shout.radius) return false
  const walls = countWallsBetween(map, doors, px, pz, tx, tz)
  const effective = dist * (1 + NPC.shout.wallDampen * walls)
  return effective <= NPC.shout.radius
}

/** Internal state → HUD team-status key (see HUD.team.states/colors). */
export function teamStateOf(state) {
  switch (state) {
    case 'working':
      return 'working'
    case 'alerted':
      return 'alerted'
    case 'evacuating':
      return 'evacuating'
    case 'safe':
      return 'safe'
    case 'needs-help':
      return 'help'
    case 'guided':
      return 'following'
    case 'sheltered':
      return 'sheltered'
    case 'down':
      return 'silent'
    default:
      return 'silent'
  }
}

// ---------------------------------------------------------------------------
// NPC system
// ---------------------------------------------------------------------------

/**
 * Create the NPC system for a map.
 * opts: { blocked, usualExit, assembly, seat, doors, belongings, seed, margin, hooks }
 * hooks (all optional): onEvacuate(npc), onSafe(npc), onDown(npc),
 *                       onStartMove(npc, time), onAlertedByShout(npc, time)
 */
export function createNpcSystem(map, opts = {}) {
  const {
    blocked = null,
    usualExit = null,
    assembly = null,
    doors = null,
    belongings = null,
    seed = NPC.seed,
    margin = OUTSIDE.margin,
    helperCanWalk = REFUGE.helper.canWalk,
    hooks = {},
  } = opts
  const W = map.width
  const H = map.height
  const cells = map.cells

  const specs = placeNpcs(map, { blocked, seat: opts.seat, belongings, seed })
  const npcs = specs.map((spec) => createNpcState(spec))
  const byIndex = npcs
  const outsideOpt = { margin }
  // wheelchair users never route through stairs ('S') or lifts ('L')
  const HELPER_RESTRICT = { wheelchair: true }

  // ---- mechanics 4, part 2: helper, area of refuge and floor warden -------
  const helperSpec = placeHelper(map, {
    blocked,
    seat: opts.seat,
    belongings,
    occupied: specs,
    seed,
  })
  if (helperSpec) helperSpec.canWalk = Boolean(helperCanWalk)
  const helper = helperSpec ? createNpcState(helperSpec) : null
  const refuge = chooseRefuge(map, {
    blocked,
    seat: opts.seat,
    helperStart: helperSpec ? { x: helperSpec.x, y: helperSpec.y } : opts.seat,
    usualExit,
    wheelchair: !helperCanWalk,
  })
  const warden = assembly
    ? {
        index: npcs.length + (helper ? 1 : 0),
        id: 'warden',
        name: REFUGE.strings.wardenName,
        role: 'warden',
        state: 'warden',
        teamState: 'safe',
        x:
          assembly.worldX +
          (assembly.side === 'north' || assembly.side === 'south' ? REFUGE.warden.sideOffset : 0),
        z:
          assembly.worldZ +
          (assembly.side === 'east' || assembly.side === 'west' ? REFUGE.warden.sideOffset : 0),
        yaw:
          assembly.side === 'north'
            ? Math.PI
            : assembly.side === 'south'
              ? 0
              : assembly.side === 'west'
                ? -Math.PI / 2
                : Math.PI / 2,
        moving: false,
        phase: 0,
        exposure: 0,
        inSmoke: false,
        coughing: false,
        bubbleText: '',
        bubbleTime: 0,
        bubbleGap: 0.4,
        bubbleSeq: 0,
      }
    : null

  // ---- pathfinding scratch (preallocated; one BFS at a time) --------------
  const cols = W + margin * 2
  const rows = H + margin * 2
  const total = cols * rows
  const bfsDist = new Int32Array(total)
  const bfsPrev = new Int32Array(total)
  const bfsQueue = new Int32Array(total)
  const gi = (x, y) => (y + margin) * cols + (x + margin)
  const gx = (i) => (i % cols) - margin
  const gy = (i) => ((i / cols) | 0) - margin
  const gIn = (x, y) => x >= -margin && y >= -margin && x < W + margin && y < H + margin

  // A HOT door is a closed door that reads hot. Open doors stay passable even
  // if the far side is hot (NPCs may already be through them).
  const hotDoor = (door) =>
    door.state === 'closed' && (door.hot || door.temperature >= DOORS.hot.hotThreshold)

  /**
   * Can an NPC stand on / pass through cell (x, y)? mode: 'inside' | 'outside'.
   * `restrict` (optional): { wheelchair: true } excludes lifts ('L') and
   * stairs ('S') — a wheelchair user never uses either.
   */
  function cellOpen(x, y, allowSmoke, mode, ctx, restrict = null) {
    if (x >= 0 && y >= 0 && x < W && y < H) {
      const ch = cells[y][x]
      if (mode === 'outside' && ch !== 'E') return false
      if (!WALKABLE.has(ch)) return false
      if (restrict && restrict.wheelchair && (ch === 'L' || ch === 'S')) return false
      const i = y * W + x
      if (blocked && blocked[i]) return false
      if (ch === 'D' && doors) {
        const door = doors.doorAt(x, y)
        if (door && hotDoor(door)) return false // never route through / open a HOT door
      }
      if (ctx.fire && ctx.fire.isFireAt(x, y)) return false
      if (!allowSmoke && ctx.smoke && ctx.smoke.concentrationAt(x, y) > NPC.path.smokeAvoidThreshold) {
        return false
      }
      return true
    }
    if (mode !== 'outside') return false
    return isOutdoorWalkable(map, x, y, margin)
  }

  /** BFS from (sx, sy) filling bfsDist / bfsPrev. Returns the number reached. */
  function bfs(sx, sy, allowSmoke, mode, ctx, restrict = null) {
    bfsDist.fill(-1)
    if (!gIn(sx, sy)) return 0
    const start = gi(sx, sy)
    // the start cell is always allowed (an NPC standing in smoke must be able to move)
    bfsDist[start] = 0
    bfsPrev[start] = -1
    let head = 0
    let tail = 0
    bfsQueue[tail++] = start
    while (head < tail) {
      const cur = bfsQueue[head++]
      const d = bfsDist[cur]
      const cx = gx(cur)
      const cy = gy(cur)
      for (let k = 0; k < 4; k++) {
        const nx = cx + DIRS4[k][0]
        const ny = cy + DIRS4[k][1]
        if (!gIn(nx, ny)) continue
        const ni = gi(nx, ny)
        if (bfsDist[ni] !== -1) continue
        if (!cellOpen(nx, ny, allowSmoke, mode, ctx, restrict)) continue
        bfsDist[ni] = d + 1
        bfsPrev[ni] = cur
        bfsQueue[tail++] = ni
      }
    }
    return tail
  }

  /** Reconstruct the path (cells after the start, in order) to goal index. */
  function reconstruct(goalGi) {
    const out = []
    let cur = goalGi
    while (cur !== -1 && bfsPrev[cur] !== -1) {
      out.push({ x: gx(cur), y: gy(cur) })
      cur = bfsPrev[cur]
    }
    out.reverse()
    return out
  }

  /** Two-tier path to a goal cell: avoid smoke first, allow it if no alternative. */
  function pathToCell(sx, sy, tx, ty, mode, ctx, restrict = null) {
    if (!gIn(tx, ty)) return null
    for (let tier = 0; tier < 2; tier++) {
      bfs(sx, sy, tier === 1, mode, ctx, restrict)
      const g = gi(tx, ty)
      if (bfsDist[g] >= 0) return reconstruct(g)
    }
    return null
  }

  /** Path to the assembly point over outdoor cells (plus exit cells) only. */
  function pathToAssembly(npc, ctx, restrict = null) {
    if (!assembly) return null
    const sx = Math.floor(npc.x)
    const sy = Math.floor(npc.z)
    const tx = Math.floor(assembly.worldX)
    const ty = Math.floor(assembly.worldZ)
    return pathToCell(sx, sy, tx, ty, 'outside', ctx, restrict)
  }

  /**
   * Nearest open exit by safe path (excluding the blocked usual exit).
   * Hysteresis: the exit the NPC is already heading for is kept unless another
   * reachable exit is at least NPC.path.exitSwitchMargin cells closer, so
   * people between two equally good exits never flip-flop between them.
   * Returns { exit, path } or null when no exit is reachable.
   */
  function nearestSafeExit(npc, ctx, restrict = null) {
    const exits = (map.exits ?? []).filter((e) => !usualExit || e.id !== usualExit.id)
    if (exits.length === 0) return null
    const sx = Math.floor(npc.x)
    const sy = Math.floor(npc.z)
    const margin = NPC.path.exitSwitchMargin ?? 0
    for (let tier = 0; tier < 2; tier++) {
      bfs(sx, sy, tier === 1, 'inside', ctx, restrict)
      let best = null
      let bestD = Infinity
      let current = null
      let currentD = Infinity
      for (const ex of exits) {
        const d = bfsDist[gi(ex.x, ex.y)]
        if (d < 0) continue
        if (d < bestD) {
          bestD = d
          best = ex
        }
        if (npc.targetExit && ex.id === npc.targetExit.id) {
          current = ex
          currentD = d
        }
      }
      if (current && currentD <= bestD + margin) {
        return { exit: current, path: reconstruct(gi(current.x, current.y)) }
      }
      if (best) return { exit: best, path: reconstruct(gi(best.x, best.y)) }
    }
    return null
  }

  /**
   * Follower route: head for the usual (blocked) exit. If fire/smoke/hot doors
   * block it, walk to the closest safe cell to that exit (the blockage) and
   * mill there. Returns { path, exit, approach } or null.
   */
  function planFollowerRoute(npc, ctx) {
    if (!usualExit) return null
    const sx = Math.floor(npc.x)
    const sy = Math.floor(npc.z)
    const ex = usualExit.x
    const ey = usualExit.y
    for (let tier = 0; tier < 2; tier++) {
      bfs(sx, sy, tier === 1, 'inside', ctx)
      const g = gi(ex, ey)
      if (bfsDist[g] >= 0) {
        return { exit: usualExit, path: reconstruct(g), approach: false }
      }
    }
    // no path to the exit: find the reachable cell closest to the exit
    let bestGi = -1
    let bestScore = Infinity
    for (let i = 0; i < total; i++) {
      if (bfsDist[i] < 0) continue
      const cx = gx(i)
      const cy = gy(i)
      if (cx < 0 || cy < 0 || cx >= W || cy >= H) continue
      const d = Math.hypot(cx + 0.5 - (ex + 0.5), cy + 0.5 - (ey + 0.5))
      const score = d + bfsDist[i] * 0.02 // tie-break: shorter walk from where they are
      if (score < bestScore) {
        bestScore = score
        bestGi = i
      }
    }
    if (bestGi < 0) return null
    const path = reconstruct(bestGi)
    return { exit: usualExit, path, approach: true }
  }

  // ---- state helpers -------------------------------------------------------

  function say(npc, text, seconds) {
    if (!text) {
      npc.bubbleText = ''
      npc.bubbleTime = 0
      npc.bubbleSeq += 1
      return
    }
    npc.bubbleText = text
    npc.bubbleTime = seconds ?? NPC.bubble.evacSeconds
    npc.bubbleGap = 0
    npc.bubbleSeq += 1
  }

  function setState(npc, state) {
    npc.state = state
    npc.teamState = teamStateOf(state)
  }

  function setPath(npc, path) {
    if (path && path.length > 0) {
      npc.path = path
      npc.pathIndex = 0
    } else {
      npc.path = null
      npc.pathIndex = 0
    }
  }

  function enterMilling(npc, ctx) {
    npc.milling = true
    npc.approachPending = false
    npc.millX = npc.x
    npc.millZ = npc.z
    npc.millTimer = 0
    npc.retryTimer = NPC.follower.retrySeconds
    npc.path = null
    npc.pathIndex = 0
    npc.habitIndex = Math.floor(npc.rng() * NPC.strings.habit.length)
    say(npc, NPC.strings.habit[npc.habitIndex % NPC.strings.habit.length], NPC.bubble.habitSeconds)
  }

  function planFollower(npc, ctx) {
    const route = planFollowerRoute(npc, ctx)
    npc.fireCount = ctx.fire ? ctx.fire.burning.length : 0
    npc.replanTimer = NPC.path.replanSeconds
    if (!route) {
      enterMilling(npc, ctx)
      return
    }
    npc.targetExit = route.exit
    setPath(npc, route.path)
    if (route.approach) {
      npc.approachPending = true
      if (!npc.path) enterMilling(npc, ctx) // already at the closest cell
    } else {
      npc.approachPending = false
      npc.milling = false
      say(npc, NPC.strings.habit[npc.habitIndex % NPC.strings.habit.length], NPC.bubble.habitSeconds)
      npc.habitIndex += 1
    }
  }

  function planSafeExit(npc, ctx) {
    npc.fireCount = ctx.fire ? ctx.fire.burning.length : 0
    npc.replanTimer = NPC.path.replanSeconds
    const found = nearestSafeExit(npc, ctx)
    if (found) {
      npc.targetExit = found.exit
      npc.approachPending = false
      npc.milling = false
      setPath(npc, found.path)
    } else {
      // boxed in for now: keep trying each replan tick
      npc.targetExit = null
      npc.path = null
      npc.pathIndex = 0
    }
  }

  function planToAssembly(npc, ctx) {
    npc.replanTimer = NPC.path.replanSeconds
    const path = pathToAssembly(npc, ctx)
    setPath(npc, path)
  }

  function replan(npc, ctx) {
    if (npc.exited) {
      planToAssembly(npc, ctx)
    } else if (npc.role === 'follower' && !npc.redirected && !npc.pendingRedirect) {
      planFollower(npc, ctx)
    } else {
      planSafeExit(npc, ctx)
    }
  }

  function startEvacuating(npc, ctx, viaTimeout = false) {
    setState(npc, 'evacuating')
    npc.milling = false
    npc.approachPending = false
    npc.millTimer = 0
    if (hooks.onEvacuate) hooks.onEvacuate(npc)
    const lines = NPC.strings.evacuate
    say(npc, lines[npc.index % lines.length], NPC.bubble.evacSeconds)
    if (viaTimeout && npc.role === 'follower') npc.redirected = true
    npc.replanTimer = 0
    npc.fireCount = -1
  }

  function becomeSafe(npc) {
    setState(npc, 'safe')
    npc.path = null
    npc.pathIndex = 0
    npc.milling = false
    npc.moving = false
    npc.bubbleText = ''
    npc.bubbleTime = 0
    npc.bubbleSeq += 1
    if (hooks.onSafe) hooks.onSafe(npc)
  }

  function becomeDown(npc) {
    setState(npc, 'down')
    npc.path = null
    npc.pathIndex = 0
    npc.milling = false
    npc.moving = false
    npc.coughing = false
    npc.coughTime = 0
    say(npc, '', 0)
    if (hooks.onDown) hooks.onDown(npc)
  }

  function alertNpc(npc, ctx, redirect) {
    const wasMilling = npc.milling
    setState(npc, 'alerted')
    npc.reactionTimer = npc.reactionDelay
    npc.pendingRedirect = Boolean(redirect && wasMilling)
    npc.milling = false
    npc.approachPending = false
    npc.path = null
    npc.pathIndex = 0
    npc.millTimer = 0
    say(npc, NPC.strings.alert, NPC.bubble.alertSeconds)
  }

  function openDoorAhead(npc, ctx) {
    if (!doors || !npc.path) return true
    const end = Math.min(npc.path.length, npc.pathIndex + 2)
    for (let k = npc.pathIndex; k < end; k++) {
      const c = npc.path[k]
      const door = doors.doorAt(c.x, c.y)
      if (!door || door.state !== 'closed') continue
      if (hotDoor(door)) return false // never open a HOT door
      doors.open(door)
    }
    return true
  }

  // ---- mechanics 4, part 2: helper logic -----------------------------------

  function helperIsNearRefuge(h) {
    if (!refuge) return false
    return Math.hypot(h.x - refuge.cx, h.z - refuge.cz) <= REFUGE.helper.refugeRadius
  }

  function becomeSheltered(h, time) {
    setState(h, 'sheltered')
    h.path = null
    h.pathIndex = 0
    h.moving = false
    h.waiting = false
    h.atRefuge = true
    h.currentSpeed = 0
    say(h, REFUGE.strings.sheltered, 3.5)
    h.bubbleGap = 3.0
    if (hooks.onHelperSheltered) hooks.onHelperSheltered(h, time)
  }

  function startGuiding(h, time) {
    if (!h || h.state !== 'needs-help') return false
    setState(h, 'guided')
    h.path = null
    h.pathIndex = 0
    h.waiting = false
    h.atRefuge = false
    h.replanTimer = 0
    h.bubbleText = ''
    h.bubbleTime = 0
    h.bubbleSeq += 1
    if (hooks.onHelperStart) hooks.onHelperStart(h, time)
    return true
  }

  function releaseHelper(h) {
    if (!h || h.state !== 'guided') return false
    setState(h, 'needs-help')
    h.path = null
    h.pathIndex = 0
    h.moving = false
    h.waiting = false
    h.atRefuge = false
    h.currentSpeed = 0
    say(h, REFUGE.strings.helperHelp, REFUGE.helper.bubbleSeconds)
    h.bubbleGap = REFUGE.helper.bubbleGap
    return true
  }

  /** [H] prompt for the helper: { kind: 'help' | 'release', distance } or null. */
  function helperPrompt(px, pz) {
    if (!helper) return null
    const d = Math.hypot(helper.x - px, helper.z - pz)
    if (helper.state === 'needs-help' && d <= REFUGE.helper.promptDistance) {
      return { kind: 'help', distance: d }
    }
    if (helper.state === 'guided') return { kind: 'release', distance: d }
    return null
  }

  /**
   * Plan the guided helper's next path. While guided the helper heads for the
   * area of refuge once the player is leading toward it (the player is near
   * the refuge, or closer to it than the helper is); otherwise it follows the
   * player's trail so the player can lead the way. A wheelchair helper never
   * routes through stairs or lifts.
   */
  function planHelperFollow(h, ctx) {
    const p = ctx.player
    if (!p) return
    const restrict = h.canWalk ? null : HELPER_RESTRICT
    const sx = Math.floor(h.x)
    const sy = Math.floor(h.z)
    const playerRefugeD = refuge ? Math.hypot(p.x - refuge.cx, p.z - refuge.cz) : Infinity
    const headToRefuge =
      refuge && !h.canWalk && playerRefugeD <= REFUGE.helper.playerNearRefuge
    let path = null
    if (headToRefuge) {
      // the player has reached the refuge area: head for the refuge spot
      path = pathToCell(sx, sy, refuge.x, refuge.y, 'inside', ctx, restrict)
    }
    if (!path) {
      const tx = Math.floor(p.x)
      const ty = Math.floor(p.z)
      if (inBounds(map, tx, ty) && WALKABLE.has(cells[ty][tx])) {
        path = pathToCell(sx, sy, tx, ty, 'inside', ctx, restrict)
      }
    }
    if (!path) {
      // player is out of the building (or unreachable): walk to the closest
      // reachable inside cell instead and wait there
      for (let tier = 0; tier < 2 && !path; tier++) {
        bfs(sx, sy, tier === 1, 'inside', ctx, restrict)
        let bestGi = -1
        let bestD = Infinity
        for (let i = 0; i < total; i++) {
          if (bfsDist[i] < 0) continue
          const cx = gx(i)
          const cy = gy(i)
          if (cx < 0 || cy < 0 || cx >= W || cy >= H) continue
          const d = Math.hypot(cx + 0.5 - p.x, cy + 0.5 - p.z)
          if (d < bestD) {
            bestD = d
            bestGi = i
          }
        }
        if (bestGi >= 0) path = reconstruct(bestGi)
      }
    }
    setPath(h, path)
  }

  function tickHelper(dt, ctx, budget) {
    if (!helper) return
    const h = helper
    if (h.bumpTimer > 0) h.bumpTimer = Math.max(0, h.bumpTimer - dt)
    if (h.bumpCooldown > 0) h.bumpCooldown = Math.max(0, h.bumpCooldown - dt)
    if (h.bubbleTime > 0) {
      h.bubbleTime -= dt
      if (h.bubbleTime <= 0) {
        h.bubbleTime = 0
        h.bubbleText = ''
        h.bubbleSeq += 1
      }
    }
    if (h.coughTime > 0) {
      h.coughTime -= dt
      if (h.coughTime <= 0) {
        h.coughTime = 0
        h.coughing = false
      }
    }

    if (h.state === 'sheltered') {
      // keep the "I'll wait here" line available whenever the player looks back
      if (h.bubbleText === '') {
        h.bubbleGap -= dt
        if (h.bubbleGap <= 0) {
          say(h, REFUGE.strings.sheltered, 3.5)
          h.bubbleGap = 3.0
        }
      }
      return
    }
    if (h.state === 'down' || h.state === 'safe') return

    // ---- standing in fire: collapsed in fire → NOT RESPONDING ------------
    if (ctx.fire) {
      const fx = Math.floor(h.x)
      const fy = Math.floor(h.z)
      if (ctx.fire.isFireAt(fx, fy)) {
        becomeDown(h)
        return
      }
    }

    // ---- smoke exposure: the helper's exposure builds faster ---------------
    const mult = REFUGE.helper.smokeExposureMultiplier
    const rawExp = ctx.smoke ? ctx.smoke.exposureAt(h.x, h.z, PLAYER.eyeHeight) : 0
    const exp = Math.min(1, rawExp * mult)
    h.exposure = exp
    if (exp > NPC.smoke.exposureThreshold) {
      h.inSmoke = true
      h.smokeTime += dt * mult
      h.coughTimer -= dt
      if (h.coughTimer <= 0 && h.coughTime <= 0) {
        h.coughing = true
        h.coughTime = NPC.smoke.coughSeconds
        h.coughTimer =
          NPC.smoke.coughMinGap + h.rng() * (NPC.smoke.coughMaxGap - NPC.smoke.coughMinGap)
      }
      if (h.smokeTime >= NPC.smoke.downSeconds) {
        becomeDown(h)
        return
      }
    } else {
      h.inSmoke = false
      h.smokeTime = Math.max(0, h.smokeTime - dt * NPC.smoke.recoverRate)
      h.coughing = false
    }

    if (h.state === 'needs-help') {
      if (h.bubbleText === '') {
        h.bubbleGap -= dt
        if (h.bubbleGap <= 0) {
          say(h, REFUGE.strings.helperHelp, REFUGE.helper.bubbleSeconds)
          h.bubbleGap = REFUGE.helper.bubbleGap
        }
      }
      h.moving = false
      return
    }
    if (h.state !== 'guided') return

    const p = ctx.player
    if (!p) return

    // ---- walking helper (not in this game's wheelchair helper, but kept
    // honest): leave by the nearest safe exit, then head to the assembly
    // point and become SAFE ------------------------------------------------
    if (h.canWalk && assembly) {
      const cx = Math.floor(h.x)
      const cy = Math.floor(h.z)
      if (!h.exited && inBounds(map, cx, cy) && cells[cy][cx] === 'E') {
        h.exited = true
        h.path = null
        h.pathIndex = 0
        h.replanTimer = 0
      }
      if (h.exited) {
        const adx = h.x - assembly.worldX
        const adz = h.z - assembly.worldZ
        if (adx * adx + adz * adz <= NPC.assembly.standRadius * NPC.assembly.standRadius) {
          becomeSafe(h)
          return
        }
      }
      h.replanTimer -= dt
      if ((h.replanTimer <= 0 || !h.path) && budget.left > 0) {
        budget.left -= 1
        if (h.exited) {
          setPath(h, pathToAssembly(h, ctx))
        } else {
          const found = nearestSafeExit(h, ctx)
          setPath(h, found ? found.path : null)
        }
        h.replanTimer = REFUGE.helper.replanSeconds
      }
      return
    }

    const d = Math.hypot(p.x - h.x, p.z - h.z)

    // player too far ahead: stop and wait ("Wait for me!")
    if (d > REFUGE.helper.guideDistance) {
      if (!h.waiting) {
        h.waiting = true
        h.path = null
        h.pathIndex = 0
        say(h, REFUGE.strings.waitForMe, REFUGE.helper.waitBubbleSeconds)
        h.bubbleGap = REFUGE.helper.waitBubbleGap
      } else if (h.bubbleText === '') {
        h.bubbleGap -= dt
        if (h.bubbleGap <= 0) {
          say(h, REFUGE.strings.waitForMe, REFUGE.helper.waitBubbleSeconds)
          h.bubbleGap = REFUGE.helper.waitBubbleGap
        }
      }
      h.moving = false
      return
    }
    if (h.waiting) {
      if (d > REFUGE.helper.resumeDistance) {
        h.moving = false
        return
      }
      h.waiting = false
      h.replanTimer = 0
    }

    // reached the refuge: wait for the player, then SHELTERED
    const playerNearRefuge =
      refuge && Math.hypot(p.x - refuge.cx, p.z - refuge.cz) <= REFUGE.helper.playerNearRefuge
    if (refuge && helperIsNearRefuge(h)) {
      if (playerNearRefuge) {
        becomeSheltered(h, ctx.time)
        return
      }
      h.atRefuge = true
      h.moving = false
      h.path = null
      h.pathIndex = 0
      return
    }
    h.atRefuge = false

    // a step or two behind the player: rest until they move on (the next
    // logic tick picks the walk up again as soon as the gap grows)
    if (!playerNearRefuge && d <= REFUGE.helper.followDistance) {
      h.moving = false
      h.path = null
      h.pathIndex = 0
      h.replanTimer = 0
      return
    }

    // the helper keeps its own replan budget (it is one BFS at most per 10 Hz
    // tick while guided) so it never starves behind six coworkers; a finished
    // path re-plans on the very next tick instead of waiting out the timer
    if (!h.path || h.pathIndex >= h.path.length) h.replanTimer = Math.min(h.replanTimer, 0)
    h.replanTimer -= dt
    if (h.replanTimer <= 0 && budget.left > 0) {
      budget.left -= 1
      planHelperFollow(h, ctx)
      h.replanTimer = REFUGE.helper.replanSeconds
    }
  }

  function moveHelper(h, dt, ctx) {
    if (!h || h.state !== 'guided' || h.waiting || h.atRefuge) {
      if (h) h.moving = false
      return
    }
    if (!h.path || h.pathIndex >= h.path.length) {
      h.moving = false
      return
    }
    let speed = NPC.speed * REFUGE.helper.speedFactor
    if (h.inSmoke) speed *= NPC.smoke.slowFactor
    if (h.bumpTimer > 0) speed *= NPC.bump.npcSlowFactor
    h.currentSpeed = speed
    if (!openDoorAhead(h, ctx)) {
      h.replanTimer = 0
      h.moving = false
      return
    }
    let tx = h.x
    let tz = h.z
    let hasTarget = false
    let guard = 0
    while (h.path && h.pathIndex < h.path.length && guard < 4) {
      const wp = h.path[h.pathIndex]
      const wx = wp.x + 0.5
      const wz = wp.y + 0.5
      const d = Math.hypot(wx - h.x, wz - h.z)
      if (d <= NPC.path.waypointRadius) {
        h.pathIndex += 1
        guard += 1
        continue
      }
      tx = wx
      tz = wz
      hasTarget = true
      break
    }
    if (!hasTarget) {
      h.moving = false
      return
    }
    let dx = tx - h.x
    let dz = tz - h.z
    const dist = Math.hypot(dx, dz)
    if (dist < 1e-5) {
      h.moving = false
      return
    }
    dx /= dist
    dz /= dist

    // keep a little apart from the other people
    let sepX = 0
    let sepZ = 0
    const minSep = NPC.path.separationRadius
    for (const other of byIndex) {
      const ox = h.x - other.x
      const oz = h.z - other.z
      const d2 = ox * ox + oz * oz
      if (d2 >= minSep * minSep || d2 < 1e-6) continue
      const d = Math.sqrt(d2)
      const push = (minSep - d) / minSep
      sepX += (ox / d) * push
      sepZ += (oz / d) * push
    }

    const step = Math.min(speed * dt, dist)
    const vx = dx * step + sepX * NPC.path.separationStrength * dt
    const vz = dz * step + sepZ * NPC.path.separationStrength * dt
    const moved = moveWithCollision(
      map,
      h.x,
      h.z,
      vx,
      vz,
      NPC.radius,
      blocked,
      doors ? doors.closedMask : null,
      outsideOpt,
    )
    h.x = moved.x
    h.z = moved.z
    h.yaw = Math.atan2(-dx, -dz)
    h.moving = true
    h.phase += speed * dt * NPC.look.walkPhaseRate
  }

  function tickWarden(dt, ctx) {
    if (!warden) return
    if (warden.bubbleTime > 0) {
      warden.bubbleTime -= dt
      if (warden.bubbleTime <= 0) {
        warden.bubbleTime = 0
        warden.bubbleText = ''
        warden.bubbleSeq += 1
      }
    }
    if (warden.bubbleText !== '') return
    warden.bubbleGap -= dt
    if (warden.bubbleGap > 0) return
    const p = ctx.player
    const d = p ? Math.hypot(p.x - warden.x, p.z - warden.z) : Infinity
    if (d <= REFUGE.warden.bubbleDistance) {
      warden.bubbleText = REFUGE.strings.wardenAsk
      warden.bubbleTime = REFUGE.warden.bubbleSeconds
      warden.bubbleSeq += 1
    }
    warden.bubbleGap = REFUGE.warden.bubbleGap
  }

  // ---- logic tick (10 Hz) --------------------------------------------------

  function logicTick(dt, ctx) {
    // Re-plan budget: at most one BFS re-plan per 10 Hz logic tick, so six
    // NPCs never run their pathfinding in the same frame. Deferred NPCs keep
    // replanTimer at 0 and re-plan on the next tick (≤ 0.1 s later).
    const budget = { left: 1 }
    helperBudget.left = 0
    for (const npc of npcs) {
      // timers that run regardless of state
      if (npc.bumpTimer > 0) npc.bumpTimer = Math.max(0, npc.bumpTimer - dt)
      if (npc.bumpCooldown > 0) npc.bumpCooldown = Math.max(0, npc.bumpCooldown - dt)
      if (npc.bubbleTime > 0) {
        npc.bubbleTime -= dt
        if (npc.bubbleTime <= 0) {
          npc.bubbleTime = 0
          npc.bubbleText = ''
          npc.bubbleSeq += 1
        }
      }
      if (npc.coughTime > 0) {
        npc.coughTime -= dt
        if (npc.coughTime <= 0) {
          npc.coughTime = 0
          npc.coughing = false
        }
      }

      if (npc.state === 'down') continue
      if (npc.state === 'safe') continue

      // ---- standing in fire: collapsed in fire → NOT RESPONDING ------------
      if (ctx.fire) {
        const fx = Math.floor(npc.x)
        const fy = Math.floor(npc.z)
        if (ctx.fire.isFireAt(fx, fy)) {
          becomeDown(npc)
          continue
        }
      }

      // ---- smoke exposure at standing eye height (read-only smoke API) -----
      const exp = ctx.smoke ? ctx.smoke.exposureAt(npc.x, npc.z, PLAYER.eyeHeight) : 0
      npc.exposure = exp
      if (exp > NPC.smoke.exposureThreshold) {
        npc.inSmoke = true
        npc.smokeTime += dt
        npc.coughTimer -= dt
        if (npc.coughTimer <= 0 && npc.coughTime <= 0) {
          npc.coughing = true
          npc.coughTime = NPC.smoke.coughSeconds
          npc.coughTimer =
            NPC.smoke.coughMinGap + npc.rng() * (NPC.smoke.coughMaxGap - NPC.smoke.coughMinGap)
        }
        if (npc.smokeTime >= NPC.smoke.downSeconds) {
          becomeDown(npc)
          continue
        }
      } else {
        npc.inSmoke = false
        npc.smokeTime = Math.max(0, npc.smokeTime - dt * NPC.smoke.recoverRate)
        npc.coughing = false
      }

      // ---- state machine ---------------------------------------------------
      if (npc.state === 'working') {
        if (npc.role === 'doubter') {
          if (ctx.time >= NPC.doubter.timeoutSeconds) {
            alertNpc(npc, ctx, false)
          } else if (npc.bubbleText === '') {
            npc.bubbleGap -= dt
            if (npc.bubbleGap <= 0) {
              say(npc, NPC.strings.doubt, NPC.bubble.doubtSeconds)
              npc.bubbleGap = NPC.bubble.doubtGap
            }
          }
        } else {
          npc.reactionTimer -= dt
          if (npc.reactionTimer <= 0) startEvacuating(npc, ctx, false)
        }
        continue
      }

      if (npc.state === 'alerted') {
        npc.reactionTimer -= dt
        if (npc.reactionTimer <= 0) {
          const redirect = npc.pendingRedirect
          npc.pendingRedirect = false
          if (redirect) npc.redirected = true
          startEvacuating(npc, ctx, false)
        }
        continue
      }

      if (npc.state !== 'evacuating') continue

      // ---- reached an exit cell → outside → assembly point -----------------
      if (!npc.exited) {
        const cx = Math.floor(npc.x)
        const cy = Math.floor(npc.z)
        if (inBounds(map, cx, cy) && cells[cy][cx] === 'E') {
          npc.exited = true
          npc.milling = false
          npc.approachPending = false
          npc.path = null
          npc.pathIndex = 0
          if (!assembly) {
            becomeSafe(npc)
            continue
          }
          planToAssembly(npc, ctx)
        }
      }

      if (npc.exited) {
        if (assembly) {
          const dx = npc.x - assembly.worldX
          const dz = npc.z - assembly.worldZ
          if (dx * dx + dz * dz <= NPC.assembly.standRadius * NPC.assembly.standRadius) {
            becomeSafe(npc)
            continue
          }
        }
        npc.replanTimer -= dt
        if ((npc.replanTimer <= 0 || !npc.path) && budget.left > 0) {
          budget.left -= 1
          replan(npc, ctx)
        }
        continue
      }

      // ---- inside, evacuating ----------------------------------------------
      // Habit-breaking for crowd-followers: the usual exit is where the fire
      // starts, so a follower who reaches smoke or flames on the way there (or
      // while hesitating at the blockage) gives up on it within about a second
      // and leaves by a safe exit. Without this they walk into the smoke and
      // circle at the burning exit until they drop.
      if (npc.role === 'follower' && !npc.redirected && !npc.pendingRedirect) {
        // smoke at the follower's own cell (or at head height) counts as
        // "this exit is on fire" — the habit breaks after about a second
        const hx = Math.floor(npc.x)
        const hy = Math.floor(npc.z)
        const thick =
          ctx.smoke && ctx.smoke.concentrationAt
            ? ctx.smoke.concentrationAt(hx, hy) > NPC.path.smokeAvoidThreshold
            : false
        if (npc.inSmoke || thick) npc.millSmokeTime += dt
        else npc.millSmokeTime = Math.max(0, npc.millSmokeTime - dt * 0.5)
        if (npc.millSmokeTime >= NPC.follower.smokeRedirectSeconds) {
          npc.redirected = true
          npc.milling = false
          npc.approachPending = false
          npc.millSmokeTime = 0
          npc.replanTimer = 0
          const lines = NPC.strings.evacuate
          say(npc, lines[npc.index % lines.length], NPC.bubble.evacSeconds)
        }
      }

      if (npc.milling) {
        npc.millTimer += dt
        if (npc.bubbleText === '') {
          npc.bubbleGap -= dt
          if (npc.bubbleGap <= 0) {
            const lines = NPC.strings.habit
            npc.habitIndex += 1
            say(npc, lines[npc.habitIndex % lines.length], NPC.bubble.habitSeconds)
            npc.bubbleGap = NPC.bubble.habitGap
          }
        }
        if (npc.role === 'follower' && !npc.redirected) {
          if (npc.millTimer >= NPC.follower.timeoutSeconds) {
            // long timeout: give up on the blocked exit and leave by a safe one
            npc.redirected = true
            npc.milling = false
            npc.millSmokeTime = 0
            npc.replanTimer = 0
            const lines = NPC.strings.evacuate
            say(npc, lines[npc.index % lines.length], NPC.bubble.evacSeconds)
          } else {
            npc.retryTimer -= dt
            if (npc.retryTimer <= 0) {
              npc.retryTimer = NPC.follower.retrySeconds
              // repeatedly trying: if the usual exit ever becomes reachable, take it
              const route = planFollowerRoute(npc, ctx)
              if (route && !route.approach && route.path) {
                npc.milling = false
                npc.targetExit = route.exit
                setPath(npc, route.path)
                npc.replanTimer = NPC.path.replanSeconds
              }
            }
          }
        } else if (budget.left > 0) {
          budget.left -= 1
          replan(npc, ctx)
        }
        continue
      }

      // fire map changed along the route → re-plan now (within the budget)
      if (npc.path && ctx.fire && ctx.fire.burning.length !== npc.fireCount) {
        npc.replanTimer = Math.min(npc.replanTimer, 0)
      }
      npc.replanTimer -= dt
      if (npc.replanTimer <= 0) {
        if (budget.left > 0) {
          budget.left -= 1
          replan(npc, ctx)
        } else {
          npc.replanTimer = 0
        }
        continue
      }

      // arrived at the end of the current path
      if (!npc.path || npc.pathIndex >= npc.path.length) {
        if (npc.role === 'follower' && !npc.redirected && !npc.pendingRedirect) {
          if (npc.approachPending) enterMilling(npc, ctx)
          else if (budget.left > 0) {
            budget.left -= 1
            replan(npc, ctx)
          } else {
            npc.replanTimer = 0
          }
        } else if (budget.left > 0) {
          budget.left -= 1
          replan(npc, ctx)
        } else {
          npc.replanTimer = 0
        }
      }
    }
    // mechanics 4, part 2: the helper has its own single-replan budget; the
    // floor warden just idles at the assembly point
    helperBudget.left = 1
    tickHelper(dt, ctx, helperBudget)
    tickWarden(dt, ctx)
  }

  // ---- per-frame movement (interpolated) -----------------------------------

  function moveNpc(npc, dt, ctx) {
    if (npc.state === 'down' || npc.state === 'safe' || npc.state === 'working' || npc.state === 'alerted') {
      npc.moving = false
      return
    }
    if (npc.state !== 'evacuating') {
      npc.moving = false
      return
    }

    let speed = NPC.speed
    if (npc.inSmoke) speed *= NPC.smoke.slowFactor
    if (npc.bumpTimer > 0) speed *= NPC.bump.npcSlowFactor
    npc.currentSpeed = speed

    let tx = npc.x
    let tz = npc.z
    let hasTarget = false

    if (npc.milling) {
      // pace in a small loop around the blockage
      const ang = ctx.time * NPC.path.millHz * TAU + npc.phase0
      tx = npc.millX + Math.cos(ang) * NPC.path.millRadius
      tz = npc.millZ + Math.sin(ang) * NPC.path.millRadius
      speed *= NPC.path.millSpeedFactor
      hasTarget = true
    } else if (npc.path && npc.pathIndex < npc.path.length) {
      // open a closed (non-hot) door ahead so the leaf swings and the mask clears
      if (!openDoorAhead(npc, ctx)) {
        npc.replanTimer = 0 // hot door appeared on the route: re-plan
        npc.moving = false
        return
      }
      let guard = 0
      while (npc.path && npc.pathIndex < npc.path.length && guard < 4) {
        const wp = npc.path[npc.pathIndex]
        const wx = wp.x + 0.5
        const wz = wp.y + 0.5
        const d = Math.hypot(wx - npc.x, wz - npc.z)
        if (d <= NPC.path.waypointRadius) {
          npc.pathIndex += 1
          guard += 1
          continue
        }
        tx = wx
        tz = wz
        hasTarget = true
        break
      }
    }

    if (!hasTarget) {
      npc.moving = false
      return
    }

    let dx = tx - npc.x
    let dz = tz - npc.z
    const dist = Math.hypot(dx, dz)
    if (dist < 1e-5) {
      npc.moving = false
      return
    }
    dx /= dist
    dz /= dist

    // separation steering: push apart from other NPCs so they do not stack
    let sepX = 0
    let sepZ = 0
    const minSep = NPC.path.separationRadius
    for (const other of byIndex) {
      if (other === npc) continue
      const ox = npc.x - other.x
      const oz = npc.z - other.z
      const d2 = ox * ox + oz * oz
      if (d2 >= minSep * minSep || d2 < 1e-6) continue
      const d = Math.sqrt(d2)
      const push = (minSep - d) / minSep
      sepX += (ox / d) * push
      sepZ += (oz / d) * push
    }

    const step = Math.min(speed * dt, dist)
    let vx = dx * step + sepX * NPC.path.separationStrength * dt
    let vz = dz * step + sepZ * NPC.path.separationStrength * dt

    const moved = moveWithCollision(
      map,
      npc.x,
      npc.z,
      vx,
      vz,
      NPC.radius,
      blocked,
      doors ? doors.closedMask : null,
      outsideOpt,
    )
    npc.x = moved.x
    npc.z = moved.z
    npc.yaw = Math.atan2(-dx, -dz)
    npc.moving = true
    npc.phase += speed * dt * NPC.look.walkPhaseRate
    if (!npc.startedMoving) {
      npc.startedMoving = true
      if (hooks.onStartMove) hooks.onStartMove(npc, ctx.time)
    }
  }

  // ---- public API ----------------------------------------------------------

  let logicAccum = 0
  const helperBudget = { left: 0 }

  function update(dt, ctx) {
    if (dt <= 0) return
    logicAccum += dt
    let guard = 0
    while (logicAccum >= NPC.logicDt - 1e-9 && guard < 40) {
      logicAccum -= NPC.logicDt
      logicTick(NPC.logicDt, ctx)
      guard += 1
    }
    for (const npc of npcs) moveNpc(npc, dt, ctx)
    moveHelper(helper, dt, ctx)
  }

  /**
   * Q shout from (px, pz). Every NPC in range that is WORKING or milling
   * becomes ALERTED (bubble "Fire?!") and evacuates after its seeded reaction
   * delay. Milling followers redirect to a safe exit. Returns how many NPCs
   * were alerted.
   */
  function shout(px, pz, time = 0) {
    let alerted = 0
    for (const npc of npcs) {
      if (npc.state === 'down' || npc.state === 'safe' || npc.state === 'alerted') continue
      const eligible = npc.state === 'working' || (npc.state === 'evacuating' && npc.milling)
      if (!eligible) continue
      if (!inShoutRange(map, doors, px, pz, npc.x, npc.z)) continue
      alertNpc(npc, null, true)
      alerted += 1
      if (hooks.onAlertedByShout) hooks.onAlertedByShout(npc, time)
    }
    return alerted
  }

  /**
   * Prompt helper: are any unalerted (WORKING or milling) NPCs in shout range
   * of (px, pz)? Returns { count, nearest } (nearest straight-line distance) or
   * null.
   */
  function unalertedInRange(px, pz) {
    let count = 0
    let nearest = Infinity
    for (const npc of npcs) {
      if (npc.state === 'down' || npc.state === 'safe' || npc.state === 'alerted') continue
      const eligible = npc.state === 'working' || (npc.state === 'evacuating' && npc.milling)
      if (!eligible) continue
      if (!inShoutRange(map, doors, px, pz, npc.x, npc.z)) continue
      count += 1
      const d = Math.hypot(npc.x - px, npc.z - pz)
      if (d < nearest) nearest = d
    }
    return count > 0 ? { count, nearest } : null
  }

  /** Bump bookkeeping: called by the game when the player touches an NPC. */
  function bump(npc) {
    if (npc.bumpCooldown > 0) return false
    npc.bumpTimer = NPC.bump.slowSeconds
    npc.bumpCooldown = NPC.bump.cooldownSeconds
    return true
  }

  /** Toggle guiding with H: starts when near a NEEDS HELP helper, releases when guided. */
  function toggleHelper(px, pz, time = 0) {
    if (!helper) return null
    if (helper.state === 'guided') {
      return releaseHelper(helper) ? 'released' : null
    }
    if (helper.state === 'needs-help') {
      const d = Math.hypot(helper.x - px, helper.z - pz)
      if (d <= REFUGE.helper.promptDistance && startGuiding(helper, time)) return 'started'
    }
    return null
  }

  /** Everyone the roll call accounts for: the coworkers plus the helper. */
  function rollCallPeople() {
    return helper ? [...npcs, helper] : npcs.slice()
  }

  function reset() {
    logicAccum = 0
    for (const npc of npcs) resetNpcState(npc)
    if (helper) resetNpcState(helper)
    if (warden) {
      warden.bubbleText = ''
      warden.bubbleTime = 0
      warden.bubbleGap = 0.4
      warden.bubbleSeq = 0
    }
  }

  function resetNpcState(npc) {
    const s = npc.spec
    const isHelper = s.role === 'helper'
    npc.x = s.cx
    npc.z = s.cz
    npc.yaw = s.yaw
    npc.state = isHelper ? 'needs-help' : 'working'
    npc.teamState = isHelper ? 'help' : 'working'
    npc.waiting = false
    npc.atRefuge = false
    npc.reactionDelay = s.reactionDelay
    npc.reactionTimer = s.role === 'doubter' ? 0 : s.reactionDelay
    npc.pendingRedirect = false
    npc.redirected = false
    npc.path = null
    npc.pathIndex = 0
    npc.targetExit = null
    npc.milling = false
    npc.approachPending = false
    npc.millX = s.cx
    npc.millZ = s.cz
    npc.millTimer = 0
    npc.millSmokeTime = 0
    npc.retryTimer = 0
    npc.habitIndex = 0
    npc.replanTimer = 0
    npc.fireCount = -1
    npc.exited = false
    npc.startedMoving = false
    npc.moving = false
    npc.phase = 0
    npc.phase0 = npc.index * 1.7
    npc.exposure = 0
    npc.smokeTime = 0
    npc.inSmoke = false
    npc.coughTimer = 1.0 + (npc.index % 3) * 0.4
    npc.coughTime = 0
    npc.coughing = false
    npc.bumpTimer = 0
    npc.bumpCooldown = 0
    npc.bubbleText = ''
    npc.bubbleTime = 0
    npc.bubbleGap = 0.6
    npc.bubbleSeq = 0
    npc.currentSpeed = 0
    npc.rng = mulberry32(s.rngSeed)
  }

  return {
    npcs,
    helper,
    refuge,
    warden,
    update,
    shout,
    unalertedInRange,
    bump,
    reset,
    helperPrompt,
    toggleHelper,
    rollCallPeople,
    inShoutRange: (px, pz, tx, tz) => inShoutRange(map, doors, px, pz, tx, tz),
    map,
    usualExit,
    assembly,
  }
}

function createNpcState(spec) {
  const npc = {
    id: spec.id,
    index: spec.index,
    name: spec.name,
    shirt: spec.shirt,
    role: spec.role,
    canWalk: Boolean(spec.canWalk), // walking helper (false = wheelchair user)
    radius: NPC.radius,
    spec,
    x: spec.cx,
    z: spec.cz,
    yaw: spec.yaw,
    state: spec.role === 'helper' ? 'needs-help' : 'working',
    teamState: spec.role === 'helper' ? 'help' : 'working',
    waiting: false,
    atRefuge: false,
    reactionDelay: spec.reactionDelay,
    reactionTimer: spec.role === 'doubter' ? 0 : spec.reactionDelay,
    pendingRedirect: false,
    redirected: false,
    path: null,
    pathIndex: 0,
    targetExit: null,
    milling: false,
    approachPending: false,
    millX: spec.cx,
    millZ: spec.cz,
    millTimer: 0,
    millSmokeTime: 0,
    retryTimer: 0,
    habitIndex: 0,
    replanTimer: 0,
    fireCount: -1,
    exited: false,
    startedMoving: false,
    moving: false,
    phase: 0,
    phase0: spec.index * 1.7,
    exposure: 0,
    smokeTime: 0,
    inSmoke: false,
    coughTimer: 1,
    coughTime: 0,
    coughing: false,
    bumpTimer: 0,
    bumpCooldown: 0,
    bubbleText: '',
    bubbleTime: 0,
    bubbleGap: 0.6,
    bubbleSeq: 0,
    currentSpeed: 0,
    rng: mulberry32(spec.rngSeed),
  }
  return npc
}
