// Pure fix-the-map editor operations. No DOM, no React, no randomness — every
// function takes a map JSON and returns a new map (or the same reference when
// nothing changed), so the whole editor can be unit-tested in Node.
//
// Optional map fields handled here: `buildingType` and `seats` (max 3). When
// `seats` is absent the single seat is `youAreHere` (see seats.js).

import { findUsualExit } from '../game/fire.js'
import { validateMap, LEGEND } from './photoToMap.js'
import { seatsOf } from './seats.js'

export const MAX_SEATS = 3
export const BUILDING_TYPES = ['office', 'school', 'hostel', 'auto']
export const CELL_TOOLS = ['wall', 'floor', 'door', 'lift', 'erase']
export const RECT_TOOLS = ['room', 'corridor']
export const TOOLS = ['room', 'corridor', 'wall', 'floor', 'door', 'exit', 'lift', 'seat', 'erase']

const WALKABLE = new Set(['.', 'D', 'E', 'L', 'S'])
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const TOOL_CHAR = { wall: '#', floor: '.', door: 'D', lift: 'L' }

/** Deep-enough copy of a map JSON (cells, exits, seats, assembly point). */
export function cloneMap(map) {
  const out = { ...map }
  out.cells = Array.isArray(map.cells) ? [...map.cells] : []
  out.legend = map.legend ? { ...map.legend } : { ...LEGEND }
  out.exits = Array.isArray(map.exits) ? map.exits.map((e) => ({ ...e })) : []
  if (map.youAreHere) out.youAreHere = { ...map.youAreHere }
  if (map.seats) out.seats = map.seats.map((s) => ({ ...s }))
  if (map.assemblyPoint) {
    out.assemblyPoint = { ...map.assemblyPoint }
    if (map.assemblyPoint.near) out.assemblyPoint.near = { ...map.assemblyPoint.near }
  }
  return out
}

const inBounds = (map, x, y) =>
  Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < map.width && y < map.height

function setCellChar(map, x, y, ch) {
  const row = map.cells[y]
  map.cells[y] = row.slice(0, x) + ch + row.slice(x + 1)
}

function setSeats(map, seats) {
  map.seats = seats.map((s) => ({ x: s.x, y: s.y }))
  if (map.seats.length > 0) {
    map.youAreHere = { x: map.seats[0].x, y: map.seats[0].y }
  }
}

function removeExitAt(map, x, y) {
  map.exits = (map.exits ?? []).filter((e) => !(e.x === x && e.y === y))
}

/** Next unused exit letter: A, B, C... (falls back to X1, X2 past Z). */
export function nextFreeExitId(exits) {
  const used = new Set((exits ?? []).map((e) => String(e.id)))
  for (const ch of LETTERS) if (!used.has(ch)) return ch
  let n = 1
  while (used.has(`X${n}`)) n++
  return `X${n}`
}

/** True when (x, y) sits on the outer boundary ring of the grid. */
export function isOuterWallCell(map, x, y) {
  if (!inBounds(map, x, y)) return false
  return x === 0 || y === 0 || x === map.width - 1 || y === map.height - 1
}

/**
 * Place an exit at (x, y) on the OUTER wall: cell becomes 'E', id is the next
 * free letter. Inner cells are left untouched (exits only open to the outside).
 */
export function placeExit(map, x, y, id = null) {
  if (!inBounds(map, x, y)) return map
  if (!isOuterWallCell(map, x, y)) return map
  if (map.cells[y][x] === 'E') return map
  const next = cloneMap(map)
  const used = new Set(next.exits.map((e) => String(e.id)))
  const exitId = id && !used.has(String(id)) ? String(id) : nextFreeExitId(next.exits)
  setCellChar(next, x, y, 'E')
  next.exits.push({ id: exitId, x, y })
  return next
}

/**
 * Place a seat marker on a walkable, non-exit cell. Up to MAX_SEATS seats;
 * seats[0] is always mirrored into youAreHere. No-op when full or invalid.
 */
export function placeSeat(map, x, y) {
  if (!inBounds(map, x, y)) return map
  const ch = map.cells[y][x]
  if (!WALKABLE.has(ch) || ch === 'E') return map
  const seats = seatsOf(map)
  if (seats.some((s) => s.x === x && s.y === y)) return map
  if (seats.length >= MAX_SEATS) return map
  const next = cloneMap(map)
  setSeats(next, [...seats, { x, y }])
  return next
}

