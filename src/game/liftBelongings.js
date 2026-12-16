// Pure helpers for mechanics 3: the LIFT trap and the BELONGINGS temptation.
// No Three.js, no DOM — the game loop and node tests drive these directly.

import { BELONGINGS, LIFT } from './constants.js'
import { seatsOf } from '../maps/seats.js'

const WALKABLE = new Set(['.', 'D', 'E', 'L', 'S'])
// Front (-Z, where the player faces at spawn) first so the glowing desk is in
// view through the briefing darkness, then the other three neighbours.
const DIRS4 = [
  [0, -1],
  [0, 1],
  [1, 0],
  [-1, 0],
]

const inBounds = (map, x, y) => x >= 0 && y >= 0 && x < map.width && y < map.height
const idx = (map, x, y) => y * map.width + x

/** All lift ('L') cells in the map, in row-major order. */
export function liftCells(map) {
  const out = []
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      if (map.cells[y][x] === 'L') out.push({ x, y })
    }
  }
  return out
}

/** Nearest lift cell centre to (px, pz) within maxDistance cells, or null. */
export function nearestLift(map, px, pz, maxDistance = Infinity) {
  let best = null
  let bestD2 = maxDistance * maxDistance
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      if (map.cells[y][x] !== 'L') continue
      const dx = x + 0.5 - px
      const dz = y + 0.5 - pz
      const d2 = dx * dx + dz * dz
      if (d2 <= bestD2) {
        bestD2 = d2
        best = { x, y, distance: Math.sqrt(d2) }
      }
    }
  }
  return best
}

/** Distance in cells to the closest lift (Infinity when the map has none). */
export function nearestLiftDistance(map, px, pz) {
  const hit = nearestLift(map, px, pz, Infinity)
  return hit ? hit.distance : Infinity
}

/**
 * Lift trap trigger: the player's position is within `radius` (default
 * LIFT.triggerRadius) of a lift cell centre. Returns that lift or null.
 */
export function findLiftTrigger(map, px, pz, radius = LIFT.triggerRadius) {
  return nearestLift(map, px, pz, radius)
}

/**
 * A lift the player is "looking at": within LIFT.warnDistance of its centre
 * and within LIFT.warnAngle radians of the crosshair direction (yaw 0 faces
 * -Z). Returns the nearest such lift or null. Warns only — never blocks.
 */
export function findLookedLift(
  map,
  px,
  pz,
  yaw,
  { distance = LIFT.warnDistance, angle = LIFT.warnAngle } = {},
) {
  const fx = -Math.sin(yaw)
  const fz = -Math.cos(yaw)
  const cosLimit = Math.cos(angle)
  let best = null
  let bestD2 = distance * distance
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      if (map.cells[y][x] !== 'L') continue
      const dx = x + 0.5 - px
      const dz = y + 0.5 - pz
      const d2 = dx * dx + dz * dz
      if (d2 > bestD2) continue
      const d = Math.sqrt(d2)
      if (d > 1e-6) {
        const dot = (dx * fx + dz * fz) / d
        if (dot < cosLimit) continue
      }
      bestD2 = d2
      best = { x, y, distance: d }
    }
  }
  return best
}

/**
 * Pure fast-forward: call `step(chunkSeconds)` `round(seconds / chunkSeconds)`
 * times. Used for the belongings grab penalty so the round timer loses
 * exactly `seconds` while the sims advance by the same amount in chunks.
 * Returns { steps, total } (seconds actually stepped).
 */
export function fastForward(seconds, chunkSeconds, step) {
  const chunk = Math.max(1e-6, chunkSeconds)
  const steps = Math.max(0, Math.round(seconds / chunk))
  for (let i = 0; i < steps; i++) step(chunk)
  return { steps, total: steps * chunk }
}

/** BFS over walkable, unblocked cells from one cell; returns a reach mask. */
function reachFrom(map, blocked, sx, sy) {
  const { width: W, height: H, cells } = map
  const seen = new Uint8Array(W * H)
  if (!inBounds(map, sx, sy) || !WALKABLE.has(cells[sy][sx])) return seen
  if (blocked && blocked[idx(map, sx, sy)]) return seen
  const queue = [[sx, sy]]
  seen[idx(map, sx, sy)] = 1
  for (let head = 0; head < queue.length; head++) {
    const [x, y] = queue[head]
    for (const [dx, dy] of DIRS4) {
      const nx = x + dx
      const ny = y + dy
      if (!inBounds(map, nx, ny) || !WALKABLE.has(cells[ny][nx])) continue
      const i = idx(map, nx, ny)
      if (seen[i] || (blocked && blocked[i])) continue
      seen[i] = 1
      queue.push([nx, ny])
    }
  }
  return seen
}

