// Pure photo-to-map geometry: turns the vision model's normalised description
// (0..1000 image coordinates) into the game's map JSON format.
// No DOM, no network, no randomness — safe to import in Node tests and on the server.
//
// Model output shape (see src/maps/readerPrompt.js):
//   { floorAreas:[{x,y,w,h,label,roomId}], doors:[{x,y}], exits:[{id,x,y,label}],
//     lifts:[{x,y}], stairs:[{x,y}], youAreHere:{x,y}|null,
//     assemblyPoint:{label}|null, confidence, warnings }
//
// Output: { map, issues: [{ level: 'error' | 'warning', message }] }

import { seatsOf } from './seats.js'

/** Grid-size tunables. Longest side ~44 cells; never above 60 x 40. */
export const GRID = {
  longSide: 44, // cells on the longest side of the plan (clamped by maxWidth / maxHeight)
  maxWidth: 60, // cells
  maxHeight: 40, // cells
  minSide: 6, // cells
  corridorWidth: 2, // cells, thin floor areas are widened to at least this
}

export const LEGEND = {
  '#': 'wall',
  '.': 'floor',
  D: 'door',
  E: 'exit',
  L: 'lift',
  S: 'stairs',
}

const WALKABLE = new Set(['.', 'D', 'E', 'L', 'S'])
const FLOOR_LIKE = new Set(['.', 'D', 'L', 'S'])
const DIRS4 = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
]
const CORRIDOR_RE = /corridor|hall(way)?|passage|lobby|walkway|aisle|foyer|vestibule|走廊|通道|过道|走道|廊|楼道/i
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi)
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

function normRect(a) {
  if (!a || typeof a !== 'object') return null
  const x = num(a.x)
  const y = num(a.y)
  const w = num(a.w)
  const h = num(a.h)
  if (x === null || y === null || w === null || h === null || w <= 0 || h <= 0) return null
  const x0 = clamp(x, 0, 1000)
  const y0 = clamp(y, 0, 1000)
  const x1 = clamp(x + w, 0, 1000)
  const y1 = clamp(y + h, 0, 1000)
  if (x1 - x0 <= 0 || y1 - y0 <= 0) return null
  const roomId =
    typeof a.roomId === 'string'
      ? a.roomId.trim()
      : typeof a.roomId === 'number' && Number.isFinite(a.roomId)
        ? String(a.roomId)
        : ''
  return {
    x0,
    y0,
    x1,
    y1,
    label: typeof a.label === 'string' ? a.label.trim() : '',
    roomId,
  }
}

function normPoint(p) {
  if (!p || typeof p !== 'object') return null
  const x = num(p.x)
  const y = num(p.y)
  if (x === null || y === null) return null
  return { x: clamp(x, 0, 1000), y: clamp(y, 0, 1000) }
}

export function chooseGrid(aspect) {
  const a = aspect > 0 ? aspect : 4 / 3
  let width
  let height
  if (a >= 1) {
    width = Math.min(GRID.maxWidth, GRID.longSide)
    height = clamp(Math.round(width / a), GRID.minSide, GRID.maxHeight)
  } else {
    height = Math.min(GRID.maxHeight, GRID.longSide)
    width = clamp(Math.round(height * a), GRID.minSide, GRID.maxWidth)
  }
  return { width, height }
}

/** Normalise a printed exit id ("A", "1", "Exit B") to a short uppercase token. */
function normExitId(raw) {
  return String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/^EXIT[\s._-]*/, '')
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 3)
}

function makeExitIds(rawExits) {
  const used = new Set()
  const ids = []
  for (const exit of rawExits) {
    // Prefer the letter/number printed on the plan when the model gave one.
    const printed = normExitId(exit?.printedId)
    let id = printed || normExitId(exit?.id)
    if (!id || used.has(id)) {
      id = ''
      for (const ch of LETTERS) {
        if (!used.has(ch)) {
          id = ch
          break
        }
      }
      if (!id) id = `X${ids.length + 1}`
    }
    used.add(id)
    ids.push(id)
  }
  return ids
}