/**
 * Paint one cell with a tool: wall | floor | door | lift | exit | seat | erase.
 * Exit cells lose their exit entry when painted over with anything else.
 * Erase clears D/E/L/S back to floor and removes any exit or seat there.
 */
export function paintCell(map, x, y, tool) {
  if (!map || !inBounds(map, x, y)) return map
  if (tool === 'seat') return placeSeat(map, x, y)
  if (tool === 'exit') return placeExit(map, x, y)
  if (!CELL_TOOLS.includes(tool)) return map

  const ch = map.cells[y][x]
  const hasExit = (map.exits ?? []).some((e) => e.x === x && e.y === y)

  if (tool === 'erase') {
    const clearChar = ch === 'D' || ch === 'E' || ch === 'L' || ch === 'S'
    const seats = seatsOf(map)
    const seatHere = seats.some((s) => s.x === x && s.y === y)
    if (!clearChar && !hasExit && !seatHere) return map
    const next = cloneMap(map)
    if (clearChar) setCellChar(next, x, y, '.')
    if (hasExit) removeExitAt(next, x, y)
    if (seatHere) setSeats(next, seats.filter((s) => !(s.x === x && s.y === y)))
    return next
  }

  const target = TOOL_CHAR[tool]
  if (ch === target && !hasExit) return map
  const next = cloneMap(map)
  setCellChar(next, x, y, target)
  if (hasExit) removeExitAt(next, x, y)
  return next
}

/** Fill an inclusive rectangle of cells (cell tools only: wall/floor/door/lift/erase). */
export function fillRect(map, x0, y0, x1, y1, tool) {
  if (!map || !CELL_TOOLS.includes(tool)) return map
  const loX = Math.max(0, Math.min(x0, x1))
  const hiX = Math.min(map.width - 1, Math.max(x0, x1))
  const loY = Math.max(0, Math.min(y0, y1))
  const hiY = Math.min(map.height - 1, Math.max(y0, y1))
  let cur = map
  for (let y = loY; y <= hiY; y++) {
    for (let x = loX; x <= hiX; x++) cur = paintCell(cur, x, y, tool)
  }
  return cur
}

// ---- doors by one click ------------------------------------------------------

const DIRS4 = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
]
const FLOORISH = new Set(['.', 'D', 'L', 'S'])

/**
 * A wall cell where a door can be cut: an interior '#' cell with at least one
 * walkable neighbour (a wall between two floor cells, or between a floor cell
 * and an unfilled gap). Outer-wall cells are not doors — those openings are
 * exits (a door on the border would leave the building open).
 */
export function isDoorCandidate(map, x, y) {
  if (!map || !inBounds(map, x, y)) return false
  if (map.cells[y][x] !== '#') return false
  if (isOuterWallCell(map, x, y)) return false
  for (const [dx, dy] of DIRS4) {
    const nx = x + dx
    const ny = y + dy
    if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue
    if (WALKABLE.has(map.cells[ny][nx])) return true
  }
  return false
}

/**
 * DOOR tool click: cut a door into a valid wall cell ('#' -> 'D'), or remove
 * an existing door ('D' -> '#'). Anything else is a no-op (same reference).
 */
export function toggleDoor(map, x, y) {
  if (!map || !inBounds(map, x, y)) return map
  const ch = map.cells[y][x]
  if (ch === 'D') {
    const next = cloneMap(map)
    setCellChar(next, x, y, '#')
    return next
  }
  if (!isDoorCandidate(map, x, y)) return map
  const next = cloneMap(map)
  setCellChar(next, x, y, 'D')
  return next
}

// ---- room / corridor rectangles ---------------------------------------------

function clampRect(map, rect) {
  if (!rect) return null
  const xs = [rect.x0, rect.x1]
  const ys = [rect.y0, rect.y1]
  const loX = Math.max(0, Math.min(...xs))
  const hiX = Math.min(map.width - 1, Math.max(...xs))
  const loY = Math.max(0, Math.min(...ys))
  const hiY = Math.min(map.height - 1, Math.max(...ys))
  if (!Number.isFinite(loX) || !Number.isFinite(hiX) || !Number.isFinite(loY) || !Number.isFinite(hiY)) return null
  return { x0: Math.trunc(loX), y0: Math.trunc(loY), x1: Math.trunc(hiX), y1: Math.trunc(hiY) }
}

