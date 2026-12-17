// Auto-furnisher: deterministic, runs at runtime after any map is loaded.
// Detects rooms, guesses a type from size and shape, places stylised furniture
// cells that block walking (collision + usual-exit BFS), then validates that
// every exit and every room stays reachable. Nothing is written to the map JSON.

import * as THREE from 'three'
import { BELONGINGS, LOOK } from './constants.js'
import { seatsOf } from '../maps/seats.js'
import { placeBelongings } from './liftBelongings.js'

// Building type biases room guessing and props. 'auto' (or absent) keeps the
// original size/shape guess. To add a fourth type: add it to EDITOR.buildingTypes
// in constants.js, add its thresholds to LOOK.furnish, a branch in classifyRoom,
// a placement block below, and its item kinds to buildFurniture().
const BUILDING_TYPES = new Set(['office', 'school', 'hostel', 'auto'])
export function buildingTypeOf(map) {
  const t = typeof map?.buildingType === 'string' ? map.buildingType : 'auto'
  return BUILDING_TYPES.has(t) ? t : 'auto'
}

const WALKABLE = new Set(['.', 'D', 'E', 'L', 'S'])
const DIRS4 = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
]

function makeRng(seed) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function hashString(str) {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

const idx = (map, x, y) => y * map.width + x
const inBounds = (map, x, y) => x >= 0 && y >= 0 && x < map.width && y < map.height

function isWalkable(map, x, y) {
  return inBounds(map, x, y) && WALKABLE.has(map.cells[y][x])
}

/** Flood-fill rooms: floor cells separated by door cells ('D'). */
function detectRooms(map) {
  const { width: W, height: H, cells } = map
  const seen = new Uint8Array(W * H)
  const rooms = []
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const ch = cells[y][x]
      if (ch === 'D' || ch === '#' || ch === ' ' || seen[idx(map, x, y)]) continue
      if (!WALKABLE.has(ch)) continue
      const room = { id: rooms.length, cells: [], doorCells: [] }
      const queue = [[x, y]]
      seen[idx(map, x, y)] = 1
      let minX = x
      let maxX = x
      let minY = y
      let maxY = y
      let head = 0
      while (head < queue.length) {
        const [cx, cy] = queue[head++]
        room.cells.push({ x: cx, y: cy })
        if (cx < minX) minX = cx
        if (cx > maxX) maxX = cx
        if (cy < minY) minY = cy
        if (cy > maxY) maxY = cy
        for (const [dx, dy] of DIRS4) {
          const nx = cx + dx
          const ny = cy + dy
          if (!inBounds(map, nx, ny)) continue
          const nch = cells[ny][nx]
          if (nch === 'D') {
            room.doorCells.push({ x: nx, y: ny })
            continue
          }
          if (!WALKABLE.has(nch) || seen[idx(map, nx, ny)]) continue
          seen[idx(map, nx, ny)] = 1
          queue.push([nx, ny])
        }
      }
      room.minX = minX
      room.maxX = maxX
      room.minY = minY
      room.maxY = maxY
      room.w = maxX - minX + 1
      room.h = maxY - minY + 1
      room.area = room.cells.length
      room.bboxArea = room.w * room.h
      rooms.push(room)
    }
  }
  return rooms
}

function classifyRoom(room, buildingType, cells) {
  const F = LOOK.furnish
  const thin = Math.min(room.w, room.h) <= 2
  const long = Math.max(room.w, room.h) / Math.max(1, Math.min(room.w, room.h)) >= 3
  if (thin || (long && room.area / room.bboxArea > 0.6)) return 'corridor'
  const hasStairs = room.cells.some((c) => cells[c.y][c.x] === 'S')

  if (buildingType === 'school') {
    if (hasStairs) return 'stairwell'
    if (room.area >= F.school.classroomMinArea) return 'classroom'
    if (room.area >= F.school.staffRoomMinArea) return 'staffRoom'
    return 'storage'
  }
  if (buildingType === 'hostel') {
    if (hasStairs) return 'stairwell'
    if (room.area >= F.hostel.commonRoomMinArea) return 'commonRoom'
    if (room.area >= F.hostel.roomMinArea) return 'hostelRoom'
    return 'storage'
  }
  // office / auto: the original size-and-shape guessing, unchanged
  if (room.area >= F.openOfficeMinArea) return 'openOffice'
  if (room.area >= F.meetingMinArea) return room.id % F.classroomEvery === 1 ? 'classroom' : 'meeting'
  return room.id % 2 === 0 ? 'storage' : 'office'
}

/**
 * Furnish a map. Returns:
 *  blocked  Uint8Array (width*height) — 1 where furniture blocks walking
 *  items    [{ kind, cells, rot, roomId }] — blocking items that survived validation
 *  clutter  [{ kind, x, y, rot, scale }] — non-blocking floor decor
 *  walls    [{ kind, wx, wy, dir }] — wall-mounted decor (notice boards)
 *  rooms    detected rooms with types
 *  report   reachability + placement summary
 */