/**
 * Letter exits A, B, C … by walking distance from the seat over floor and door
 * cells ('.' and 'D'), nearest first. Unreachable exits go last, in their
 * original order. Pure: no DOM, no state.
 *
 * @param {Array<{x:number,y:number}>} exits exit cells (aligned with the result)
 * @param {string[]|string[][]} cells row-major grid (rows of strings or char arrays)
 * @param {{x:number,y:number}} seat the "you are here" cell
 * @returns {string[]} ids aligned with `exits`
 */
export function letterExitsByDistance(exits, cells, seat) {
  const list = Array.isArray(exits) ? exits : []
  const H = Array.isArray(cells) ? cells.length : 0
  const W = H ? cells[0].length : 0
  const at = (x, y) => (typeof cells[y] === 'string' ? cells[y][x] : cells[y][x])
  const dist = new Int32Array(W * H).fill(-1)
  const queue = []
  if (
    seat &&
    Number.isInteger(seat.x) &&
    Number.isInteger(seat.y) &&
    seat.x >= 0 &&
    seat.y >= 0 &&
    seat.x < W &&
    seat.y < H
  ) {
    const k = seat.y * W + seat.x
    dist[k] = 0
    queue.push(k)
  }
  for (let head = 0; head < queue.length; head++) {
    const k = queue[head]
    const x = k % W
    const y = (k - x) / W
    for (const [dx, dy] of DIRS4) {
      const nx = x + dx
      const ny = y + dy
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue
      const nk = ny * W + nx
      if (dist[nk] !== -1) continue
      const ch = at(nx, ny)
      if (ch !== '.' && ch !== 'D') continue
      dist[nk] = dist[k] + 1
      queue.push(nk)
    }
  }
  const walkTo = (e) => {
    let best = Infinity
    for (const [dx, dy] of DIRS4) {
      const nx = e.x + dx
      const ny = e.y + dy
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue
      const d = dist[ny * W + nx]
      if (d >= 0 && d + 1 < best) best = d + 1
    }
    return best
  }
  const order = list.map((e, i) => ({ i, d: walkTo(e) }))
  order.sort((a, b) => (a.d !== b.d ? a.d - b.d : a.i - b.i))
  const ids = new Array(list.length)
  order.forEach((entry, rank) => {
    ids[entry.i] = LETTERS[rank] ?? `X${rank + 1}`
  })
  return ids
}

/**
 * Build a playable map from the model's description.
 * @param {object} modelOutput parsed JSON from the vision model
 * @param {{ aspect?: number, imageAspect?: number }} [opts]
 *   aspect: explicit grid width/height override.
 *   imageAspect: pixel width / pixel height of the source photo — the model's
 *   0..1000 coordinates are stretched over the whole image, so the plan's real
 *   aspect is (plan bbox width / height in 0..1000) × imageAspect.
 * @returns {{ map: object, issues: Array<{level:'error'|'warning', message:string}> }}
 */