/**
 * Shared implementation of the ROOM / CORRIDOR rectangle tools.
 *
 * The rectangle is the room's footprint including its 1-cell outline:
 * perimeter cells become wall, interior cells become floor. Where an edge
 * sits directly against an earlier room's wall (a '#' or 'D' cell with floor
 * behind it), that wall is reused: the new edge cell becomes floor and the
 * old wall stays the single shared wall. Corners always stay wall so the
 * layout stays closed. Existing DOOR and EXIT cells are never overwritten by
 * the outline, and the outer boundary ring is never turned into floor.
 *
 * Drawing over an old room replaces it: old walls inside the new interior are
 * cleared to floor, old interior covered by the new outline becomes wall.
 */
function placeShape(map, rect, corridor) {
  if (!map) return map
  const r = clampRect(map, rect)
  if (!r) return map
  const { x0, y0, x1, y1 } = r
  const w = x1 - x0 + 1
  const h = y1 - y0 + 1
  if (w < 2 || h < 2) return map
  const oldAt = (x, y) => (x >= 0 && y >= 0 && x < map.width && y < map.height ? map.cells[y][x] : null)

  // can the perimeter cell (x, y) reuse the wall just outside it?
  const canAbsorb = (x, y, dx, dy) => {
    const ox = x + dx
    const oy = y + dy
    if (ox < 0 || oy < 0 || ox >= map.width || oy >= map.height) return false
    const outCh = oldAt(ox, oy)
    if (outCh === 'E') return true // keep exits on the outer wall reachable
    if (outCh !== '#' && outCh !== 'D') return false
    const bx = ox + dx
    const by = oy + dy
    if (bx < 0 || by < 0 || bx >= map.width || by >= map.height) return false // outer ring: never share
    return WALKABLE.has(oldAt(bx, by))
  }

  const isCorner = (x, y) => (x === x0 || x === x1) && (y === y0 || y === y1)
  const edgeAbsorbed = (side) => {
    if (side === 'left' || side === 'right') {
      const x = side === 'left' ? x0 : x1
      const dx = side === 'left' ? -1 : 1
      for (let y = y0 + 1; y <= y1 - 1; y++) if (canAbsorb(x, y, dx, 0)) return true
      return false
    }
    const y = side === 'top' ? y0 : y1
    const dy = side === 'top' ? -1 : 1
    for (let x = x0 + 1; x <= x1 - 1; x++) if (canAbsorb(x, y, 0, dy)) return true
    return false
  }

  const innerW = x1 - x0 - 1 + (edgeAbsorbed('left') ? 1 : 0) + (edgeAbsorbed('right') ? 1 : 0)
  const innerH = y1 - y0 - 1 + (edgeAbsorbed('top') ? 1 : 0) + (edgeAbsorbed('bottom') ? 1 : 0)
  if (corridor) {
    // long thin shape allowed, but the usable floor must be at least 2 cells wide
    if (Math.min(innerW, innerH) < 2) return map
  } else if (innerW < 1 || innerH < 1) {
    return map
  }

  const next = cloneMap(map)
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const ch = oldAt(x, y)
      const border = x === 0 || y === 0 || x === map.width - 1 || y === map.height - 1
      const interior = x > x0 && x < x1 && y > y0 && y < y1
      if (interior) {
        // floor inside; keep door/exit/lift/stairs symbols
        if (ch === '#' || ch === '.') setCellChar(next, x, y, '.')
        continue
      }
      if (border) {
        // never open the outside edge; keep exits
        if (ch !== 'E') setCellChar(next, x, y, '#')
        continue
      }
      if (ch === 'D' || ch === 'E') continue // never overwrite doors/exits
      if (ch === 'L' || ch === 'S') continue // keep walkable symbols
      if (isCorner(x, y)) {
        setCellChar(next, x, y, '#')
        continue
      }
      let absorbed = false
      if (y === y0 && canAbsorb(x, y, 0, -1)) absorbed = true
      else if (y === y1 && canAbsorb(x, y, 0, 1)) absorbed = true
      else if (x === x0 && canAbsorb(x, y, -1, 0)) absorbed = true
      else if (x === x1 && canAbsorb(x, y, 1, 0)) absorbed = true
      setCellChar(next, x, y, absorbed ? '.' : '#')
    }
  }

  // seats that the outline just buried in a wall are dropped (youAreHere follows seats[0])
  const seats = seatsOf(map)
  if (seats.length > 0) {
    const kept = seats.filter((s) => {
      const ch = next.cells[s.y]?.[s.x]
      return ch && WALKABLE.has(ch) && ch !== 'E'
    })
    if (kept.length !== seats.length) setSeats(next, kept)
  }
  return next
}

