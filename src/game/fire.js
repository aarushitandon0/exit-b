// Pure fire simulation over the map grid.
// No Three.js, no DOM: rendering reads this state, tests can drive it directly.

import { DOORS, FIRE } from './constants.js'

const WALKABLE = new Set(['.', 'D', 'E', 'L', 'S'])
const NEIGHBOURS = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
]

const key = (x, y) => `${x},${y}`

export function isWalkable(map, x, y) {
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return false
  return WALKABLE.has(map.cells[y][x])
}

/**
 * Breadth-first search over walkable cells from `from`.
 * Returns the exit with the shortest walking path, plus that distance.
 * This is the player's "usual exit" — the one the drill blocks.
 */
export function findUsualExit(map, from, blocked = null) {
  const dist = new Map([[key(from.x, from.y), 0]])
  const queue = [[from.x, from.y]]
  let head = 0

  while (head < queue.length) {
    const [x, y] = queue[head++]
    const d = dist.get(key(x, y))

    for (const [dx, dy] of NEIGHBOURS) {
      const nx = x + dx
      const ny = y + dy
      if (!isWalkable(map, nx, ny)) continue
      if (blocked && blocked[ny * map.width + nx]) continue // furniture cells are blocked
      const k = key(nx, ny)
      if (dist.has(k)) continue
      dist.set(k, d + 1)
      queue.push([nx, ny])
    }
  }

  let best = null
  for (const exit of map.exits ?? []) {
    const d = dist.get(key(exit.x, exit.y))
    if (d === undefined) continue // unreachable from the player
    if (!best || d < best.distance) best = { ...exit, distance: d }
  }
  return best
}

export class FireSim {
  constructor(map, { usualExit = null, rng = Math.random, doors = null } = {}) {
    this.map = map
    this.rng = rng
    this.usualExit = usualExit
    this.burning = [] // [{ x, y }] in ignition order
    this.burningSet = new Set()
    this.timer = FIRE.spreadInterval - FIRE.startDelay
    this.touchedFire = false
    // Optional door state (doors.js): closed doors slow fire spreading into
    // or through them. Null keeps the original uniform spread.
    this.doors = doors
    // Optional sprinkler suppression (realism.js): anything with
    // factorAt(x, y) returning 1 (normal) or a factor in (0, 1) for covered
    // cells. Null keeps the original growth rate exactly.
    this.suppression = null
    this.igniteAtUsualExit()
  }

  /** Attach a door system (anything with isClosed(x, y)); null detaches. */
  setDoors(doors) {
    this.doors = doors ?? null
  }

  /**
   * Additive sprinkler hook: attach anything with factorAt(x, y) (1 = normal,
   * 0 < f < 1 = suppressed). Covered cells slow the spread clock and are less
   * likely to be picked, but a fire always keeps growing (factor never 0).
   */
  setSuppression(suppression) {
    this.suppression = suppression ?? null
  }

  /** Fire starts on the walkable cells directly inside the usual exit. */
  igniteAtUsualExit() {
    if (!this.usualExit) return
    for (const [dx, dy] of NEIGHBOURS) {
      const x = this.usualExit.x + dx
      const y = this.usualExit.y + dy
      if (isWalkable(this.map, x, y)) this.ignite(x, y)
    }
  }

  ignite(x, y) {
    const k = key(x, y)
    if (this.burningSet.has(k)) return false
    this.burningSet.add(k)
    this.burning.push({ x, y })
    return true
  }

  /** Every cell currently on fire. */
  get burningCells() {
    return this.burning.map((c) => ({ ...c }))
  }

  /** True once the player has stood in a burning cell this round. */
  get playerTouchedFire() {
    return this.touchedFire
  }

  isFireAt(x, y) {
    return this.burningSet.has(key(x, y))
  }

  /** Call with the player's world position each frame. */
  checkPlayer(worldX, worldZ) {
    if (this.isFireAt(Math.floor(worldX), Math.floor(worldZ))) this.touchedFire = true
    return this.touchedFire
  }

  /** Spread fire at most once per FIRE.spreadInterval. */
  step(dt) {
    // sprinkler suppression slows the spread clock where the fire is burning
    let rate = 1
    if (this.suppression && this.burning.length > 0) {
      let sum = 0
      for (const cell of this.burning) sum += this.suppression.factorAt(cell.x, cell.y)
      rate = sum / this.burning.length
    }
    this.timer += dt * rate
    while (this.timer >= FIRE.spreadInterval) {
      this.timer -= FIRE.spreadInterval
      this.spreadOnce()
    }
  }

  /** Ignite one random walkable neighbour of the current fire (weighted). */
  spreadOnce() {
    const candidates = []
    let totalWeight = 0
    const closedFrac = DOORS.spread.closedDoorFireFraction

    for (const cell of this.burning) {
      const srcClosed = this.doors !== null && this.doors.isClosed(cell.x, cell.y)
      for (const [dx, dy] of NEIGHBOURS) {
        const x = cell.x + dx
        const y = cell.y + dy
        if (!isWalkable(this.map, x, y)) continue // never spreads into walls
        if (this.burningSet.has(key(x, y))) continue
        const dstClosed = this.doors !== null && this.doors.isClosed(x, y)
        const base = srcClosed || dstClosed ? closedFrac : 1
        const sup = this.suppression ? this.suppression.factorAt(x, y) : 1
        const weight = base * sup
        candidates.push({ x, y, weight })
        totalWeight += weight
      }
    }

    if (candidates.length === 0) return null

    // weighted pick; with no closed doors every weight is 1, which matches
    // the original uniform floor(rng() * length) pick
    let r = this.rng() * totalWeight
    let pick = candidates[candidates.length - 1]
    for (const c of candidates) {
      r -= c.weight
      if (r < 0) {
        pick = c
        break
      }
    }
    this.ignite(pick.x, pick.y)
    return { x: pick.x, y: pick.y }
  }

  /** Put the round back to the moment of ignition. */
  reset() {
    this.burning = []
    this.burningSet.clear()
    this.timer = FIRE.spreadInterval - FIRE.startDelay
    this.touchedFire = false
    this.igniteAtUsualExit()
  }
}

export function createFireSim(map, options) {
  return new FireSim(map, options)
}
