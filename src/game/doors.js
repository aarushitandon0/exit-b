// Pure door state for the drill: closed/open, swing animation, hot detection,
// look-at selection and pass-through tracking. No Three.js, no DOM — the game
// loop and node tests drive it directly.
//
// One record per 'D' cell, created at runtime after a map loads. Maps never
// store door state.

import { DOORS } from './constants.js'
import { isWalkable } from './fire.js'

const NEIGHBOURS = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
]

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v)

const cellKey = (x, y) => `${x},${y}`

/** Does a circle at (px, pz) with radius r overlap the unit cell (x, y)? */
export function circleOverlapsCell(px, pz, r, x, y) {
  const cx = Math.min(Math.max(px, x), x + 1)
  const cy = Math.min(Math.max(pz, y), y + 1)
  const dx = px - cx
  const dy = pz - cy
  return dx * dx + dy * dy < r * r
}

/**
 * Cells on either side of a doorway, across the opening. A door with walls
 * left and right sits in an east-west wall, so its sides are north/south; a
 * door with walls above and below has sides east/west. Without wall hints all
 * four walkable neighbours are used.
 */
export function doorSideCells(map, x, y) {
  const wall = (nx, ny) => map.cells[ny]?.[nx] === '#'
  const leftRight = wall(x - 1, y) && wall(x + 1, y)
  const upDown = wall(x, y - 1) && wall(x, y + 1)
  let sides
  if (leftRight) sides = [[x, y - 1], [x, y + 1]]
  else if (upDown) sides = [[x - 1, y], [x + 1, y]]
  else sides = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]
  return sides
    .filter(([sx, sy]) => isWalkable(map, sx, sy))
    .map(([sx, sy]) => ({ x: sx, y: sy }))
}

/** Side cells of the doorway that are farther from the player ("far side"). */
export function farSideCells(map, x, y, px, pz) {
  const sides = doorSideCells(map, x, y)
  if (sides.length <= 1) return sides
  const doorDist = Math.hypot(px - (x + 0.5), pz - (y + 0.5))
  const far = sides.filter((s) => Math.hypot(px - (s.x + 0.5), pz - (s.y + 0.5)) > doorDist + 0.15)
  return far.length > 0 ? far : sides
}

/** Floor cells in the room the seat sits in, stopping at door and exit cells. */
function seatRoomCells(map, seat) {
  const cells = new Set()
  if (!seat || !isWalkable(map, seat.x, seat.y)) return cells
  const queue = [[seat.x, seat.y]]
  cells.add(cellKey(seat.x, seat.y))
  for (let head = 0; head < queue.length; head++) {
    const [x, y] = queue[head]
    for (const [dx, dy] of NEIGHBOURS) {
      const nx = x + dx
      const ny = y + dy
      if (!isWalkable(map, nx, ny)) continue
      const ch = map.cells[ny][nx]
      if (ch === 'D' || ch === 'E') continue // stop at doorways and exits
      const k = cellKey(nx, ny)
      if (cells.has(k)) continue
      cells.add(k)
      queue.push([nx, ny])
    }
  }
  return cells
}

/**
 * The door nearest the crosshair within DOORS.interact.maxDistance cells in
 * front of the player. Returns the door record or null.
 */
export function findDoorInFront(system, px, pz, yaw) {
  const fwdX = -Math.sin(yaw)
  const fwdZ = -Math.cos(yaw)
  const minDot = Math.cos(DOORS.interact.maxAngle)
  let best = null
  let bestAngle = Infinity
  let bestDist = Infinity
  for (const door of system.doors) {
    const dx = door.x + 0.5 - px
    const dz = door.y + 0.5 - pz
    const dist = Math.hypot(dx, dz)
    if (dist > DOORS.interact.maxDistance || dist < 1e-4) continue
    const dot = (dx * fwdX + dz * fwdZ) / dist
    if (dot < minDot) continue
    const angle = Math.acos(clamp(dot, -1, 1))
    if (angle < bestAngle - 1e-6 || (Math.abs(angle - bestAngle) <= 1e-6 && dist < bestDist)) {
      best = door
      bestAngle = angle
      bestDist = dist
    }
  }
  return best
}