/** ROOM tool: 1-cell wall outline + floor inside, reusing touching walls. */
export function placeRoom(map, rect) {
  return placeShape(map, rect, false)
}

/** CORRIDOR tool: same as ROOM but allows a long thin shape (min floor width 2). */
export function placeCorridor(map, rect) {
  return placeShape(map, rect, true)
}

// ---- grid resize ------------------------------------------------------------

function nearestWalkable(map, x, y, allowExit = false) {
  const W = map.width
  const H = map.height
  const ok = (cx, cy) => {
    const ch = map.cells[cy]?.[cx]
    return ch && WALKABLE.has(ch) && (allowExit || ch !== 'E')
  }
  for (let radius = 0; radius < Math.max(W, H); radius++) {
    let best = null
    let bestD = Infinity
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue
        const cx = x + dx
        const cy = y + dy
        if (cx < 0 || cy < 0 || cx >= W || cy >= H || !ok(cx, cy)) continue
        const d = dx * dx + dy * dy
        if (d < bestD) {
          bestD = d
          best = { x: cx, y: cy }
        }
      }
    }
    if (best) return best
  }
  return null
}

/**
 * Change the grid to newWidth x newHeight cells, scaling the drawing with it:
 * walls/floor are resampled nearest-neighbour, doors/lifts/stairs, exits and
 * seats keep their relative positions (seats snap to the nearest floor cell).
 * Returns the same map when the size is unchanged.
 */
export function resizeMap(map, newWidth, newHeight) {
  if (!map) return map
  const W = Math.max(5, Math.trunc(newWidth))
  const H = Math.max(5, Math.trunc(newHeight))
  if (W === map.width && H === map.height) return map
  const oldW = map.width
  const oldH = map.height
  const next = cloneMap(map)
  // endpoint-aligned mapping: cell 0 stays 0 and the last cell stays the last,
  // so the outer ring stays 1 cell thick and exits keep a floor neighbour
  const scaleX = (v) => Math.min(Math.max(Math.round((v * (W - 1)) / (oldW - 1)), 0), W - 1)
  const scaleY = (v) => Math.min(Math.max(Math.round((v * (H - 1)) / (oldH - 1)), 0), H - 1)
  const sampleX = (x) => Math.min(Math.max(Math.round((x * (oldW - 1)) / (W - 1)), 0), oldW - 1)
  const sampleY = (y) => Math.min(Math.max(Math.round((y * (oldH - 1)) / (H - 1)), 0), oldH - 1)

  // 1. resample walls vs walkable (all symbols become plain floor first)
  const grid = []
  for (let y = 0; y < H; y++) {
    const oy = sampleY(y)
    let row = ''
    for (let x = 0; x < W; x++) {
      const ox = sampleX(x)
      const ch = map.cells[oy][ox]
      row += ch === '#' || ch === 'E' ? '#' : '.'
    }
    grid.push(row)
  }
  // keep the outer ring closed (exits are re-placed below)
  for (let x = 0; x < W; x++) {
    grid[0] = grid[0].slice(0, x) + '#' + grid[0].slice(x + 1)
    grid[H - 1] = grid[H - 1].slice(0, x) + '#' + grid[H - 1].slice(x + 1)
  }
  for (let y = 0; y < H; y++) {
    grid[y] = '#' + grid[y].slice(1, W - 1) + '#'
  }
  next.width = W
  next.height = H
  next.cells = grid
  const put = (x, y, ch) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return
    const row = next.cells[y]
    next.cells[y] = row.slice(0, x) + ch + row.slice(x + 1)
  }

  // 2. exits (stay on the outer ring because the ring maps to the ring)
  const seenExit = new Set()
  const exits = []
  for (const e of map.exits ?? []) {
    const nx = scaleX(e.x)
    const ny = scaleY(e.y)
    const key = `${nx},${ny}`
    if (seenExit.has(key)) continue
    seenExit.add(key)
    put(nx, ny, 'E')
    exits.push({ id: e.id, x: nx, y: ny })
  }
  next.exits = exits

  // 3. doors, lifts, stairs keep their scaled positions
  for (let y = 0; y < oldH; y++) {
    const row = map.cells[y]
    for (let x = 0; x < oldW; x++) {
      const ch = row[x]
      if (ch !== 'D' && ch !== 'L' && ch !== 'S') continue
      const nx = scaleX(x)
      const ny = scaleY(y)
      if (next.cells[ny][nx] === 'E') continue
      put(nx, ny, ch)
    }
  }

  // 4. seats / youAreHere
  const scaleSeat = (s) => {
    let sx = scaleX(s.x)
    let sy = scaleY(s.y)
    const ch = next.cells[sy]?.[sx]
    if (!ch || !WALKABLE.has(ch) || ch === 'E') {
      const snapped = nearestWalkable(next, sx, sy, false) ?? nearestWalkable(next, sx, sy, true)
      if (snapped) {
        sx = snapped.x
        sy = snapped.y
      }
    }
    return { x: sx, y: sy }
  }
  const hadSeats = Array.isArray(map.seats)
  const seats = seatsOf(map)
  if (seats.length > 0) {
    const scaled = []
    for (const s of seats) {
      const ns = scaleSeat(s)
      if (scaled.some((p) => p.x === ns.x && p.y === ns.y)) continue
      scaled.push(ns)
    }
    if (hadSeats) {
      next.seats = scaled
      if (scaled.length > 0) next.youAreHere = { ...scaled[0] }
      else delete next.youAreHere
    } else if (scaled.length > 0) {
      next.youAreHere = { ...scaled[0] }
    }
  }

  // 5. assembly point outside the first exit keeps its rough relative spot
  if (next.assemblyPoint?.near) {
    const near = next.assemblyPoint.near
    next.assemblyPoint = {
      ...next.assemblyPoint,
      near: {
        x: Math.round((near.x * W) / oldW),
        y: Math.round((near.y * H) / oldH),
      },
    }
  }
  return next
}

