// V1 realism systems — pure logic, no DOM and no Three.js, node-testable.
//
//  * zones: rooms and corridor segments (flood-fill separated by door cells)
//  * alarm sounder-strobes: automatic placement in corridors + large rooms
//  * emergency lighting: per-zone seeded power cut when fire / heavy smoke
//    reaches a zone (the renderer reads zoneOff to dim normal fixtures)
//  * static escape-path guidance: BFS to the nearest exit by the ORIGINAL
//    floor plan (deliberately includes the blocked exit — real signs are
//    static and do not know about the fire)
//  * sprinklers: ceiling heads on a grid for building types in the table,
//    activation after a hot threshold holds for a few seconds, a suppressor
//    object for the fire.js hook, and hot-layer cooling on smoke.layerBottom
//
// All numbers, strings and colours live in REALISM (constants.js).

import { REALISM, SMOKE_VIS, WALL_HEIGHT } from './constants.js'

const WALKABLE = new Set(['.', 'D', 'E', 'L', 'S'])
const NON_DOOR = new Set(['.', 'E', 'L', 'S'])
const NEIGHBOURS = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
]

/** Deterministic 0..1 hash from a seed and two integer coordinates. */
export function hash01(seed, a = 0, b = 0) {
  let h = (seed ^ Math.imul((a | 0) + 1, 374761393) ^ Math.imul((b | 0) + 1, 668265263)) >>> 0
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

const inBounds = (map, x, y) => x >= 0 && y >= 0 && x < map.width && y < map.height
const isWalkable = (map, x, y) => inBounds(map, x, y) && WALKABLE.has(map.cells[y][x])

/**
 * Partition the map into zones (rooms / corridor segments). Door cells ('D')
 * separate zones; exit, lift and stairs cells belong to their adjacent zone.
 * Returns { zoneAt: Int16Array (w*h, -1 = none), zones: [...] }.
 */
export function buildZones(map) {
  const { width: W, height: H, cells } = map
  const zoneAt = new Int16Array(W * H).fill(-1)
  const zones = []
  const queue = []

  const flood = (sx, sy, id) => {
    const z = { id, cells: [] }
    zoneAt[sy * W + sx] = id
    queue.length = 0
    queue.push([sx, sy])
    let head = 0
    while (head < queue.length) {
      const [x, y] = queue[head++]
      z.cells.push({ x, y })
      for (const [dx, dy] of NEIGHBOURS) {
        const nx = x + dx
        const ny = y + dy
        if (!inBounds(map, nx, ny)) continue
        if (!NON_DOOR.has(cells[ny][nx])) continue
        const i = ny * W + nx
        if (zoneAt[i] !== -1) continue
        zoneAt[i] = id
        queue.push([nx, ny])
      }
    }
    let minX = W
    let maxX = -1
    let minY = H
    let maxY = -1
    let sxSum = 0
    let sySum = 0
    for (const c of z.cells) {
      if (c.x < minX) minX = c.x
      if (c.x > maxX) maxX = c.x
      if (c.y < minY) minY = c.y
      if (c.y > maxY) maxY = c.y
      sxSum += c.x + 0.5
      sySum += c.y + 0.5
    }
    z.minX = minX
    z.maxX = maxX
    z.minY = minY
    z.maxY = maxY
    z.w = maxX - minX + 1
    z.h = maxY - minY + 1
    z.area = z.cells.length
    z.cx = sxSum / z.area
    z.cy = sySum / z.area
    const thin = Math.min(z.w, z.h) <= 2
    const long = Math.max(z.w, z.h) / Math.max(1, Math.min(z.w, z.h)) >= 3
    const fill = z.area / Math.max(1, z.w * z.h)
    // same idea as the furnisher's room guess, plus winding corridors (low fill)
    z.corridor = thin || (long && fill > 0.55) || fill <= 0.38
    return z
  }

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (zoneAt[y * W + x] !== -1) continue
      if (!NON_DOOR.has(cells[y][x])) continue
      zones.push(flood(x, y, zones.length))
    }
  }

  // door cells join the first adjacent zone (they are still part of the floor)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (cells[y][x] !== 'D') continue
      for (const [dx, dy] of NEIGHBOURS) {
        const nx = x + dx
        const ny = y + dy
        if (!inBounds(map, nx, ny)) continue
        const zid = zoneAt[ny * W + nx]
        if (zid >= 0) {
          zoneAt[y * W + x] = zid
          break
        }
      }
    }
  }

  return { zoneAt, zones }
}