export class DoorSystem {
  constructor(map, seat = map.youAreHere) {
    this.map = map
    this.seat = seat
    this.width = map.width
    this.height = map.height
    this.doors = []
    this.byCell = new Array(map.width * map.height).fill(null)
    this.closedMask = new Uint8Array(map.width * map.height)
    this.hotTimer = 0
    this.lastDoorCell = null

    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        if (map.cells[y][x] !== 'D') continue
        const door = {
          x,
          y,
          key: cellKey(x, y),
          index: this.doors.length,
          state: 'closed',
          openAmount: 0, // 0 = closed leaf, 1 = fully open
          hot: false,
          temperature: DOORS.hot.ambient,
          feltByPlayer: false,
          closable: true,
          passedAt: -Infinity, // round time the player last left this door cell
        }
        this.doors.push(door)
        this.byCell[y * map.width + x] = door
      }
    }
    this.reset()
  }

  doorAt(x, y) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return null
    return this.byCell[y * this.width + x]
  }

  /** True when the cell is a door that is currently closed. */
  isClosed(x, y) {
    const door = this.doorAt(x, y)
    return door !== null && door.state === 'closed'
  }

  _syncMask(door) {
    this.closedMask[door.y * this.width + door.x] = door.state === 'closed' ? 1 : 0
  }

  /** Put every door back to its round-start state. */
  reset() {
    const room = DOORS.start.seatRoomOpen ? seatRoomCells(this.map, this.seat) : new Set()
    for (const door of this.doors) {
      const onSeatRoom = NEIGHBOURS.some(([dx, dy]) => room.has(cellKey(door.x + dx, door.y + dy)))
      door.closable = !onSeatRoom
      const startClosed = DOORS.start.interiorClosed && !onSeatRoom
      door.state = startClosed ? 'closed' : 'open'
      door.openAmount = startClosed ? 0 : 1
      door.hot = false
      door.temperature = DOORS.hot.ambient
      door.feltByPlayer = false
      door.passedAt = -Infinity
      this._syncMask(door)
    }
    this.hotTimer = 0 // evaluate hot immediately on the next update
    this.lastDoorCell = null
  }

  /** Open a door (always allowed; nothing is locked). Returns true if changed. */
  open(door) {
    if (!door || door.state === 'open') return false
    door.state = 'open'
    this._syncMask(door)
    return true
  }

  /** Close a door if it is closable. Occupancy is checked by canClose(). */
  close(door) {
    if (!door || !door.closable || door.state === 'closed') return false
    door.state = 'closed'
    this._syncMask(door)
    return true
  }

  /** Closing is allowed only if the player's circle is clear of the doorway. */
  canClose(door, px, pz, radius) {
    if (!door || !door.closable || door.state === 'closed') return false
    return !circleOverlapsCell(px, pz, radius, door.x, door.y)
  }

  /**
   * Advance the swing animation and re-evaluate hot doors about once per
   * DOORS.hot.recheckSeconds. `fire` needs isFireAt(x, y); `smoke` needs
   * concentrationAt(x, y).
   */
  update(dt, { fire = null, smoke = null, playerX = 0, playerZ = 0 } = {}) {
    const rate = dt / Math.max(0.01, DOORS.open.swingSeconds)
    for (const door of this.doors) {
      const target = door.state === 'open' ? 1 : 0
      if (door.openAmount !== target) {
        if (door.openAmount < target) door.openAmount = Math.min(target, door.openAmount + rate)
        else door.openAmount = Math.max(target, door.openAmount - rate)
      }
    }
    this.hotTimer -= dt
    if (this.hotTimer <= 0) {
      this.hotTimer = DOORS.hot.recheckSeconds
      this.evaluateHot(fire, smoke, playerX, playerZ)
    }
  }

  /** Re-evaluate every door's temperature and hot flag. */
  evaluateHot(fire, smoke, playerX, playerZ) {
    const H = DOORS.hot
    const W = this.width
    const visited = new Uint8Array(W * this.height)
    const queueX = []
    const queueY = []
    const queueD = []

    for (const door of this.doors) {
      const seeds = farSideCells(this.map, door.x, door.y, playerX, playerZ)
      visited.fill(0)
      visited[door.y * W + door.x] = 1 // never scan back through the door itself
      queueX.length = 0
      queueY.length = 0
      queueD.length = 0
      for (const s of seeds) {
        const i = s.y * W + s.x
        if (visited[i]) continue
        visited[i] = 1
        queueX.push(s.x)
        queueY.push(s.y)
        queueD.push(1)
      }

      let maxHeat = H.ambient
      let hotSource = false
      for (let head = 0; head < queueX.length; head++) {
        const x = queueX[head]
        const y = queueY[head]
        const d = queueD[head]
        const falloff = 1 - H.distanceFalloff * ((d - 1) / H.radius)
        if (fire && fire.isFireAt(x, y)) {
          hotSource = true
          maxHeat = Math.max(maxHeat, H.burningHeat * falloff)
        } else if (smoke) {
          const c = smoke.concentrationAt(x, y)
          if (c > 0) {
            if (c > H.smokeThreshold) hotSource = true
            const heat = Math.min(H.burningHeat, (c / H.smokeThreshold) * H.hotThreshold)
            maxHeat = Math.max(maxHeat, heat * falloff)
          }
        }
        if (d >= H.radius) continue
        for (const [dx, dy] of NEIGHBOURS) {
          const nx = x + dx
          const ny = y + dy
          if (!isWalkable(this.map, nx, ny)) continue
          const ni = ny * W + nx
          if (visited[ni]) continue
          visited[ni] = 1
          queueX.push(nx)
          queueY.push(ny)
          queueD.push(d + 1)
        }
      }

      door.temperature = hotSource ? Math.max(maxHeat, H.hotThreshold) : maxHeat
      door.hot = door.state === 'closed' && hotSource
    }
  }

  /** 'cool' | 'warm' | 'hot' from the door's current temperature reading. */
  readingFor(door) {
    if (!door) return 'cool'
    const H = DOORS.hot
    if (door.hot || door.temperature >= H.hotThreshold) return 'hot'
    if (door.temperature >= H.warmThreshold) return 'warm'
    return 'cool'
  }

  /** Track when the player leaves a door cell, so closing counts as "behind". */
  notePlayer(px, pz, time) {
    const cell = this.doorAt(Math.floor(px), Math.floor(pz))
    if (this.lastDoorCell && this.lastDoorCell !== cell) {
      this.lastDoorCell.passedAt = time
    }
    this.lastDoorCell = cell
  }

  /** True if the player passed through this door within DOORS.behindSeconds. */
  passedRecently(door, time) {
    return door !== null && time - door.passedAt <= DOORS.behindSeconds
  }
}

export function createDoors(map, seat) {
  return new DoorSystem(map, seat)
}
