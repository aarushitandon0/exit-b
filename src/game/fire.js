// Pure fire simulation over the map grid.
// No Three.js, no DOM: rendering reads this state, tests can drive it directly.

import { FIRE } from './constants.js'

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
  constructor(map, { usualExit = null, rng = Math.random } = {}) {
    this.map = map
    this.rng = rng
    this.usualExit = usualExit
    this.burning = [] // [{ x, y }] in ignition order
    this.burningSet = new Set()
    this.timer = FIRE.spreadInterval - FIRE.startDelay
    this.touchedFire = false
    this.igniteAtUsualExit()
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
    this.timer += dt
    while (this.timer >= FIRE.spreadInterval) {
      this.timer -= FIRE.spreadInterval
      this.spreadOnce()
    }
  }

  /** Ignite one random walkable neighbour of the current fire. */
  spreadOnce() {
    const candidates = []

    for (const cell of this.burning) {
      for (const [dx, dy] of NEIGHBOURS) {
        const x = cell.x + dx
        const y = cell.y + dy
        if (!isWalkable(this.map, x, y)) continue // never spreads into walls
        if (this.burningSet.has(key(x, y))) continue
        candidates.push({ x, y })
      }
    }

    if (candidates.length === 0) return null

    const pick = candidates[Math.floor(this.rng() * candidates.length)]
    this.ignite(pick.x, pick.y)
    return pick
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