/** Cells of a zone sorted along its long axis (deterministic order). */
function sortedZoneCells(zone) {
  const alongX = zone.w >= zone.h
  return [...zone.cells].sort((a, b) =>
    alongX ? a.x - b.x || a.y - b.y : a.y - b.y || a.x - b.x,
  )
}

/** Greedy pick: first cell, then the next cell at least `spacing` cells away. */
function greedySpaced(cells, spacing) {
  const picked = []
  for (const c of cells) {
    let ok = true
    for (const p of picked) {
      if (Math.hypot(p.x - c.x, p.y - c.y) < spacing) {
        ok = false
        break
      }
    }
    if (ok) picked.push(c)
  }
  return picked
}

/** Nearest zone cell to a point (deterministic tie-break by y then x). */
function nearestZoneCell(zone, px, py) {
  let best = zone.cells[0]
  let bestD = Infinity
  for (const c of zone.cells) {
    const d = (c.x + 0.5 - px) ** 2 + (c.y + 0.5 - py) ** 2
    if (d < bestD - 1e-9 || (Math.abs(d - bestD) <= 1e-9 && (c.y < best.y || (c.y === best.y && c.x < best.x)))) {
      bestD = d
      best = c
    }
  }
  return best
}

/**
 * Alarm sounder-strobes: one per 10–12 cells of corridor, and in rooms above
 * REALISM.alarm.roomMinArea. Returns [{ x, y, cx, cz, py, zone }] where x/y is
 * the grid cell and cx/cz/py the world position (ceiling-mounted).
 */
export function placeSounders(map, zoneInfo = buildZones(map)) {
  const A = REALISM.alarm
  const out = []
  for (const zone of zoneInfo.zones) {
    let cells
    if (zone.corridor) {
      cells = greedySpaced(sortedZoneCells(zone), A.corridorSpacing)
    } else if (zone.area >= A.roomMinArea) {
      cells = greedySpaced(sortedZoneCells(zone), A.roomSpacing)
      if (cells.length === 0) cells = [nearestZoneCell(zone, zone.cx, zone.cy)]
    } else {
      continue
    }
    for (const c of cells) {
      out.push({
        x: c.x,
        y: c.y,
        cx: c.x + 0.5,
        cz: c.y + 0.5,
        py: WALL_HEIGHT - A.mountDrop,
        zone: zone.id,
      })
    }
  }
  return out
}

/** First wall direction next to a cell (deterministic order), or null. */
function wallDirAt(map, x, y) {
  for (const [dx, dy] of NEIGHBOURS) {
    const nx = x + dx
    const ny = y + dy
    if (inBounds(map, nx, ny) && map.cells[ny][nx] === '#') return { dx, dy }
  }
  return null
}

/**
 * Emergency wall lights: small dim cool-white fixtures high on the wall, about
 * one per 10–12 cells along each zone. Returns
 * [{ x, z, y, rotY, zone, cellX, cellY }].
 */
export function placeEmergencyLights(map, zoneInfo = buildZones(map)) {
  const E = REALISM.emergency
  const out = []
  for (const zone of zoneInfo.zones) {
    const wallCells = zone.cells.filter((c) => wallDirAt(map, c.x, c.y))
    const pool = wallCells.length > 0 ? wallCells : zone.cells
    let picked = greedySpaced(sortedZoneCells({ ...zone, cells: pool }), E.lightSpacing)
    if (picked.length === 0) picked = [nearestZoneCell(zone, zone.cx, zone.cy)]
    for (const c of picked) {
      const dir = wallDirAt(map, c.x, c.y) ?? { dx: 0, dy: 1 }
      // sit just inside the room, on the wall face, facing into the zone
      out.push({
        x: c.x + 0.5 - dir.dx * 0.46,
        z: c.y + 0.5 - dir.dy * 0.46,
        y: E.lightHeight,
        rotY: Math.atan2(-dir.dx, -dir.dy),
        zone: zone.id,
        cellX: c.x,
        cellY: c.y,
      })
    }
  }
  return out
}

