// Minimap drawing: a blueprint-style, north-up evacuation plan of the grid.
// No React and no sim logic — it only reads state handed to it.
//
// The static layer (floors, walls, doors, grid) is rendered once to an
// offscreen canvas. The dynamic layer (smoke, fire, fog of war, exits, player)
// is cheap: a few rects per cell plus a handful of shapes, redrawn ~10 Hz.

import { DOORS, HUD, LIFT, OUTSIDE, REFUGE } from './constants.js'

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
export function fitMap(map, width, height, margin = 0) {
  const inset = HUD.map.inset
  const cols = map.width + margin * 2
  const rows = map.height + margin * 2
  const cell = Math.min(
    (width - inset * 2) / cols,
    (height - inset * 2) / rows,
  )
  return {
    width,
    height,
    cell,
    originX: -margin, // cell coordinate at the left / top edge of the view
    originY: -margin,
    offsetX: (width - cell * cols) / 2,
    offsetY: (height - cell * rows) / 2,
  }
}

// Map cell coordinates -> canvas pixels (handles the outdoor margin origin).
const vx = (view, x) => view.offsetX + (x - (view.originX ?? 0)) * view.cell
const vy = (view, y) => view.offsetY + (y - (view.originY ?? 0)) * view.cell

function drawStatic(ctx, map, view) {
  const M = HUD.map
  const { cell } = view

  ctx.clearRect(0, 0, view.width, view.height)
  ctx.fillStyle = M.backing
  ctx.fillRect(0, 0, view.width, view.height)

  // outdoor margin (only in the expanded layer shown once the player is out):
  // dim grass, a pavement apron around the building and the fence ring
  const margin = -view.originX
  if (margin > 0) {
    const x0 = vx(view, -margin)
    const y0 = vy(view, -margin)
    const x1 = vx(view, map.width + margin)
    const y1 = vy(view, map.height + margin)
    ctx.fillStyle = OUTSIDE.colors.minimapGrass
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0)
    const pw = OUTSIDE.ground.pavementWidth
    ctx.fillStyle = OUTSIDE.colors.minimapPavement
    ctx.fillRect(vx(view, -pw), vy(view, -pw), (map.width + pw * 2) * cell, (map.height + pw * 2) * cell)
    // fence ring: thin stroke along the outer boundary cells
    ctx.strokeStyle = OUTSIDE.colors.minimapFence
    ctx.lineWidth = Math.max(1, cell * 0.5)
    ctx.strokeRect(x0 + cell * 0.5, y0 + cell * 0.5, x1 - x0 - cell, y1 - y0 - cell)
  }

  // floors and doors
  for (let y = 0; y < map.height; y++) {
    const row = map.cells[y]
    for (let x = 0; x < map.width; x++) {
      const ch = row[x]
      if (!WALKABLE.has(ch)) continue
      const px = vx(view, x)
      const py = vy(view, y)
      ctx.fillStyle = ch === 'D' ? M.doorColor : M.floorColor
      ctx.fillRect(px, py, cell, cell)
    }
  }

  // thin grid over the building plan
  ctx.lineWidth = 0.5
  for (let x = 0; x <= map.width; x++) {
    ctx.strokeStyle = x % M.gridMajorEvery === 0 ? M.gridMajorColor : M.gridColor
    const px = Math.round(vx(view, x)) + 0.5
    ctx.beginPath()
    ctx.moveTo(px, vy(view, 0))
    ctx.lineTo(px, vy(view, map.height))
    ctx.stroke()
  }
  for (let y = 0; y <= map.height; y++) {
    ctx.strokeStyle = y % M.gridMajorEvery === 0 ? M.gridMajorColor : M.gridColor
    const py = Math.round(vy(view, y)) + 0.5
    ctx.beginPath()
    ctx.moveTo(vx(view, 0), py)
    ctx.lineTo(vx(view, map.width), py)
    ctx.stroke()
  }

  // steel-blue wall blocks with a thin lighter edge
  ctx.lineWidth = 0.5
  for (let y = 0; y < map.height; y++) {
    const row = map.cells[y]
    for (let x = 0; x < map.width; x++) {
      if (row[x] !== '#') continue
      const px = vx(view, x)
      const py = vy(view, y)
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
      const px = vx(view, x)
      const py = vy(view, y)
      ctx.strokeStyle = M.doorEdge
      ctx.strokeRect(px + 0.5, py + 0.5, cell - 1, cell - 1)
    }
  }

  // lift / stair glyphs: L cells get an amber outline + L glyph (the trap),
  // S cells get a small steel stairs pictogram
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (let y = 0; y < map.height; y++) {
    const row = map.cells[y]
    for (let x = 0; x < map.width; x++) {
      const ch = row[x]
      if (ch !== 'L' && ch !== 'S') continue
      const px = vx(view, x)
      const py = vy(view, y)
      if (ch === 'L') {
        ctx.fillStyle = LIFT.colors.minimapLiftFill
        ctx.fillRect(px + 1, py + 1, Math.max(0, cell - 2), Math.max(0, cell - 2))
        const inset = Math.max(1.5, cell * 0.16)
        ctx.strokeStyle = LIFT.colors.minimapLift
        ctx.lineWidth = Math.max(1, cell * 0.09)
        ctx.strokeRect(px + inset, py + inset, cell - inset * 2, cell - inset * 2)
        ctx.fillStyle = LIFT.colors.minimapLift
        ctx.font = `600 ${Math.max(6, cell * 0.56)}px ${HUD.fonts.mono}`
        ctx.fillText('L', px + cell / 2, py + cell / 2 + 0.5)
      } else {
        // stairs pictogram: four ascending steps
        ctx.strokeStyle = LIFT.colors.minimapStairs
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
        ctx.fillRect(vx(view, x) + inset, vy(view, y) + inset, cell - inset * 2, cell - inset * 2)
      }
    }
  }
}