export function photoToMap(modelOutput, opts = {}) {
  const out = modelOutput && typeof modelOutput === 'object' ? modelOutput : {}
  const issues = []
  const warn = (message) => issues.push({ level: 'warning', message })
  const fail = (message) => issues.push({ level: 'error', message })

  // ---- 1. read + normalise the model's description -------------------------
  const rawAreas = Array.isArray(out.floorAreas) ? out.floorAreas : []
  let areas = []
  for (const raw of rawAreas) {
    const r = normRect(raw)
    if (r) areas.push(r)
    else warn('Ignored a floor area with missing or invalid coordinates.')
  }
  if (areas.length === 0) {
    fail('No floor areas were found on the map.')
    areas = [{ x0: 0, y0: 0, x1: 1000, y1: 1000, label: 'Floor', roomId: '' }]
  }

  // Plan bounding box: the grid covers the plan itself (not the whole photo),
  // so the outer wall ring always hugs the building.
  let bx0 = Infinity
  let by0 = Infinity
  let bx1 = -Infinity
  let by1 = -Infinity
  for (const a of areas) {
    bx0 = Math.min(bx0, a.x0)
    by0 = Math.min(by0, a.y0)
    bx1 = Math.max(bx1, a.x1)
    by1 = Math.max(by1, a.y1)
  }
  const bw = bx1 - bx0
  const bh = by1 - by0
  const aspect =
    opts.aspect > 0
      ? opts.aspect
      : opts.imageAspect > 0
        ? (bw / bh) * opts.imageAspect
        : bw / bh
  const { width: W, height: H } = chooseGrid(aspect)
  const innerW = W - 2
  const innerH = H - 2

  // normalised (0..1000) -> fractional cell coordinate (inner grid starts at 1)
  const toCellFx = (nx) => 1 + ((nx - bx0) / bw) * innerW
  const toCellFy = (ny) => 1 + ((ny - by0) / bh) * innerH
  const cellDist2 = (fx, fy, cx, cy) => {
    const dx = fx - (cx + 0.5)
    const dy = fy - (cy + 0.5)
    return dx * dx + dy * dy
  }

  // ---- 2. rasterise floor areas (smallest area wins on overlap) ------------
  const owner = new Int16Array(W * H).fill(-1) // -1 none, -2 wall, >=0 area index
  const rects = areas.map((a) => {
    const cx0 = clamp(Math.floor(toCellFx(a.x0)), 1, W - 2)
    const cx1 = clamp(Math.ceil(toCellFx(a.x1)) - 1, 1, W - 2)
    const cy0 = clamp(Math.floor(toCellFy(a.y0)), 1, H - 2)
    const cy1 = clamp(Math.ceil(toCellFy(a.y1)) - 1, 1, H - 2)
    return {
      x0: cx0,
      x1: Math.max(cx0, cx1),
      y0: cy0,
      y1: Math.max(cy0, cy1),
      label: a.label,
      roomId: a.roomId,
      corridor: CORRIDOR_RE.test(a.label),
      areaNorm: (a.x1 - a.x0) * (a.y1 - a.y0),
    }
  })

  // ---- 2b. group touching pieces of one space ------------------------------
  // An L- or U-shaped space has to be described as several rectangles. Pieces
  // of one corridor (both labelled as a corridor) or pieces sharing a non-empty
  // roomId belong to one space: no wall is built between them.
  const groupOf = rects.map((_, i) => i)
  const findGroup = (i) => {
    let r = i
    while (groupOf[r] !== r) r = groupOf[r]
    while (groupOf[i] !== r) {
      const next = groupOf[i]
      groupOf[i] = r
      i = next
    }
    return r
  }
  const unionGroup = (a, b) => {
    const ra = findGroup(a)
    const rb = findGroup(b)
    if (ra !== rb) groupOf[rb] = ra
  }
  const rectsTouch = (a, b) =>
    a.x0 <= b.x1 + 1 && b.x0 <= a.x1 + 1 && a.y0 <= b.y1 + 1 && b.y0 <= a.y1 + 1
  const groupTouching = () => {
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        if (!rectsTouch(rects[i], rects[j])) continue
        const bothCorridors = rects[i].corridor && rects[j].corridor
        const sharedRoomId =
          rects[i].roomId !== '' && rects[i].roomId === rects[j].roomId
        if (bothCorridors || sharedRoomId) unionGroup(i, j)
      }
    }
  }
  groupTouching()

  // Overlap is measured on the model's rectangles (touching edges are normal).
  // Pieces of the same space are expected to overlap a little at their corners.
  let overlapped = false
  for (let i = 0; i < areas.length && !overlapped; i++) {
    for (let j = i + 1; j < areas.length; j++) {
      if (findGroup(i) === findGroup(j)) continue
      const ix = Math.min(areas[i].x1, areas[j].x1) - Math.max(areas[i].x0, areas[j].x0)
      const iy = Math.min(areas[i].y1, areas[j].y1) - Math.max(areas[i].y0, areas[j].y0)
      if (ix > 2 && iy > 2) {
        overlapped = true
        break
      }
    }
  }
  if (overlapped) {
    warn('Some floor areas overlap; where they overlap the smaller area was kept.')
  }

  const order = rects.map((_, i) => i).sort((i, j) => rects[i].areaNorm - rects[j].areaNorm)
  for (const i of order) {
    const r = rects[i]
    for (let y = r.y0; y <= r.y1; y++) {
      for (let x = r.x0; x <= r.x1; x++) {
        const k = y * W + x
        if (owner[k] === -1) owner[k] = i
      }
    }
  }

  // ---- 3. widen thin floor areas / corridors to at least 2 cells -----------
  // Free cells are preferred; if none, a cell can be taken from a larger
  // non-corridor area (rooms can afford to lose a row/column).
  const rectCells = (o) => (rects[o].x1 - rects[o].x0 + 1) * (rects[o].y1 - rects[o].y0 + 1)
  const canTake = (x, y, id) => {
    const o = owner[y * W + x]
    if (o === -1 || o === id) return true
    return !rects[o].corridor && rectCells(o) > 4
  }
  const take = (x, y, id) => {
    owner[y * W + x] = id
  }
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i]
    let changed = false
    const want = GRID.corridorWidth
    const canLeft = () => {
      if (r.x0 - 1 < 1) return false
      for (let y = r.y0; y <= r.y1; y++) if (!canTake(r.x0 - 1, y, i)) return false
      return true
    }
    const canRight = () => {
      if (r.x1 + 1 > W - 2) return false
      for (let y = r.y0; y <= r.y1; y++) if (!canTake(r.x1 + 1, y, i)) return false
      return true
    }
    const canUp = () => {
      if (r.y0 - 1 < 1) return false
      for (let x = r.x0; x <= r.x1; x++) if (!canTake(x, r.y0 - 1, i)) return false
      return true
    }
    const canDown = () => {
      if (r.y1 + 1 > H - 2) return false
      for (let x = r.x0; x <= r.x1; x++) if (!canTake(x, r.y1 + 1, i)) return false
      return true
    }
    while (r.x1 - r.x0 + 1 < want) {
      if (canLeft()) {
        r.x0 -= 1
        for (let y = r.y0; y <= r.y1; y++) take(r.x0, y, i)
        changed = true
      } else if (canRight()) {
        r.x1 += 1
        for (let y = r.y0; y <= r.y1; y++) take(r.x1, y, i)
        changed = true
      } else break
    }
    while (r.y1 - r.y0 + 1 < want) {
      if (canUp()) {
        r.y0 -= 1
        for (let x = r.x0; x <= r.x1; x++) take(x, r.y0, i)
        changed = true
      } else if (canDown()) {
        r.y1 += 1
        for (let x = r.x0; x <= r.x1; x++) take(x, r.y1, i)
        changed = true
      } else break
    }
    if (changed) {
      warn(
        `Widened a thin floor area${r.label ? ` ("${r.label}")` : ''} to at least ${want} cells.`,
      )
    }
  }
  // widening may have closed a small gap between pieces of the same space
  groupTouching()

  // ---- 4. chars: floor / wall, then a 1-cell wall between different areas --
  const chars = Array.from({ length: H }, () => new Array(W).fill('#'))
  const cellCount = new Array(rects.length).fill(0)
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const o = owner[y * W + x]
      if (o >= 0) {
        chars[y][x] = '.'
        cellCount[o]++
      }
    }
  }

  const conversions = new Set()
  const considerBoundary = (x, y, nx, ny) => {
    const a = owner[y * W + x]
    const b = owner[ny * W + nx]
    if (a < 0 || b < 0 || a === b) return
    // pieces of one space (same group) are never walled off from each other
    if (findGroup(a) === findGroup(b)) return
    // keep corridors whole; otherwise the larger area gives up the boundary cell
    let convertA
    if (rects[a].corridor !== rects[b].corridor) convertA = !rects[a].corridor
    else if (cellCount[a] !== cellCount[b]) convertA = cellCount[a] > cellCount[b]
    else convertA = a > b
    const cx = convertA ? x : nx
    const cy = convertA ? y : ny
    conversions.add(cy * W + cx)
  }
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (x + 1 < W - 1) considerBoundary(x, y, x + 1, y)
      if (y + 1 < H - 1) considerBoundary(x, y, x, y + 1)
    }
  }
  // never wipe a whole area out — skip its conversions if it would vanish
  const lost = new Array(rects.length).fill(0)
  for (const k of conversions) lost[owner[k]]++
  const vanished = new Set()
  for (let i = 0; i < rects.length; i++) {
    if (lost[i] > 0 && lost[i] >= cellCount[i]) vanished.add(i)
  }
  for (const k of conversions) {
    const o = owner[k]
    if (vanished.has(o)) continue
    owner[k] = -2
    chars[Math.floor(k / W)][k % W] = '#'
  }
  for (const i of vanished) {
    warn(
      `Floor area${rects[i].label ? ` "${rects[i].label}"` : ''} is too thin to separate from its neighbour with a wall.`,
    )
  }

  // ---- 5. doors: snap to a wall cell between two different floor areas -----
  const rawDoors = Array.isArray(out.doors) ? out.doors : []
  const doorCells = new Set()
  for (const raw of rawDoors) {
    const p = normPoint(raw)
    if (!p) {
      warn('Ignored a door with missing or invalid coordinates.')
      continue
    }
    const fx = toCellFx(p.x)
    const fy = toCellFy(p.y)
    // Spaces whose model rectangle touches this door point: a door symbol on a
    // wall belongs to the two spaces on either side of that wall, so wall cells
    // between those spaces win over other nearby walls (e.g. a corner next door).
    const touchedGroups = new Set()
    for (let i = 0; i < areas.length; i++) {
      const a = areas[i]
      const tol = 8
      if (p.x >= a.x0 - tol && p.x <= a.x1 + tol && p.y >= a.y0 - tol && p.y <= a.y1 + tol) {
        touchedGroups.add(findGroup(i))
      }
    }
    let best = null
    let bestD = Infinity
    let preferred = null
    let preferredD = Infinity
    let fallback = null
    let fallbackD = Infinity
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        if (chars[y][x] !== '#') continue
        const owners = new Set()
        let floorNeighbors = 0
        for (const [dx, dy] of DIRS4) {
          const o = owner[(y + dy) * W + (x + dx)]
          if (o >= 0) {
            owners.add(findGroup(o))
            floorNeighbors++
          } else if (chars[y + dy][x + dx] === 'D') {
            floorNeighbors++
          }
        }
        if (floorNeighbors === 0) continue
        const d = cellDist2(fx, fy, x, y)
        if (owners.size >= 2) {
          if (d < bestD) {
            bestD = d
            best = { x, y }
          }
          if (touchedGroups.size > 0 && [...owners].every((o) => touchedGroups.has(o))) {
            if (d < preferredD) {
              preferredD = d
              preferred = { x, y }
            }
          }
        } else if (d < fallbackD) {
          fallbackD = d
          fallback = { x, y }
        }
      }
    }
    if (preferred) best = preferred
    if (!best) {
      if (fallback && fallbackD <= 9) {
        // door symbol sat against a single room wall: accept a nearby wall cell
        best = fallback
      } else {
        warn('A door could not be placed on a wall between two floor areas and was skipped.')
        continue
      }
    }
    const k = best.y * W + best.x
    if (doorCells.has(k)) continue
    doorCells.add(k)
    chars[best.y][best.x] = 'D'
  }

  // ---- 6. exits: snap to the nearest cell on the outer boundary ------------
  const rawExits = Array.isArray(out.exits) ? out.exits.filter((e) => normPoint(e)) : []
  if (rawExits.length !== (Array.isArray(out.exits) ? out.exits.length : 0)) {
    warn('Ignored an exit with missing or invalid coordinates.')
  }
  // Printed IDs win when the model found at least one. Otherwise the exits are
  // lettered A, B, C … by walking distance from the seat once the seat is known.
  const anyPrintedId = rawExits.some((e) => normExitId(e?.printedId))
  const exitIds = anyPrintedId
    ? makeExitIds(rawExits)
    : rawExits.map((_, i) => LETTERS[i] ?? `X${i + 1}`)
  const exits = []
  const exitCells = new Set()
  const isFloorish = (x, y) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return false
    return FLOOR_LIKE.has(chars[y][x])
  }
  for (let i = 0; i < rawExits.length; i++) {
    const p = normPoint(rawExits[i])
    const fx = toCellFx(p.x)
    const fy = toCellFy(p.y)
    let best = null
    let bestD = Infinity
    for (let x = 0; x < W; x++) {
      for (const y of [0, H - 1]) {
        if (chars[y][x] === 'E') continue
        let adjacent = false
        for (const [dx, dy] of DIRS4) if (isFloorish(x + dx, y + dy)) adjacent = true
        if (!adjacent) continue
        const d = cellDist2(fx, fy, x, y)
        if (d < bestD) {
          bestD = d
          best = { x, y }
        }
      }
    }
    for (let y = 1; y < H - 1; y++) {
      for (const x of [0, W - 1]) {
        if (chars[y][x] === 'E') continue
        let adjacent = false
        for (const [dx, dy] of DIRS4) if (isFloorish(x + dx, y + dy)) adjacent = true
        if (!adjacent) continue
        const d = cellDist2(fx, fy, x, y)
        if (d < bestD) {
          bestD = d
          best = { x, y }
        }
      }
    }
    if (!best) {
      warn(`Exit ${exitIds[i]} could not be placed on the outer wall and was dropped.`)
      continue
    }
    chars[best.y][best.x] = 'E'
    exitCells.add(best.y * W + best.x)
    exits.push({ id: exitIds[i], x: best.x, y: best.y })
  }

  // ---- 7. lifts and stairs: nearest floor cell inside a floor area ---------
  const placeSymbol = (rawList, symbol, kind) => {
    if (!Array.isArray(rawList)) return
    for (const raw of rawList) {
      const p = normPoint(raw)
      if (!p) {
        warn(`Ignored a ${kind} with missing or invalid coordinates.`)
        continue
      }
      const fx = toCellFx(p.x)
      const fy = toCellFy(p.y)
      let best = null
      let bestD = Infinity
      for (let y = 1; y < H - 1; y++) {
        for (let x = 1; x < W - 1; x++) {
          if (chars[y][x] !== '.') continue
          const d = cellDist2(fx, fy, x, y)
          if (d < bestD) {
            bestD = d
            best = { x, y }
          }
        }
      }
      if (!best) {
        warn(`A ${kind} could not be placed on a floor cell and was skipped.`)
        continue
      }
      chars[best.y][best.x] = symbol
    }
  }
  placeSymbol(out.lifts, 'L', 'lift')
  placeSymbol(out.stairs, 'S', 'stairs')

  // ---- 8. the seat (you are here) ------------------------------------------
  const isSeatCell = (x, y) => WALKABLE.has(chars[y][x]) && chars[y][x] !== 'E'
  const nearestSeat = (fx, fy, allowExit = false) => {
    let best = null
    let bestD = Infinity
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const ch = chars[y][x]
        if (!WALKABLE.has(ch)) continue
        if (!allowExit && ch === 'E') continue
        const d = cellDist2(fx, fy, x, y)
        if (d < bestD) {
          bestD = d
          best = { x, y }
        }
      }
    }
    return best
  }
  let youAreHere = null
  const here = normPoint(out.youAreHere)
  if (here) {
    const fx = toCellFx(here.x)
    const fy = toCellFy(here.y)
    const cx = clamp(Math.floor(fx), 1, W - 2)
    const cy = clamp(Math.floor(fy), 1, H - 2)
    if (isSeatCell(cx, cy)) {
      youAreHere = { x: cx, y: cy }
    } else {
      youAreHere = nearestSeat(fx, fy) ?? nearestSeat(fx, fy, true)
      if (youAreHere) {
        warn('The "you are here" marker was in a wall; the seat was moved to the nearest floor cell.')
      }
    }
  } else {
    // centre of the largest floor area (by rasterised cell count)
    let largest = 0
    for (let i = 1; i < rects.length; i++) {
      if (cellCount[i] > cellCount[largest]) largest = i
    }
    const r = rects[largest]
    const fx = (r.x0 + r.x1 + 1) / 2
    const fy = (r.y0 + r.y1 + 1) / 2
    youAreHere = nearestSeat(fx, fy) ?? nearestSeat(fx, fy, true)
    // The largest room's centre might be cut off (e.g. a doorway was not read).
    // If it cannot reach two exits but another floor cell can, seat the player there.
    let seatMoved = false
    if (youAreHere && exits.length >= 2) {
      const reachCount = new Int16Array(W * H)
      for (const e of exits) {
        const seen = new Uint8Array(W * H)
        const queue = [e.y * W + e.x]
        seen[queue[0]] = 1
        for (let head = 0; head < queue.length; head++) {
          const k = queue[head]
          const x = k % W
          const y = (k - x) / W
          for (const [dx, dy] of DIRS4) {
            const nx = x + dx
            const ny = y + dy
            if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue
            const nk = ny * W + nx
            if (seen[nk] || !WALKABLE.has(chars[ny][nx])) continue
            seen[nk] = 1
            queue.push(nk)
          }
        }
        for (let k = 0; k < W * H; k++) if (seen[k]) reachCount[k]++
      }
      const baseK = youAreHere.y * W + youAreHere.x
      if (reachCount[baseK] < 2) {
        const largestGroup = findGroup(largest)
        let inRoom = null
        let inRoomD = Infinity
        let anywhere = null
        let anywhereD = Infinity
        for (let y = 1; y < H - 1; y++) {
          for (let x = 1; x < W - 1; x++) {
            if (!isSeatCell(x, y)) continue
            const k = y * W + x
            if (reachCount[k] < 2) continue
            const d = cellDist2(fx, fy, x, y)
            if (d < anywhereD) {
              anywhereD = d
              anywhere = { x, y }
            }
            const o = owner[k]
            if (o >= 0 && findGroup(o) === largestGroup && d < inRoomD) {
              inRoomD = d
              inRoom = { x, y }
            }
          }
        }
        const pick = inRoom ?? anywhere
        if (pick) {
          youAreHere = pick
          seatMoved = true
        }
      }
    }
    warn(
      seatMoved
        ? 'No "you are here" marker was found; the centre of the largest room could not reach two exits, so the seat was moved to a cell that can.'
        : 'No "you are here" marker was found; the seat was placed at the centre of the largest room.',
    )
  }

  // ---- 8b. exit letters without printed IDs: nearest walk from the seat ---
  if (!anyPrintedId && exits.length > 0) {
    const ids = letterExitsByDistance(exits, chars, youAreHere)
    for (let i = 0; i < exits.length; i++) exits[i].id = ids[i]
    exits.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  }

  // ---- 9. assembly point: just outside the first exit ----------------------
  let assemblyNear = { x: -2, y: -2 }
  if (exits.length > 0) {
    const e = exits[0]
    if (e.y === 0) assemblyNear = { x: e.x, y: -2 }
    else if (e.y === H - 1) assemblyNear = { x: e.x, y: H + 1 }
    else if (e.x === 0) assemblyNear = { x: -2, y: e.y }
    else assemblyNear = { x: W + 1, y: e.y }
  }

  // ---- 10. validation -------------------------------------------------------
  const map = {
    width: W,
    height: H,
    cells: chars.map((row) => row.join('')),
    legend: { ...LEGEND },
    exits,
    youAreHere: youAreHere ?? { x: 1, y: 1 },
    assemblyPoint: { near: assemblyNear },
  }
  issues.push(...validateMap(map))

  // model's own notes, carried through for the preview
  if (Array.isArray(out.warnings)) {
    for (const w of out.warnings) {
      const text = typeof w === 'string' ? w.trim() : ''
      if (text) warn(text)
    }
  }

  return { map, issues }
}