/**
 * Static escape-path guidance (BFS from EVERY exit on the original floor
 * plan, including the blocked one — intentional: real signs do not know about
 * the fire). Returns { dist, exitIndex, exits, strips, doorMarkers }.
 *  - strips: one floor-edge strip + chevron per corridor cell, pointing toward
 *    the nearest exit by the static plan
 *  - doorMarkers: a small low marker on every door frame
 */
export function computeGuidance(map, zoneInfo = buildZones(map)) {
  const { width: W, height: H, cells } = map
  const dist = new Int16Array(W * H).fill(-1)
  const exitIndex = new Int16Array(W * H).fill(-1)
  const exits = map.exits ?? []
  const queue = []
  for (let i = 0; i < exits.length; i++) {
    const e = exits[i]
    if (!inBounds(map, e.x, e.y)) continue
    const idx = e.y * W + e.x
    if (dist[idx] !== -1) continue
    dist[idx] = 0
    exitIndex[idx] = i
    queue.push([e.x, e.y])
  }
  let head = 0
  while (head < queue.length) {
    const [x, y] = queue[head++]
    const i = y * W + x
    const d = dist[i]
    for (const [dx, dy] of NEIGHBOURS) {
      const nx = x + dx
      const ny = y + dy
      if (!isWalkable(map, nx, ny)) continue
      const ni = ny * W + nx
      if (dist[ni] !== -1) continue
      dist[ni] = d + 1
      exitIndex[ni] = exitIndex[i]
      queue.push([nx, ny])
    }
  }

  // next step toward the nearest exit from a cell
  const stepTowardExit = (x, y) => {
    const i = y * W + x
    const d = dist[i]
    if (d <= 0) return null
    let best = null
    for (const [dx, dy] of NEIGHBOURS) {
      const nx = x + dx
      const ny = y + dy
      if (!isWalkable(map, nx, ny)) continue
      const nd = dist[ny * W + nx]
      if (nd >= 0 && nd < d && (!best || nd < best.d)) best = { dx, dy, d: nd }
    }
    return best
  }

  const M = REALISM.marking
  const strips = []
  const doorMarkers = []
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const ch = cells[y][x]
      if (ch === 'D') {
        const step = stepTowardExit(x, y)
        if (!step) continue
        const px = step.dy // perpendicular to travel
        const pz = -step.dx
        // prefer the side with a wall (the door jamb)
        let side = 1
        if (!(inBounds(map, x + px, y + pz) && cells[y + pz]?.[x + px] === '#')) {
          if (inBounds(map, x - px, y - pz) && cells[y - pz]?.[x - px] === '#') side = -1
        }
        const ox = px * side
        const oz = pz * side
        doorMarkers.push({
          x: x + 0.5 + ox * M.doorMarker.sideOffset,
          z: y + 0.5 + oz * M.doorMarker.sideOffset,
          y: M.doorMarker.heightY,
          rotY: Math.atan2(-ox, -oz),
          cellX: x,
          cellY: y,
          exitIndex: exitIndex[y * W + x],
        })
        // fall through: a door cell that belongs to a corridor also carries the
        // floor strip, so the trail runs on through the doorway
      }
      if (ch !== '.' && ch !== 'L' && ch !== 'S' && ch !== 'D') continue
      const zid = zoneInfo.zoneAt[y * W + x]
      if (zid < 0 || !zoneInfo.zones[zid]?.corridor) continue
      const step = stepTowardExit(x, y)
      if (!step) continue
      const px = step.dy
      const pz = -step.dx
      // shift toward a wall edge when one is beside the cell (floor edge strip)
      let ox = 0
      let oz = 0
      if (inBounds(map, x + px, y + pz) && cells[y + pz][x + px] === '#') {
        ox = px * M.strip.edgeOffset
        oz = pz * M.strip.edgeOffset
      } else if (inBounds(map, x - px, y - pz) && cells[y - pz][x - px] === '#') {
        ox = -px * M.strip.edgeOffset
        oz = -pz * M.strip.edgeOffset
      }
      strips.push({
        x: x + 0.5 + ox,
        z: y + 0.5 + oz,
        y: M.strip.height,
        yaw: Math.atan2(-step.dx, -step.dy),
        dx: step.dx,
        dy: step.dy,
        cellX: x,
        cellY: y,
        exitIndex: exitIndex[y * W + x],
      })
    }
  }

  return { dist, exitIndex, exits, strips, doorMarkers }
}

