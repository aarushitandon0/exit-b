// TRACE ASSIST — pure on-device tracing of a photo into the game's map JSON.
// No DOM, no network, no randomness: every function works on RGBA arrays
// ({ data, width, height }) so the whole pipeline can be unit-tested in Node.
//
// Pipeline:
//   1. wall mask     grayscale + adaptive threshold (integral image) + optional dilation
//   2. colour blobs  HSV finders: green = exits, largest red/orange/blue = seat
//   3. grid          majority vote per cell, then dilate + erode to close small gaps
//   4. floor/outside outside flood-fill from the border; largest enclosed regions = floor
//   5. doors/exits   narrow wall gaps = DOOR candidates; green blobs snap to the outer wall
//   6. map JSON      same format as photoToMap, validated with the shared validator
//
// Thresholds and defaults live in TRACE.assist / TRACE.sliders in constants.js;
// the grid cell size lives in GRID in photoToMap.js.

import { TRACE } from '../game/constants.js'
import { chooseGrid, validateMap, LEGEND } from './photoToMap.js'

const DIRS4 = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
]
const DIRS8 = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
]
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi)

/** Fill in missing options from TRACE.assist. */
export function resolveOptions(opts = {}) {
  const A = TRACE.assist
  return {
    darkness: typeof opts.darkness === 'number' ? opts.darkness : A.darkness,
    lineThickness: typeof opts.lineThickness === 'number' ? opts.lineThickness : A.lineThickness,
    filled: typeof opts.filled === 'boolean' ? opts.filled : A.filled,
    windowDiv: opts.windowDiv ?? A.windowDiv,
    filledWindowDiv: opts.filledWindowDiv ?? A.filledWindowDiv,
    minContrast: opts.minContrast ?? A.minContrast,
    inkFraction: opts.inkFraction ?? A.inkFraction,
    floorFraction: opts.floorFraction ?? A.floorFraction,
    minRegionCells: opts.minRegionCells ?? A.minRegionCells,
    maxDoorGap: opts.maxDoorGap ?? A.maxDoorGap,
    closeRadius: opts.closeRadius ?? A.closeRadius ?? 1,
    blobStep: opts.blobStep ?? A.blobStep,
    greenHue: opts.greenHue ?? A.greenHue,
    greenMinSat: opts.greenMinSat ?? A.greenMinSat,
    greenMinVal: opts.greenMinVal ?? A.greenMinVal,
    greenMinArea: opts.greenMinArea ?? A.greenMinArea,
    seatMinSat: opts.seatMinSat ?? A.seatMinSat,
    seatMinVal: opts.seatMinVal ?? A.seatMinVal,
    seatMinArea: opts.seatMinArea ?? A.seatMinArea,
    seatHueMaxRed: opts.seatHueMaxRed ?? A.seatHueMaxRed,
    seatHueMaxOrange: opts.seatHueMaxOrange ?? A.seatHueMaxOrange,
    seatHueMinBlue: opts.seatHueMinBlue ?? A.seatHueMinBlue,
    seatHueMaxBlue: opts.seatHueMaxBlue ?? A.seatHueMaxBlue,
    seatHueMinRedWrap: opts.seatHueMinRedWrap ?? A.seatHueMinRedWrap,
    ignoreExits: Array.isArray(opts.ignoreExits) ? opts.ignoreExits : [],
    ignoreSeat: Boolean(opts.ignoreSeat),
  }
}

/** 8-bit grayscale (luma) copy of an RGBA image. */
export function grayscale(image) {
  const { data, width, height } = image
  const n = width * height
  const gray = new Uint8Array(n)
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    gray[i] = (data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8
  }
  return gray
}

function dilateMask(mask, width, height, radius) {
  if (radius <= 0) return mask
  const tmp = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) {
      let on = 0
      const x0 = Math.max(0, x - radius)
      const x1 = Math.min(width - 1, x + radius)
      for (let k = x0; k <= x1; k++) {
        if (mask[row + k]) {
          on = 1
          break
        }
      }
      tmp[row + x] = on
    }
  }
  const out = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius)
    const y1 = Math.min(height - 1, y + radius)
    for (let x = 0; x < width; x++) {
      let on = 0
      for (let k = y0; k <= y1; k++) {
        if (tmp[k * width + x]) {
          on = 1
          break
        }
      }
      out[y * width + x] = on
    }
  }
  return out
}

