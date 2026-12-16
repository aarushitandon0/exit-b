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

import { DOORS, NPC, OUTSIDE, PLAYER } from './constants.js'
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
    hooks = {},
  } = opts
  const W = map.width
  const H = map.height
  const cells = map.cells

  const specs = placeNpcs(map, { blocked, seat: opts.seat, belongings, seed })
  const npcs = specs.map((spec) => createNpcState(spec))
  const byIndex = npcs
  const outsideOpt = { margin }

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

  /** Can an NPC stand on / pass through cell (x, y)? mode: 'inside' | 'outside'. */
  function cellOpen(x, y, allowSmoke, mode, ctx) {
    if (x >= 0 && y >= 0 && x < W && y < H) {
      const ch = cells[y][x]
      if (mode === 'outside' && ch !== 'E') return false
      if (!WALKABLE.has(ch)) return false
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
  function bfs(sx, sy, allowSmoke, mode, ctx) {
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
        if (!cellOpen(nx, ny, allowSmoke, mode, ctx)) continue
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
  function pathToCell(sx, sy, tx, ty, mode, ctx) {
    if (!gIn(tx, ty)) return null
    for (let tier = 0; tier < 2; tier++) {
      bfs(sx, sy, tier === 1, mode, ctx)
      const g = gi(tx, ty)
      if (bfsDist[g] >= 0) return reconstruct(g)
    }
    return null
  }

  /** Path to the assembly point over outdoor cells (plus exit cells) only. */
  function pathToAssembly(npc, ctx) {
    if (!assembly) return null
    const sx = Math.floor(npc.x)
    const sy = Math.floor(npc.z)
    const tx = Math.floor(assembly.worldX)
    const ty = Math.floor(assembly.worldZ)
    return pathToCell(sx, sy, tx, ty, 'outside', ctx)
  }

  /**
   * Nearest open exit by safe path (excluding the blocked usual exit).
   * Returns { exit, path } or null when no exit is reachable.
   */
  function nearestSafeExit(npc, ctx) {
    const exits = (map.exits ?? []).filter((e) => !usualExit || e.id !== usualExit.id)
    if (exits.length === 0) return null
    const sx = Math.floor(npc.x)
    const sy = Math.floor(npc.z)
    for (let tier = 0; tier < 2; tier++) {
      bfs(sx, sy, tier === 1, 'inside', ctx)
      let best = null
      let bestD = Infinity
      for (const ex of exits) {
        const d = bfsDist[gi(ex.x, ex.y)]
        if (d < 0) continue
        if (d < bestD) {
          bestD = d
          best = ex
        }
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

  // ---- logic tick (10 Hz) --------------------------------------------------

  function logicTick(dt, ctx) {
    // Re-plan budget: at most one BFS re-plan per 10 Hz logic tick, so six
    // NPCs never run their pathfinding in the same frame. Deferred NPCs keep
    // replanTimer at 0 and re-plan on the next tick (≤ 0.1 s later).
    let replansLeft = 1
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
        if ((npc.replanTimer <= 0 || !npc.path) && replansLeft > 0) {
          replansLeft -= 1
          replan(npc, ctx)
        }
        continue
      }

      // ---- inside, evacuating ----------------------------------------------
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
        } else if (replansLeft > 0) {
          replansLeft -= 1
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
        if (replansLeft > 0) {
          replansLeft -= 1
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
          else if (replansLeft > 0) {
            replansLeft -= 1
            replan(npc, ctx)
          } else {
            npc.replanTimer = 0
          }
        } else if (replansLeft > 0) {
          replansLeft -= 1
          replan(npc, ctx)
        } else {
          npc.replanTimer = 0
        }
      }
    }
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

  function reset() {
    logicAccum = 0
    for (const npc of npcs) resetNpcState(npc)
  }

  function resetNpcState(npc) {
    const s = npc.spec
    npc.x = s.cx
    npc.z = s.cz
    npc.yaw = s.yaw
    npc.state = 'working'
    npc.teamState = 'working'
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
    update,
    shout,
    unalertedInRange,
    bump,
    reset,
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
    radius: NPC.radius,
    spec,
    x: spec.cx,
    z: spec.cz,
    yaw: spec.yaw,
    state: 'working',
    teamState: 'working',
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