/**
 * Emergency lighting: when fire or heavy smoke reaches a zone, the normal
 * lights in that zone cut out after a seeded delay (flicker, then off). The
 * renderer multiplies its fixture levels by zoneOff[zone] (1 = normal, 0 = off).
 */
export class EmergencyLighting {
  constructor(map, zoneInfo = buildZones(map), { seed = 1 } = {}) {
    this.map = map
    this.zoneInfo = zoneInfo
    this.seed = seed
    this.E = REALISM.emergency
    this.zones = zoneInfo.zones.map((z) => ({
      id: z.id,
      cx: z.cx,
      cy: z.cy,
      delay:
        this.E.delayMin + hash01(seed, z.id, 7) * (this.E.delayMax - this.E.delayMin),
      triggered: false,
      timer: 0,
      dark: false,
    }))
    this.zoneOff = new Float32Array(this.zones.length).fill(1)
    this.scanTimer = 0
    this.events = [] // reusable: { zone } entries for this update
  }

  trigger(zoneId) {
    if (zoneId < 0 || zoneId >= this.zones.length) return
    const z = this.zones[zoneId]
    if (z.triggered) return
    z.triggered = true
    z.timer = 0
  }

  /** Call every frame with { fire, smoke }. */
  update(dt, { fire = null, smoke = null } = {}) {
    this.events.length = 0
    const { width: W, height: H } = this.map
    const zoneAt = this.zoneInfo.zoneAt

    this.scanTimer -= dt
    if (this.scanTimer <= 0) {
      this.scanTimer = this.E.checkInterval
      if (fire) {
        for (const c of fire.burning) this.trigger(zoneAt[c.y * W + c.x])
      }
      if (smoke) {
        const conc = smoke.concentration
        const thr = this.E.smokeThreshold
        for (let i = 0; i < conc.length; i++) {
          if (conc[i] >= thr) this.trigger(zoneAt[i])
        }
      }
    }

    for (const z of this.zones) {
      if (!z.triggered || z.dark) continue
      z.timer += dt
      if (z.timer < z.delay) {
        this.zoneOff[z.id] = 1
        continue
      }
      const t = z.timer - z.delay
      if (t < this.E.flickerSeconds) {
        // seeded flicker: a few steps per second, then off
        const step = Math.floor(t * this.E.flickerHz)
        const r = hash01(this.seed, z.id, step + 1000)
        this.zoneOff[z.id] = r < 0.45 ? 0.12 + r * 0.5 : 0.72 + r * 0.26
      } else {
        this.zoneOff[z.id] = 0
        z.dark = true
        this.events.push({ zone: z.id, cx: z.cx, cy: z.cy })
      }
    }
  }

  reset() {
    for (const z of this.zones) {
      z.triggered = false
      z.timer = 0
      z.dark = false
    }
    this.zoneOff.fill(1)
    this.scanTimer = 0
    this.events.length = 0
  }

  get darkenedCount() {
    let n = 0
    for (const z of this.zones) if (z.dark) n += 1
    return n
  }
}

