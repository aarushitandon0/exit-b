// Building graph analysis (mechanics 5): pure, deterministic, node-testable.
//
// The floor is a graph: walkable cells (floor, door, lift, stairs, exits;
// furniture and walls blocked) joined by 4-neighbour edges. Multi-source BFS
// from the exits gives the "safety distance" (cells to the nearest exit) for
// every cell. Removing each exit in turn shows which exit the floor depends on
// most (the CRITICAL exit), plus dead-end corridors, single-exit zones and the
// farthest point. Simplified teaching model: distances are in CELLS only and
// no building-code numbers are used. Thresholds and strings live in ANALYSIS
// (constants.js).

import { ANALYSIS } from './constants.js'

const WALKABLE = new Set(['.', 'D', 'E', 'L', 'S'])
const NEIGHBOURS = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
]

const round1 = (v) => Math.round(v * 10) / 10
const roundPct = (v) => Math.round(v)

/**
 * Analyse the building graph.
 *
 * @param map      map JSON (cells, exits, width, height)
 * @param options.blocked  optional Uint8Array furniture mask (1 = blocked cell)
 * @returns plain object with exit reports, critical exit, farthest point, dead
 *          ends, single-exit zones, per-cell safety distance, and findings.
 */
export function analyzeBuilding(map, { blocked = null } = {}) {
  const W = map.width
  const H = map.height
  const N = W * H
  const cells = map.cells
  const F = ANALYSIS.findings
  const S = ANALYSIS.strings.findings

  const inBounds = (x, y) => x >= 0 && y >= 0 && x < W && y < H
  const isBlocked = (x, y) => blocked !== null && blocked[y * W + x] === 1
  const walkable = (x, y) =>
    inBounds(x, y) && WALKABLE.has(cells[y][x]) && !isBlocked(x, y)

  const exits = (map.exits ?? []).filter((e) => e && inBounds(e.x, e.y))

  // ---- BFS helpers ---------------------------------------------------------
  // `indices` are the active exits: only their cells count as exits. Exit cells
  // that are not in `indices` (a removed exit) are treated like walls.
  const bfs = (indices) => {
    const dist = new Int32Array(N).fill(-1)
    const activeExit = new Uint8Array(N)
    for (const k of indices) activeExit[exits[k].y * W + exits[k].x] = 1
    const queue = new Int32Array(N)
    let head = 0
    let tail = 0
    for (const k of indices) {
      const e = exits[k]
      const i = e.y * W + e.x
      if (dist[i] !== -1) continue
      dist[i] = 0
      queue[tail++] = i
    }
    while (head < tail) {
      const i = queue[head++]
      const x = i % W
      const y = (i - x) / W
      const d = dist[i] + 1
      for (let n = 0; n < 4; n++) {
        const nx = x + NEIGHBOURS[n][0]
        const ny = y + NEIGHBOURS[n][1]
        if (!walkable(nx, ny)) continue
        const j = ny * W + nx
        if (dist[j] !== -1) continue
        if (cells[ny][nx] === 'E' && !activeExit[j]) continue // removed exit = wall
        dist[j] = d
        queue[tail++] = j
      }
    }
    return dist
  }

  // ---- no exits: nothing to analyse ---------------------------------------
  if (exits.length === 0) {
    return {
      exits: [],
      exitCount: 0,
      criticalExit: null,
      criticalExitId: null,
      averageDistance: 0,
      maxDistance: 0,
      farthest: null,
      deadEnds: [],
      singleExitZones: [],
      floorCells: 0,
      unreachableCells: 0,
      safetyDistance: new Int32Array(N).fill(-1),
      nearestExit: new Int16Array(N).fill(-1),
      findings: [ANALYSIS.strings.noExits],
    }
  }

  const allIndices = exits.map((_, k) => k)
  const single = exits.map((_, k) => bfs([k])) // distance to exit k alone
  const without = exits.map((_, k) => bfs(allIndices.filter((j) => j !== k)))

  // ---- baseline safety distance + nearest exit per cell --------------------
  const nearestDist = new Int32Array(N).fill(-1)
  const nearestExit = new Int16Array(N).fill(-1)
  for (let k = 0; k < exits.length; k++) {
    const i = exits[k].y * W + exits[k].x
    nearestDist[i] = 0
    nearestExit[i] = k
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x
      if (!walkable(x, y) || cells[y][x] === 'E') continue
      let best = -1
      let bestK = -1
      for (let k = 0; k < exits.length; k++) {
        const d = single[k][i]
        if (d < 0) continue
        if (best < 0 || d < best) {
          best = d
          bestK = k
        }
      }
      nearestDist[i] = best
      nearestExit[i] = bestK
    }
  }

  // floor cells = walkable non-exit cells (doors, lifts, stairs count as floor)
  let floorCells = 0
  let reachable = 0
  let sumBase = 0
  let maxBase = -1
  let farIndex = -1
  const served = new Array(exits.length).fill(0)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x
      if (!walkable(x, y) || cells[y][x] === 'E') continue
      floorCells += 1
      const d = nearestDist[i]
      if (d < 0) continue
      reachable += 1
      sumBase += d
      served[nearestExit[i]] += 1
      if (d > maxBase) {
        maxBase = d
        farIndex = i
      }
    }
  }
  const meanBase = reachable > 0 ? sumBase / reachable : 0

  // ---- exit removal: load, mean / max increase, cells cut off --------------
  const exitReports = exits.map((e, k) => {
    let unreachable = 0
    let sumDelta = 0
    let maxDelta = 0
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x
        if (!walkable(x, y) || cells[y][x] === 'E') continue
        const base = nearestDist[i]
        if (base < 0) continue
        const d2 = without[k][i]
        if (d2 < 0) {
          unreachable += 1
          continue
        }
        const delta = d2 - base
        sumDelta += delta
        if (delta > maxDelta) maxDelta = delta
      }
    }
    const meanIncrease = unreachable > 0 ? Infinity : reachable > 0 ? sumDelta / reachable : 0
    const maxIncrease = unreachable > 0 ? Infinity : maxDelta
    const load = reachable > 0 ? served[k] / reachable : 0
    const growthPct =
      Number.isFinite(meanIncrease) && meanBase > 0 ? (meanIncrease / meanBase) * 100 : 0
    return {
      id: e.id,
      x: e.x,
      y: e.y,
      load,
      servedCells: served[k],
      meanIncrease,
      maxIncrease,
      growthPct,
      unreachable,
    }
  })

  // CRITICAL exit: the one whose loss raises the mean safety distance most
  // (tie-break: maximum increase, then cells cut off, then exit order).
  let critical = null
  for (const rep of exitReports) {
    if (critical === null) {
      critical = rep
      continue
    }
    const better =
      rep.meanIncrease > critical.meanIncrease ||
      (rep.meanIncrease === critical.meanIncrease && rep.maxIncrease > critical.maxIncrease) ||
      (rep.meanIncrease === critical.meanIncrease &&
        rep.maxIncrease === critical.maxIncrease &&
        rep.unreachable > critical.unreachable)
    if (better) critical = rep
  }

  // ---- dead-end corridors ---------------------------------------------------
  // A dead-end chain starts at a floor cell with at most one walkable
  // neighbour and follows degree-2 cells until a junction or an exit. It is
  // reported when it does not reach an exit within deadEnd.minDistanceToExit.
  const degree = (x, y) => {
    let n = 0
    for (let d = 0; d < 4; d++) {
      if (walkable(x + NEIGHBOURS[d][0], y + NEIGHBOURS[d][1])) n += 1
    }
    return n
  }
  const deadEnds = []
  const DE = F.deadEnd
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!walkable(x, y) || cells[y][x] === 'E') continue
      if (degree(x, y) > 1) continue
      let length = 1
      let prev = -1
      let cur = y * W + x
      let reachedExit = false
      while (length <= DE.maxChainCells) {
        const cx = cur % W
        const cy = (cur - cx) / W
        let next = -1
        let choices = 0
        let nextIsExit = false
        for (let d = 0; d < 4; d++) {
          const nx = cx + NEIGHBOURS[d][0]
          const ny = cy + NEIGHBOURS[d][1]
          if (!walkable(nx, ny)) continue
          const j = ny * W + nx
          if (j === prev) continue
          choices += 1
          next = j
          nextIsExit = cells[ny][nx] === 'E'
        }
        if (choices !== 1) break // junction (or the chain just ends)
        if (nextIsExit) {
          reachedExit = true
          break
        }
        prev = cur
        cur = next
        length += 1
      }
      if (reachedExit) continue
      const tipDist = nearestDist[y * W + x]
      if (tipDist >= 0 && tipDist <= DE.minDistanceToExit) continue
      deadEnds.push({
        x,
        y,
        length,
        distanceToExit: tipDist >= 0 ? tipDist : null,
      })
    }
  }

  // ---- single-exit zones ----------------------------------------------------
  // Connected floor regions whose cells all have the same nearest exit and a
  // large gap to the second-nearest exit.
  const SZ = F.singleExitZone
  const qualifies = (i) => {
    const qx = i % W
    const qy = (i - qx) / W
    if (!walkable(qx, qy) || cells[qy][qx] === 'E') return false
    const d1 = nearestDist[i]
    if (d1 < 0) return false
    const k1 = nearestExit[i]
    let d2 = Infinity
    for (let k = 0; k < exits.length; k++) {
      if (k === k1) continue
      const d = single[k][i]
      if (d >= 0 && d < d2) d2 = d
    }
    return d2 - d1 >= SZ.minGapCells
  }
  const seen = new Uint8Array(N)
  const singleExitZones = []
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const start = y * W + x
      if (seen[start] || !qualifies(start)) continue
      const k1 = nearestExit[start]
      seen[start] = 1
      const queue = [start]
      let head = 0
      while (head < queue.length) {
        const i = queue[head++]
        const cx = i % W
        const cy = (i - cx) / W
        for (let d = 0; d < 4; d++) {
          const nx = cx + NEIGHBOURS[d][0]
          const ny = cy + NEIGHBOURS[d][1]
          if (!walkable(nx, ny) || cells[ny][nx] === 'E') continue
          const j = ny * W + nx
          if (seen[j] || nearestExit[j] !== k1 || !qualifies(j)) continue
          seen[j] = 1
          queue.push(j)
        }
      }
      if (queue.length >= SZ.minCells) {
        singleExitZones.push({ exitId: exits[k1].id, cells: queue.length })
      }
    }
  }

  // ---- plain-language findings ---------------------------------------------
  const findings = []
  if (critical) {
    const loadPct = roundPct(critical.load * 100)
    if (critical.unreachable > 0) {
      findings.push(S.criticalCutOff(critical.id, loadPct, critical.unreachable))
    } else {
      findings.push(S.critical(critical.id, loadPct, roundPct(critical.growthPct)))
    }
  }
  findings.push(S.average(round1(meanBase)))
  if (farIndex >= 0) findings.push(S.farthest(maxBase))
  if (deadEnds.length === 0) {
    findings.push(S.deadEndsNone)
  } else if (deadEnds.length === 1) {
    findings.push(S.deadEndsOne(deadEnds[0].length))
  } else {
    let longest = 0
    for (const d of deadEnds) longest = Math.max(longest, d.length)
    findings.push(S.deadEndsMany(deadEnds.length, longest))
  }
  if (singleExitZones.length === 0) {
    findings.push(S.singleExitNone)
  } else {
    const totalCells = singleExitZones.reduce((sum, z) => sum + z.cells, 0)
    // name the exit that most single-exit cells rely on
    const cellsByExit = new Map()
    for (const z of singleExitZones) cellsByExit.set(z.exitId, (cellsByExit.get(z.exitId) ?? 0) + z.cells)
    let exitId = singleExitZones[0].exitId
    let most = -1
    for (const [id, n] of cellsByExit) {
      if (n > most) {
        most = n
        exitId = id
      }
    }
    if (singleExitZones.length === 1) findings.push(S.singleExitOne(exitId, totalCells))
    else findings.push(S.singleExitMany(singleExitZones.length, totalCells, exitId))
  }

  const farX = farIndex >= 0 ? farIndex % W : -1
  const farY = farIndex >= 0 ? (farIndex - farX) / W : -1

  return {
    exits: exitReports,
    exitCount: exits.length,
    criticalExit: critical,
    criticalExitId: critical ? critical.id : null,
    averageDistance: meanBase,
    maxDistance: Math.max(0, maxBase),
    farthest: farIndex >= 0 ? { x: farX, y: farY, distance: maxBase } : null,
    deadEnds,
    singleExitZones,
    floorCells,
    unreachableCells: floorCells - reachable,
    safetyDistance: nearestDist,
    nearestExit,
    findings,
  }
}

/** The critical exit object ({ id, x, y, ... }) for a map, or null. */
export function criticalExitFor(map, { blocked = null } = {}) {
  const a = analyzeBuilding(map, { blocked })
  if (!a.criticalExitId) return null
  return (map.exits ?? []).find((e) => e.id === a.criticalExitId) ?? null
}
