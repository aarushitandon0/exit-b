// Safety-distance heat map drawing (mechanics 5). Blueprint-style Canvas 2D,
// browser only, no React, no network. Cool steel near an exit -> amber far
// away; the critical exit is outlined and the farthest point gets a target
// ring. Colours/sizes live in ANALYSIS.heat (constants.js).
//
// The static layer is drawn once offscreen (`buildHeatMapLayer`) and the
// visible canvas just blits it (`drawHeatMapLayer`).

import { ANALYSIS } from './constants.js'

const H = ANALYSIS.heat

function hexToRgb(hex) {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.replace(/(.)/g, '$1$1') : h, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function mixRgb(a, b, t) {
  const k = Math.max(0, Math.min(1, t))
  return [
    Math.round(a[0] + (b[0] - a[0]) * k),
    Math.round(a[1] + (b[1] - a[1]) * k),
    Math.round(a[2] + (b[2] - a[2]) * k),
  ]
}

const NEAR = hexToRgb(H.near)
const MID = hexToRgb(H.mid)
const FAR = hexToRgb(H.far)

/** Colour for a normalised safety distance t (0 = next to an exit, 1 = farthest). */
export function heatColor(t) {
  const rgb = t < 0.5 ? mixRgb(NEAR, MID, t / 0.5) : mixRgb(MID, FAR, (t - 0.5) / 0.5)
  return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`
}

/** Grid layout for the heat map canvas (logical px). */
export function heatLayout(map, width, height) {
  const pad = H.pad
  const cell = Math.min((width - pad * 2) / map.width, (height - pad * 2) / map.height)
  const ox = (width - cell * map.width) / 2
  const oy = (height - cell * map.height) / 2
  return { cell, ox, oy }
}

/** Draw the heat map onto a 2D context of logical size width x height. */
export function drawHeatMap(ctx, map, analysis, width, height) {
  const W = map.width
  const Hh = map.height
  const { cell, ox, oy } = heatLayout(map, width, height)
  const gridW = W * cell
  const gridH = Hh * cell
  const dist = analysis?.safetyDistance ?? null
  const maxDist = Math.max(1, analysis?.maxDistance ?? 1)
  const critical = analysis?.criticalExit ?? null
  const farthest = analysis?.farthest ?? null

  ctx.fillStyle = H.backing
  ctx.fillRect(0, 0, width, height)

  // cells
  for (let y = 0; y < Hh; y++) {
    const row = map.cells[y]
    for (let x = 0; x < W; x++) {
      const ch = row[x]
      const px = ox + x * cell
      const py = oy + y * cell
      if (ch === '#') {
        ctx.fillStyle = H.wall
        ctx.fillRect(px, py, Math.ceil(cell), Math.ceil(cell))
        if (cell >= 4) {
          ctx.strokeStyle = H.wallEdge
          ctx.lineWidth = 0.5
          ctx.strokeRect(px + 0.25, py + 0.25, cell - 0.5, cell - 0.5)
        }
        continue
      }
      if (ch === 'E') {
        ctx.fillStyle = H.exit
        ctx.fillRect(px, py, Math.ceil(cell), Math.ceil(cell))
        continue
      }
      const i = y * W + x
      const d = dist ? dist[i] : -1
      if (d < 0) {
        ctx.fillStyle = H.unreachable
      } else {
        ctx.fillStyle = heatColor(d / maxDist)
      }
      ctx.fillRect(px, py, Math.ceil(cell), Math.ceil(cell))
      if (ch === 'D' && cell >= 3) {
        ctx.fillStyle = H.door
        const s = Math.max(1.5, cell * 0.32)
        ctx.fillRect(px + (cell - s) / 2, py + (cell - s) / 2, s, s)
      }
    }
  }

  // faint grid hairlines
  ctx.strokeStyle = H.grid
  ctx.lineWidth = 0.5
  ctx.beginPath()
  for (let x = 0; x <= W; x++) {
    const px = Math.round(ox + x * cell) + 0.5
    ctx.moveTo(px, oy)
    ctx.lineTo(px, oy + gridH)
  }
  for (let y = 0; y <= Hh; y++) {
    const py = Math.round(oy + y * cell) + 0.5
    ctx.moveTo(ox, py)
    ctx.lineTo(ox + gridW, py)
  }
  ctx.stroke()

  // exit letters
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const exits = map.exits ?? []
  for (const e of exits) {
    if (!e || e.x < 0 || e.y < 0 || e.x >= W || e.y >= Hh) continue
    ctx.fillStyle = H.exitInk
    ctx.font = `700 ${Math.max(6, Math.min(11, cell * 0.7, H.legendSize + 1))}px "JetBrains Mono", ui-monospace, monospace`
    ctx.fillText(String(e.id ?? ''), ox + (e.x + 0.5) * cell, oy + (e.y + 0.5) * cell + 0.5)
  }

  // critical exit: red outline around its cell
  if (critical) {
    const px = ox + critical.x * cell
    const py = oy + critical.y * cell
    const pad = Math.max(1.5, cell * 0.18)
    ctx.strokeStyle = H.critical
    ctx.lineWidth = Math.max(1.5, cell * 0.12)
    ctx.strokeRect(px - pad, py - pad, cell + pad * 2, cell + pad * 2)
  }

  // farthest point: target ring (two circles + crosshair)
  if (farthest) {
    const cx = ox + (farthest.x + 0.5) * cell
    const cy = oy + (farthest.y + 0.5) * cell
    const r1 = Math.max(4, cell * 0.62)
    const r2 = Math.max(2, cell * 0.24)
    ctx.strokeStyle = H.farthest
    ctx.lineWidth = 1.4
    ctx.beginPath()
    ctx.arc(cx, cy, r1, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(cx, cy, r2, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(cx - r1 - 2, cy)
    ctx.lineTo(cx - r1 + 2, cy)
    ctx.moveTo(cx + r1 - 2, cy)
    ctx.lineTo(cx + r1 + 2, cy)
    ctx.moveTo(cx, cy - r1 - 2)
    ctx.lineTo(cx, cy - r1 + 2)
    ctx.moveTo(cx, cy + r1 - 2)
    ctx.lineTo(cx, cy + r1 + 2)
    ctx.stroke()
  }

  // seat dot
  const seat = map.youAreHere
  if (seat && Number.isFinite(seat.x) && Number.isFinite(seat.y)) {
    const cx = ox + (seat.x + 0.5) * cell
    const cy = oy + (seat.y + 0.5) * cell
    ctx.fillStyle = H.seat
    ctx.beginPath()
    ctx.arc(cx, cy, Math.max(1.6, cell * 0.24), 0, Math.PI * 2)
    ctx.fill()
  }

  // frame
  ctx.strokeStyle = H.wallEdge
  ctx.lineWidth = 1
  ctx.strokeRect(ox - 2.5, oy - 2.5, gridW + 5, gridH + 5)
}

/** Build the offscreen static heat map layer once (call again only on change). */
export function buildHeatMapLayer(map, analysis, width = H.width, height = H.width, dpr = 1) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * dpr)
  canvas.height = Math.round(height * dpr)
  const ctx = canvas.getContext('2d')
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  drawHeatMap(ctx, map, analysis, width, height)
  return canvas
}

/** Blit the offscreen layer onto the visible canvas context. */
export function drawHeatMapLayer(ctx, layer, width, height) {
  ctx.clearRect(0, 0, width, height)
  if (layer) ctx.drawImage(layer, 0, 0, width, height)
}