/** Closed door cells crossed by the straight line between two world points. */
export function closedDoorsBetween(map, doors, x0, z0, x1, z1) {
  if (!doors || !map) return 0
  const dist = Math.hypot(x1 - x0, z1 - z0)
  const steps = Math.max(1, Math.ceil(dist * 6))
  let count = 0
  let last = ''
  for (let i = 1; i < steps; i++) {
    const t = i / steps
    const cx = Math.floor(x0 + (x1 - x0) * t)
    const cz = Math.floor(z0 + (z1 - z0) * t)
    const k = `${cx},${cz}`
    if (k === last) continue
    last = k
    if (!inBounds(map, cx, cz)) continue
    if (map.cells[cz][cx] === 'D' && doors.isClosed(cx, cz)) count += 1
  }
  return count
}

/** Nearest sounder-strobe to the player: { dist, closedDoors, x, z } or null. */
export function nearestSounderInfo(sounders, px, pz, map = null, doors = null) {
  if (!sounders || sounders.length === 0) return null
  let best = null
  let bestD = Infinity
  for (const s of sounders) {
    const d = Math.hypot(s.cx - px, s.cz - pz)
    if (d < bestD) {
      bestD = d
      best = s
    }
  }
  if (!best) return null
  return {
    dist: bestD,
    closedDoors: map ? closedDoorsBetween(map, doors, px, pz, best.cx, best.cz) : 0,
    x: best.cx,
    z: best.cz,
  }
}

/** Distance (cells) from the player to the nearest active sprinkler head. */
export function nearestActiveHeadDistance(heads, px, pz) {
  let best = Infinity
  for (const h of heads) {
    if (!h.active) continue
    const d = Math.hypot(h.cx - px, h.cz - pz)
    if (d < best) best = d
  }
  return best
}

/**
 * Sprinklers: ceiling heads on a grid in rooms and corridors for building
 * types in REALISM.sprinkler.byBuildingType (a GAME ASSUMPTION table). A head
 * opens when fire or the hot layer stays over its threshold for a few seconds,
 * then slows fire growth in its covered cells (via the fire.js hook) and cools
 * the hot layer a little (raises smoke.layerBottom). Never extinguishes fire.
 */
export class SprinklerSystem {
  constructor(map, zoneInfo = buildZones(map), { buildingType = 'auto', seed = 1 } = {}) {
    this.map = map
    this.zoneInfo = zoneInfo
    this.seed = seed
    this.S = REALISM.sprinkler
    this.enabled = Boolean(this.S.byBuildingType[buildingType] ?? false)
    this.heads = []
    this.suppression = new Float32Array(map.width * map.height).fill(1)
    this.activeCount = 0
    this.events = [] // reusable: { x, y, time } entries for this update
    const grid = this.suppression
    const W = map.width
    const H = map.height
    // additive hook object for fire.js setSuppression()
    this.suppressor = {
      factorAt: (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? 1 : grid[y * W + x]),
    }
    if (this.enabled) this.placeHeads()
  }

  placeHeads() {
    const S = this.S
    const { width: W } = this.map
    const used = new Set()
    for (const zone of this.zoneInfo.zones) {
      const picks = []
      for (let gy = zone.minY; gy <= zone.maxY; gy += S.spacing) {
        for (let gx = zone.minX; gx <= zone.maxX; gx += S.spacing) {
          // snap the lattice point to the nearest cell of this zone
          const near = nearestZoneCell(zone, gx + 0.5, gy + 0.5)
          if (Math.hypot(near.x + 0.5 - (gx + 0.5), near.y + 0.5 - (gy + 0.5)) > S.spacing * 0.75) continue
          picks.push(near)
        }
      }
      if (picks.length === 0) picks.push(nearestZoneCell(zone, zone.cx, zone.cy))
      for (const c of picks) {
        const k = c.y * W + c.x
        if (used.has(k)) continue
        used.add(k)
        const cover = []
        for (const cc of zone.cells) {
          const d = Math.hypot(cc.x + 0.5 - (c.x + 0.5), cc.y + 0.5 - (c.y + 0.5))
          if (d <= S.radius) cover.push(cc.y * W + cc.x)
        }
        if (!cover.includes(k)) cover.push(k)
        this.heads.push({
          x: c.x,
          y: c.y,
          cx: c.x + 0.5,
          cz: c.y + 0.5,
          zone: zone.id,
          charge: 0,
          active: false,
          activeAt: null,
          cover,
        })
      }
    }
  }