/**
 * Step 1: wall mask. Grayscale, then an adaptive threshold using an integral
 * image (so uneven lighting and glare do not wreck it), then a small dilation
 * controlled by `lineThickness` (1 = raw mask, 2..5 = thicker lines).
 *
 * @returns {{ data: Uint8Array, width: number, height: number }} 1 = ink / wall
 */
export function buildWallMask(image, options = {}) {
  const o = resolveOptions(options)
  const { width, height } = image
  const n = width * height
  const gray = grayscale(image)

  // integral image (W+1) x (H+1)
  const iw = width + 1
  const integral = new Float64Array(iw * (height + 1))
  for (let y = 0; y < height; y++) {
    let rowSum = 0
    const row = y * width
    const above = y * iw
    const cur = (y + 1) * iw
    for (let x = 0; x < width; x++) {
      rowSum += gray[row + x]
      integral[cur + x + 1] = integral[above + x + 1] + rowSum
    }
  }

  const longSide = Math.max(width, height)
  const div = o.filled ? o.filledWindowDiv : o.windowDiv
  const radius = Math.max(4, Math.round(longSide / Math.max(1, div) / 2))
  const mask = new Uint8Array(n)
  const gain = 1 - o.darkness
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius)
    const y1 = Math.min(height - 1, y + radius)
    const r0 = y0 * iw
    const r1 = (y1 + 1) * iw
    const row = y * width
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - radius)
      const x1 = Math.min(width - 1, x + radius)
      const sum = integral[r1 + x1 + 1] - integral[r0 + x1 + 1] - integral[r1 + x0] + integral[r0 + x0]
      const count = (x1 - x0 + 1) * (y1 - y0 + 1)
      const mean = sum / count
      const g = gray[row + x]
      if (g < mean * gain && mean - g > o.minContrast) mask[row + x] = 1
    }
  }

  const thickness = Math.max(1, Math.round(o.lineThickness))
  const data = dilateMask(mask, width, height, thickness - 1)
  return { data, width, height }
}

function rgbToHsv(r, g, b) {
  const rr = r / 255
  const gg = g / 255
  const bb = b / 255
  const max = Math.max(rr, gg, bb)
  const min = Math.min(rr, gg, bb)
  const d = max - min
  let h = 0
  if (d > 1e-6) {
    if (max === rr) h = 60 * (((gg - bb) / d) % 6)
    else if (max === gg) h = 60 * ((bb - rr) / d + 2)
    else h = 60 * ((rr - gg) / d + 4)
    if (h < 0) h += 360
  }
  const s = max === 0 ? 0 : d / max
  return { h, s, v: max }
}

/**
 * Step 2: colour finders in HSV.
 * Green blobs are exit symbols / exit signs. The largest saturated red, orange
 * or blue blob is the YOU ARE HERE marker (seat). Returns blob centres in
 * full-resolution pixel coordinates with a confidence in 0..1.
 *
 * @returns {{ exits: Array<{x,y,area,confidence}>, seat: {x,y,area,confidence,color}|null }}
 */
