// Best evacuation route for the debrief: A* from the player's seat to any exit
// that is NOT the blocked usual exit, then outdoors to the assembly point.
// Pure — no DOM, no Three.js, node-testable.
//
// Walkable cells: '.', 'D', 'E', 'L', 'S' (doors passable, furniture and walls
// blocked, the blocked usual exit excluded). Outdoors: the walkable outdoor
// margin (fence ring solid), using outside.js.

import { OUTSIDE, PLAYER } from './constants.js'
import { isOutdoorWalkable } from './outside.js'

const WALKABLE = new Set(['.', 'D', 'E', 'L', 'S'])
const NEIGHBOURS = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
]

/** True when a building cell can be walked on by the best-route search. */
export function isRouteCell(map, x, y, blocked = null, blockedExit = null) {
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return false
  if (blockedExit && x === blockedExit.x && y === blockedExit.y) return false
  if (blocked && blocked[y * map.width + x]) return false
  return WALKABLE.has(map.cells[y][x])
}

function passable(map, x, y, blocked, blockedExit, margin) {
  if (x >= 0 && y >= 0 && x < map.width && y < map.height) {
    return isRouteCell(map, x, y, blocked, blockedExit)
  }
  return isOutdoorWalkable(map, x, y, margin)
}

/** Minimal binary heap keyed by f; ties break by insertion order (deterministic). */
function createHeap() {
  const items = []
  let seq = 0
  const less = (a, b) => (a.f !== b.f ? a.f < b.f : a.seq < b.seq)
  return {
    get size() {
      return items.length
    },
    push(node) {
      node.seq = seq++
      items.push(node)
      let i = items.length - 1
      while (i > 0) {
        const p = (i - 1) >> 1
        if (!less(items[i], items[p])) break
        const t = items[i]
        items[i] = items[p]
        items[p] = t
        i = p
      }
    },
    pop() {
      const top = items[0]
      const last = items.pop()
      if (items.length > 0) {
        items[0] = last
        let i = 0
        for (;;) {
          const l = i * 2 + 1
          const r = l + 1
          let m = i
          if (l < items.length && less(items[l], items[m])) m = l
          if (r < items.length && less(items[r], items[m])) m = r
          if (m === i) break
          const t = items[i]
          items[i] = items[m]
          items[m] = t
          i = m
        }
      }
      return top
    },
  }
}

/**
 * Find the shortest valid escape route.
 *
 * @param map          map JSON (cells, exits, youAreHere)
 * @param options.from         start cell { x, y } (default map.youAreHere)
 * @param options.blockedExitId id of the blocked usual exit (never used)
 * @param options.blocked      optional furniture mask (Uint8Array, 1 = blocked)
 * @param options.assembly     assembly point { x, y } in outdoor cell coords
 * @param options.margin       outdoor margin (default OUTSIDE.margin)
 * @param options.speed        walking speed in cells/s (default PLAYER.speed)
 * @returns null when no route exists, else {
 *   path: [{x,y}, ...],       // seat cell .. assembly cell
 *   lengthCells,              // steps = path.length - 1
 *   walkingTime,              // seconds at `speed`
 *   exit: { id, x, y } | null // the exit the route leaves the building by
 * }
 */
export function findBestRoute(
  map,
  {
    from = map?.youAreHere,
    blockedExitId = null,
    blocked = null,
    assembly = null,
    margin = OUTSIDE.margin,
    speed = PLAYER.speed,
  } = {},
) {
  if (!map || !from || !assembly) return null
  const blockedExit = (map.exits ?? []).find((e) => e.id === blockedExitId) ?? null

  const minX = -margin
  const maxX = map.width - 1 + margin
  const minY = -margin
  const maxY = map.height - 1 + margin
  const W = maxX - minX + 1
  const H = maxY - minY + 1
  const idx = (x, y) => (y - minY) * W + (x - minX)

  const startX = Math.floor(from.x)
  const startY = Math.floor(from.y)
  const goalX = Math.floor(assembly.x)
  const goalY = Math.floor(assembly.y)
  if (!passable(map, startX, startY, blocked, blockedExit, margin)) return null
  if (!passable(map, goalX, goalY, blocked, blockedExit, margin)) return null

  const size = W * H
  const g = new Float64Array(size).fill(Infinity)
  const came = new Int32Array(size).fill(-1)
  const closed = new Uint8Array(size)
  const heap = createHeap()

  const h = (x, y) => Math.abs(x - goalX) + Math.abs(y - goalY)
  const startI = idx(startX, startY)
  const goalI = idx(goalX, goalY)
  g[startI] = 0
  heap.push({ f: h(startX, startY), x: startX, y: startY, i: startI })

  let found = false
  while (heap.size > 0) {
    const cur = heap.pop()
    if (closed[cur.i]) continue
    closed[cur.i] = 1
    if (cur.i === goalI) {
      found = true
      break
    }
    for (const [dx, dy] of NEIGHBOURS) {
      const nx = cur.x + dx
      const ny = cur.y + dy
      if (nx < minX || nx > maxX || ny < minY || ny > maxY) continue
      if (!passable(map, nx, ny, blocked, blockedExit, margin)) continue
      const ni = idx(nx, ny)
      if (closed[ni]) continue
      const ng = g[cur.i] + 1
      if (ng < g[ni]) {
        g[ni] = ng
        came[ni] = cur.i
        heap.push({ f: ng + h(nx, ny), x: nx, y: ny, i: ni })
      }
    }
  }
  if (!found) return null

  // Rebuild the path from goal back to start, then reverse.
  const path = []
  let i = goalI
  while (i !== -1) {
    const x = (i % W) + minX
    const y = Math.floor(i / W) + minY
    path.push({ x, y })
    if (i === startI) break
    i = came[i]
  }
  path.reverse()

  // The exit the route leaves the building by: the last exit cell on the path
  // followed by an outdoor cell.
  const exits = map.exits ?? []
  let exit = null
  for (let k = 0; k < path.length - 1; k++) {
    const c = path[k]
    if (c.x < 0 || c.y < 0 || c.x >= map.width || c.y >= map.height) continue
    if (map.cells[c.y][c.x] !== 'E') continue
    const n = path[k + 1]
    const nOutside = n.x < 0 || n.y < 0 || n.x >= map.width || n.y >= map.height
    if (!nOutside) continue
    exit = exits.find((e) => e.x === c.x && e.y === c.y) ?? null
  }

  const lengthCells = Math.max(0, path.length - 1)
  return {
    path,
    lengthCells,
    walkingTime: speed > 0 ? lengthCells / speed : Infinity,
    exit: exit ? { id: exit.id, x: exit.x, y: exit.y } : null,
  }
}