  activate(head, time) {
    if (head.active || this.activeCount >= this.S.maxActiveHeads) return
    head.active = true
    head.activeAt = time
    this.activeCount += 1
    const f = this.S.fireGrowthFactor
    for (const i of head.cover) {
      if (f < this.suppression[i]) this.suppression[i] = f
    }
    this.events.push({ x: head.x, y: head.y, time })
  }

  /** Call every frame with { fire, smoke, time }. */
  update(dt, { fire = null, smoke = null, time = 0 } = {}) {
    this.events.length = 0
    if (!this.enabled) return
    const S = this.S
    for (const head of this.heads) {
      if (head.active) continue
      let hot = false
      if (fire && fire.isFireAt(head.x, head.y)) hot = true
      if (!hot && smoke) {
        const c = smoke.concentrationAt(head.x, head.y)
        if (c >= S.activateSmoke) hot = true
        else if (c > 0.001 && smoke.layerBottomAt(head.x, head.y) <= S.activateLayerBottom) hot = true
      }
      if (hot) {
        head.charge += dt
        if (head.charge >= S.activateSeconds) this.activate(head, time)
      } else if (head.charge > 0) {
        head.charge = Math.max(0, head.charge - dt * 0.5)
      }
    }
    // cool the hot layer a little under active heads (raises the layer bottom)
    if (smoke && this.activeCount > 0) {
      const bottoms = smoke.layerBottom
      const conc = smoke.concentration
      const top = SMOKE_VIS.layer.top
      const rise = S.coolRate * dt
      for (const head of this.heads) {
        if (!head.active) continue
        for (let k = 0; k < head.cover.length; k++) {
          const i = head.cover[k]
          if (conc[i] <= 0.001) continue
          if (bottoms[i] < top) bottoms[i] = Math.min(top, bottoms[i] + rise)
        }
      }
    }
  }

  reset() {
    for (const head of this.heads) {
      head.charge = 0
      head.active = false
      head.activeAt = null
    }
    this.suppression.fill(1)
    this.activeCount = 0
    this.events.length = 0
  }
}

/**
 * Combined realism system used by Game: zones + sounders + emergency lights +
 * guidance + sprinklers. Pure logic; rendering lives in realismVisuals.js.
 */
export class RealismSystem {
  constructor(map, { buildingType = 'auto', seed = 1 } = {}) {
    this.map = map
    this.seed = seed
    this.zoneInfo = buildZones(map)
    this.sounders = placeSounders(map, this.zoneInfo)
    this.emergencyLights = placeEmergencyLights(map, this.zoneInfo)
    this.guidance = computeGuidance(map, this.zoneInfo)
    this.emergency = new EmergencyLighting(map, this.zoneInfo, { seed })
    this.sprinklers = new SprinklerSystem(map, this.zoneInfo, { buildingType, seed })
    this.suppressor = this.sprinklers.suppressor
    // fixtures for the existing fixed light pool (very weak cool-white fill)
    const E = REALISM.emergency
    this.emergencyFixtures = this.emergencyLights.map((l, i) => ({
      x: l.x,
      y: l.y,
      z: l.z,
      base: 1,
      phase: hash01(seed, i, 31) * Math.PI * 2,
      cutout: 1,
      level: 1,
      emergency: true,
      color: E.lightColor,
      zone: l.zone,
    }))
    this.zoneEvents = this.emergency.events
    this.sprinklerEvents = this.sprinklers.events
  }

  /** Call every frame (and inside fast-forward chunks). */
  update(dt, { fire = null, smoke = null, time = 0 } = {}) {
    this.emergency.update(dt, { fire, smoke })
    this.sprinklers.update(dt, { fire, smoke, time })
  }

  reset() {
    this.emergency.reset()
    this.sprinklers.reset()
  }
}

export function createRealismSystem(map, options) {
  return new RealismSystem(map, options)
}
