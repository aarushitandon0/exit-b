// Canvas drawing for the debrief: the top-down route replay (evacuation-poster
// style blueprint) and the 1080 x 1350 share card. Browser-only (Canvas 2D),
// no React, no network. All colours, sizes and layout live in DEBRIEF
// (constants.js).
//
// The replay is split in two:
//   buildDebriefScene(data, width, height, dpr) draws the static plan once
//   into an offscreen canvas (plan, exits, seat, best route, assembly point).
//   drawDebriefFrame(ctx, scene, roundTime) draws that static layer plus the
//   time-gated overlays (fire, smoke, player path, timestamps, smoke dots)
//   for round time `roundTime` (Infinity = final image).

import { DEBRIEF, HUD, OUTSIDE, RESULT } from './constants.js'

const WALKABLE = new Set(['.', 'D', 'E', 'L', 'S'])
const TAU = Math.PI * 2
const FONT_MONO = HUD.fonts.mono

/** Cell bounds the replay shows: building + assembly point + padding. */
export function replayBounds(map, assembly, pad = DEBRIEF.replay.padCells, margin = OUTSIDE.margin) {
  const ax = assembly ? assembly.x : map.width / 2
  const ay = assembly ? assembly.y : map.height / 2
  const minX = Math.max(-margin, Math.floor(Math.min(0, ax - 1) - pad))
  const minY = Math.max(-margin, Math.floor(Math.min(0, ay - 1) - pad))
  const maxX = Math.min(map.width - 1 + margin, Math.ceil(Math.max(map.width - 1, ax + 1) + pad))
  const maxY = Math.min(map.height - 1 + margin, Math.ceil(Math.max(map.height - 1, ay + 1) + pad))
  return { minX, minY, maxX, maxY, width: maxX - minX + 1, height: maxY - minY + 1 }
}

/** Fit `bounds` into a width x height canvas, letterboxed. */
export function fitReplayView(bounds, width, height, padPx = DEBRIEF.replay.padPx) {
  const cell = Math.min(
    (width - padPx * 2) / bounds.width,
    (height - padPx * 2) / bounds.height,
  )
  const offX = (width - cell * bounds.width) / 2 - bounds.minX * cell
  const offY = (height - cell * bounds.height) / 2 - bounds.minY * cell
  return {
    cell,
    offX,
    offY,
    bounds,
    toX: (cx) => offX + cx * cell,
    toY: (cy) => offY + cy * cell,
  }
}

function drawLiftGlyph(ctx, view, x, y, C) {
  const { cell } = view
  const px = view.toX(x)
  const py = view.toY(y)
  ctx.fillStyle = C.liftFill
  ctx.fillRect(px + 1, py + 1, Math.max(0, cell - 2), Math.max(0, cell - 2))
  const inset = Math.max(1.5, cell * 0.16)
  ctx.strokeStyle = C.lift
  ctx.lineWidth = Math.max(1, cell * 0.09)
  ctx.strokeRect(px + inset, py + inset, cell - inset * 2, cell - inset * 2)
  ctx.fillStyle = C.lift
  ctx.font = `600 ${Math.max(6, cell * 0.52)}px ${FONT_MONO}`
  ctx.fillText('L', px + cell / 2, py + cell / 2 + 0.5)
}

function drawStairsGlyph(ctx, view, x, y, C) {
  const { cell } = view
  const px = view.toX(x)
  const py = view.toY(y)
  ctx.strokeStyle = C.stairs
  ctx.lineWidth = Math.max(1, cell * 0.09)
  ctx.lineJoin = 'miter'
  const x0 = px + cell * 0.2
  const y0 = py + cell * 0.74
  const sw = cell * 0.15
  const sh = cell * 0.12
  ctx.beginPath()
  ctx.moveTo(x0, y0)
  ctx.lineTo(x0 + sw, y0)
  ctx.lineTo(x0 + sw, y0 - sh)
  ctx.lineTo(x0 + sw * 2, y0 - sh)
  ctx.lineTo(x0 + sw * 2, y0 - sh * 2)
  ctx.lineTo(x0 + sw * 3, y0 - sh * 2)
  ctx.lineTo(x0 + sw * 3, y0 - sh * 3)
  ctx.lineTo(x0 + sw * 4, y0 - sh * 3)
  ctx.stroke()
}