/**
 * Build the reusable static layer at `dpr` resolution.
 * `options.margin` (default 0) extends the layer with the outdoor margin.
 */
export function buildStaticLayer(map, width, height, dpr, options = {}) {
  const margin = options.margin ?? 0
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * dpr))
  canvas.height = Math.max(1, Math.round(height * dpr))
  const ctx = canvas.getContext('2d')
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

  const view = fitMap(map, width, height, margin)
  drawStatic(ctx, map, view)
  return { canvas, view, margin }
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
  const { cell } = view
  const { width: W, height: H } = map
  const { seen, visible } = fog

  // unseen cells: opaque cover
  ctx.fillStyle = F.unseen
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (seen[y * W + x]) continue
      ctx.fillRect(vx(view, x), vy(view, y), cell, cell)
    }
  }

  // seen but out of view: dim veil
  ctx.fillStyle = F.dim
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x
      if (!seen[i] || visible[i]) continue
      ctx.fillRect(vx(view, x), vy(view, y), cell, cell)
    }
  }
}

// ---- dynamic layer ---------------------------------------------------------

function drawSmoke(ctx, smoke, view) {
  const M = HUD.map
  const { cell } = view
  const c = smoke.concentration
  const w = smoke.width

  for (let i = 0; i < c.length; i++) {
    const v = c[i]
    if (v < M.smokeVisibleAbove) continue
    const x = i % w
    const y = (i / w) | 0
    ctx.fillStyle = `rgba(${M.smokeColor}, ${(v * M.smokeMaxAlpha).toFixed(3)})`
    ctx.fillRect(vx(view, x), vy(view, y), cell, cell)
  }
}