export function findColorBlobs(image, options = {}) {
  const o = resolveOptions(options)
  const { data, width, height } = image
  const step = Math.max(1, Math.round(o.blobStep))
  const sw = Math.ceil(width / step)
  const sh = Math.ceil(height / step)
  const sn = sw * sh
  const green = new Uint8Array(sn)
  const seatMask = new Uint8Array(sn)
  const seatKind = new Uint8Array(sn) // 0 red, 1 orange, 2 blue
  const [gH0, gH1] = o.greenHue

  for (let sy = 0; sy < sh; sy++) {
    const py = Math.min(height - 1, sy * step)
    for (let sx = 0; sx < sw; sx++) {
      const px = Math.min(width - 1, sx * step)
      const p = (py * width + px) * 4
      const { h, s, v } = rgbToHsv(data[p], data[p + 1], data[p + 2])
      const k = sy * sw + sx
      if (h >= gH0 && h <= gH1 && s >= o.greenMinSat && v >= o.greenMinVal) {
        green[k] = 1
      } else if (s >= o.seatMinSat && v >= o.seatMinVal) {
        if (h <= o.seatHueMaxRed || h >= o.seatHueMinRedWrap) {
          seatMask[k] = 1
          seatKind[k] = 0
        } else if (h <= o.seatHueMaxOrange) {
          seatMask[k] = 1
          seatKind[k] = 1
        } else if (h >= o.seatHueMinBlue && h <= o.seatHueMaxBlue) {
          seatMask[k] = 1
          seatKind[k] = 2
        }
      }
    }
  }

  const collect = (mask, kinds) => {
    const seen = new Uint8Array(sn)
    const stack = new Int32Array(sn)
    const blobs = []
    for (let start = 0; start < sn; start++) {
      if (!mask[start] || seen[start]) continue
      let top = 0
      stack[top++] = start
      seen[start] = 1
      let count = 0
      let sumX = 0
      let sumY = 0
      let minX = sw
      let maxX = -1
      let minY = sh
      let maxY = -1
      const cells = []
      const kindCount = [0, 0, 0]
      while (top > 0) {
        const k = stack[--top]
        const x = k % sw
        const y = (k - x) / sw
        count++
        cells.push(k)
        sumX += x
        sumY += y
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
        if (kinds) kindCount[kinds[k]]++
        for (let d = 0; d < 4; d++) {
          const nx = x + DIRS4[d][0]
          const ny = y + DIRS4[d][1]
          if (nx < 0 || ny < 0 || nx >= sw || ny >= sh) continue
          const nk = ny * sw + nx
          if (mask[nk] && !seen[nk]) {
            seen[nk] = 1
            stack[top++] = nk
          }
        }
      }
      const area = count * step * step
      // centre of the sampled pixels, in full-resolution coordinates
      const cx = (sumX / count) * step + (step - 1) / 2
      const cy = (sumY / count) * step + (step - 1) / 2
      const bw = maxX - minX + 1
      const bh = maxY - minY + 1
      const fill = count / Math.max(1, bw * bh)
      const aspect = Math.max(bw, bh) / Math.max(1, Math.min(bw, bh))
      let color = null
      if (kinds) {
        let best = 0
        for (let i = 1; i < 3; i++) if (kindCount[i] > kindCount[best]) best = i
        color = ['red', 'orange', 'blue'][best]
      }
      blobs.push({ x: cx, y: cy, area, count, color, cells, fill, aspect, bw, bh })
    }
    return blobs
  }

  const imageArea = Math.max(1, width * height)
  const baseConfidence = (area) => 0.45 + 0.5 * Math.min(1, area / (0.004 * imageArea))

  // Green exit signs are usually compact squares; long thin green arrows are not.
  // Shape only lowers confidence — every blob is still listed for accept / ignore.
  const exits = collect(green, null)
    .filter((b) => b.area >= o.greenMinArea)
    .map((b) => {
      const shape = clamp(b.fill, 0, 1) * clamp(2.4 / b.aspect, 0.35, 1)
      const confidence = clamp(baseConfidence(b.area) * clamp(shape * 1.25, 0.35, 1), 0.2, 0.98)
      return { x: b.x, y: b.y, area: b.area, confidence }
    })
    .sort((a, b) => b.confidence - a.confidence || b.area - a.area || a.y - b.y || a.x - b.x)

  // Seat: the largest compact saturated red/orange/blue blob. Full-width bands
  // (title bars, underlines) and huge fills are rejected; the centre is the
  // densest dot-like core of the blob (so a marker attached to a route line
  // still centres on the dot).
  const coreRadius = Math.max(2, Math.round(Math.min(sw, sh) * 0.012))
  const seatBlobs = collect(seatMask, seatKind)
    .filter((b) => b.area >= o.seatMinArea && b.aspect <= 4 && b.area <= imageArea * 0.05)
    .map((b) => {
      const set = new Set(b.cells)
      const r2 = coreRadius * coreRadius
      let bestCount = 0
      let bestK = b.cells[0]
      for (const k of b.cells) {
        const x = k % sw
        const y = (k - x) / sw
        let c = 0
        for (let dy = -coreRadius; dy <= coreRadius; dy++) {
          const ny = y + dy
          if (ny < 0 || ny >= sh) continue
          for (let dx = -coreRadius; dx <= coreRadius; dx++) {
            if (dx * dx + dy * dy > r2) continue
            const nx = x + dx
            if (nx < 0 || nx >= sw) continue
            if (set.has(ny * sw + nx)) c++
          }
        }
        if (c > bestCount) {
          bestCount = c
          bestK = k
        }
      }
      // centroid of the blob pixels inside the densest window
      const bx = bestK % sw
      const by = (bestK - bx) / sw
      let cCount = 0
      let cSumX = 0
      let cSumY = 0
      for (const k of b.cells) {
        const x = k % sw
        const y = (k - x) / sw
        const dx = x - bx
        const dy = y - by
        if (dx * dx + dy * dy <= r2) {
          cCount++
          cSumX += x
          cSumY += y
        }
      }
      const coreDensity = bestCount / (Math.PI * r2)
      const cx = (cSumX / Math.max(1, cCount)) * step + (step - 1) / 2
      const cy = (cSumY / Math.max(1, cCount)) * step + (step - 1) / 2
      const confidence = clamp(
        baseConfidence(b.area) * clamp(coreDensity * 1.15, 0.3, 1),
        0.2,
        0.98,
      )
      return { x: cx, y: cy, area: b.area, confidence, color: b.color, coreDensity, fill: b.fill, aspect: b.aspect }
    })
    .sort((a, b) => b.area - a.area || a.y - b.y || a.x - b.x)
  const seat = seatBlobs.length
    ? {
        x: seatBlobs[0].x,
        y: seatBlobs[0].y,
        area: seatBlobs[0].area,
        confidence: seatBlobs[0].confidence,
        color: seatBlobs[0].color,
      }
    : null

  return { exits, seat }
}