function drawX(ctx, cx, cy, r, color, width) {
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(cx - r, cy - r)
  ctx.lineTo(cx + r, cy + r)
  ctx.moveTo(cx + r, cy - r)
  ctx.lineTo(cx - r, cy + r)
  ctx.stroke()
  ctx.lineCap = 'butt'
}

function drawFlag(ctx, cx, cy, h, color) {
  ctx.strokeStyle = color
  ctx.lineWidth = Math.max(1.2, h * 0.08)
  ctx.beginPath()
  ctx.moveTo(cx, cy + h * 0.5)
  ctx.lineTo(cx, cy - h * 0.5)
  ctx.stroke()
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(cx, cy - h * 0.5)
  ctx.lineTo(cx + h * 0.42, cy - h * 0.34)
  ctx.lineTo(cx, cy - h * 0.18)
  ctx.closePath()
  ctx.fill()
}

function drawStaticPlan(ctx, map, view, data) {
  const C = DEBRIEF.colors.map
  const { cell, bounds } = view
  const W = view.bounds.width
  const H = view.bounds.height
  const x0 = view.toX(bounds.minX)
  const y0 = view.toY(bounds.minY)

  ctx.fillStyle = C.backing
  ctx.fillRect(0, 0, view.width, view.height)

  // outdoor margin: grass, pavement apron, fence ring (only where in bounds)
  const outdoor =
    bounds.minX < 0 ||
    bounds.minY < 0 ||
    bounds.maxX >= map.width ||
    bounds.maxY >= map.height
  if (outdoor) {
    ctx.fillStyle = C.grass
    ctx.fillRect(x0, y0, W * cell, H * cell)
    const pw = OUTSIDE.ground.pavementWidth
    ctx.fillStyle = C.pavement
    ctx.fillRect(
      view.toX(-pw),
      view.toY(-pw),
      (map.width + pw * 2) * cell,
      (map.height + pw * 2) * cell,
    )
    // fence ring at the outer edge of the margin (if visible in bounds)
    const m = OUTSIDE.margin
    const fx0 = view.toX(-m)
    const fy0 = view.toY(-m)
    const fx1 = view.toX(map.width + m)
    const fy1 = view.toY(map.height + m)
    ctx.save()
    ctx.beginPath()
    ctx.rect(x0, y0, W * cell, H * cell)
    ctx.clip()
    ctx.strokeStyle = C.fence
    ctx.lineWidth = Math.max(1, cell * 0.35)
    ctx.strokeRect(fx0 + cell * 0.5, fy0 + cell * 0.5, fx1 - fx0 - cell, fy1 - fy0 - cell)
    ctx.restore()
  }

  // floors and doors
  for (let y = 0; y < map.height; y++) {
    const row = map.cells[y]
    for (let x = 0; x < map.width; x++) {
      const ch = row[x]
      if (!WALKABLE.has(ch)) continue
      ctx.fillStyle = ch === 'D' ? C.door : C.floor
      ctx.fillRect(view.toX(x), view.toY(y), cell + 0.4, cell + 0.4)
    }
  }

  // thin grid over the building plan
  ctx.lineWidth = 0.5
  for (let x = 0; x <= map.width; x++) {
    ctx.strokeStyle = x % C.gridMajorEvery === 0 ? C.gridMajor : C.grid
    const px = Math.round(view.toX(x)) + 0.5
    ctx.beginPath()
    ctx.moveTo(px, view.toY(0))
    ctx.lineTo(px, view.toY(map.height))
    ctx.stroke()
  }
  for (let y = 0; y <= map.height; y++) {
    ctx.strokeStyle = y % C.gridMajorEvery === 0 ? C.gridMajor : C.grid
    const py = Math.round(view.toY(y)) + 0.5
    ctx.beginPath()
    ctx.moveTo(view.toX(0), py)
    ctx.lineTo(view.toX(map.width), py)
    ctx.stroke()
  }

  // walls
  ctx.lineWidth = 0.5
  for (let y = 0; y < map.height; y++) {
    const row = map.cells[y]
    for (let x = 0; x < map.width; x++) {
      if (row[x] !== '#') continue
      const px = view.toX(x)
      const py = view.toY(y)
      ctx.fillStyle = C.wall
      ctx.fillRect(px, py, cell + 0.4, cell + 0.4)
      ctx.strokeStyle = C.wallEdge
      ctx.strokeRect(px + 0.25, py + 0.25, cell - 0.5, cell - 0.5)
    }
  }

  // doors
  ctx.lineWidth = 1
  for (let y = 0; y < map.height; y++) {
    const row = map.cells[y]
    for (let x = 0; x < map.width; x++) {
      if (row[x] !== 'D') continue
      ctx.strokeStyle = C.doorEdge
      ctx.strokeRect(view.toX(x) + 0.5, view.toY(y) + 0.5, cell - 1, cell - 1)
    }
  }

  // furniture (runtime mask on map.furniture)
  const furn = map.furniture?.blocked
  if (furn) {
    const inset = Math.max(1.5, cell * 0.24)
    ctx.fillStyle = C.furniture
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        if (!furn[y * map.width + x]) continue
        ctx.fillRect(view.toX(x) + inset, view.toY(y) + inset, cell - inset * 2, cell - inset * 2)
      }
    }
  }

  // lift / stairs glyphs
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (let y = 0; y < map.height; y++) {
    const row = map.cells[y]
    for (let x = 0; x < map.width; x++) {
      const ch = row[x]
      if (ch === 'L') drawLiftGlyph(ctx, view, x, y, C)
      else if (ch === 'S') drawStairsGlyph(ctx, view, x, y, C)
    }
  }

  // best route: dashed green line through the route cell centres
  const bestPath = data.route?.bestPath ?? []
  if (bestPath.length > 1) {
    ctx.save()
    ctx.strokeStyle = C.bestRoute
    ctx.lineWidth = DEBRIEF.replay.bestWidth
    ctx.setLineDash(DEBRIEF.replay.bestDash)
    ctx.lineJoin = 'round'
    ctx.beginPath()
    for (let i = 0; i < bestPath.length; i++) {
      const px = view.toX(bestPath[i].x + 0.5)
      const py = view.toY(bestPath[i].y + 0.5)
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.stroke()
    ctx.restore()
  }

  // exits (green squares with letters; blocked usual exit red with an X)
  const blocked = data.blockedExit
  const usedId = data.exitUsed
  const exitSquare = cell * 0.92
  for (const ex of map.exits ?? []) {
    const cx = view.toX(ex.x + 0.5)
    const cy = view.toY(ex.y + 0.5)
    const isBlocked = blocked && blocked.id === ex.id
    const isUsed = usedId && usedId === ex.id
    ctx.fillStyle = isBlocked ? C.blocked : C.exit
    ctx.fillRect(cx - exitSquare / 2, cy - exitSquare / 2, exitSquare, exitSquare)
    if (isBlocked) {
      drawX(ctx, cx, cy, exitSquare * 0.26, C.exitInk, Math.max(1.5, cell * 0.11))
    } else {
      ctx.fillStyle = C.exitInk
      ctx.font = `700 ${Math.max(6, cell * DEBRIEF.replay.exitFont)}px ${FONT_MONO}`
      ctx.fillText(ex.id, cx, cy + 0.5)
    }
    if (isUsed && !isBlocked) {
      ctx.strokeStyle = C.exitUsed
      ctx.lineWidth = Math.max(1.4, cell * 0.1)
      ctx.beginPath()
      ctx.arc(cx, cy, exitSquare * 0.86, 0, TAU)
      ctx.stroke()
    }
  }

  // assembly point: pulsing-style ground ring + flag + label
  if (data.assembly) {
    const ax = view.toX(data.assembly.x + 0.5)
    const ay = view.toY(data.assembly.y + 0.5)
    const r = Math.max(6, cell * 1.5)
    ctx.fillStyle = C.assemblyFill
    ctx.beginPath()
    ctx.arc(ax, ay, r, 0, TAU)
    ctx.fill()
    ctx.strokeStyle = C.assembly
    ctx.lineWidth = Math.max(1.4, cell * 0.12)
    ctx.beginPath()
    ctx.arc(ax, ay, r, 0, TAU)
    ctx.stroke()
    drawFlag(ctx, ax, ay, Math.max(10, cell * 1.5), C.assembly)
    ctx.fillStyle = C.label
    ctx.font = `600 ${Math.max(7, DEBRIEF.replay.labelSize * 0.85)}px ${FONT_MONO}`
    ctx.textAlign = 'center'
    ctx.fillText('ASSEMBLY', ax, ay + r + Math.max(8, cell * 0.75))
  }

  // seat marker (you are here)
  if (data.seat) {
    const sx = view.toX(data.seat.x + 0.5)
    const sy = view.toY(data.seat.y + 0.5)
    const r = Math.max(4, cell * DEBRIEF.replay.markerRadius)
    ctx.strokeStyle = C.seatRing
    ctx.lineWidth = Math.max(1.5, cell * 0.11)
    ctx.beginPath()
    ctx.arc(sx, sy, r * 2.1, 0, TAU)
    ctx.stroke()
    ctx.fillStyle = C.seat
    ctx.beginPath()
    ctx.arc(sx, sy, r, 0, TAU)
    ctx.fill()
    ctx.fillStyle = C.label
    ctx.font = `600 ${Math.max(7, DEBRIEF.replay.labelSize * 0.85)}px ${FONT_MONO}`
    ctx.textAlign = 'left'
    ctx.fillText('YOU', sx + r * 2.6, sy - r * 1.4)
  }

  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
}

