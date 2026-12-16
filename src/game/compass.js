// Top-centre compass strip: heading ticks, N/E/S/W, and exit bearings.
// Open exits are green letters; the blocked exit is a red X. No React, no sim
// logic — it only reads state handed to it. Drawn at HUD.updateHz.

import { HUD, OUTSIDE } from './constants.js'

const wrap180 = (deg) => ((((deg % 360) + 540) % 360) - 180)

export function drawCompass(ctx, width, height, map, state, t) {
  const C = HUD.compass
  const player = state.player
  const yaw = player?.yaw ?? 0
  // yaw 0 faces north (-Z); positive yaw turns left, so compass heading is -yaw
  const heading = (((-yaw * 180) / Math.PI % 360) + 360) % 360
  const half = C.spanDeg / 2
  const pxPerDeg = width / C.spanDeg
  const baseY = height - C.baselineY

  ctx.clearRect(0, 0, width, height)

  // backing + baseline
  ctx.fillStyle = C.backing
  ctx.fillRect(0, 0, width, height)
  ctx.strokeStyle = C.baseline
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(0, baseY + 0.5)
  ctx.lineTo(width, baseY + 0.5)
  ctx.stroke()

  // heading ticks
  ctx.strokeStyle = C.tickColor
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const first = Math.ceil((heading - half) / C.tickDeg) * C.tickDeg
  for (let a = first; a <= heading + half; a += C.tickDeg) {
    const x = width / 2 + (a - heading) * pxPerDeg
    if (x < -2 || x > width + 2) continue
    const norm = ((a % 360) + 360) % 360
    const cardinal = norm % C.cardinalDeg === 0
    const major = norm % C.majorDeg === 0
    const len = cardinal ? C.cardinalLength : major ? C.majorLength : C.tickLength
    ctx.beginPath()
    ctx.moveTo(x, baseY)
    ctx.lineTo(x, baseY - len)
    ctx.stroke()
    if (cardinal) {
      ctx.fillStyle = C.labelColor
      ctx.font = `600 ${C.labelSize}px ${HUD.fonts.numbers}`
      ctx.fillText('NESW'[Math.round(norm / 90) % 4], x, C.labelSize / 2 + 1)
    }
  }

  // exit bearings
  if (player && map?.exits) {
    const blockedId = state.usualExit?.id ?? null
    for (const exit of map.exits) {
      const dx = exit.x + 0.5 - player.x
      const dz = exit.y + 0.5 - player.z
      const bearing = ((Math.atan2(dx, -dz) * 180) / Math.PI % 360 + 360) % 360
      const rel = wrap180(bearing - heading)
      if (Math.abs(rel) > half - 2) continue
      const x = width / 2 + rel * pxPerDeg
      const blocked = exit.id === blockedId
      if (blocked) {
        const s = C.exitSize * 0.34
        ctx.strokeStyle = C.blockedColor
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.moveTo(x - s, C.markerY - s)
        ctx.lineTo(x + s, C.markerY + s)
        ctx.moveTo(x + s, C.markerY - s)
        ctx.lineTo(x - s, C.markerY + s)
        ctx.stroke()
      } else {
        ctx.fillStyle = C.exitColor
        ctx.font = `600 ${C.exitSize}px ${HUD.fonts.numbers}`
        ctx.fillText(exit.id, x, C.markerY)
      }
      // small stem down to the baseline in the same colour
      ctx.strokeStyle = blocked ? C.blockedColor : C.exitColor
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(x, baseY - 1)
      ctx.lineTo(x, baseY - 5)
      ctx.stroke()
    }
  }

  // assembly-point flag bearing: shown once the player is outside (phase outside)
  if (player && state.assembly && state.round?.phase === 'outside') {
    const dx = state.assembly.worldX - player.x
    const dz = state.assembly.worldZ - player.z
    const bearing = ((Math.atan2(dx, -dz) * 180) / Math.PI % 360 + 360) % 360
    const rel = wrap180(bearing - heading)
    if (Math.abs(rel) <= half - 2) {
      const x = width / 2 + rel * pxPerDeg
      const top = C.markerY - 5
      // white pole with a green flag
      ctx.strokeStyle = OUTSIDE.colors.compassFlagPole
      ctx.lineWidth = 1.25
      ctx.beginPath()
      ctx.moveTo(x, baseY - 1)
      ctx.lineTo(x, top)
      ctx.stroke()
      ctx.fillStyle = OUTSIDE.colors.compassFlag
      ctx.beginPath()
      ctx.moveTo(x, top)
      ctx.lineTo(x + 7, top + 2.5)
      ctx.lineTo(x, top + 5)
      ctx.closePath()
      ctx.fill()
      // small stem down to the baseline in the flag colour
      ctx.strokeStyle = OUTSIDE.colors.compassFlag
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(x, baseY - 1)
      ctx.lineTo(x, baseY - 5)
      ctx.stroke()
    }
  }

  // centre heading caret
  ctx.fillStyle = C.caretColor
  ctx.beginPath()
  ctx.moveTo(width / 2, baseY - C.caretSize)
  ctx.lineTo(width / 2 - C.caretSize, baseY + 1)
  ctx.lineTo(width / 2 + C.caretSize, baseY + 1)
  ctx.closePath()
  ctx.fill()

  // fade the strip's ends
  const fadeW = width * C.edgeFade
  const left = ctx.createLinearGradient(0, 0, fadeW, 0)
  left.addColorStop(0, C.edgeFadeColor)
  left.addColorStop(1, 'rgba(8, 12, 18, 0)')
  ctx.fillStyle = left
  ctx.fillRect(0, 0, fadeW, height)
  const right = ctx.createLinearGradient(width - fadeW, 0, width, 0)
  right.addColorStop(0, 'rgba(8, 12, 18, 0)')
  right.addColorStop(1, C.edgeFadeColor)
  ctx.fillStyle = right
  ctx.fillRect(width - fadeW, 0, fadeW, height)
}