function drawFire(ctx, fire, view, t) {
  const M = HUD.map
  const { cell } = view
  const inset = cell * M.fireInset
  const size = Math.max(1, cell - inset * 2)

  ctx.fillStyle = M.fireColor
  for (const cellRef of fire.burning) {
    const flick = clamp01(
      0.75 + M.fireFlicker * Math.sin(t * M.fireFlickerHz + cellRef.x * 1.7 + cellRef.y * 2.3),
    )
    ctx.globalAlpha = flick
    ctx.fillRect(
      vx(view, cellRef.x) + inset,
      vy(view, cellRef.y) + inset,
      size,
      size,
    )
  }
  ctx.globalAlpha = 1
}

// Door state: a closed door is a small bar across the doorway, an open door
// is a gap (the cell reads as floor). Doors not in the runtime system (e.g.
// the posted wall map before a round) keep their static outline.
function drawDoors(ctx, map, doors, view) {
  if (!doors || !doors.doors) return
  const { cell } = view
  const bar = Math.max(1.5, cell * DOORS.colors.minimapClosedWidth)

  for (const door of doors.doors) {
    const px = vx(view, door.x)
    const py = vy(view, door.y)
    if (door.state === 'open') {
      ctx.fillStyle = DOORS.colors.minimapOpenGap
      ctx.fillRect(px + 0.5, py + 0.5, cell - 1, cell - 1)
      continue
    }
    const wallsLR = map.cells[door.y]?.[door.x - 1] === '#' && map.cells[door.y]?.[door.x + 1] === '#'
    const wallsUD = map.cells[door.y - 1]?.[door.x] === '#' && map.cells[door.y + 1]?.[door.x] === '#'
    const alongX = wallsLR || !wallsUD
    ctx.fillStyle = DOORS.colors.minimapClosedBar
    if (alongX) {
      // wall runs east-west: bar spans the opening left-right
      ctx.fillRect(px + cell * 0.14, py + (cell - bar) / 2, cell * 0.72, bar)
    } else {
      ctx.fillRect(px + (cell - bar) / 2, py + cell * 0.14, bar, cell * 0.72)
    }
  }
}