// ---- grid helpers -----------------------------------------------------------

/** Downsample the pixel wall mask to the grid with a majority vote per cell. */
export function downsampleWallMask(mask, width, height, gw, gh, inkFraction) {
  const out = new Uint8Array(gw * gh)
  for (let gy = 0; gy < gh; gy++) {
    const py0 = Math.floor((gy * height) / gh)
    const py1 = Math.max(py0 + 1, Math.floor(((gy + 1) * height) / gh))
    for (let gx = 0; gx < gw; gx++) {
      const px0 = Math.floor((gx * width) / gw)
      const px1 = Math.max(px0 + 1, Math.floor(((gx + 1) * width) / gw))
      let ink = 0
      let total = 0
      for (let y = py0; y < py1 && y < height; y++) {
        const row = y * width
        for (let x = px0; x < px1 && x < width; x++) {
          total++
          if (mask[row + x]) ink++
        }
      }
      out[gy * gw + gx] = total > 0 && ink / total >= inkFraction ? 1 : 0
    }
  }
  return out
}

/** Morphological close (dilate then erode, 8-neighbourhood) on the grid wall mask. */
export function closeGridGaps(wall, gw, gh, radius = 1) {
  const r = Math.max(1, Math.round(radius))
  let cur = wall
  for (let pass = 0; pass < r; pass++) {
    const at = (x, y) => (x < 0 || y < 0 || x >= gw || y >= gh ? -1 : cur[y * gw + x])
    const dil = new Uint8Array(gw * gh)
    for (let y = 0; y < gh; y++) {
      for (let x = 0; x < gw; x++) {
        if (cur[y * gw + x]) {
          dil[y * gw + x] = 1
          continue
        }
        for (let d = 0; d < 8; d++) {
          if (at(x + DIRS8[d][0], y + DIRS8[d][1]) === 1) {
            dil[y * gw + x] = 1
            break
          }
        }
      }
    }
    cur = dil
  }
  for (let pass = 0; pass < r; pass++) {
    const dilAt = (x, y) => (x < 0 || y < 0 || x >= gw || y >= gh ? -1 : cur[y * gw + x])
    const out = new Uint8Array(gw * gh)
    for (let y = 0; y < gh; y++) {
      for (let x = 0; x < gw; x++) {
        if (!cur[y * gw + x]) continue
        let keep = 1
        for (let d = 0; d < 8; d++) {
          const v = dilAt(x + DIRS8[d][0], y + DIRS8[d][1])
          // out of bounds counts as wall so border walls are not eroded away
          if (v === 0) {
            keep = 0
            break
          }
        }
        out[y * gw + x] = keep
      }
    }
    cur = out
  }
  return cur
}

