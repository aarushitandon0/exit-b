// Pure outdoor-area helpers: bounds, fence ring, assembly-point placement and
// outdoor walking distances. No Three.js, no DOM. The outdoor margin is built
// at runtime around any map; nothing about it is stored in map JSON (only the
// optional existing map.assemblyPoint.near is read as a side hint).

import { OUTSIDE } from './constants.js'

export function isBuildingCell(map, x, y) {
  return x >= 0 && y >= 0 && x < map.width && y < map.height
}

/** Inclusive cell bounds of the outdoor margin (building grid + margin). */
export function outsideBounds(map, margin = OUTSIDE.margin) {
  return {
    minX: -margin,
    minY: -margin,
    maxX: map.width - 1 + margin,
    maxY: map.height - 1 + margin,
    margin,
  }
}

/** True for any cell in the outdoor margin (fence ring included), not the building. */
export function isOutsideArea(map, x, y, margin = OUTSIDE.margin) {
  if (isBuildingCell(map, x, y)) return false
  const b = outsideBounds(map, margin)
  return x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY
}

/** The outermost ring of the margin: the fence / kerb, solid for collision. */
export function isFenceCell(map, x, y, margin = OUTSIDE.margin) {
  if (!isOutsideArea(map, x, y, margin)) return false
  const b = outsideBounds(map, margin)
  return x === b.minX || x === b.maxX || y === b.minY || y === b.maxY
}

/** Outdoor cells the player can walk on: inside the margin, not the fence. */
export function isOutdoorWalkable(map, x, y, margin = OUTSIDE.margin) {
  return isOutsideArea(map, x, y, margin) && !isFenceCell(map, x, y, margin)
}

/** Outward unit steps from an exit cell to the outdoor margin. */
export function exitOutwardDirs(map, exit) {
  const dirs = []
  if (exit.y === 0) dirs.push({ x: 0, y: -1 })
  if (exit.y === map.height - 1) dirs.push({ x: 0, y: 1 })
  if (exit.x === 0) dirs.push({ x: -1, y: 0 })
  if (exit.x === map.width - 1) dirs.push({ x: 1, y: 0 })
  return dirs
}

/** Which side of the building an exit sits on: north | south | west | east. */
export function exitSide(map, exit) {
  if (exit.y === 0) return 'north'
  if (exit.y === map.height - 1) return 'south'
  if (exit.x === 0) return 'west'
  if (exit.x === map.width - 1) return 'east'
  // fallback for an exit not on the outer ring: nearest edge
  const d = [
    ['north', exit.y],
    ['south', map.height - 1 - exit.y],
    ['west', exit.x],
    ['east', map.width - 1 - exit.x],
  ].sort((a, b) => a[1] - b[1])
  return d[0][0]
}

const SIDES = ['north', 'south', 'west', 'east']

function sideLength(map, side) {
  return side === 'north' || side === 'south' ? map.width : map.height
}

function sidePoint(map, side, along, depth) {
  switch (side) {
    case 'north':
      return { x: along, y: -depth }
    case 'south':
      return { x: along, y: map.height - 1 + depth }
    case 'west':
      return { x: -depth, y: along }
    default:
      return { x: map.width - 1 + depth, y: along }
  }
}

function hashString(s) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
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

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi)

function mapSeedKey(map) {
  const exits = (map.exits ?? []).map((e) => `${e.id}:${e.x},${e.y}`).join(';')
  return `${map.width}x${map.height}|${map.cells.join('/')}|${exits}|${map.youAreHere?.x ?? ''},${map.youAreHere?.y ?? ''}`
}

/**
 * Place the single assembly point outdoors, deterministically seeded by the map.
 * - 8..12 cells from the building edge (OUTSIDE.assembly.distance, clamped),
 * - on the side with the most free outdoor space (longest building side),
 * - never directly outside the blocked usual exit,
 * - prefers the side of the exit named by map.assemblyPoint.near when that exit
 *   is not the blocked one.
 * Returns { x, y, worldX, worldZ, side, distanceFromEdge, radius }.
 */