/**
 * The shared map validator — used by the photo builder and by the editor's
 * live check after every edit. Works on any map JSON (optional `seats`).
 *
 * Checks: closed outer wall (only wall or exit on the border), at least one
 * seat on a floor cell, exits present, every exit reachable from every seat.
 * Single-seat maps keep the original wording ("your seat").
 *
 * @param {object} map
 * @param {{ twoExits?: boolean }} [opts] twoExits: one exit becomes an error
 * @returns {Array<{level:'error'|'warning', message:string}>}
 */
export function validateMap(map, opts = {}) {
  const issues = []
  const err = (message) => issues.push({ level: 'error', message })
  const warn = (message) => issues.push({ level: 'warning', message })
  if (!map || !Array.isArray(map.cells)) {
    err('The map has no grid.')
    return issues
  }
  const W = map.width
  const H = map.height
  const cells = map.cells
  if (cells.length !== H || cells.some((row) => typeof row !== 'string' || row.length !== W)) {
    err('The map grid is not a rectangle of width x height.')
    return issues
  }

  // ---- outer wall closed except at exits -----------------------------------
  let closed = true
  for (let x = 0; x < W; x++) {
    for (const y of [0, H - 1]) {
      const ch = cells[y][x]
      if (ch !== '#' && ch !== 'E') closed = false
    }
  }
  for (let y = 1; y < H - 1; y++) {
    for (const x of [0, W - 1]) {
      const ch = cells[y][x]
      if (ch !== '#' && ch !== 'E') closed = false
    }
  }
  if (!closed) err('The building is not closed to the outside except at exits.')

  // ---- exits -----------------------------------------------------------------
  const exits = Array.isArray(map.exits) ? map.exits : []
  if (exits.length === 0) err('No exits were found on the map.')
  else if (exits.length === 1) {
    if (opts.twoExits) err('A drill needs at least two exits.')
    else warn('Only one exit was found; a drill needs a second way out.')
  }
  for (const e of exits) {
    const onGrid = Number.isInteger(e.x) && Number.isInteger(e.y) && e.x >= 0 && e.y >= 0 && e.x < W && e.y < H
    if (!onGrid || cells[e.y][e.x] !== 'E') {
      err(`Exit ${e.id} is not on an exit cell.`)
      continue
    }
    const onBorder = e.x === 0 || e.y === 0 || e.x === W - 1 || e.y === H - 1
    if (!onBorder) warn(`Exit ${e.id} is not on the outer wall.`)
  }

  // ---- seats -----------------------------------------------------------------
  const seats = seatsOf(map)
  const multi = seats.length > 1
  if (seats.length === 0) err('The map needs at least one seat.')
  const seatOk = []
  seats.forEach((seat, i) => {
    const x = seat.x
    const y = seat.y
    const onFloor =
      Number.isInteger(x) &&
      Number.isInteger(y) &&
      x >= 0 &&
      y >= 0 &&
      x < W &&
      y < H &&
      WALKABLE.has(cells[y][x]) &&
      cells[y][x] !== 'E'
    seatOk.push(onFloor)
    if (!onFloor) {
      err(multi ? `Seat ${i + 1} is not on a floor cell.` : 'Your seat could not be placed on a floor cell.')
    }
  })

  // ---- reachability: every exit reachable from every seat -------------------
  seats.forEach((seat, i) => {
    if (!seatOk[i]) return
    const from = multi ? `Seat ${i + 1}` : 'your seat'
    const reach = new Uint8Array(W * H)
    const queue = [seat.y * W + seat.x]
    reach[queue[0]] = 1
    for (let head = 0; head < queue.length; head++) {
      const k = queue[head]
      const x = k % W
      const y = (k - x) / W
      for (const [dx, dy] of DIRS4) {
        const nx = x + dx
        const ny = y + dy
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue
        const nk = ny * W + nx
        if (reach[nk] || !WALKABLE.has(cells[ny][nx])) continue
        reach[nk] = 1
        queue.push(nk)
      }
    }
    for (const e of exits) {
      if (Number.isInteger(e.x) && Number.isInteger(e.y) && e.x >= 0 && e.y >= 0 && e.x < W && e.y < H) {
        if (!reach[e.y * W + e.x]) err(`Exit ${e.id} is not reachable from ${from}.`)
      }
    }
    let unreachableFloor = false
    for (let y = 1; y < H - 1 && !unreachableFloor; y++) {
      for (let x = 1; x < W - 1; x++) {
        if (WALKABLE.has(cells[y][x]) && cells[y][x] !== 'E' && !reach[y * W + x]) {
          unreachableFloor = true
          break
        }
      }
    }
    if (unreachableFloor) warn(`Some floor area is not reachable from ${from}.`)
  })

  return issues
}

export default photoToMap
