// Pure smoke simulation over the map grid.
// No Three.js, no DOM: rendering and the round read this state.
//
// Compartment-fire model: every walkable cell carries a smoke concentration
// (0..1) and a hot-layer bottom height. The layer starts as a thin band at the
// ceiling and banks down as the cell fills, so standing puts your head in it
// while crouching keeps you under it for most of the round.

import { DOORS, OUTSIDE, SMOKE, SMOKE_VIS } from './constants.js'
import { isWalkable } from './fire.js'

const NEIGHBOURS = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
]

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v)

const smoothstep = (a, b, x) => {
  if (a === b) return x < a ? 0 : 1
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

/**
 * Hook for a muffled audio filter later. No sound is played here; the game
 * writes `muffle` (0 = clear air, SMOKE_VIS.feel.muffleFull = eyes in thick
 * smoke) every frame and an audio layer can read it or subscribe via onMuffle.
 */
export const audioHook = {
  muffle: 0,
  onMuffle: null,
  set(value) {
    this.muffle = value
    if (this.onMuffle) this.onMuffle(value)
  },
}

export class SmokeSim {
  constructor(map) {
    this.map = map
    this.width = map.width
    this.height = map.height
    this.concentration = new Float32Array(this.width * this.height)
    // Per-cell hot-layer bottom height in metres. A clean cell sits at the
    // layer start height; the bottom banks down toward its target as smoke fills.
    this.layerBottom = new Float32Array(this.width * this.height).fill(SMOKE_VIS.layer.bottomStart)
    // Per-cell flow vector (smoke moves down the concentration gradient,
    // preferring door and exit openings). Used by the puff renderer.
    this.flowX = new Float32Array(this.width * this.height)
    this.flowY = new Float32Array(this.width * this.height)
    this.spreadTimer = 0
    // Optional door state (doors.js): a closed door cell passes smoke at a
    // small fraction of the normal rate. Null keeps the original behaviour.
    this.doors = null
  }

  /** Attach a door system (anything with isClosed(x, y)); null detaches. */
  setDoors(doors) {
    this.doors = doors ?? null
  }

  /**
   * Add smoke straight into the concentration grid (used when a hot door is
   * opened and smoke bursts into the player's side). Breath and exposure read
   * the same grid, so they need no change.
   */
  addBurst(x, y, amount) {
    if (!isWalkable(this.map, x, y)) return
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return
    const i = y * this.width + x
    this.concentration[i] = clamp01(this.concentration[i] + amount)
  }

  /** Concentration at a grid cell, 0 outside the map or in walls. */
  concentrationAt(x, y) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return 0
    return this.concentration[y * this.width + x]
  }

  /** Concentration at a world position (metres, 1 per cell). */
  concentrationAtWorld(worldX, worldZ) {
    return this.concentrationAt(Math.floor(worldX), Math.floor(worldZ))
  }

  /** Target layer bottom for a given concentration (metres). */
  targetLayerBottom(concentration) {
    const L = SMOKE_VIS.layer
    const t = Math.pow(clamp01(concentration), L.curve)
    return L.bottomStart + (L.bottomEnd - L.bottomStart) * t
  }

  /**
   * Layer bottom height at a grid cell (metres). A cell with no smoke has no
   * layer, so it reports the ceiling.
   */
  layerBottomAt(x, y) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return SMOKE_VIS.layer.top
    const i = y * this.width + x
    if (this.concentration[i] <= 0.001) return SMOKE_VIS.layer.top
    return this.layerBottom[i]
  }

  /**
   * How much smoke the player's head is in at world position (worldX, worldZ)
   * and eye height in metres. 1 = fully inside the hot layer, 0 = clean air.
   * Standing eye height (~1.6 m) is in the layer; crouched (~1.0 m) is under it
   * until the layer has banked down near the floor.
   */
  exposureAt(worldX, worldZ, eyeHeight) {
    const x = Math.floor(worldX)
    const y = Math.floor(worldZ)
    const c = this.concentrationAt(x, y)
    if (c <= 0.001) return 0
    const bottom = this.layerBottomAt(x, y)
    const fade = SMOKE_VIS.layer.interface
    const inLayer = smoothstep(bottom - fade, bottom + fade, eyeHeight)
    return clamp01(c * inLayer)
  }

  /**
   * Visual-only smoke spill onto the first OUTSIDE.spill.cells outdoor cells
   * straight beyond a smoky exit cell. Pure read of the concentration grid —
   * never stored, never read by breath/exposure, and outdoor cells stay 0 in
   * the concentration grid itself (fire and smoke never spread outdoors).
   */
  spillAt(x, y) {
    if (x >= 0 && y >= 0 && x < this.width && y < this.height) return 0
    const exits = this.map.exits ?? []
    const maxD = OUTSIDE.spill.cells
    let best = 0
    for (let e = 0; e < exits.length; e++) {
      const ex = exits[e]
      const c = this.concentration[ex.y * this.width + ex.x]
      if (c <= 0.001) continue
      for (let d = 1; d <= maxD; d++) {
        const v = c * Math.pow(OUTSIDE.spill.falloff, d)
        if (v <= best) continue
        let match = false
        if (ex.y === 0 && x === ex.x && y === -d) match = true
        else if (ex.y === this.height - 1 && x === ex.x && y === this.height - 1 + d) match = true
        else if (ex.x === 0 && y === ex.y && x === -d) match = true
        else if (ex.x === this.width - 1 && y === ex.y && x === this.width - 1 + d) match = true
        if (match) best = v
      }
    }
    return best > OUTSIDE.spill.threshold ? best : 0
  }

  /** Smoke flow direction at a cell, written into `out` as { x, y }. */
  flowAt(x, y, out = { x: 0, y: 0 }) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) {
      out.x = 0
      out.y = 0
      return out
    }
    const i = y * this.width + x
    out.x = this.flowX[i]
    out.y = this.flowY[i]
    return out
  }

  /** Cells currently carrying smoke, as { x, y, value }. */
  get smokyCells() {
    const out = []
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const v = this.concentration[y * this.width + x]
        if (v > 0.01) out.push({ x, y, value: v })
      }
    }
    return out
  }

  /** `burningCells` is the fire sim's list — fire is the only smoke source. */
  step(dt, burningCells = []) {
    for (const cell of burningCells) {
      this.raise(cell.x, cell.y, SMOKE.sourceLevel)
    }

    // everything already smoky thickens over time
    const gain = SMOKE.thickeningRate * dt
    const c = this.concentration
    for (let i = 0; i < c.length; i++) {
      if (c[i] > 0) c[i] = Math.min(1, c[i] + gain)
    }

    // the hot layer banks down toward its concentration-driven target
    const L = SMOKE_VIS.layer
    const maxDrop = L.descentSpeed * dt
    const bottoms = this.layerBottom
    for (let i = 0; i < c.length; i++) {
      if (c[i] <= 0.001) {
        bottoms[i] = L.bottomStart
        continue
      }
      const target = this.targetLayerBottom(c[i])
      const b = bottoms[i]
      if (b > target) bottoms[i] = Math.max(target, b - maxDrop)
      else if (b < target) bottoms[i] = Math.min(target, b + maxDrop)
    }

    this.spreadTimer += dt
    while (this.spreadTimer >= SMOKE.spreadInterval) {
      this.spreadTimer -= SMOKE.spreadInterval
      this.spreadRing()
    }
  }

  raise(x, y, value) {
    if (!isWalkable(this.map, x, y)) return
    const i = y * this.width + x
    if (value > this.concentration[i]) this.concentration[i] = value
  }

  /**
   * Push the front one cell outward, through walkable cells only. Furniture
   * cells are not checked, so desks and shelves never block smoke. Door and
   * exit cells get a flow bonus so smoke rolls out of the fire room first.
   */
  spreadRing() {
    const c = this.concentration
    const next = Float32Array.from(c)
    const L = SMOKE_VIS.layer
    const cells = this.map.cells

    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const v = c[y * this.width + x]
        if (v < SMOKE.spreadThreshold) continue
        const srcClosed = this.doors !== null && this.doors.isClosed(x, y)

        for (const [dx, dy] of NEIGHBOURS) {
          const nx = x + dx
          const ny = y + dy
          if (!isWalkable(this.map, nx, ny)) continue
          const ch = cells[ny][nx]
          const dstClosed = this.doors !== null && this.doors.isClosed(nx, ny)
          let pass
          if (srcClosed || dstClosed) {
            // closed doors pass smoke at a small fraction of the normal rate
            pass = v * SMOKE.spreadFalloff * DOORS.spread.closedDoorSmokeFraction
          } else {
            const bonus = ch === 'D' ? L.flowDoorBonus : ch === 'E' ? L.flowExitBonus : 1
            pass = v * SMOKE.spreadFalloff * bonus
          }
          const i = ny * this.width + nx
          if (pass > next[i]) next[i] = pass
        }
      }
    }

    this.concentration = next
    this.updateFlow()
  }

  /**
   * Down-gradient flow field: smoke drifts from smoky cells into cleaner
   * neighbours, biased toward door and exit openings. Normalised, length 0..1.
   */
  updateFlow() {
    const W = this.width
    const H = this.height
    const c = this.concentration
    const L = SMOKE_VIS.layer
    const cells = this.map.cells
    const fx = this.flowX
    const fy = this.flowY

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x
        const v = c[i]
        if (v <= 0.001 || !isWalkable(this.map, x, y)) {
          fx[i] = 0
          fy[i] = 0
          continue
        }
        let vx = 0
        let vy = 0
        const srcClosed = this.doors !== null && this.doors.isClosed(x, y)
        for (const [dx, dy] of NEIGHBOURS) {
          const nx = x + dx
          const ny = y + dy
          if (!isWalkable(this.map, nx, ny)) continue
          const ch = cells[ny][nx]
          const dstClosed = this.doors !== null && this.doors.isClosed(nx, ny)
          let bonus
          if (srcClosed || dstClosed) bonus = DOORS.spread.closedDoorSmokeFraction
          else bonus = ch === 'D' ? L.flowDoorBonus : ch === 'E' ? L.flowExitBonus : 1
          const diff = (v - c[ny * W + nx]) * bonus
          vx += dx * diff
          vy += dy * diff
        }
        const len = Math.hypot(vx, vy)
        if (len > 1e-4) {
          fx[i] = vx / len
          fy[i] = vy / len
        } else {
          fx[i] = 0
          fy[i] = 0
        }
      }
    }
  }

  reset() {
    this.concentration = new Float32Array(this.width * this.height)
    this.layerBottom = new Float32Array(this.width * this.height).fill(SMOKE_VIS.layer.bottomStart)
    this.flowX = new Float32Array(this.width * this.height)
    this.flowY = new Float32Array(this.width * this.height)
    this.spreadTimer = 0
  }
}

export function createSmokeSim(map) {
  return new SmokeSim(map)
}
