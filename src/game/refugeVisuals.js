// Area-of-refuge visuals (mechanics 4, part 2): a green lit AREA OF REFUGE
// wall sign with an original wheelchair pictogram, and a floor square decal
// with a rim of light. Three cheap unlit draw calls, all runtime-only from the
// map — nothing about the refuge is stored in map JSON. Tunables in REFUGE.

import * as THREE from 'three'
import { REFUGE } from './constants.js'

const FONT_MONO = '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace'
const FONT_NUMBERS = '"Barlow Condensed", "Inter Tight", Arial, sans-serif'

function makeCanvasTexture(width, height, draw) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  draw(ctx, width, height)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

/** Original stylised wheelchair pictogram, drawn with simple strokes. */
function drawWheelchair(ctx, cx, cy, s, color) {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.strokeStyle = color
  ctx.fillStyle = color
  ctx.lineWidth = Math.max(2, s * 0.09)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  // wheel
  ctx.beginPath()
  ctx.arc(0, s * 0.22, s * 0.42, 0, Math.PI * 2)
  ctx.stroke()
  // hub
  ctx.beginPath()
  ctx.arc(0, s * 0.22, s * 0.07, 0, Math.PI * 2)
  ctx.fill()
  // seat + backrest
  ctx.beginPath()
  ctx.moveTo(-s * 0.34, -s * 0.1)
  ctx.lineTo(s * 0.08, -s * 0.1)
  ctx.lineTo(s * 0.14, s * 0.12)
  ctx.moveTo(-s * 0.34, -s * 0.52)
  ctx.lineTo(-s * 0.34, -s * 0.1)
  ctx.stroke()
  // leg + footrest
  ctx.beginPath()
  ctx.moveTo(s * 0.1, -s * 0.06)
  ctx.lineTo(s * 0.36, s * 0.06)
  ctx.lineTo(s * 0.46, s * 0.28)
  ctx.stroke()
  // head
  ctx.beginPath()
  ctx.arc(-s * 0.26, -s * 0.76, s * 0.13, 0, Math.PI * 2)
  ctx.fill()
  // arm reaching toward the wheel
  ctx.beginPath()
  ctx.moveTo(-s * 0.12, -s * 0.3)
  ctx.lineTo(s * 0.16, -s * 0.04)
  ctx.stroke()
  ctx.restore()
}

function makeDecalTexture() {
  const C = REFUGE.colors
  return makeCanvasTexture(256, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h)
    // soft green square fill
    ctx.fillStyle = 'rgba(61, 255, 143, 0.12)'
    ctx.fillRect(18, 18, w - 36, h - 36)
    // dashed square outline
    ctx.strokeStyle = 'rgba(61, 255, 143, 0.75)'
    ctx.lineWidth = 5
    ctx.setLineDash([14, 9])
    ctx.strokeRect(20, 20, w - 40, h - 40)
    ctx.setLineDash([])
    // faint wheelchair pictogram in the middle
    drawWheelchair(ctx, w / 2, h / 2 + 6, 64, 'rgba(61, 255, 143, 0.38)')
    // corner ticks
    ctx.strokeStyle = C.decal
    ctx.lineWidth = 6
    const k = 26
    for (const [x, y, sx, sy] of [
      [14, 14, 1, 1],
      [w - 14, 14, -1, 1],
      [14, h - 14, 1, -1],
      [w - 14, h - 14, -1, -1],
    ]) {
      ctx.beginPath()
      ctx.moveTo(x + sx * k, y)
      ctx.lineTo(x, y)
      ctx.lineTo(x, y + sy * k)
      ctx.stroke()
    }
  })
}

function makeRimTexture() {
  return makeCanvasTexture(256, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h)
    // rim of light: a glowing rounded square border
    const g = ctx.createLinearGradient(0, 0, w, h)
    g.addColorStop(0, 'rgba(61, 255, 143, 0.0)')
    g.addColorStop(0.5, 'rgba(61, 255, 143, 0.75)')
    g.addColorStop(1, 'rgba(61, 255, 143, 0.0)')
    ctx.strokeStyle = g
    ctx.shadowColor = REFUGE.colors.rim
    ctx.shadowBlur = 22
    ctx.lineWidth = 10
    ctx.strokeRect(16, 16, w - 32, h - 32)
    ctx.shadowBlur = 10
    ctx.lineWidth = 4
    ctx.strokeStyle = REFUGE.colors.rim
    ctx.strokeRect(16, 16, w - 32, h - 32)
  })
}