// ---- map JSON import --------------------------------------------------------

const CELL_CHARS = new Set(['#', '.', 'D', 'E', 'L', 'S'])

/**
 * Parse and normalise map JSON text from an imported file. Returns a map
 * object or null when the text is not a usable map (wrong shape, unknown
 * cells, bad exits/seats). Pure — used by IMPORT MAP and node tests.
 */
export function parseMapJson(text) {
  let raw
  try {
    raw = typeof text === 'string' ? JSON.parse(text) : text
  } catch {
    return null
  }
  if (!raw || typeof raw !== 'object') return null
  const W = raw.width
  const H = raw.height
  if (!Number.isInteger(W) || !Number.isInteger(H) || W < 5 || H < 5 || W > 200 || H > 200) return null
  if (!Array.isArray(raw.cells) || raw.cells.length !== H) return null
  for (const row of raw.cells) {
    if (typeof row !== 'string' || row.length !== W) return null
    for (const ch of row) if (!CELL_CHARS.has(ch)) return null
  }
  const map = cloneMap(raw)
  map.width = W
  map.height = H
  map.cells = [...raw.cells]
  map.legend = { ...LEGEND }
  map.exits = []
  if (Array.isArray(raw.exits)) {
    for (const e of raw.exits) {
      if (!e || !Number.isInteger(e.x) || !Number.isInteger(e.y)) continue
      if (e.x < 0 || e.y < 0 || e.x >= W || e.y >= H) continue
      if (map.cells[e.y][e.x] !== 'E') continue
      const id = typeof e.id === 'string' && e.id.trim() ? e.id.trim() : nextFreeExitId(map.exits)
      map.exits.push({ id, x: e.x, y: e.y })
    }
  }
  if (Array.isArray(raw.seats)) {
    const seats = []
    for (const s of raw.seats) {
      if (!s || !Number.isInteger(s.x) || !Number.isInteger(s.y)) continue
      if (s.x < 0 || s.y < 0 || s.x >= W || s.y >= H) continue
      if (seats.some((p) => p.x === s.x && p.y === s.y)) continue
      if (seats.length >= MAX_SEATS) break
      seats.push({ x: s.x, y: s.y })
    }
    if (seats.length > 0) {
      map.seats = seats
      map.youAreHere = { ...seats[0] }
    } else {
      delete map.seats
    }
  }
  if (raw.youAreHere && Number.isInteger(raw.youAreHere.x) && Number.isInteger(raw.youAreHere.y)) {
    if (!map.seats) {
      map.youAreHere = { x: raw.youAreHere.x, y: raw.youAreHere.y }
    }
  }
  if (raw.buildingType && BUILDING_TYPES.includes(raw.buildingType)) {
    map.buildingType = raw.buildingType
  } else {
    delete map.buildingType
  }
  if (!map.assemblyPoint || typeof map.assemblyPoint !== 'object') {
    map.assemblyPoint = { near: { x: -2, y: -2 } }
  }
  return map
}