/**
 * Find narrow free gaps (1..maxGap cells) in a wall line on the raw grid.
 * A gap only counts when the flanking wall cells continue the same wall line
 * and the cells on both sides of the wall are free — so a 1-cell-wide corridor
 * is not mistaken for a row of doors.
 */
export function findDoorGapCells(rawWall, gw, gh, maxGap = 2) {
  const wallAt = (x, y) => (x < 0 || y < 0 || x >= gw || y >= gh ? 1 : rawWall[y * gw + x])
  const solid = (x, y) => x >= 0 && y >= 0 && x < gw && y < gh && rawWall[y * gw + x] === 1
  const runs = []
  const seen = new Set()

  // horizontal wall line (row y), free run along x, passage along y
  for (let y = 1; y < gh - 1; y++) {
    let x = 1
    while (x < gw - 1) {
      if (wallAt(x, y)) {
        x++
        continue
      }
      const x0 = x
      while (x < gw - 1 && !wallAt(x, y)) x++
      const x1 = x - 1
      const len = x1 - x0 + 1
      if (len <= maxGap && wallAt(x0 - 1, y) && wallAt(x1 + 1, y)) {
        // flanking walls must continue along the same horizontal line
        const continues = solid(x0 - 2, y) || solid(x1 + 2, y)
        // the wall must be a line (free above and below the run)
        let open = continues
        for (let k = x0; k <= x1 && open; k++) {
          if (wallAt(k, y - 1) || wallAt(k, y + 1)) open = false
        }
        if (open) {
          const cells = []
          for (let k = x0; k <= x1; k++) {
            const idx = y * gw + k
            if (!seen.has(idx)) {
              seen.add(idx)
              cells.push(idx)
            }
          }
          runs.push({ axis: 'h', cells })
        }
      }
    }
  }

  // vertical wall line (column x), free run along y, passage along x
  for (let x = 1; x < gw - 1; x++) {
    let y = 1
    while (y < gh - 1) {
      if (wallAt(x, y)) {
        y++
        continue
      }
      const y0 = y
      while (y < gh - 1 && !wallAt(x, y)) y++
      const y1 = y - 1
      const len = y1 - y0 + 1
      if (len <= maxGap && wallAt(x, y0 - 1) && wallAt(x, y1 + 1)) {
        const continues = solid(x, y0 - 2) || solid(x, y1 + 2)
        let open = continues
        for (let k = y0; k <= y1 && open; k++) {
          if (wallAt(x - 1, k) || wallAt(x + 1, k)) open = false
        }
        if (open) {
          const cells = []
          for (let k = y0; k <= y1; k++) {
            const idx = k * gw + x
            if (!seen.has(idx)) {
              seen.add(idx)
              cells.push(idx)
            }
          }
          runs.push({ axis: 'v', cells })
        }
      }
    }
  }

  return runs
}

// ---- main pipeline ----------------------------------------------------------

/**
 * Trace an RGBA image into the game's map JSON.
 *
 * @param {{data:Uint8ClampedArray|Uint8Array,width:number,height:number}} image
 * @param {object} [options] see resolveOptions() — includes ignoreExits / ignoreSeat
 * @returns {{ map: object, issues: Array<{level:'error'|'warning',message:string}>,
 *             blobs: {exits:Array, seat:object|null}, analysis: object, mask: object }}
 */