function makeSignTexture() {
  const C = REFUGE.colors
  return makeCanvasTexture(512, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h)
    ctx.fillStyle = C.signBg
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = C.sign
    ctx.lineWidth = 10
    ctx.strokeRect(8, 8, w - 16, h - 16)
    // wheelchair pictogram on the left
    drawWheelchair(ctx, 104, 146, 72, C.signText)
    // text on the right
    ctx.fillStyle = C.sign
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.font = `600 54px ${FONT_NUMBERS}`
    ctx.fillText('AREA OF', 198, 92)
    ctx.fillText('REFUGE', 198, 150)
    ctx.font = `500 17px ${FONT_MONO}`
    ctx.fillStyle = 'rgba(234, 243, 248, 0.72)'
    ctx.fillText('WAIT HERE IF YOU CANNOT', 200, 200)
    ctx.fillText('USE THE STAIRS', 200, 222)
  })
}

/** Nearest wall cell next to (or around) the refuge, for hanging the sign. */
function findSignWall(map, rx, ry) {
  for (let r = 1; r <= 2; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue
        const x = rx + dx
        const y = ry + dy
        if (x < 0 || y < 0 || x >= map.width || y >= map.height) continue
        if (map.cells[y][x] === '#') return { x, y, dx: -dx, dy: -dy }
      }
    }
  }
  return null
}

/**
 * Build the refuge visuals. Returns { update(t), dispose() }.
 * `refuge` is the chooseRefuge() result: { x, y, cx, cz }.
 */
export function createRefugeVisuals(scene, map, refuge) {
  if (!refuge) return { update() {}, dispose() {} }
  const disposables = []
  const track = (o) => {
    disposables.push(o)
    return o
  }

  // ---- floor square decal + rim of light -----------------------------------
  const decalTex = track(makeDecalTexture())
  const rimTex = track(makeRimTexture())
  const decalMat = track(
    new THREE.MeshBasicMaterial({
      map: decalTex,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  )
  const rimMat = track(
    new THREE.MeshBasicMaterial({
      map: rimTex,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
  )
  const planeGeo = track(new THREE.PlaneGeometry(1, 1))
  const decal = new THREE.Mesh(planeGeo, decalMat)
  decal.rotation.x = -Math.PI / 2
  decal.scale.set(0.92, 0.92, 1)
  decal.position.set(refuge.cx, 0.025, refuge.cz)
  decal.renderOrder = 2
  scene.add(decal)
  const rim = new THREE.Mesh(planeGeo, rimMat)
  rim.rotation.x = -Math.PI / 2
  rim.scale.set(1.1, 1.1, 1)
  rim.position.set(refuge.cx, 0.03, refuge.cz)
  rim.renderOrder = 2
  scene.add(rim)

  // ---- green lit wall sign -------------------------------------------------
  const signTex = track(makeSignTexture())
  const signMat = track(
    new THREE.MeshBasicMaterial({
      map: signTex,
      transparent: true,
      toneMapped: false,
      side: THREE.DoubleSide,
    }),
  )
  const sign = new THREE.Mesh(track(new THREE.PlaneGeometry(1.0, 0.5)), signMat)
  const wall = findSignWall(map, refuge.x, refuge.y)
  const signY = 1.92
  if (wall) {
    // dx,dy points from the wall cell toward the refuge cell
    if (wall.dx === 1) {
      sign.position.set(wall.x + 1.02, signY, wall.y + 0.5)
      sign.rotation.y = Math.PI / 2 // face +X into the refuge cell
    } else if (wall.dx === -1) {
      sign.position.set(wall.x - 0.02, signY, wall.y + 0.5)
      sign.rotation.y = -Math.PI / 2
    } else if (wall.dy === 1) {
      sign.position.set(wall.x + 0.5, signY, wall.y + 1.02)
      sign.rotation.y = 0 // face +Z
    } else {
      sign.position.set(wall.x + 0.5, signY, wall.y - 0.02)
      sign.rotation.y = Math.PI
    }
  } else {
    // no wall nearby: a small hanging sign above the refuge
    sign.position.set(refuge.cx, 2.35, refuge.cz)
  }
  scene.add(sign)

  function update(t) {
    const pulse = 0.5 + 0.5 * Math.sin(t * Math.PI * 2 * REFUGE.minimap.pulseHz)
    rimMat.opacity = 0.5 + 0.35 * pulse
    decalMat.opacity = 0.78 + 0.16 * pulse
  }

  function dispose() {
    scene.remove(decal, rim, sign)
    for (const d of disposables) d.dispose?.()
  }

  return { update, dispose }
}