export function furnishMap(map) {
  const F = LOOK.furnish
  const { width: W, height: H, cells } = map
  const seed = (F.seed ^ hashString(cells.join('|'))) >>> 0
  const rng = makeRng(seed)

  const buildingType = buildingTypeOf(map)
  const rooms = detectRooms(map)
  for (const room of rooms) room.type = classifyRoom(room, buildingType, cells)
  const blocked = new Uint8Array(W * H)
  const seats = seatsOf(map)

  // cells that must never be blocked: every seat, exits, lifts, stairs, doorways
  const reserved = new Set()
  const reserve = (x, y) => {
    if (inBounds(map, x, y)) reserved.add(idx(map, x, y))
  }
  for (const seat of seats) {
    reserve(seat.x, seat.y)
    for (const [dx, dy] of DIRS4) reserve(seat.x + dx, seat.y + dy)
  }
  for (const exit of map.exits ?? []) {
    reserve(exit.x, exit.y)
    for (const [dx, dy] of DIRS4) reserve(exit.x + dx, exit.y + dy)
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const ch = cells[y][x]
      if (ch === 'L' || ch === 'S') {
        reserve(x, y)
        for (const [dx, dy] of DIRS4) reserve(x + dx, y + dy)
      }
      if (ch === 'D') {
        reserve(x, y)
        for (const [dx, dy] of DIRS4) reserve(x + dx, y + dy)
      }
    }
  }

  const canPlace = (x, y) =>
    inBounds(map, x, y) &&
    cells[y][x] === '.' &&
    !blocked[idx(map, x, y)] &&
    !reserved.has(idx(map, x, y))

  const wallDirAt = (x, y) => {
    // direction from this floor cell towards an adjacent wall (or null)
    for (const [dx, dy] of DIRS4) {
      const nx = x + dx
      const ny = y + dy
      if (inBounds(map, nx, ny) && cells[ny][nx] === '#') return { dx, dy }
    }
    return null
  }

  // a new item must never close off a 2x2 block of blocked cells: that keeps
  // at least a 1-cell aisle everywhere by construction
  const wouldCloseAisle = (cellsList) => {
    for (const c of cellsList) blocked[idx(map, c.x, c.y)] = 1
    let bad = false
    for (const c of cellsList) {
      for (const [dx, dy] of [
        [-1, -1],
        [-1, 0],
        [0, -1],
        [0, 0],
      ]) {
        const x = c.x + dx
        const y = c.y + dy
        if (x < 0 || y < 0 || x >= W - 1 || y >= H - 1) continue
        if (
          blocked[idx(map, x, y)] &&
          blocked[idx(map, x + 1, y)] &&
          blocked[idx(map, x, y + 1)] &&
          blocked[idx(map, x + 1, y + 1)]
        ) {
          bad = true
          break
        }
      }
      if (bad) break
    }
    for (const c of cellsList) blocked[idx(map, c.x, c.y)] = 0
    return bad
  }

  const items = []
  const wallDecor = []
  const place = (kind, cellsList, rot = 0, extra = {}) => {
    if (!cellsList.every((c) => canPlace(c.x, c.y))) return null
    if (wouldCloseAisle(cellsList)) return null
    const item = { kind, cells: cellsList, rot, roomId: extra.roomId ?? -1, ...extra }
    items.push(item)
    for (const c of cellsList) blocked[idx(map, c.x, c.y)] = 1
    return item
  }

  // ---- place per room ------------------------------------------------------
  for (const room of rooms) {
    const rRoom = makeRng((seed + room.id * 7919) >>> 0)
    const isInterior = (x, y) => !wallDirAt(x, y)
    const wallCells = room.cells.filter((c) => wallDirAt(c.x, c.y))
    const interiorCells = room.cells.filter((c) => isInterior(c.x, c.y))
    let placed = 0
    const cap = F.maxItemsPerRoom

    if (room.type === 'corridor') {
      // items along the corridor walls, leaving the opposite side as aisle
      let sinceLast = 99
      const sorted = [...wallCells].sort((a, b) => a.y - b.y || a.x - b.x)
      // typed corridors cycle their own props; office/auto keep the original mix
      const typed = buildingType === 'school' || buildingType === 'hostel'
      // typed corridors only dress ONE side (the dominant wall direction) so
      // the opposite row stays a continuous 1-cell aisle in a 2-wide corridor
      let placeCells = sorted
      if (typed) {
        const dirCount = new Map()
        for (const c of sorted) {
          const wd = wallDirAt(c.x, c.y)
          const k = `${wd.dx},${wd.dy}`
          dirCount.set(k, (dirCount.get(k) ?? 0) + 1)
        }
        let domKey = null
        let domN = -1
        for (const [k, n] of dirCount) {
          if (n > domN) {
            domN = n
            domKey = k
          }
        }
        placeCells = sorted.filter((c) => {
          const wd = wallDirAt(c.x, c.y)
          return `${wd.dx},${wd.dy}` === domKey
        })
      }
      const kinds =
        buildingType === 'school'
          ? ['locker', 'locker', 'bench', 'locker', 'waterCooler', 'bench', 'locker', 'plant', 'bin']
          : buildingType === 'hostel'
            ? ['shoeRack', 'shoeRack', 'waterCooler', 'shoeRack', 'plant', 'bin', 'bench']
            : ['locker', 'bench', 'plant', 'waterCooler', 'bin']
      const chance = typed ? Math.min(1, F.corridorItemChance + 0.3) : F.corridorItemChance
      let kindIdx = typed ? 0 : room.id
      for (const c of placeCells) {
        if (placed >= cap) break
        sinceLast++
        if (sinceLast < 3) continue
        if (rng() > chance * F.density) continue
        const wd = wallDirAt(c.x, c.y)
        if (!wd) continue
        // face away from the wall (rot 0: front faces -Z)
        const rot = Math.atan2(-wd.dx, -wd.dy)
        const kind = kinds[kindIdx++ % kinds.length]
        if (place(kind, [{ x: c.x, y: c.y }], rot, { roomId: room.id })) {
          placed++
          sinceLast = 0
        }
      }
      // notice boards on corridor walls: one mid-corridor, plus a second for
      // school / hostel (thirds) where the corridor is long enough
      const boardAt = (frac) => {
        const cell = sorted[Math.floor(sorted.length * frac)]
        if (!cell) return
        if (wallDecor.some((w) => w.x === cell.x && w.y === cell.y)) return
        const wd = wallDirAt(cell.x, cell.y)
        if (wd) wallDecor.push({ kind: 'noticeBoard', x: cell.x, y: cell.y, dx: wd.dx, dy: wd.dy })
      }
      boardAt(0.5)
      if (typed && sorted.length >= 8) {
        boardAt(0.25)
        boardAt(0.75)
      }
      continue
    }

    if (room.type === 'openOffice') {
      // desk pairs on a 3-cell grid: 2 desk cells + 1 cell aisle each way
      const startX = room.minX + 1
      const startY = room.minY + 1
      for (let y = startY; y <= room.maxY - 1; y += 3) {
        for (let x = startX; x <= room.maxX - 2; x += 3) {
          if (placed >= cap) break
          if (rng() > F.density) continue
          const a = { x, y }
          const b = { x: x + 1, y }
          if (!isInterior(a.x, a.y) || !isInterior(b.x, b.y)) continue
          if (!canPlace(a.x, a.y) || !canPlace(b.x, b.y)) continue
          const item = place('deskPair', [a, b], 0, { roomId: room.id })
          if (item) placed++
        }
      }
      // a plant or cabinet in a wall corner if there is room
      const corners = wallCells.filter((c) => canPlace(c.x, c.y))
      if (corners.length && rng() < 0.8) {
        const c = corners[Math.floor(rng() * corners.length)]
        const wd = wallDirAt(c.x, c.y)
        if (place('plant', [{ x: c.x, y: c.y }], wd ? Math.atan2(-wd.dx, -wd.dy) : 0, { roomId: room.id })) placed++
      }
      continue
    }

    if (room.type === 'meeting' || room.type === 'staffRoom') {
      // one table near the centre, chairs around it where cells stay free
      // (school staff rooms reuse this and add a water cooler)
      const cx = Math.floor((room.minX + room.maxX) / 2)
      const cy = Math.floor((room.minY + room.maxY) / 2)
      const alongX = room.w >= room.h
      const t1 = alongX ? { x: cx - 1, y: cy } : { x: cx, y: cy - 1 }
      const t2 = alongX ? { x: cx, y: cy } : { x: cx, y: cy + 1 }
      const table = place('meetingTable', [t1, t2], alongX ? 0 : Math.PI / 2, { roomId: room.id })
      if (table) {
        placed++
        const chairSpots = alongX
          ? [
              { x: t1.x, y: t1.y - 1, rot: 0 },
              { x: t1.x, y: t1.y + 1, rot: Math.PI },
              { x: t2.x, y: t2.y - 1, rot: 0 },
              { x: t2.x, y: t2.y + 1, rot: Math.PI },
              { x: t1.x - 1, y: t1.y, rot: Math.PI / 2 },
              { x: t2.x + 1, y: t2.y, rot: -Math.PI / 2 },
            ]
          : [
              { x: t1.x - 1, y: t1.y, rot: Math.PI / 2 },
              { x: t1.x + 1, y: t1.y, rot: -Math.PI / 2 },
              { x: t2.x - 1, y: t2.y, rot: Math.PI / 2 },
              { x: t2.x + 1, y: t2.y, rot: -Math.PI / 2 },
              { x: t1.x, y: t1.y - 1, rot: 0 },
              { x: t2.x, y: t2.y + 1, rot: Math.PI },
            ]
        for (const s of chairSpots) {
          if (rng() > F.density) continue
          if (place('chair', [{ x: s.x, y: s.y }], s.rot, { roomId: room.id })) placed++
        }
      }
      // cabinet against a wall
      const wc = wallCells.filter((c) => canPlace(c.x, c.y))
      if (wc.length && rng() < 0.8) {
        const c = wc[Math.floor(rng() * wc.length)]
        const wd = wallDirAt(c.x, c.y)
        if (place('cabinet', [{ x: c.x, y: c.y }], wd ? Math.atan2(-wd.dx, -wd.dy) : 0, { roomId: room.id })) placed++
      }
      if (room.type === 'staffRoom') {
        const coolerSpots = wallCells.filter((c) => canPlace(c.x, c.y))
        if (coolerSpots.length) {
          const c = coolerSpots[Math.floor(rng() * coolerSpots.length)]
          const wd = wallDirAt(c.x, c.y)
          if (place('waterCooler', [{ x: c.x, y: c.y }], wd ? Math.atan2(-wd.dx, -wd.dy) : 0, { roomId: room.id })) placed++
        }
      }
      continue
    }

    if (room.type === 'classroom' && buildingType === 'school') {
      // school classroom: rows of single desks facing a front board, a teacher
      // desk against the board wall, 1-cell aisles between every row/column
      const counts = new Map()
      for (const c of wallCells) {
        const wd = wallDirAt(c.x, c.y)
        if (!wd) continue
        const k = `${wd.dx},${wd.dy}`
        counts.set(k, (counts.get(k) ?? 0) + 1)
      }
      let front = { dx: 0, dy: -1 }
      let bestN = -1
      for (const [k, n] of counts) {
        if (n > bestN) {
          bestN = n
          const [dx, dy] = k.split(',').map(Number)
          front = { dx, dy }
        }
      }
      const alongY = front.dy !== 0 // front wall is north/south -> rows run along X
      const cxRoom = (room.minX + room.maxX) / 2
      const cyRoom = (room.minY + room.maxY) / 2
      const perpDist = (c) => (alongY ? Math.abs(c.x - cxRoom) : Math.abs(c.y - cyRoom))
      const frontRow = room.cells
        .filter((c) => inBounds(map, c.x + front.dx, c.y + front.dy) && cells[c.y + front.dy][c.x + front.dx] === '#')
        .sort((a, b) => perpDist(a) - perpDist(b))
      // front board on the wall in front of the class
      if (frontRow.length) {
        const b = frontRow[0]
        wallDecor.push({ kind: 'board', x: b.x, y: b.y, dx: front.dx, dy: front.dy })
      }
      // teacher desk: closest free spot in the front row, facing the class
      const teacherRot = Math.atan2(front.dx, front.dy)
      for (const c of frontRow) {
        if (place('teacherDesk', [{ x: c.x, y: c.y }], teacherRot, { roomId: room.id })) {
          placed++
          break
        }
      }
      // student desks
      const deskRot = Math.atan2(-front.dx, -front.dy)
      const x0 = room.minX + 1
      const x1 = room.maxX - 1
      const y0 = room.minY + 1
      const y1 = room.maxY - 1
      const rows = []
      const cols = []
      if (alongY) {
        if (front.dy === -1) for (let y = room.minY + 3; y <= y1; y += 2) rows.push(y)
        else for (let y = room.maxY - 3; y >= y0; y -= 2) rows.push(y)
        for (let x = x0; x <= x1; x += 2) cols.push(x)
      } else {
        if (front.dx === -1) for (let x = room.minX + 3; x <= x1; x += 2) cols.push(x)
        else for (let x = room.maxX - 3; x >= x0; x -= 2) cols.push(x)
        for (let y = y0; y <= y1; y += 2) rows.push(y)
      }
      for (const y of rows) {
        for (const x of cols) {
          if (placed >= cap) break
          if (rng() > F.density) continue
          if (!canPlace(x, y)) continue
          if (place('classDesk', [{ x, y }], deskRot, { roomId: room.id })) placed++
        }
      }
      // one cabinet at the back / side wall
      const wc = wallCells.filter((c) => canPlace(c.x, c.y))
      if (wc.length && rng() < 0.6) {
        const c = wc[Math.floor(rng() * wc.length)]
        const wd = wallDirAt(c.x, c.y)
        if (place('cabinet', [{ x: c.x, y: c.y }], wd ? Math.atan2(-wd.dx, -wd.dy) : 0, { roomId: room.id })) placed++
      }
      continue
    }

    if (room.type === 'classroom') {
      // rows of single desks facing the front (north), 1-cell aisles between
      for (let y = room.minY + 1; y <= room.maxY - 1; y += 2) {
        for (let x = room.minX + 1; x <= room.maxX - 1; x += 2) {
          if (placed >= cap) break
          if (rng() > F.density) continue
          if (!canPlace(x, y)) continue
          if (place('classDesk', [{ x, y }], 0, { roomId: room.id })) placed++
        }
      }
      const wc = wallCells.filter((c) => canPlace(c.x, c.y))
      if (wc.length && rng() < 0.7) {
        const c = wc[Math.floor(rng() * wc.length)]
        const wd = wallDirAt(c.x, c.y)
        if (place('cabinet', [{ x: c.x, y: c.y }], wd ? Math.atan2(-wd.dx, -wd.dy) : 0, { roomId: room.id })) placed++
      }
      continue
    }

    if (room.type === 'hostelRoom') {
      // small room: bed, wardrobe and a study desk against the walls
      const free = [...wallCells].sort((a, b) => a.y - b.y || a.x - b.x).filter((c) => canPlace(c.x, c.y))
      const picks = []
      if (free.length) picks.push(free[0])
      if (free.length > 1) picks.push(free[free.length - 1])
      if (free.length > 2) picks.push(free[Math.floor(free.length / 2)])
      if (free.length > 3) picks.push(free[1])
      const wanted = ['bed', 'wardrobe', 'studyDesk']
      let wi = 0
      for (const c of picks) {
        if (wi >= wanted.length || placed >= cap) break
        const wd = wallDirAt(c.x, c.y)
        const rot = wd ? Math.atan2(-wd.dx, -wd.dy) : 0
        if (place(wanted[wi], [{ x: c.x, y: c.y }], rot, { roomId: room.id })) {
          placed++
          wi++
        }
      }
      continue
    }

    if (room.type === 'commonRoom') {
      // sofas against the walls facing a low central table
      const cx = Math.floor((room.minX + room.maxX) / 2)
      const cy = Math.floor((room.minY + room.maxY) / 2)
      const dist2 = (c) => (c.x - cx) * (c.x - cx) + (c.y - cy) * (c.y - cy)
      const tableSpots = [
        { x: cx, y: cy },
        { x: cx + 1, y: cy },
        { x: cx, y: cy + 1 },
        { x: cx - 1, y: cy },
        { x: cx, y: cy - 1 },
      ]
      for (const c of tableSpots) {
        if (canPlace(c.x, c.y) && place('coffeeTable', [{ x: c.x, y: c.y }], 0, { roomId: room.id })) {
          placed++
          break
        }
      }
      const wc = wallCells.filter((c) => canPlace(c.x, c.y)).sort((a, b) => dist2(a) - dist2(b))
      let sofas = 0
      for (const c of wc) {
        if (sofas >= 3 || placed >= cap) break
        const wd = wallDirAt(c.x, c.y)
        const rot = wd ? Math.atan2(-wd.dx, -wd.dy) : 0
        if (place('sofa', [{ x: c.x, y: c.y }], rot, { roomId: room.id })) {
          placed++
          sofas++
        }
      }
      const plantSpot = wc.find((c) => canPlace(c.x, c.y) && wallDirAt(c.x, c.y))
      if (plantSpot) {
        const wd = wallDirAt(plantSpot.x, plantSpot.y)
        if (place('plant', [{ x: plantSpot.x, y: plantSpot.y }], wd ? Math.atan2(-wd.dx, -wd.dy) : 0, { roomId: room.id })) placed++
      }
      continue
    }

    if (room.type === 'stairwell') {
      // keep the stairs landing clear: just a bench and a plant on the walls
      const wc = [...wallCells].sort((a, b) => a.y - b.y || a.x - b.x).filter((c) => canPlace(c.x, c.y))
      const kinds = ['bench', 'plant']
      for (let i = 0; i < kinds.length && i < wc.length; i++) {
        const c = wc[i]
        const wd = wallDirAt(c.x, c.y)
        if (place(kinds[i], [{ x: c.x, y: c.y }], wd ? Math.atan2(-wd.dx, -wd.dy) : 0, { roomId: room.id })) placed++
      }
      continue
    }

    if (room.type === 'storage' || room.type === 'office') {
      const wc = [...wallCells].sort((a, b) => a.y - b.y || a.x - b.x).filter((c) => canPlace(c.x, c.y))
      const storage = room.type === 'storage'
      let n = 0
      for (const c of wc) {
        if (placed >= cap) break
        if (n >= 4) break
        if (rng() > F.density) continue
        const wd = wallDirAt(c.x, c.y)
        const rot = wd ? Math.atan2(-wd.dx, -wd.dy) : 0
        const kind = storage ? (n % 2 === 0 ? 'shelf' : 'cabinet') : n === 0 ? 'cabinet' : 'shelf'
        if (place(kind, [{ x: c.x, y: c.y }], rot, { roomId: room.id })) {
          placed++
          n++
        }
      }
      // one desk in an interior spot (office) or centre (storage)
      const spots = (room.type === 'office' ? interiorCells : room.cells).filter((c) => canPlace(c.x, c.y))
      if (spots.length) {
        const c = spots[Math.floor(rng() * spots.length)]
        if (place(room.type === 'office' ? 'singleDesk' : 'bin', [{ x: c.x, y: c.y }], 0, { roomId: room.id })) placed++
      }
      continue
    }
  }

  // ---- validation: every exit reachable from every seat, rooms connected,
  // at least a 1-cell aisle kept (no 2x2 block of furniture) ----------------
  const validate = () => {
    const reach = new Uint8Array(W * H)
    if (seats.length === 0) {
      return { ok: false, exitsOk: false, roomsOk: false, aislesOk: false, reach, unreachable: [], seats: [] }
    }
    const seatResults = []
    for (const seat of seats) {
      if (!isWalkable(map, seat.x, seat.y)) {
        seatResults.push({ x: seat.x, y: seat.y, exitsOk: false, reachableExits: [] })
        continue
      }
      const r = new Uint8Array(W * H)
      const queue = [[seat.x, seat.y]]
      r[idx(map, seat.x, seat.y)] = 1
      let head = 0
      while (head < queue.length) {
        const [x, y] = queue[head++]
        for (const [dx, dy] of DIRS4) {
          const nx = x + dx
          const ny = y + dy
          if (!isWalkable(map, nx, ny)) continue
          const i = idx(map, nx, ny)
          if (r[i] || blocked[i]) continue
          r[i] = 1
          queue.push([nx, ny])
        }
      }
      const reachableExits = (map.exits ?? [])
        .filter((e) => r[idx(map, e.x, e.y)] === 1)
        .map((e) => e.id)
      seatResults.push({
        x: seat.x,
        y: seat.y,
        exitsOk: reachableExits.length === (map.exits ?? []).length,
        reachableExits,
      })
      for (let i = 0; i < r.length; i++) if (r[i]) reach[i] = 1
    }
    const exitsOk = seatResults.every((s) => s.exitsOk)

    // at least a 1-cell aisle: no 2x2 block of blocked cells
    let aislesOk = true
    for (let y = 0; y < H - 1 && aislesOk; y++) {
      for (let x = 0; x < W - 1; x++) {
        if (
          blocked[idx(map, x, y)] &&
          blocked[idx(map, x + 1, y)] &&
          blocked[idx(map, x, y + 1)] &&
          blocked[idx(map, x + 1, y + 1)]
        ) {
          aislesOk = false
          break
        }
      }
    }

    // every room: its unblocked floor cells must connect to its doorways
    let roomsOk = true
    const unreachable = []
    for (const room of rooms) {
      const doorAdj = []
      for (const c of room.cells) {
        for (const [dx, dy] of DIRS4) {
          const nx = c.x + dx
          const ny = c.y + dy
          if (inBounds(map, nx, ny) && cells[ny][nx] === 'D') {
            if (!blocked[idx(map, c.x, c.y)]) doorAdj.push(c)
          }
        }
      }
      const freeCells = room.cells.filter((c) => !blocked[idx(map, c.x, c.y)])
      if (freeCells.length === 0) continue
      if (doorAdj.length === 0) {
        // sealed room with no doorway: nothing to connect through
        continue
      }
      const seen = new Uint8Array(W * H)
      const q = doorAdj.map((c) => [c.x, c.y])
      for (const [x, y] of q) seen[idx(map, x, y)] = 1
      let h = 0
      while (h < q.length) {
        const [x, y] = q[h++]
        for (const [dx, dy] of DIRS4) {
          const nx = x + dx
          const ny = y + dy
          if (!isWalkable(map, nx, ny) || cells[ny][nx] === 'D') continue
          const i = idx(map, nx, ny)
          if (seen[i] || blocked[i]) continue
          seen[i] = 1
          q.push([nx, ny])
        }
      }
      for (const c of freeCells) {
        if (c.x === map.exits?.find?.((e) => e.x === c.x && e.y === c.y)?.x) continue
        const i = idx(map, c.x, c.y)
        if (!seen[i]) unreachable.push(c)
      }
      if (unreachable.length > 0) roomsOk = false
    }
    return {
      ok: exitsOk && roomsOk && aislesOk,
      exitsOk,
      roomsOk,
      aislesOk,
      reach,
      unreachable,
      seats: seatResults,
    }
  }

  let removed = 0
  let result = validate()
  let guard = 0
  while (!result.ok && items.length > 0 && guard++ < 200) {
    // remove the last-placed item that touches an unreachable cell, else the last item
    let victim = -1
    if (result.unreachable.length > 0) {
      for (let i = items.length - 1; i >= 0; i--) {
        const it = items[i]
        const touches = it.cells.some((c) =>
          result.unreachable.some((u) => Math.abs(u.x - c.x) <= 1 && Math.abs(u.y - c.y) <= 1),
        )
        if (touches) {
          victim = i
          break
        }
      }
    }
    if (victim < 0) victim = items.length - 1
    const [gone] = items.splice(victim, 1)
    for (const c of gone.cells) blocked[idx(map, c.x, c.y)] = 0
    removed++
    result = validate()
  }

  // ---- belongings (mechanics 3): laptop + bag on a small desk beside the
  // player's seat, or non-blocking clutter on the floor beside it when no
  // adjacent cell can be blocked without cutting a route -------------------
  const belongings = placeBelongings(map, blocked, seats)
  if (belongings && belongings.kind === 'desk') {
    blocked[idx(map, belongings.x, belongings.y)] = 1
  }

  // ---- non-blocking clutter: floor papers, bags, soot stains ----------------
  const clutter = []
  const freeFloor = []
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (cells[y][x] !== '.' || blocked[idx(map, x, y)]) continue
      if (belongings && belongings.x === x && belongings.y === y) continue
      freeFloor.push({ x, y })
    }
  }
  const roomAt = new Map()
  for (const room of rooms) for (const c of room.cells) roomAt.set(idx(map, c.x, c.y), room)

  for (const c of freeFloor) {
    const r = rng()
    if (r < 0.055 * F.clutterDensity) {
      clutter.push({
        kind: 'paper',
        x: c.x + 0.25 + rng() * 0.5,
        y: c.y + 0.25 + rng() * 0.5,
        rot: rng() * Math.PI * 2,
        scale: 0.7 + rng() * 0.5,
      })
    } else if (r < 0.065 * F.clutterDensity) {
      // soot / scuff stains in corridors and rooms
      clutter.push({
        kind: 'stain',
        x: c.x + 0.5,
        y: c.y + 0.5,
        rot: rng() * Math.PI * 2,
        scale: 0.7 + rng() * 0.8,
      })
    }
  }
  // a dropped bag or two in rooms/corridors, tucked against a wall
  let bags = 0
  for (const room of rooms) {
    if (bags >= 2) break
    const wc = room.cells.filter((c) => cells[c.y][c.x] === '.' && !blocked[idx(map, c.x, c.y)] && wallDirAt(c.x, c.y))
    if (wc.length && rng() < 0.55) {
      const c = wc[Math.floor(rng() * wc.length)]
      clutter.push({ kind: 'bag', x: c.x + 0.5, y: c.y + 0.5, rot: rng() * Math.PI * 2, scale: 1 })
      bags++
    }
  }

  const report = {
    buildingType,
    rooms: rooms.length,
    types: rooms.reduce((acc, r) => {
      acc[r.type] = (acc[r.type] ?? 0) + 1
      return acc
    }, {}),
    placed: items.length,
    removed,
    exitsReachable: result.exitsOk, // every exit reachable from every seat
    roomsConnected: result.roomsOk,
    aislesKept: result.aislesOk,
    reachableExits: result.seats[0]?.reachableExits ?? [],
    seats: result.seats,
    belongings: belongings ? { kind: belongings.kind, x: belongings.x, y: belongings.y } : null,
  }

  return { blocked, items, clutter, wallDecor, rooms, report, belongings }
}