/**
 * Build the static offscreen layer once. Returns { canvas, view, width, height, dpr, data }.
 * `width` / `height` are CSS pixels.
 */
export function buildDebriefScene(data, width, height, dpr = 1) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * dpr))
  canvas.height = Math.max(1, Math.round(height * dpr))
  const ctx = canvas.getContext('2d')
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

  const bounds = replayBounds(data.map, data.assembly)
  const view = fitReplayView(bounds, width, height)
  view.width = width
  view.height = height
  drawStaticPlan(ctx, data.map, view, data)
  return { canvas, view, width, height, dpr, data }
}

function drawArrowhead(ctx, x, y, angle, size, color) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(size, 0)
  ctx.lineTo(-size * 0.7, size * 0.6)
  ctx.lineTo(-size * 0.7, -size * 0.6)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

/**
 * Draw one frame of the replay onto `ctx` (CSS-pixel coordinate space of the
 * scene). roundTime = round elapsed seconds to show; Infinity draws the final
 * image (everything).
 */
export function drawDebriefFrame(ctx, scene, roundTime = Infinity) {
  const C = DEBRIEF.colors.map
  const R = DEBRIEF.replay
  const { view, width, height, data } = scene
  const { cell } = view
  const T = roundTime

  ctx.clearRect(0, 0, width, height)
  ctx.drawImage(scene.canvas, 0, 0, width, height)

  // ---- smoke cells (grey-blue wash) ---------------------------------------
  const smoke = data.replay?.smoke ?? []
  ctx.fillStyle = C.smoke
  for (let i = 0; i < smoke.length; i++) {
    const s = smoke[i]
    if (s.t > T) continue
    ctx.globalAlpha = R.smokeCellAlpha
    ctx.fillRect(view.toX(s.x), view.toY(s.y), cell + 0.4, cell + 0.4)
  }
  ctx.globalAlpha = 1

  // ---- fire cells (orange) -------------------------------------------------
  const fire = data.replay?.fire ?? []
  for (let i = 0; i < fire.length; i++) {
    const f = fire[i]
    if (f.t > T) continue
    const px = view.toX(f.x)
    const py = view.toY(f.y)
    const inset = cell * R.fireInset
    ctx.fillStyle = C.fireGlow
    ctx.fillRect(px - cell * 0.12, py - cell * 0.12, cell * 1.24, cell * 1.24)
    ctx.fillStyle = C.fire
    ctx.fillRect(px + inset, py + inset, cell - inset * 2, cell - inset * 2)
  }

  // ---- sprinkler heads that opened (realism V1) ----------------------------
  const sprinklers = data.replay?.sprinklers ?? []
  for (let i = 0; i < sprinklers.length; i++) {
    const s = sprinklers[i]
    if (s.t > T) continue
    const px = view.toX(s.x)
    const py = view.toY(s.y)
    ctx.strokeStyle = C.sprinkler
    ctx.lineWidth = Math.max(1.5, cell * 0.1)
    ctx.strokeRect(px + cell * 0.14, py + cell * 0.14, cell * 0.72, cell * 0.72)
    ctx.fillStyle = C.sprinkler
    ctx.beginPath()
    ctx.arc(px + cell / 2, py + cell / 2, Math.max(1.5, cell * 0.14), 0, TAU)
    ctx.fill()
  }

  // ---- player path ---------------------------------------------------------
  const path = data.replay?.path ?? []
  const seat = data.seat
  const pts = []
  if (seat) pts.push({ x: seat.x + 0.5, y: seat.y + 0.5, t: -1, exposure: 0 })
  for (let i = 0; i < path.length; i++) {
    const p = path[i]
    if (p.t > T) break
    pts.push(p)
  }

  if (pts.length > 1) {
    ctx.save()
    ctx.strokeStyle = C.playerPath
    ctx.lineWidth = R.pathWidth
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(view.toX(pts[0].x), view.toY(pts[0].y))
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(view.toX(pts[i].x), view.toY(pts[i].y))
    }
    ctx.stroke()
    ctx.restore()

    // arrowheads every R.arrowEvery cells along the visible path
    const step = R.arrowEvery
    let nextAt = step
    let acc = 0
    for (let i = 1; i < pts.length; i++) {
      const ax = pts[i - 1].x
      const ay = pts[i - 1].y
      const bx = pts[i].x
      const by = pts[i].y
      const seg = Math.hypot(bx - ax, by - ay)
      if (seg <= 1e-6) continue
      while (nextAt <= acc + seg) {
        const f = (nextAt - acc) / seg
        const px = view.toX(ax + (bx - ax) * f)
        const py = view.toY(ay + (by - ay) * f)
        drawArrowhead(ctx, px, py, Math.atan2(by - ay, bx - ax), R.arrowSize, C.playerArrow)
        nextAt += step
      }
      acc += seg
    }
  }

  // ---- amber dots where the player stood in smoke --------------------------
  const smokeThr = RESULT.recorder.smokeThreshold
  ctx.fillStyle = C.smokeDot
  for (let i = 0; i < path.length; i++) {
    const p = path[i]
    if (p.t > T) break
    if (p.exposure <= smokeThr) continue
    ctx.beginPath()
    ctx.arc(view.toX(p.x), view.toY(p.z), Math.max(2, cell * R.smokeDotRadius), 0, TAU)
    ctx.fill()
  }

  // ---- timestamps every R.timestampEvery seconds ---------------------------
  const stamps = data.replay?.timestamps ?? []
  ctx.font = `600 ${R.labelSize}px ${FONT_MONO}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  for (let i = 0; i < stamps.length; i++) {
    const m = stamps[i]
    if (m.t > T) continue
    const px = view.toX(m.x)
    const py = view.toY(m.z)
    ctx.fillStyle = C.playerPath
    ctx.beginPath()
    ctx.arc(px, py, 2.5, 0, TAU)
    ctx.fill()
    const text = `${m.t}s`
    const tw = ctx.measureText(text).width
    ctx.fillStyle = 'rgba(7, 12, 19, 0.78)'
    ctx.fillRect(px + 5, py - 8, tw + 6, 14)
    ctx.fillStyle = C.label
    ctx.fillText(text, px + 8, py)
  }

  // ---- moving player marker while animating --------------------------------
  if (Number.isFinite(T) && pts.length > 0) {
    const last = pts[pts.length - 1]
    const px = view.toX(last.x)
    const py = view.toY(last.y)
    ctx.fillStyle = C.playerDot
    ctx.beginPath()
    ctx.arc(px, py, Math.max(3, cell * R.playerDotRadius), 0, TAU)
    ctx.fill()
    ctx.strokeStyle = C.playerPath
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.arc(px, py, Math.max(5, cell * R.playerDotRadius * 1.9), 0, TAU)
    ctx.stroke()
  }
}

// ---- share card (1080 x 1350 PNG) ------------------------------------------

function fitText(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text
  let t = text
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxWidth) t = t.slice(0, -1)
  return `${t}…`
}

/**
 * Render the shareable debrief card (1080 x 1350 px) onto a canvas and return
 * it. No network — everything is drawn locally.
 */
export function renderShareCard(data) {
  const S = DEBRIEF.strings.share
  const SH = DEBRIEF.share
  const C = DEBRIEF.colors
  const canvas = document.createElement('canvas')
  canvas.width = SH.width
  canvas.height = SH.height
  const ctx = canvas.getContext('2d')

  // background + border + corner brackets
  ctx.fillStyle = SH.bg
  ctx.fillRect(0, 0, SH.width, SH.height)
  ctx.strokeStyle = SH.border
  ctx.lineWidth = 1
  ctx.strokeRect(0.5, 0.5, SH.width - 1, SH.height - 1)
  const B = SH.bracketLength
  const bi = SH.bracketInset
  ctx.strokeStyle = SH.bracket
  ctx.lineWidth = 2
  const corners = [
    [bi, bi, 1, 1],
    [SH.width - bi, bi, -1, 1],
    [bi, SH.height - bi, 1, -1],
    [SH.width - bi, SH.height - bi, -1, -1],
  ]
  for (const [x, y, sx, sy] of corners) {
    ctx.beginPath()
    ctx.moveTo(x + sx * B, y)
    ctx.lineTo(x, y)
    ctx.lineTo(x, y + sy * B)
    ctx.stroke()
  }

  // title + subtitle
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = SH.steel
  ctx.font = `700 ${SH.title.size}px ${SH.title.font}`
  ctx.fillText(S.title, SH.title.x, SH.title.y)
  ctx.fillStyle = SH.steelDim
  ctx.font = `600 ${SH.subtitle.size}px ${SH.fontMono}`
  ctx.fillText(S.subtitle, SH.subtitle.x, SH.subtitle.y)

  // result headline top-right + score
  ctx.textAlign = 'right'
  ctx.fillStyle = data.won ? SH.green : SH.red
  ctx.font = `600 ${SH.result.size}px ${SH.title.font}`
  ctx.fillText(data.won ? S.won : S.lost, SH.result.right, SH.result.y)

  ctx.fillStyle = data.won ? SH.green : SH.steel
  ctx.font = `600 ${SH.score.size}px ${SH.title.font}`
  ctx.fillText(String(data.total), SH.score.right, SH.score.y)
  ctx.fillStyle = SH.steelDim
  ctx.font = `600 ${SH.scoreLabel.size}px ${SH.fontMono}`
  ctx.fillText(`${S.scoreLabel} / 100`, SH.scoreLabel.right, SH.scoreLabel.y)

  // reason line (left, under the title)
  ctx.textAlign = 'left'
  ctx.fillStyle = SH.steel
  ctx.font = `500 ${SH.reason.size}px ${SH.fontMono}`
  ctx.fillText(fitText(ctx, data.reason || '', SH.width - SH.reason.x * 2), SH.reason.x, SH.reason.y)

  // route image: render the final replay scene at the box size, then place it
  // (the static layer is drawn to an offscreen canvas; the frame is composed
  // on a second canvas so drawDebriefFrame never draws a canvas onto itself)
  const R = SH.route
  const scene = buildDebriefScene(data, R.width, R.height, 1)
  const frameCanvas = document.createElement('canvas')
  frameCanvas.width = R.width
  frameCanvas.height = R.height
  const frameCtx = frameCanvas.getContext('2d')
  drawDebriefFrame(frameCtx, scene, Infinity)
  ctx.fillStyle = SH.panel
  ctx.fillRect(R.x, R.y, R.width, R.height)
  ctx.drawImage(frameCanvas, R.x, R.y)
  ctx.strokeStyle = SH.border
  ctx.lineWidth = 1
  ctx.strokeRect(R.x + 0.5, R.y + 0.5, R.width - 1, R.height - 1)

  // checklist: ticks, crosses and dashes in two columns
  const CL = SH.checklist
  ctx.fillStyle = SH.steelDim
  ctx.font = `600 ${CL.titleSize}px ${SH.fontMono}`
  ctx.fillText(S.checklistTitle, CL.x, CL.y)
  const items = data.checklist
  const rows = Math.ceil(items.length / CL.columns)
  const colW = (SH.width - CL.x * 2 - CL.colGap * (CL.columns - 1)) / CL.columns
  for (let i = 0; i < items.length; i++) {
    const col = Math.floor(i / rows)
    const row = i % rows
    const x = CL.x + col * (colW + CL.colGap)
    const y = CL.y + CL.titleGap + row * CL.rowHeight
    const item = items[i]
    ctx.font = `700 ${CL.markSize}px ${SH.fontMono}`
    ctx.textAlign = 'left'
    if (item.status === 'done') {
      ctx.fillStyle = SH.green
      ctx.fillText('✓', x, y)
    } else if (item.status === 'missed') {
      ctx.fillStyle = SH.red
      ctx.fillText('✗', x, y)
    } else {
      ctx.fillStyle = SH.steelDim
      ctx.fillText('–', x, y)
    }
    const short = S.shortChecklist[item.id] ?? item.label
    ctx.fillStyle = item.status === 'na' ? SH.steelDim : SH.steel
    ctx.font = `500 ${CL.labelSize}px ${SH.fontMono}`
    ctx.fillText(fitText(ctx, short, colW - CL.markSize - 14), x + CL.markSize + 12, y)
  }

  // NPC summary line (when the map has coworkers)
  if (data.npc?.summary) {
    ctx.fillStyle = SH.steelDim
    ctx.font = `500 ${SH.npc.size}px ${SH.fontMono}`
    const line = data.npc.downLine
      ? `${data.npc.summary} · ${data.npc.downLine}`
      : data.npc.summary
    ctx.fillText(line, SH.npc.x, SH.npc.y)
  }

  // tagline
  ctx.fillStyle = SH.green
  ctx.font = `700 ${SH.tagline.size}px ${SH.title.font}`
  ctx.fillText(S.tagline, SH.tagline.x, SH.tagline.y)

  return canvas
}
