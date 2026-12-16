// Minimap drawing: a blueprint-style, north-up evacuation plan of the grid.
// No React and no sim logic — it only reads state handed to it.
//
// The static layer (floors, walls, doors, grid) is rendered once to an
// offscreen canvas. The dynamic layer (smoke, fire, fog of war, exits, player)
// is cheap: a few rects per cell plus a handful of shapes, redrawn ~10 Hz.

import { HUD } from './constants.js'

const WALKABLE = new Set(['.', 'D', 'E', 'L', 'S'])
const TAU = Math.PI * 2
// knocked-out marks on coloured chips (exit letters, the blocked X, arrow edge)
const INK = HUD.colors.ink

/** '#RRGGBB' + alpha -> 'rgba(r, g, b, a)'. */
export function hexToRgba(hex, alpha) {
  const n = parseInt(hex.slice(1), 16)
  const r = (n >> 16) & 255
  const g = (n >> 8) & 255
  const b = n & 255
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

const clamp01 = (v) => Math.min(1, Math.max(0, v))

/** Fit the whole grid inside the canvas, letterboxed, and return the mapping. */
export function fitMap(map, width, height) {
  const inset = HUD.map.inset
  const cell = Math.min(
    (width - inset * 2) / map.width,
    (height - inset * 2) / map.height,
  )
  return {
    width,
    height,
    cell,
    offsetX: (width - cell * map.width) / 2,
    offsetY: (height - cell * map.height) / 2,
  }
}

function drawStatic(ctx, map, view) {
  const M = HUD.map
  const { cell, offsetX, offsetY } = view

  ctx.clearRect(0, 0, view.width, view.height)
  ctx.fillStyle = M.backing
  ctx.fillRect(0, 0, view.width, view.height)

  // floors and doors
  for (let y = 0; y < map.height; y++) {
    const row = map.cells[y]
    for (let x = 0; x < map.width; x++) {
      const ch = row[x]
      if (!WALKABLE.has(ch)) continue
      const px = offsetX + x * cell
      const py = offsetY + y * cell
      ctx.fillStyle = ch === 'D' ? M.doorColor : M.floorColor
      ctx.fillRect(px, py, cell, cell)
    }
  }

  // thin grid over the whole plan
  ctx.lineWidth = 0.5
  for (let x = 0; x <= map.width; x++) {
    ctx.strokeStyle = x % M.gridMajorEvery === 0 ? M.gridMajorColor : M.gridColor
    const px = Math.round(offsetX + x * cell) + 0.5
    ctx.beginPath()
    ctx.moveTo(px, offsetY)
    ctx.lineTo(px, offsetY + map.height * cell)
    ctx.stroke()
  }
  for (let y = 0; y <= map.height; y++) {
    ctx.strokeStyle = y % M.gridMajorEvery === 0 ? M.gridMajorColor : M.gridColor
    const py = Math.round(offsetY + y * cell) + 0.5
    ctx.beginPath()
    ctx.moveTo(offsetX, py)
    ctx.lineTo(offsetX + map.width * cell, py)
    ctx.stroke()
  }

  // steel-blue wall blocks with a thin lighter edge
  ctx.lineWidth = 0.5
  for (let y = 0; y < map.height; y++) {
    const row = map.cells[y]
    for (let x = 0; x < map.width; x++) {
      if (row[x] !== '#') continue
      const px = offsetX + x * cell
      const py = offsetY + y * cell
      ctx.fillStyle = M.wallColor
      ctx.fillRect(px, py, cell, cell)
      ctx.strokeStyle = M.wallEdge
      ctx.strokeRect(px + 0.25, py + 0.25, cell - 0.5, cell - 0.5)
    }
  }

  // doors: steel outline over the door cell
  ctx.lineWidth = 1
  for (let y = 0; y < map.height; y++) {
    const row = map.cells[y]
    for (let x = 0; x < map.width; x++) {
      if (row[x] !== 'D') continue
      const px = offsetX + x * cell
      const py = offsetY + y * cell
      ctx.strokeStyle = M.doorEdge
      ctx.strokeRect(px + 0.5, py + 0.5, cell - 1, cell - 1)
    }
  }

  // lift / stair glyphs, faint like a printed plan
  ctx.fillStyle = M.labelColor
  ctx.font = `500 ${Math.max(6, cell * 0.55)}px ${HUD.fonts.mono}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (let y = 0; y < map.height; y++) {
    const row = map.cells[y]
    for (let x = 0; x < map.width; x++) {
      const ch = row[x]
      if (ch !== 'L' && ch !== 'S') continue
      ctx.fillText(ch, offsetX + (x + 0.5) * cell, offsetY + (y + 0.5) * cell + 0.5)
    }
  }

  // Furniture cells (computed at runtime by furnish.js, attached to the map
  // object as `map.furniture`): small inset blocks inside the cell.
  const furn = map.furniture?.blocked
  if (furn) {
    const inset = Math.max(1.5, cell * 0.24)
    ctx.fillStyle = M.furnitureColor ?? 'rgba(143, 179, 199, 0.42)'
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        if (!furn[y * map.width + x]) continue
        ctx.fillRect(offsetX + x * cell + inset, offsetY + y * cell + inset, cell - inset * 2, cell - inset * 2)
      }
    }
  }
}

/** Build the reusable static layer at `dpr` resolution. */
export function buildStaticLayer(map, width, height, dpr) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * dpr))
  canvas.height = Math.max(1, Math.round(height * dpr))
  const ctx = canvas.getContext('2d')
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

  const view = fitMap(map, width, height)
  drawStatic(ctx, map, view)
  return { canvas, view }
}

// ---- fog of war ------------------------------------------------------------
// `seen` persists for the round; `visible` is recomputed from the player's
// position each redraw (line of sight out to fog.viewRadius cells).

export function createFog(map) {
  const size = map.width * map.height
  return {
    seen: new Uint8Array(size),
    visible: new Uint8Array(size),
    roundId: null,
  }
}

export function resetFog(fog) {
  fog.seen.fill(0)
  fog.visible.fill(0)
}

function hasLineOfSight(map, x0, z0, x1, z1) {
  const dx = x1 - x0
  const dz = z1 - z0
  const dist = Math.hypot(dx, dz)
  const steps = Math.max(1, Math.ceil(dist / HUD.map.fog.losStep))
  const tx = Math.floor(x1)
  const ty = Math.floor(z1)
  for (let i = 1; i < steps; i++) {
    const t = i / steps
    const x = Math.floor(x0 + dx * t)
    const y = Math.floor(z0 + dz * t)
    if (x === tx && y === ty) continue
    if (map.cells[y]?.[x] === '#') return false
  }
  return true
}

export function updateFog(fog, map, player) {
  const { seen, visible } = fog
  const R = HUD.map.fog.viewRadius
  const { width: W, height: H } = map
  visible.fill(0)

  const px = player.x
  const pz = player.z
  const minX = Math.max(0, Math.floor(px - R))
  const maxX = Math.min(W - 1, Math.ceil(px + R))
  const minY = Math.max(0, Math.floor(pz - R))
  const maxY = Math.min(H - 1, Math.ceil(pz + R))

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const cx = x + 0.5
      const cy = y + 0.5
      if ((cx - px) ** 2 + (cy - pz) ** 2 > R * R) continue
      if (!hasLineOfSight(map, px, pz, cx, cy)) continue
      const i = y * W + x
      visible[i] = 1
      seen[i] = 1
    }
  }
}

function drawFog(ctx, fog, map, view) {
  const F = HUD.map.fog
  const { cell, offsetX, offsetY } = view
  const { width: W, height: H } = map
  const { seen, visible } = fog

  // unseen cells: opaque cover
  ctx.fillStyle = F.unseen
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (seen[y * W + x]) continue
      ctx.fillRect(offsetX + x * cell, offsetY + y * cell, cell, cell)
    }
  }

  // seen but out of view: dim veil
  ctx.fillStyle = F.dim
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x
      if (!seen[i] || visible[i]) continue
      ctx.fillRect(offsetX + x * cell, offsetY + y * cell, cell, cell)
    }
  }
}

// ---- dynamic layer ---------------------------------------------------------

function drawSmoke(ctx, smoke, view) {
  const M = HUD.map
  const { cell, offsetX, offsetY } = view
  const c = smoke.concentration
  const w = smoke.width

  for (let i = 0; i < c.length; i++) {
    const v = c[i]
    if (v < M.smokeVisibleAbove) continue
    const x = i % w
    const y = (i / w) | 0
    ctx.fillStyle = `rgba(${M.smokeColor}, ${(v * M.smokeMaxAlpha).toFixed(3)})`
    ctx.fillRect(offsetX + x * cell, offsetY + y * cell, cell, cell)
  }
}

function drawFire(ctx, fire, view, t) {
  const M = HUD.map
  const { cell, offsetX, offsetY } = view
  const inset = cell * M.fireInset
  const size = Math.max(1, cell - inset * 2)

  ctx.fillStyle = M.fireColor
  for (const cellRef of fire.burning) {
    const flick = clamp01(
      0.75 + M.fireFlicker * Math.sin(t * M.fireFlickerHz + cellRef.x * 1.7 + cellRef.y * 2.3),
    )
    ctx.globalAlpha = flick
    ctx.fillRect(
      offsetX + cellRef.x * cell + inset,
      offsetY + cellRef.y * cell + inset,
      size,
      size,
    )
  }
  ctx.globalAlpha = 1
}

function drawExits(ctx, map, usualExitId, view) {
  const M = HUD.map
  const { cell, offsetX, offsetY } = view
  const side = Math.max(5, cell * M.exitSquare)
  const fontPx = Math.max(7, cell * M.exitLetterScale)

  ctx.font = `600 ${fontPx}px ${HUD.fonts.numbers}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  for (const exit of map.exits ?? []) {
    const cx = offsetX + (exit.x + 0.5) * cell
    const cy = offsetY + (exit.y + 0.5) * cell
    const blocked = exit.id === usualExitId

    ctx.fillStyle = blocked ? M.blockedColor : M.exitColor
    ctx.fillRect(cx - side / 2, cy - side / 2, side, side)

    if (blocked) {
      // a dark X cut across the red square
      ctx.strokeStyle = INK
      ctx.lineWidth = Math.max(1, side * 0.14)
      ctx.beginPath()
      ctx.moveTo(cx - side * 0.3, cy - side * 0.3)
      ctx.lineTo(cx + side * 0.3, cy + side * 0.3)
      ctx.moveTo(cx + side * 0.3, cy - side * 0.3)
      ctx.lineTo(cx - side * 0.3, cy + side * 0.3)
      ctx.stroke()
    } else {
      ctx.fillStyle = INK
      ctx.fillText(exit.id, cx, cy + 0.5)
    }
  }
}

function drawPlayer(ctx, player, view, t) {
  const M = HUD.map
  const { cell, offsetX, offsetY } = view

  const cx = offsetX + player.x * cell
  const cy = offsetY + player.z * cell
  // yaw 0 faces -Z, which is north / up on the plan
  const dx = -Math.sin(player.yaw)
  const dy = -Math.cos(player.yaw)
  const angle = Math.atan2(dy, dx)

  // faint view cone
  const reach = cell * M.coneLength
  const cone = ctx.createRadialGradient(cx, cy, 0, cx, cy, reach)
  cone.addColorStop(0, hexToRgba(M.playerColor, M.coneAlpha))
  cone.addColorStop(1, hexToRgba(M.playerColor, 0))
  ctx.fillStyle = cone
  ctx.beginPath()
  ctx.moveTo(cx, cy)
  ctx.arc(cx, cy, reach, angle - M.coneHalfAngle, angle + M.coneHalfAngle)
  ctx.closePath()
  ctx.fill()

  // pulsing ring
  const pulse = 0.5 + 0.5 * Math.sin(t * TAU * M.ringHz)
  ctx.strokeStyle = hexToRgba(M.playerColor, M.ringAlpha)
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.arc(cx, cy, cell * (M.ringRadius + M.ringPulse * pulse), 0, TAU)
  ctx.stroke()

  // facing arrow
  const length = cell * M.playerLength
  const halfWidth = (cell * M.playerWidth) / 2
  const tipX = cx + dx * length * 0.6
  const tipY = cy + dy * length * 0.6
  const backX = cx - dx * length * 0.4
  const backY = cy - dy * length * 0.4
  const perpX = -dy * halfWidth
  const perpY = dx * halfWidth

  ctx.beginPath()
  ctx.moveTo(tipX, tipY)
  ctx.lineTo(backX + perpX, backY + perpY)
  ctx.lineTo(backX - perpX, backY - perpY)
  ctx.closePath()
  ctx.fillStyle = M.playerColor
  ctx.fill()
  ctx.strokeStyle = INK
  ctx.lineWidth = 0.75
  ctx.stroke()
}

function drawYouAreHere(ctx, player, view) {
  const M = HUD.map
  const O = M.overlay
  const { cell, offsetX, offsetY, width, height } = view

  const px = offsetX + player.x * cell
  const py = offsetY + player.z * cell

  ctx.font = `500 ${O.calloutSize}px ${HUD.fonts.mono}`
  const tw = ctx.measureText(O.calloutText).width
  const padX = 6
  const boxW = tw + padX * 2
  const boxH = O.calloutSize + 8

  let bx = px + O.calloutOffset
  let by = py - O.calloutOffset - boxH
  if (bx + boxW > width - 4) bx = px - O.calloutOffset - boxW
  if (by < 4) by = py + O.calloutOffset
  bx = Math.max(4, bx)
  by = Math.min(height - boxH - 4, by)

  // leader line from the player marker to the nearest box edge
  const anchorX = Math.max(bx, Math.min(px, bx + boxW))
  const anchorY = Math.max(by, Math.min(py, by + boxH))
  ctx.strokeStyle = M.playerColor
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(px, py)
  ctx.lineTo(anchorX, anchorY)
  ctx.stroke()

  ctx.fillStyle = 'rgba(7, 12, 19, 0.88)'
  ctx.fillRect(bx, by, boxW, boxH)
  ctx.strokeStyle = M.playerColor
  ctx.lineWidth = 1
  ctx.strokeRect(bx + 0.5, by + 0.5, boxW - 1, boxH - 1)

  ctx.fillStyle = M.playerColor
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText(O.calloutText, bx + padX, by + boxH / 2 + 0.5)
}

/**
 * Redraw the map. `state` is the live HUD state ref:
 * { smoke, fire, player, usualExit }.
 * Pass `fog` for the live tactical minimap; pass null for the large posted
 * wall map (full plan, no fog, no live smoke/fire, plus YOU ARE HERE).
 */
export function drawMinimap(ctx, staticLayer, map, state, t, fog = null) {
  const { canvas, view } = staticLayer
  ctx.clearRect(0, 0, view.width, view.height)
  ctx.drawImage(canvas, 0, 0, view.width, view.height)

  if (fog) {
    if (state.smoke) drawSmoke(ctx, state.smoke, view)
    if (state.fire) drawFire(ctx, state.fire, view, t)
    drawFog(ctx, fog, map, view)
  }

  // exits stay visible even through fog, like the posted wall map
  drawExits(ctx, map, state.usualExit?.id ?? null, view)
  if (state.player) drawPlayer(ctx, state.player, view, t)
  if (!fog && state.player) drawYouAreHere(ctx, state.player, view)
}