// ---- meshes ----------------------------------------------------------------
// All props are simple boxes/cylinders, instanced by material so the whole set
// costs at most 9 draw calls: wood, dark, metal, screen, foliage, paper, floor
// soot, notice board, classroom board. Every new prop kind reuses those
// materials (no extra draw calls).

const WOOD = 0xffffff
const DARK = 0x2c3138

export function buildFurniture(scene, map, furnish, textures) {
  const F = LOOK.furnish
  const wood = [] // { pos, size, rot, color }
  const dark = []
  const metal = []
  const screen = []
  const foliage = []
  const paper = []
  const stain = []
  const notice = []
  const board = []

  const add = (arr, x, y, z, sx, sy, sz, rot = 0, color = null) => {
    arr.push({ x, y, z, sx, sy, sz, rot, color })
  }

  // helper: add a box whose base sits at y0
  const box = (arr, cx, y0, cz, sx, sy, sz, rot = 0, color = null) =>
    add(arr, cx, y0 + sy / 2, cz, sx, sy, sz, rot, color)

  for (const item of furnish.items) {
    const cells = item.cells
    const c0 = cells[0]
    const cx = c0.x + 0.5
    const cz = c0.y + 0.5
    const rot = item.rot ?? 0
    const cos = Math.cos(rot)
    const sin = Math.sin(rot)
    // local (lx, lz) -> world offset rotated around the item centre
    const off = (lx, lz) => ({ x: cx + lx * cos + lz * sin, z: cz - lx * sin + lz * cos })

    switch (item.kind) {
      case 'deskPair': {
        // two desks side by side along X, low partition between them
        for (const c of cells) {
          const dx = c.x + 0.5
          const dz = c.y + 0.5
          box(wood, dx, F.deskHeight - 0.04, dz - 0.04, 0.84, 0.045, 0.6, 0, 0xf0e8dc)
          for (const [lx, lz] of [
            [-0.36, -0.28],
            [0.36, -0.28],
            [-0.36, 0.2],
            [0.36, 0.2],
          ]) {
            box(metal, dx + lx, 0, dz + lz, 0.045, F.deskHeight - 0.04, 0.045, 0, 0xb8bcc0)
          }
          // monitor back + stand + screen facing +Z (chair side)
          box(dark, dx, F.deskHeight + 0.12, dz - 0.2, 0.5, 0.32, 0.045, 0, 0x15181c)
          box(dark, dx, F.deskHeight, dz - 0.2, 0.08, 0.13, 0.08, 0, 0x15181c)
          add(screen, dx, F.deskHeight + 0.28, dz - 0.175, 0.44, 0.26, 1, 0, null)
          // chair on the +Z side
          box(dark, dx, F.chairSeatHeight, dz + 0.26, 0.42, 0.06, 0.42, 0, 0x23272d)
          box(dark, dx, F.chairSeatHeight + 0.08, dz + 0.45, 0.42, 0.42, 0.05, 0, 0x23272d)
          box(metal, dx, 0.05, dz + 0.26, 0.06, F.chairSeatHeight - 0.05, 0.06, 0, 0x8f959c)
        }
        // low partition on the boundary between the two desk cells
        const bx = cells[0].x + 1
        const bz = cells[0].y + 0.5
        box(wood, bx, 0, bz, 0.05, F.lowPartitionHeight, 1.0, 0, 0x6b7a86)
        break
      }
      case 'meetingTable': {
        const alongX = Math.abs(rot) < 0.01
        const cx2 = (cells[0].x + cells[1].x) / 2 + 0.5
        const cz2 = (cells[0].y + cells[1].y) / 2 + 0.5
        if (alongX) {
          box(wood, cx2, F.tableHeight - 0.05, cz2, 1.7, 0.05, 0.82, 0, 0xd8c4a6)
          for (const lx of [-0.72, 0.72]) box(metal, cx2 + lx, 0, cz2, 0.08, F.tableHeight - 0.05, 0.08, 0, 0x9aa0a6)
        } else {
          box(wood, cx2, F.tableHeight - 0.05, cz2, 0.82, 0.05, 1.7, 0, 0xd8c4a6)
          for (const lz of [-0.72, 0.72]) box(metal, cx2, 0, cz2 + lz, 0.08, F.tableHeight - 0.05, 0.08, 0, 0x9aa0a6)
        }
        break
      }
      case 'chair': {
        box(dark, cx, F.chairSeatHeight, cz, 0.42, 0.06, 0.42, rot, 0x23272d)
        const back = off(0, 0.2)
        box(dark, back.x, F.chairSeatHeight + 0.08, back.z, 0.42, 0.42, 0.05, rot, 0x23272d)
        box(metal, cx, 0.05, cz, 0.06, F.chairSeatHeight - 0.05, 0.06, rot, 0x8f959c)
        break
      }
      case 'classDesk': {
        const front = off(0, -0.14)
        box(wood, front.x, F.deskHeight - 0.04, front.z, 0.58, 0.04, 0.42, rot, 0xe6d6bc)
        for (const lx of [-0.24, 0.24]) {
          const l = off(lx, -0.14)
          box(metal, l.x, 0, l.z, 0.04, F.deskHeight - 0.04, 0.04, rot, 0x9aa0a6)
        }
        const seat = off(0, 0.26)
        box(dark, seat.x, F.chairSeatHeight, seat.z, 0.38, 0.05, 0.32, rot, 0x23272d)
        const back = off(0, 0.42)
        box(dark, back.x, F.chairSeatHeight + 0.06, back.z, 0.38, 0.36, 0.045, rot, 0x23272d)
        box(metal, seat.x, 0.04, seat.z, 0.05, F.chairSeatHeight - 0.04, 0.05, rot, 0x8f959c)
        break
      }
      case 'teacherDesk': {
        // teacher's desk + chair, facing the class (chair on the wall side)
        box(wood, cx, F.deskHeight - 0.04, cz, 0.9, 0.05, 0.58, rot, 0xd8c4a6)
        for (const lx of [-0.38, 0.38]) {
          for (const lz of [-0.22, 0.22]) {
            const l = off(lx, lz)
            box(metal, l.x, 0, l.z, 0.045, F.deskHeight - 0.04, 0.045, rot, 0x9aa0a6)
          }
        }
        const book = off(0.18, -0.06)
        box(dark, book.x, F.deskHeight, book.z, 0.26, 0.04, 0.2, rot, 0x8a3f3f)
        const seat = off(0, 0.36)
        box(dark, seat.x, F.chairSeatHeight, seat.z, 0.42, 0.06, 0.42, rot, 0x23272d)
        const back = off(0, 0.56)
        box(dark, back.x, F.chairSeatHeight + 0.08, back.z, 0.42, 0.42, 0.05, rot, 0x23272d)
        box(metal, seat.x, 0.05, seat.z, 0.06, F.chairSeatHeight - 0.05, 0.06, rot, 0x8f959c)
        break
      }
      case 'studyDesk': {
        // hostel study desk: wood top, laptop, chair
        box(wood, cx, F.deskHeight - 0.04, cz, 0.86, 0.045, 0.56, rot, 0xe6d6bc)
        for (const lx of [-0.36, 0.36]) {
          for (const lz of [-0.2, 0.2]) {
            const l = off(lx, lz)
            box(metal, l.x, 0, l.z, 0.045, F.deskHeight - 0.04, 0.045, rot, 0x9aa0a6)
          }
        }
        const lap = off(0, -0.1)
        box(dark, lap.x, F.deskHeight, lap.z, 0.34, 0.02, 0.24, rot, 0x1b2026)
        const lid = off(0, -0.22)
        box(dark, lid.x, F.deskHeight, lid.z, 0.34, 0.24, 0.02, rot, 0x1b2026)
        const seat = off(0, 0.34)
        box(dark, seat.x, F.chairSeatHeight, seat.z, 0.42, 0.06, 0.42, rot, 0x23272d)
        const back = off(0, 0.54)
        box(dark, back.x, F.chairSeatHeight + 0.08, back.z, 0.42, 0.4, 0.05, rot, 0x23272d)
        box(metal, seat.x, 0.05, seat.z, 0.06, F.chairSeatHeight - 0.05, 0.06, rot, 0x8f959c)
        break
      }
      case 'bed': {
        // single bed: headboard against the wall (local -Z), pillow at the head
        box(wood, cx, 0, cz, 0.84, 0.26, 0.98, rot, 0x9c8b74)
        box(dark, cx, 0.26, cz, 0.78, 0.16, 0.92, rot, 0x4a5560)
        const head = off(0, -0.44)
        box(wood, head.x, 0, head.z, 0.86, 0.86, 0.08, rot, 0x8a765f)
        const pillow = off(0, -0.28)
        box(dark, pillow.x, 0.42, pillow.z, 0.56, 0.08, 0.22, rot, 0xd8d2c4)
        break
      }
      case 'wardrobe': {
        box(wood, cx, 0, cz, 0.88, 1.95, 0.5, rot, 0x8a6f52)
        box(wood, cx, 1.95, cz, 0.92, 0.05, 0.54, rot, 0x7a6247)
        for (const lx of [-0.22, 0.22]) {
          const d = off(lx, 0.255)
          box(wood, d.x, 0.08, d.z, 0.4, 1.78, 0.02, rot, 0x765c42)
          const h = off(lx > 0 ? 0.04 : -0.04, 0.28)
          box(metal, h.x, 0.95, h.z, 0.03, 0.14, 0.03, rot, 0xb8bcc0)
        }
        break
      }
      case 'sofa': {
        // two-seat sofa: backrest against the wall (local -Z), seat faces the room
        box(dark, cx, 0.08, cz, 0.86, 0.32, 0.8, rot, 0x3d4650)
        box(dark, cx, 0.36, cz, 0.68, 0.1, 0.6, rot, 0x4a5560)
        const back = off(0, -0.33)
        box(dark, back.x, 0.4, back.z, 0.86, 0.46, 0.16, rot, 0x353d46)
        for (const lx of [-0.39, 0.39]) {
          const a = off(lx, 0)
          box(dark, a.x, 0.28, a.z, 0.1, 0.34, 0.78, rot, 0x353d46)
          box(metal, a.x, 0, a.z, 0.06, 0.08, 0.06, rot, 0x8f959c)
        }
        break
      }
      case 'coffeeTable': {
        box(wood, cx, 0.4, cz, 0.8, 0.05, 0.52, rot, 0xd8c4a6)
        for (const lx of [-0.34, 0.34]) {
          for (const lz of [-0.2, 0.2]) {
            const l = off(lx, lz)
            box(metal, l.x, 0, l.z, 0.045, 0.4, 0.045, rot, 0x9aa0a6)
          }
        }
        break
      }
      case 'shoeRack': {
        box(wood, cx, 0, cz, 0.86, 0.5, 0.3, rot, 0x8a6f52)
        box(wood, cx, 0.5, cz, 0.88, 0.04, 0.32, rot, 0x765c42)
        for (const lx of [-0.2, 0.2]) {
          const sh = off(lx, 0.02)
          box(dark, sh.x, 0.54, sh.z, 0.2, 0.1, 0.26, rot, 0x2c3138)
        }
        break
      }
      case 'singleDesk': {
        box(wood, cx, F.deskHeight - 0.04, cz, 0.86, 0.045, 0.58, rot, 0xe6d6bc)
        for (const lx of [-0.36, 0.36]) {
          for (const lz of [-0.22, 0.22]) {
            const l = off(lx, lz)
            box(metal, l.x, 0, l.z, 0.045, F.deskHeight - 0.04, 0.045, rot, 0x9aa0a6)
          }
        }
        const m = off(0, -0.18)
        box(dark, m.x, F.deskHeight + 0.12, m.z, 0.5, 0.32, 0.045, rot, 0x15181c)
        box(dark, m.x, F.deskHeight, m.z, 0.08, 0.13, 0.08, rot, 0x15181c)
        const sc = off(0, -0.155)
        add(screen, sc.x, F.deskHeight + 0.28, sc.z, 0.44, 0.26, 1, rot, null)
        const seat = off(0, 0.36)
        box(dark, seat.x, F.chairSeatHeight, seat.z, 0.42, 0.06, 0.42, rot, 0x23272d)
        box(metal, seat.x, 0.05, seat.z, 0.06, F.chairSeatHeight - 0.05, 0.06, rot, 0x8f959c)
        break
      }
      case 'shelf': {
        box(wood, cx, 0, cz, 0.86, F.shelfHeight, 0.32, rot, 0xc9b393)
        for (const h of [0.5, 0.95, 1.4]) {
          const f = off(0, 0.17)
          box(dark, f.x, h, f.z, 0.78, 0.04, 0.03, rot, 0x4a3b2a)
        }
        break
      }
      case 'cabinet': {
        box(dark, cx, 0, cz, 0.82, 1.1, 0.44, rot, 0x5a626b)
        const f = off(0, 0.23)
        box(wood, f.x, 0, f.z, 0.02, 0.9, 0.02, rot, 0xd8d2c4)
        box(wood, cx, 1.1, cz, 0.86, 0.04, 0.48, rot, 0x9c8b74)
        break
      }
      case 'locker': {
        box(dark, cx, 0, cz, 0.86, F.lockerHeight, 0.42, rot, 0x7d8891)
        const f = off(0, 0.215)
        for (const lx of [-0.21, 0.21]) {
          const p = off(lx, 0.215)
          box(dark, p.x, 0.06, p.z, 0.01, F.lockerHeight - 0.12, 0.01, rot, 0x2f353b)
        }
        box(dark, f.x, 0.9, f.z, 0.04, 0.12, 0.02, rot, 0x2f353b)
        break
      }
      case 'bench': {
        box(wood, cx, 0.42, cz, 0.86, 0.07, 0.38, rot, 0xb8946a)
        for (const lx of [-0.34, 0.34]) {
          const l = off(lx, 0)
          box(metal, l.x, 0, l.z, 0.05, 0.42, 0.34, rot, 0x8f959c)
        }
        break
      }
      case 'plant': {
        // pot + rounded leafy bush (sphere foliage blobs, never stacked boxes)
        box(metal, cx, 0, cz, 0.32, 0.34, 0.32, rot, 0x5d5a55)
        box(dark, cx, 0.34, cz, 0.28, 0.04, 0.28, rot, 0x34382f)
        add(foliage, cx, 0.62, cz, 0.5, 0.5, 0.5, rot + 0.3, 0x2f6b3a)
        add(foliage, cx + 0.07, 0.84, cz - 0.04, 0.38, 0.4, 0.38, rot + 0.9, 0x3b7f45)
        add(foliage, cx - 0.06, 1.0, cz + 0.05, 0.28, 0.3, 0.28, rot + 1.6, 0x4b9450)
        break
      }
      case 'waterCooler': {
        // floor-standing water cooler: dull grey cabinet (matte dark pool, not
        // the bright metal one) on a dark plinth, drip tray + hot/cold taps on
        // the front, dull blue bottle on top with a cap
        const front = off(0, 0.175)
        box(dark, cx, 0.06, cz, 0.34, 0.8, 0.34, rot, 0x4d545b)
        box(dark, cx, 0, cz, 0.38, 0.06, 0.38, rot, 0x24282d)
        box(dark, front.x, 0.56, front.z, 0.2, 0.1, 0.03, rot, 0x1c2024)
        box(dark, front.x - 0.06, 0.68, front.z + 0.005, 0.035, 0.08, 0.04, rot, 0x3a6f9a)
        box(dark, front.x + 0.06, 0.68, front.z + 0.005, 0.035, 0.08, 0.04, rot, 0x9a4a3a)
        box(dark, cx, 0.86, cz, 0.26, 0.38, 0.26, rot, 0x3d6782)
        box(dark, cx, 1.24, cz, 0.15, 0.07, 0.15, rot, 0x4f7c98)
        break
      }
      case 'bin': {
        box(metal, cx, 0, cz, 0.3, 0.46, 0.3, rot, 0x4c5258)
        break
      }
      default:
        break
    }
  }

  for (const w of furnish.wallDecor) {
    if (w.kind === 'board') {
      board.push({ wx: w.x, wy: w.y, dx: w.dx, dy: w.dy })
      // wooden frame around the classroom board
      const rot = Math.atan2(-w.dx, -w.dy)
      const px = w.x + 0.5 + w.dx * 0.49
      const pz = w.y + 0.5 + w.dy * 0.49
      const tx = -w.dy
      const tz = w.dx
      box(wood, px, 1.14, pz, 1.16, 0.06, 0.05, rot, 0x7a6247)
      box(wood, px, 1.82, pz, 1.16, 0.06, 0.05, rot, 0x7a6247)
      for (const s of [-0.55, 0.55]) {
        box(wood, px + tx * s, 1.2, pz + tz * s, 0.06, 0.62, 0.05, rot, 0x7a6247)
      }
    } else {
      notice.push({ wx: w.x, wy: w.y, dx: w.dx, dy: w.dy })
    }
  }
  for (const c of furnish.clutter) {
    if (c.kind === 'paper') paper.push(c)
    else if (c.kind === 'stain') stain.push(c)
    else if (c.kind === 'bag') {
      // a soft dropped bag: two dark boxes, non-blocking
      box(dark, c.x, 0, c.y, 0.42, 0.24, 0.3, c.rot, 0x3a3f47)
      box(dark, c.x, 0.24, c.y, 0.28, 0.08, 0.22, c.rot + 0.4, 0x2c3138)
    }
  }

  const dummy = new THREE.Object3D()
  const color = new THREE.Color()
  const meshes = []

  const makeInstanced = (geo, mat, list, { cast = true, receive = true, plane = false } = {}) => {
    if (!list.length) return null
    const mesh = new THREE.InstancedMesh(geo, mat, list.length)
    list.forEach((p, i) => {
      dummy.position.set(p.x, p.y, p.z)
      dummy.rotation.set(plane ? -Math.PI / 2 : 0, p.rot ?? 0, 0)
      if (plane && p.flatRot !== undefined) dummy.rotation.set(-Math.PI / 2, 0, p.flatRot)
      dummy.scale.set(p.sx, p.sy, p.sz)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
      if (p.color !== null && p.color !== undefined) {
        color.setHex(p.color)
        mesh.setColorAt(i, color)
      }
    })
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    mesh.castShadow = cast
    mesh.receiveShadow = receive
    scene.add(mesh)
    meshes.push(mesh)
    return mesh
  }

  // 1. wood boxes (desks, tables, shelves, benches, partitions)
  makeInstanced(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ map: textures.wood, roughness: 0.68, metalness: 0.02 }),
    wood,
  )
  // 2. dark boxes (chairs, monitors, cabinets, lockers, bins, bags)
  makeInstanced(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0.12 }),
    dark,
  )
  // 3. metal parts (legs, pots, coolers, bins)
  makeInstanced(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ map: textures.metal, color: 0xffffff, roughness: 0.42, metalness: 0.55 }),
    metal,
  )
  // 4. emissive screens
  makeInstanced(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: textures.screen, toneMapped: true }),
    screen.map((s) => ({ ...s, rot: s.rot ?? 0, color: null })),
    { cast: false, receive: false },
  )
  // 5. plant foliage: rounded sphere blobs (unit diameter 1 → scale = size)
  makeInstanced(
    new THREE.SphereGeometry(0.5, 12, 9),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }),
    foliage,
  )
  // 6. floor papers
  makeInstanced(
    new THREE.PlaneGeometry(0.21, 0.3),
    new THREE.MeshStandardMaterial({
      map: textures.paper,
      roughness: 0.9,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      side: THREE.DoubleSide,
    }),
    paper.map((p) => ({ x: p.x, y: 0.012, z: p.y, sx: p.scale, sy: p.scale, sz: 1, rot: 0, flatRot: p.rot, color: null })),
    { cast: false, receive: true, plane: true },
  )
  // 7. floor soot / scuff stains
  makeInstanced(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({
      map: textures.soot,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      color: 0x0c0b0a,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    stain.map((s) => ({ x: s.x, y: 0.008, z: s.y, sx: s.scale, sy: s.scale, sz: 1, rot: 0, flatRot: s.rot, color: null })),
    { cast: false, receive: false, plane: true },
  )
  // 8. notice boards on corridor walls
  makeInstanced(
    new THREE.PlaneGeometry(0.92, 0.58),
    new THREE.MeshStandardMaterial({ map: textures.notice, roughness: 0.85 }),
    notice.map((n) => ({
      x: n.wx + 0.5 + n.dx * 0.49,
      y: 1.55,
      z: n.wy + 0.5 + n.dy * 0.49,
      sx: 1,
      sy: 1,
      sz: 1,
      rot: Math.atan2(-n.dx, -n.dy),
      color: null,
    })),
    { cast: false, receive: false },
  )
  // 9. classroom boards (dark green boards on the front wall)
  makeInstanced(
    new THREE.PlaneGeometry(1.08, 0.62),
    new THREE.MeshStandardMaterial({ color: 0x1d3b2f, roughness: 0.9 }),
    board.map((b) => ({
      x: b.wx + 0.5 + b.dx * 0.5,
      y: 1.48,
      z: b.wy + 0.5 + b.dy * 0.5,
      sx: 1,
      sy: 1,
      sz: 1,
      rot: Math.atan2(-b.dx, -b.dy),
      color: null,
    })),
    { cast: false, receive: false },
  )

  // 10. belongings (mechanics 3): laptop + bag on a small desk (or on the
  // floor) beside the seat, plus a pulsing warm-white emissive outline.
  // Two extra instanced meshes (solid items + glow) so grabbing can hide them.
  let belongingsHandle = null
  const bel = furnish.belongings
  if (bel) {
    const B = BELONGINGS.look
    const rot = bel.rot ?? 0
    const cos = Math.cos(rot)
    const sin = Math.sin(rot)
    const cx = bel.cx
    const cz = bel.cz
    // local (lx, lz) -> world offset rotated around the spot centre
    const off = (lx, lz) => ({ x: cx + lx * cos + lz * sin, z: cz - lx * sin + lz * cos })
    const solidList = []
    const glowList = []
    const solidBox = (lx, y0, lz, sx, sy, sz, color) => {
      const p = off(lx, lz)
      solidList.push({ x: p.x, y: y0 + sy / 2, z: p.z, sx, sy, sz, rot, color })
    }
    const glowBox = (lx, y0, lz, sx, sy, sz) => {
      const p = off(lx, lz)
      const t = BELONGINGS_THICKNESS * 2
      glowList.push({ x: p.x, y: y0 + sy / 2, z: p.z, sx: sx + t, sy: sy + t, sz: sz + t, rot })
    }
    const BELONGINGS_THICKNESS = BELONGINGS.glow.thickness
    let topY = 0
    if (bel.kind === 'desk') {
      const H = B.deskHeight
      solidBox(0, H - 0.045, 0, B.deskWidth, 0.045, B.deskDepth, B.deskTopColor)
      for (const [lx, lz] of [
        [-0.33, -0.22],
        [0.33, -0.22],
        [-0.33, 0.22],
        [0.33, 0.22],
      ]) {
        solidBox(lx, 0, lz, 0.045, H - 0.045, 0.045, B.legColor)
      }
      glowBox(0, H - 0.045, 0, B.deskWidth, 0.045, B.deskDepth)
      topY = H
    }
    // laptop: base + upright screen at the back
    const [lw, lh, ld] = B.laptopBase
    solidBox(-0.16, topY, 0.06, lw, lh, ld, B.laptopColor)
    glowBox(-0.16, topY, 0.06, lw, lh, ld)
    const [sw, sh, sd] = B.laptopScreen
    solidBox(-0.16, topY + lh, -0.07, sw, sh, sd, B.laptopScreenColor)
    glowBox(-0.16, topY + lh, -0.07, sw, sh, sd)
    // bag beside the laptop
    const [bw, bh, bd] = B.bagSize
    solidBox(0.2, topY, 0.04, bw, bh, bd, B.bagColor)
    glowBox(0.2, topY, 0.04, bw, bh, bd)

    const solidMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.58, metalness: 0.18 }),
      solidList.length,
    )
    solidList.forEach((p, i) => {
      dummy.position.set(p.x, p.y, p.z)
      dummy.rotation.set(0, p.rot, 0)
      dummy.scale.set(p.sx, p.sy, p.sz)
      dummy.updateMatrix()
      solidMesh.setMatrixAt(i, dummy.matrix)
      color.setHex(p.color)
      solidMesh.setColorAt(i, color)
    })
    solidMesh.instanceMatrix.needsUpdate = true
    if (solidMesh.instanceColor) solidMesh.instanceColor.needsUpdate = true
    solidMesh.castShadow = true
    solidMesh.receiveShadow = true
    scene.add(solidMesh)

    const glowMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(BELONGINGS.glow.color).multiplyScalar(BELONGINGS.glow.intensity),
      transparent: true,
      opacity: BELONGINGS.glow.maxOpacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
    const glowMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      glowMat,
      glowList.length,
    )
    glowList.forEach((p, i) => {
      dummy.position.set(p.x, p.y, p.z)
      dummy.rotation.set(0, p.rot, 0)
      dummy.scale.set(p.sx, p.sy, p.sz)
      dummy.updateMatrix()
      glowMesh.setMatrixAt(i, dummy.matrix)
    })
    glowMesh.instanceMatrix.needsUpdate = true
    glowMesh.castShadow = false
    glowMesh.receiveShadow = false
    scene.add(glowMesh)

    // soft warm floor halo around the desk/items (reads through the briefing darkness)
    const haloMat = new THREE.MeshBasicMaterial({
      map: textures.glowHalo,
      color: new THREE.Color(BELONGINGS.glow.color).multiplyScalar(BELONGINGS.glow.haloIntensity),
      transparent: true,
      opacity: BELONGINGS.glow.maxOpacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      side: THREE.DoubleSide,
    })
    const haloMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), haloMat)
    haloMesh.position.set(cx, BELONGINGS.glow.haloHeight, cz)
    haloMesh.rotation.x = -Math.PI / 2
    haloMesh.scale.set(BELONGINGS.glow.haloSize[0], BELONGINGS.glow.haloSize[1], 1)
    scene.add(haloMesh)

    belongingsHandle = {
      glowMat,
      haloMat,
      glowMesh,
      haloMesh,
      solidMesh,
      visible: true,
      setVisible(v) {
        this.visible = Boolean(v)
        solidMesh.visible = this.visible
        glowMesh.visible = this.visible
        haloMesh.visible = this.visible
      },
    }
  }

  return { meshes, belongings: belongingsHandle }
}