/**
 * A blank map: outer wall ring drawn, interior floor, no exits or seat yet.
 * Used by START FROM A BLANK GRID so a map can be drawn by hand with no photo.
 */
export function blankMap(width, height) {
  const w = Math.max(5, Math.trunc(width))
  const h = Math.max(5, Math.trunc(height))
  const cells = []
  for (let y = 0; y < h; y++) {
    let row = ''
    for (let x = 0; x < w; x++) {
      row += x === 0 || y === 0 || x === w - 1 || y === h - 1 ? '#' : '.'
    }
    cells.push(row)
  }
  return {
    width: w,
    height: h,
    cells,
    legend: { ...LEGEND },
    exits: [],
    assemblyPoint: { near: { x: -2, y: -2 } },
  }
}

/** Save the building type on the map ('auto' = let the furnisher guess). */
export function setBuildingType(map, type) {
  if (!BUILDING_TYPES.includes(type)) return map
  if ((map.buildingType ?? 'auto') === type) return map
  const next = cloneMap(map)
  next.buildingType = type
  return next
}

/** Cells on the straight line between two grid cells (Bresenham), for drag-paint. */
export function lineCells(x0, y0, x1, y1) {
  const out = []
  let x = x0
  let y = y0
  const dx = Math.abs(x1 - x0)
  const dy = -Math.abs(y1 - y0)
  const sx = x0 < x1 ? 1 : -1
  const sy = y0 < y1 ? 1 : -1
  let err = dx + dy
  for (let guard = 0; guard < 4096; guard++) {
    out.push({ x, y })
    if (x === x1 && y === y1) break
    const e2 = 2 * err
    if (e2 >= dy) {
      err += dy
      x += sx
    }
    if (e2 <= dx) {
      err += dx
      y += sy
    }
  }
  return out
}

// ---- undo / redo stack ------------------------------------------------------

export function createHistory(initialMap) {
  const initial = cloneMap(initialMap)
  return { initial, present: cloneMap(initial), past: [], future: [] }
}

export function commit(history, nextMap) {
  if (!nextMap || nextMap === history.present) return history
  return {
    initial: history.initial,
    present: nextMap,
    past: [...history.past, history.present],
    future: [],
  }
}

export function canUndo(history) {
  return history.past.length > 0
}

export function canRedo(history) {
  return history.future.length > 0
}

export function undo(history) {
  if (history.past.length === 0) return history
  return {
    initial: history.initial,
    present: history.past[history.past.length - 1],
    past: history.past.slice(0, -1),
    future: [history.present, ...history.future],
  }
}

export function redo(history) {
  if (history.future.length === 0) return history
  return {
    initial: history.initial,
    present: history.future[0],
    past: [...history.past, history.present],
    future: history.future.slice(1),
  }
}

/** RESET TO AI RESULT: back to the initial reading, stacks cleared. */
export function resetHistory(history) {
  return {
    initial: history.initial,
    present: cloneMap(history.initial),
    past: [],
    future: [],
  }
}

// ---- editor-level checks ----------------------------------------------------

/** Live validation with the shared validator; one exit counts as an error here. */
export function validateEditorMap(map) {
  const issues = validateMap(map, { twoExits: true })
  return { issues, ok: !issues.some((i) => i.level === 'error') }
}

/** The exit the drill will block for seat `seatIndex` (usual-exit BFS). */
export function blockedExitForSeat(map, seatIndex = 0) {
  const seats = seatsOf(map)
  if (seats.length === 0) return null
  const i = Math.min(Math.max(0, Math.trunc(seatIndex)), seats.length - 1)
  return findUsualExit(map, seats[i])
}