function drawExits(ctx, map, usualExitId, view) {
  const M = HUD.map
  const { cell } = view
  const side = Math.max(5, cell * M.exitSquare)
  const fontPx = Math.max(7, cell * M.exitLetterScale)

  ctx.font = `600 ${fontPx}px ${HUD.fonts.numbers}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  for (const exit of map.exits ?? []) {
    const cx = vx(view, exit.x + 0.5)
    const cy = vy(view, exit.y + 0.5)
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
  const { cell } = view

  const cx = vx(view, player.x)
  const cy = vy(view, player.z)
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

// Coworker NPCs: small steel-blue dots, drawn only for cells currently in view
// (same fog-of-war rule as the player), never state colours. Only called on
// the live tactical minimap (with fog); the posted wall map shows none.
function drawNpcs(ctx, npcs, view, fog, map) {
  const M = HUD.map
  const { cell } = view
  const r = Math.max(1.5, cell * M.npcDotRadius)
  ctx.fillStyle = M.npcColor
  for (const npc of npcs) {
    const cx = Math.floor(npc.x)
    const cy = Math.floor(npc.z)
    if (cx < 0 || cy < 0 || cx >= map.width || cy >= map.height) continue
    if (!fog.visible[cy * map.width + cx]) continue
    const px = vx(view, npc.x)
    const py = vy(view, npc.z)
    ctx.beginPath()
    ctx.arc(px, py, r, 0, TAU)
    ctx.fill()
  }
}

// Area of refuge marker: a small green shield glyph on the live tactical
// minimap (Training mode only — the posted wall map and Real mode do not draw
// it). Always visible like exits, with a soft pulse.
function drawRefuge(ctx, refuge, view, t) {
  const { cell } = view
  const cx = vx(view, refuge.cx)
  const cy = vy(view, refuge.cz)
  const pulse = 0.5 + 0.5 * Math.sin(t * TAU * REFUGE.minimap.pulseHz)
  const s = Math.max(5, cell * REFUGE.minimap.glyphSize)
  const w = s * 0.78
  const h = s
  const top = cy - h * 0.52
  ctx.save()
  ctx.globalAlpha = 0.78 + 0.22 * pulse
  // shield outline
  ctx.beginPath()
  ctx.moveTo(cx - w / 2, top)
  ctx.lineTo(cx + w / 2, top)
  ctx.lineTo(cx + w / 2, top + h * 0.46)
  ctx.quadraticCurveTo(cx + w / 2, top + h * 0.8, cx, top + h)
  ctx.quadraticCurveTo(cx - w / 2, top + h * 0.8, cx - w / 2, top + h * 0.46)
  ctx.closePath()
  ctx.fillStyle = REFUGE.colors.minimapRefuge
  ctx.fill()
  // knocked-out plus (aid / refuge mark)
  ctx.strokeStyle = REFUGE.colors.minimapInk
  ctx.lineWidth = Math.max(1, s * 0.16)
  ctx.beginPath()
  ctx.moveTo(cx, top + h * 0.24)
  ctx.lineTo(cx, top + h * 0.62)
  ctx.moveTo(cx - w * 0.22, top + h * 0.43)
  ctx.lineTo(cx + w * 0.22, top + h * 0.43)
  ctx.stroke()
  ctx.restore()
}

function drawAssembly(ctx, assembly, view, t) {
  const { cell } = view
  const cx = vx(view, assembly.worldX)
  const cy = vy(view, assembly.worldZ)
  const pulse = 0.5 + 0.5 * Math.sin(t * TAU * 0.6)
  const ringR = Math.max(3, (assembly.radius ?? 1.5) * cell)

  ctx.strokeStyle = OUTSIDE.colors.minimapAssemblyRing
  ctx.lineWidth = 1.25
  ctx.beginPath()
  ctx.arc(cx, cy, ringR * (0.9 + 0.15 * pulse), 0, TAU)
  ctx.stroke()

  // small flag: green square with a dark pole tick, readable at minimap scale
  const s = Math.max(4, cell * 0.85)
  ctx.fillStyle = OUTSIDE.colors.minimapAssembly
  ctx.fillRect(cx - s / 2, cy - s / 2, s, s)
  ctx.fillStyle = INK
  ctx.fillRect(cx - s * 0.1, cy - s * 0.42, Math.max(1, s * 0.2), s * 0.84)
  ctx.beginPath()
  ctx.moveTo(cx + s * 0.05, cy - s * 0.38)
  ctx.lineTo(cx + s * 0.42, cy - s * 0.2)
  ctx.lineTo(cx + s * 0.05, cy - s * 0.02)
  ctx.closePath()
  ctx.fillStyle = OUTSIDE.colors.minimapAssembly
  ctx.fill()
}

function drawYouAreHere(ctx, player, view) {
  const M = HUD.map
  const O = M.overlay
  const { width, height } = view

  const px = vx(view, player.x)
  const py = vy(view, player.z)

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

  if (state.doors) drawDoors(ctx, map, state.doors, view)

  if (fog) {
    if (state.smoke) drawSmoke(ctx, state.smoke, view)
    if (state.fire) drawFire(ctx, state.fire, view, t)
    drawFog(ctx, fog, map, view)
  }

  // coworker dots: live minimap only, in-view cells only (fog of war)
  if (fog && state.npcs) drawNpcs(ctx, state.npcs, view, fog, map)
  // area of refuge shield: live tactical minimap (Training) only
  if (fog && state.refuge) drawRefuge(ctx, state.refuge, view, t)

  // exits stay visible even through fog, like the posted wall map
  drawExits(ctx, map, state.usualExit?.id ?? null, view)
  // once the player is outside, the expanded plan shows the assembly marker
  if (fog && state.round?.phase === 'outside' && state.assembly) {
    drawAssembly(ctx, state.assembly, view, t)
  }
  if (state.player) drawPlayer(ctx, state.player, view, t)
  if (!fog && state.player) drawYouAreHere(ctx, state.player, view)
}