export function traceAssist(image, options = {}) {
  if (!image || !image.data || !(image.width > 0) || !(image.height > 0)) {
    throw new Error('traceAssist needs an RGBA image { data, width, height }')
  }
  const o = resolveOptions(options)
  const { width, height } = image
  const issues = []
  const notes = []
  const warn = (message) => {
    notes.push(message)
    issues.push({ level: 'warning', message })
  }

  // 1 + 2. wall mask and colour blobs
  const mask = buildWallMask(image, o)
  const blobs = findColorBlobs(image, o)
  const ignoredExitSet = new Set(o.ignoreExits.map((i) => Math.trunc(i)))
  const activeExits = blobs.exits.filter((_, i) => !ignoredExitSet.has(i))
  const activeSeat = o.ignoreSeat ? null : blobs.seat

  // 3. grid size + downsample + close small gaps
  const { width: gw, height: gh } = chooseGrid(width / height)
  const rawWall = downsampleWallMask(mask.data, width, height, gw, gh, o.inkFraction)
  const gapCells = findDoorGapCells(rawWall, gw, gh, o.maxDoorGap)
  const wall = closeGridGaps(rawWall, gw, gh, o.closeRadius)
  const n = gw * gh

  // 4. outside flood-fill from the image border over free cells
  const outside = new Uint8Array(n)
  {
    const stack = new Int32Array(n)
    let top = 0
    const push = (k) => {
      if (outside[k] || wall[k]) return
      outside[k] = 1
      stack[top++] = k
    }
    for (let x = 0; x < gw; x++) {
      push(x)
      push((gh - 1) * gw + x)
    }
    for (let y = 0; y < gh; y++) {
      push(y * gw)
      push(y * gw + gw - 1)
    }
    while (top > 0) {
      const k = stack[--top]
      const x = k % gw
      const y = (k - x) / gw
      for (let d = 0; d < 4; d++) {
        const nx = x + DIRS4[d][0]
        const ny = y + DIRS4[d][1]
        if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue
        push(ny * gw + nx)
      }
    }
  }

  // enclosed free components
  const compOf = new Int32Array(n).fill(-1)
  const comps = []
  {
    const stack = new Int32Array(n)
    for (let start = 0; start < n; start++) {
      if (wall[start] || outside[start] || compOf[start] !== -1) continue
      const id = comps.length
      let top = 0
      stack[top++] = start
      compOf[start] = id
      const cells = []
      while (top > 0) {
        const k = stack[--top]
        cells.push(k)
        const x = k % gw
        const y = (k - x) / gw
        for (let d = 0; d < 4; d++) {
          const nx = x + DIRS4[d][0]
          const ny = y + DIRS4[d][1]
          if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue
          const nk = ny * gw + nx
          if (wall[nk] || outside[nk] || compOf[nk] !== -1) continue
          compOf[nk] = id
          stack[top++] = nk
        }
      }
      comps.push({ cells, size: cells.length })
    }
  }

  // fallback: a plan with no closed outline at all — seal the grid border and
  // treat the whole interior as one floor region.
  if (comps.length === 0) {
    for (let x = 0; x < gw; x++) {
      wall[x] = 1
      wall[(gh - 1) * gw + x] = 1
    }
    for (let y = 0; y < gh; y++) {
      wall[y * gw] = 1
      wall[y * gw + gw - 1] = 1
    }
    const cells = []
    for (let y = 1; y < gh - 1; y++) for (let x = 1; x < gw - 1; x++) cells.push(y * gw + x)
    comps.push({ cells, size: cells.length })
    compOf.fill(0)
    for (const k of cells) compOf[k] = 0
    warn('No enclosed rooms were found; the whole interior was treated as floor.')
  }

  // seat blob → grid cell (nearest enclosed free cell if it lands in a wall)
  const toGrid = (p) => ({ fx: (p.x / width) * gw, fy: (p.y / height) * gh })
  const nearestCell = (predicate, fx, fy) => {
    let best = -1
    let bestD = Infinity
    for (let y = 0; y < gh; y++) {
      for (let x = 0; x < gw; x++) {
        const k = y * gw + x
        if (!predicate(k)) continue
        const dx = fx - (x + 0.5)
        const dy = fy - (y + 0.5)
        const d = dx * dx + dy * dy
        if (d < bestD) {
          bestD = d
          best = k
        }
      }
    }
    return best
  }

  let seatCell = -1
  if (activeSeat) {
    const { fx, fy } = toGrid(activeSeat)
    const cx = clamp(Math.floor(fx), 0, gw - 1)
    const cy = clamp(Math.floor(fy), 0, gh - 1)
    const k = cy * gw + cx
    if (!wall[k] && !outside[k]) seatCell = k
    else seatCell = nearestCell((kk) => !wall[kk] && !outside[kk], fx, fy)
  }

  const largest = comps.reduce((m, c) => Math.max(m, c.size), 0)
  const minFloor = Math.max(o.minRegionCells, largest * o.floorFraction)
  const floor = new Uint8Array(n)
  let floorRegions = 0
  let largestComp = 0
  for (let i = 1; i < comps.length; i++) if (comps[i].size > comps[largestComp].size) largestComp = i
  comps.forEach((c, i) => {
    const isFloor = c.size >= minFloor || (seatCell >= 0 && compOf[seatCell] === i)
    if (isFloor) {
      floorRegions++
      for (const k of c.cells) floor[k] = 1
    }
  })
  // tiny enclosed speckles become wall
  for (let k = 0; k < n; k++) {
    if (!wall[k] && !outside[k] && !floor[k]) wall[k] = 1
  }

  // 5a. door candidates: sealed gap runs that now sit between floor on two sides
  const isFloorAt = (x, y) => x >= 0 && y >= 0 && x < gw && y < gh && floor[y * gw + x] === 1
  const doorCells = []
  for (const run of gapCells) {
    const allSealed = run.cells.every((k) => wall[k] === 1)
    if (!allSealed) continue
    let bridges = false
    if (run.axis === 'h') {
      // wall line runs along x; rooms must be on both sides above and below
      const y = Math.floor(run.cells[0] / gw)
      let above = false
      let below = false
      for (const k of run.cells) {
        const x = k % gw
        if (isFloorAt(x, y - 1)) above = true
        if (isFloorAt(x, y + 1)) below = true
      }
      bridges = above && below
    } else {
      // wall line runs along y; rooms must be on both sides left and right
      const x = run.cells[0] % gw
      let left = false
      let right = false
      for (const k of run.cells) {
        const y = Math.floor(k / gw)
        if (isFloorAt(x - 1, y)) left = true
        if (isFloorAt(x + 1, y)) right = true
      }
      bridges = left && right
    }
    if (bridges) doorCells.push(...run.cells)
  }
  const doorSet = new Set(doorCells)

  // 5b. exits: snap green blobs to the nearest outer wall cell or opening
  const exitCells = new Set()
  const exits = []
  const isOuter = (k) => {
    const x = k % gw
    const y = (k - x) / gw
    if (x === 0 || y === 0 || x === gw - 1 || y === gh - 1) return true
    for (let d = 0; d < 4; d++) {
      const nx = x + DIRS4[d][0]
      const ny = y + DIRS4[d][1]
      if (nx >= 0 && ny >= 0 && nx < gw && ny < gh && outside[ny * gw + nx]) return true
    }
    return false
  }
  const touchesFloor = (k) => {
    const x = k % gw
    const y = (k - x) / gw
    for (let d = 0; d < 4; d++) if (isFloorAt(x + DIRS4[d][0], y + DIRS4[d][1])) return true
    return false
  }
  const exitCandidates = []
  for (let k = 0; k < n; k++) {
    if (outside[k]) continue
    if (!isOuter(k)) continue
    // a wall cell on the outer boundary next to floor, or a floor opening on the boundary
    if ((wall[k] || floor[k]) && (touchesFloor(k) || floor[k])) exitCandidates.push(k)
  }
  activeExits.forEach((blob, i) => {
    const { fx, fy } = toGrid(blob)
    let best = -1
    let bestD = Infinity
    for (const k of exitCandidates) {
      if (exitCells.has(k)) continue
      const x = k % gw
      const y = (k - x) / gw
      const dx = fx - (x + 0.5)
      const dy = fy - (y + 0.5)
      const d = dx * dx + dy * dy
      if (d < bestD) {
        bestD = d
        best = k
      }
    }
    if (best < 0) {
      warn('A green exit symbol could not be snapped to the outer wall and was skipped.')
      return
    }
    exitCells.add(best)
    const id = LETTERS[i] ?? `X${i + 1}`
    exits.push({ id, x: best % gw, y: Math.floor(best / gw) })
  })
  if (activeExits.length === 0) {
    warn('No green exit symbol was found. Add exits in the editor.')
  }

  // 5c. seat: blob cell if found, else the centre of the largest floor region
  let youAreHere
  if (activeSeat && seatCell >= 0 && floor[seatCell] && !exitCells.has(seatCell)) {
    const { fx, fy } = toGrid(activeSeat)
    const cx = seatCell % gw
    const cy = Math.floor(seatCell / gw)
    youAreHere = { x: cx, y: cy }
    if (Math.floor(fx) !== cx || Math.floor(fy) !== cy) {
      warn('The YOU ARE HERE marker was not on a floor cell; the seat was moved to the nearest floor cell.')
    }
  } else {
    const region = comps[largestComp]
    let sx = 0
    let sy = 0
    for (const k of region.cells) {
      sx += k % gw
      sy += Math.floor(k / gw)
    }
    const fx = sx / region.cells.length + 0.5
    const fy = sy / region.cells.length + 0.5
    const k = nearestCell((kk) => floor[kk] && !exitCells.has(kk), fx, fy)
    youAreHere = k >= 0 ? { x: k % gw, y: Math.floor(k / gw) } : { x: 1, y: 1 }
    if (o.ignoreSeat && blobs.seat) {
      warn('The YOU ARE HERE marker was ignored; the seat was placed at the centre of the largest room.')
    } else if (activeSeat) {
      warn('The YOU ARE HERE marker could not be placed on a floor cell; the seat was placed at the centre of the largest room.')
    } else {
      warn('No YOU ARE HERE marker was found; the seat was placed at the centre of the largest room.')
    }
  }

  // 6. build the map JSON
  const cells = []
  for (let y = 0; y < gh; y++) {
    let row = ''
    for (let x = 0; x < gw; x++) {
      const k = y * gw + x
      if (exitCells.has(k)) row += 'E'
      else if (doorSet.has(k)) row += 'D'
      else if (floor[k]) row += '.'
      else row += '#'
    }
    cells.push(row)
  }
  let assemblyNear = { x: -2, y: -2 }
  if (exits.length > 0) {
    const e = exits[0]
    if (e.y === 0) assemblyNear = { x: e.x, y: -2 }
    else if (e.y === gh - 1) assemblyNear = { x: e.x, y: gh + 1 }
    else if (e.x === 0) assemblyNear = { x: -2, y: e.y }
    else assemblyNear = { x: gw + 1, y: e.y }
  }
  const map = {
    width: gw,
    height: gh,
    cells,
    legend: { ...LEGEND },
    exits,
    youAreHere,
    assemblyPoint: { near: assemblyNear },
  }
  issues.push(...validateMap(map))

  return {
    map,
    issues,
    notes,
    blobs,
    mask,
    analysis: {
      grid: { width: gw, height: gh },
      floorRegions,
      floorCells: floor.reduce((s, v) => s + v, 0),
      doorCandidates: doorCells.map((k) => ({ x: k % gw, y: Math.floor(k / gw) })),
      exitsFound: exits.length,
      seatFound: Boolean(activeSeat && blobs.seat),
      usedSeatMarker: Boolean(activeSeat && seatCell >= 0 && floor[seatCell] && !exitCells.has(seatCell)),
      wallGrid: wall,
      rawWallGrid: rawWall,
    },
  }
}

export default traceAssist