export function placeAssemblyPoint(map, { blockedExitId = null, margin = OUTSIDE.margin } = {}) {
  const A = OUTSIDE.assembly
  const exits = map.exits ?? []
  const blocked = exits.find((e) => e.id === blockedExitId) ?? null
  const blockedSide = blocked ? exitSide(map, blocked) : null

  // seed: map identity + blocked exit + fixed seed → same map + seat always places the same point
  const seed = (hashString(mapSeedKey(map)) ^ hashString(String(blockedExitId ?? '')) ^ A.seed) >>> 0
  const rng = mulberry32(seed)

  // hint: the exit nearest map.assemblyPoint.near (if the map has one)
  let hintSide = null
  let hintExit = null
  const near = map.assemblyPoint?.near
  if (near && exits.length > 0) {
    let bestD = Infinity
    for (const e of exits) {
      const d = (e.x - near.x) ** 2 + (e.y - near.y) ** 2
      if (d < bestD) {
        bestD = d
        hintExit = e
      }
    }
    hintSide = exitSide(map, hintExit)
  }

  // free outdoor space beside each side: side length × walkable margin depth
  const depthMax = margin - 1 // walkable depth before the fence ring
  const freeSpace = (side) => sideLength(map, side) * depthMax
  const order = [...SIDES].sort((a, b) => freeSpace(b) - freeSpace(a))

  // never place directly outside the blocked usual exit when another side exists
  let allowed = blockedSide ? order.filter((s) => s !== blockedSide) : order.slice()
  if (allowed.length === 0) allowed = order.slice()

  let side
  if (hintSide && allowed.includes(hintSide)) side = hintSide
  else side = allowed[0]

  const depth = clamp(A.distance, A.minDistance, Math.min(A.maxDistance, depthMax))
  const len = sideLength(map, side)
  const clearance = Math.min(A.edgeClearance, Math.floor((len - 1) / 2))
  const lo = clearance
  const hi = len - 1 - clearance

  // seeded position along the side: centred with a small jitter
  const centre = (len - 1) / 2
  const jitter = (rng() * 2 - 1) * Math.max(0, len * 0.12)
  let along = Math.round(clamp(centre + jitter, lo, hi))

  // if we had to use the blocked exit's side, keep clear of the blocked doorway
  if (blocked && side === blockedSide) {
    const blockedAlong = side === 'north' || side === 'south' ? blocked.x : blocked.y
    if (Math.abs(along - blockedAlong) < A.blockedClearance) {
      const push = A.blockedClearance + 1
      const candA = blockedAlong - push
      const candB = blockedAlong + push
      if (candB <= hi) along = candB
      else if (candA >= lo) along = candA
      else along = blockedAlong < centre ? hi : lo
    }
  }

  const cell = sidePoint(map, side, along, depth)
  return {
    x: cell.x,
    y: cell.y,
    worldX: cell.x + 0.5,
    worldZ: cell.y + 0.5,
    side,
    distanceFromEdge: depth - 0.5, // metres from the building edge to the point centre
    radius: A.radius,
  }
}

/**
 * Walking distance in cells from `from` (normally an exit cell) to `to` over
 * outdoor walkable cells only — the building interior is never entered.
 * Returns the number of steps, or null when no outdoor path exists.
 */
export function outdoorWalkDistance(map, from, to, margin = OUTSIDE.margin) {
  if (from.x === to.x && from.y === to.y) return 0
  const key = (x, y) => `${x},${y}`
  const dist = new Map([[key(from.x, from.y), 0]])
  const queue = [[from.x, from.y]]
  let head = 0
  while (head < queue.length) {
    const [x, y] = queue[head++]
    const d = dist.get(key(x, y))
    for (const [dx, dy] of [
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
    ]) {
      const nx = x + dx
      const ny = y + dy
      if (!isOutdoorWalkable(map, nx, ny, margin)) continue
      const k = key(nx, ny)
      if (dist.has(k)) continue
      dist.set(k, d + 1)
      if (nx === to.x && ny === to.y) return d + 1
      queue.push([nx, ny])
    }
  }
  return null
}