/** Reachability check: every exit reachable from every seat with `blocked`. */
export function exitsReachableFromSeats(map, blocked, seats = seatsOf(map)) {
  const exits = map.exits ?? []
  for (const seat of seats) {
    const r = reachFrom(map, blocked, seat.x, seat.y)
    for (const e of exits) {
      if (!inBounds(map, e.x, e.y) || !r[idx(map, e.x, e.y)]) return false
    }
  }
  return true
}

/**
 * Does blocking cell (cx, cy) cut any route? True when every exit stays
 * reachable from every seat and every floor cell that was reachable from the
 * first seat still is (the blocked cell itself excluded).
 */
function safeToBlock(map, blocked, seats, cx, cy) {
  const W = map.width
  const H = map.height
  const before = reachFrom(map, blocked, seats[0].x, seats[0].y)
  const tmp = blocked ? Uint8Array.from(blocked) : new Uint8Array(W * H)
  tmp[cy * W + cx] = 1
  const after = reachFrom(map, tmp, seats[0].x, seats[0].y)
  for (let i = 0; i < before.length; i++) {
    if (!before[i] || i === cy * W + cx) continue
    if (!after[i]) return false
  }
  return exitsReachableFromSeats(map, tmp, seats)
}

/**
 * Deterministic placement of the laptop + bag next to the player's seat
 * (the first seat / youAreHere). Tries a free floor cell adjacent to the seat
 * that can be blocked without cutting any route; if none exists, falls back
 * to a non-blocking floor spot beside the seat. Returns
 * { kind: 'desk' | 'floor', x, y, cx, cz, rot, blocks } or null when the map
 * has no seat.
 * The caller applies the block (if kind === 'desk') to its blocked mask.
 */
export function placeBelongings(map, blocked = null, seats = seatsOf(map)) {
  if (!seats || seats.length === 0) return null
  const seat = seats[0]
  const { cells } = map

  const candidates = []
  for (const [dx, dy] of DIRS4) {
    const x = seat.x + dx
    const y = seat.y + dy
    if (!inBounds(map, x, y)) continue
    if (cells[y][x] !== '.') continue
    if (blocked && blocked[idx(map, x, y)]) continue
    // prefer a cell tucked against a wall so the desk reads as a workstation
    let againstWall = false
    for (const [wx, wy] of DIRS4) {
      if (inBounds(map, x + wx, y + wy) && cells[y + wy][x + wx] === '#') {
        againstWall = true
        break
      }
    }
    candidates.push({ x, y, againstWall })
  }
  // stable sort: wall-adjacent first, DIRS4 order kept inside each group
  candidates.sort((a, b) => Number(b.againstWall) - Number(a.againstWall))

  const rotAt = (x, y) => Math.atan2(seat.x - x, seat.y - y)

  for (const c of candidates) {
    if (safeToBlock(map, blocked, seats, c.x, c.y)) {
      return {
        kind: 'desk',
        x: c.x,
        y: c.y,
        cx: c.x + 0.5,
        cz: c.y + 0.5,
        rot: rotAt(c.x, c.y),
        blocks: true,
      }
    }
  }

  // fallback: non-blocking floor clutter beside the seat
  let spot = null
  for (const [dx, dy] of DIRS4) {
    const x = seat.x + dx
    const y = seat.y + dy
    if (!inBounds(map, x, y)) continue
    if (!WALKABLE.has(cells[y][x]) || cells[y][x] === 'E') continue
    if (blocked && blocked[idx(map, x, y)]) continue
    spot = { x, y }
    break
  }
  if (!spot) spot = { x: seat.x, y: seat.y }
  return {
    kind: 'floor',
    x: spot.x,
    y: spot.y,
    cx: spot.x + 0.5,
    cz: spot.y + 0.5,
    rot: rotAt(spot.x, spot.y),
    blocks: false,
  }
}

/** Distance in cells from (px, pz) to the belongings spot centre. */
export function belongingsDistance(spot, px, pz) {
  if (!spot) return Infinity
  return Math.hypot(spot.cx - px, spot.cz - pz)
}

/** True when the player is close enough to grab (within BELONGINGS.maxDistance). */
export function canGrabBelongings(spot, px, pz) {
  return belongingsDistance(spot, px, pz) <= BELONGINGS.maxDistance
}
