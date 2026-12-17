// Procedural canvas textures + CC0 photo texture loading.
// Every texture starts as a matching procedural canvas so the world never
// waits on the network; the CC0 JPG in public/textures swaps in when loaded.

import * as THREE from 'three'
import { LOOK, REALISM } from './constants.js'

function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function canvasTexture(w, h, draw, { repeat = true, srgb = true } = {}) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')
  draw(ctx, w, h)
  const tex = new THREE.CanvasTexture(c)
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping
    tex.wrapT = THREE.RepeatWrapping
  }
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

function speckle(ctx, w, h, r, count, alpha, light = true) {
  for (let i = 0; i < count; i++) {
    const x = r() * w
    const y = r() * h
    const s = 0.5 + r() * 2
    const v = light ? 255 : 0
    ctx.fillStyle = `rgba(${v},${v},${v},${alpha * r()})`
    ctx.fillRect(x, y, s, s)
  }
}

// ---- surface fallbacks -----------------------------------------------------

function fallbackLinoleum() {
  return canvasTexture(512, 512, (ctx, w, h) => {
    const r = rng(11)
    ctx.fillStyle = '#8d8375'
    ctx.fillRect(0, 0, w, h)
    for (let i = 0; i < 900; i++) {
      const g = 120 + r() * 40
      ctx.fillStyle = `rgba(${g},${g - 6},${g - 14},0.18)`
      ctx.fillRect(r() * w, r() * h, 2 + r() * 10, 2 + r() * 10)
    }
    speckle(ctx, w, h, r, 2500, 0.12, true)
    speckle(ctx, w, h, r, 1600, 0.12, false)
    // tile seams (2 x 2 per texture)
    ctx.strokeStyle = 'rgba(40,36,30,0.35)'
    ctx.lineWidth = 1.5
    for (let i = 0; i <= 2; i++) {
      const p = (i * w) / 2
      ctx.beginPath()
      ctx.moveTo(p, 0)
      ctx.lineTo(p, h)
      ctx.moveTo(0, p)
      ctx.lineTo(w, p)
      ctx.stroke()
    }
  })
}

function fallbackPlaster() {
  return canvasTexture(512, 512, (ctx, w, h) => {
    const r = rng(23)
    ctx.fillStyle = '#d6d0c4'
    ctx.fillRect(0, 0, w, h)
    for (let i = 0; i < 700; i++) {
      const g = 190 + r() * 40
      ctx.fillStyle = `rgba(${g},${g - 4},${g - 12},0.2)`
      ctx.beginPath()
      ctx.arc(r() * w, r() * h, 4 + r() * 26, 0, Math.PI * 2)
      ctx.fill()
    }
    speckle(ctx, w, h, r, 1800, 0.1, false)
  })
}

function fallbackCeiling() {
  return canvasTexture(512, 512, (ctx, w, h) => {
    const r = rng(37)
    ctx.fillStyle = '#c9c6bc'
    ctx.fillRect(0, 0, w, h)
    speckle(ctx, w, h, r, 2600, 0.12, false)
    speckle(ctx, w, h, r, 1200, 0.1, true)
    // acoustic tile grid: 2 x 2 tiles
    ctx.strokeStyle = 'rgba(70,68,62,0.55)'
    ctx.lineWidth = 3
    for (let i = 0; i <= 2; i++) {
      const p = (i * w) / 2
      ctx.beginPath()
      ctx.moveTo(p, 0)
      ctx.lineTo(p, h)
      ctx.moveTo(0, p)
      ctx.lineTo(w, p)
      ctx.stroke()
    }
  })
}

function fallbackDoor() {
  return canvasTexture(256, 512, (ctx, w, h) => {
    const r = rng(41)
    ctx.fillStyle = '#a88a63'
    ctx.fillRect(0, 0, w, h)
    for (let i = 0; i < 60; i++) {
      const y = r() * h
      ctx.strokeStyle = `rgba(${70 + r() * 40},${50 + r() * 30},${25 + r() * 20},0.28)`
      ctx.lineWidth = 1 + r() * 2
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.bezierCurveTo(w * 0.3, y + (r() - 0.5) * 10, w * 0.7, y + (r() - 0.5) * 10, w, y)
      ctx.stroke()
    }
  })
}

/** Mottled roughness map: green channel scales the floor's gloss. */
function makeRoughnessVariation() {
  return canvasTexture(
    256,
    256,
    (ctx, w, h) => {
      const r = rng(53)
      ctx.fillStyle = 'rgb(150,150,150)'
      ctx.fillRect(0, 0, w, h)
      for (let i = 0; i < 260; i++) {
        const g = 70 + r() * 170
        ctx.fillStyle = `rgba(${g},${g},${g},0.22)`
        ctx.beginPath()
        ctx.arc(r() * w, r() * h, 8 + r() * 40, 0, Math.PI * 2)
        ctx.fill()
      }
      // scuffed seams darker = glossier
      ctx.strokeStyle = 'rgba(60,60,60,0.5)'
      ctx.lineWidth = 2
      for (let i = 0; i <= 2; i++) {
        const p = (i * w) / 2
        ctx.beginPath()
        ctx.moveTo(p, 0)
        ctx.lineTo(p, h)
        ctx.moveTo(0, p)
        ctx.lineTo(w, p)
        ctx.stroke()
      }
    },
    { srgb: false },
  )
}

// ---- decals / graphics -----------------------------------------------------

function makeSootTexture() {
  return canvasTexture(
    256,
    256,
    (ctx, w, h) => {
      const r = rng(71)
      // soft dark core, ragged edges: a plume rising from the bottom centre
      const g = ctx.createRadialGradient(w / 2, h * 0.62, 8, w / 2, h * 0.5, w * 0.52)
      g.addColorStop(0, 'rgba(8,7,6,0.95)')
      g.addColorStop(0.45, 'rgba(10,9,8,0.72)')
      g.addColorStop(0.8, 'rgba(12,11,10,0.25)')
      g.addColorStop(1, 'rgba(12,11,10,0)')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, w, h)
      for (let i = 0; i < 90; i++) {
        const a = r() * Math.PI * 2
        const d = r() * w * 0.42
        const x = w / 2 + Math.cos(a) * d
        const y = h * 0.58 + Math.sin(a) * d * 0.85
        const rad = 4 + r() * 22
        const g2 = ctx.createRadialGradient(x, y, 0, x, y, rad)
        g2.addColorStop(0, `rgba(8,7,6,${0.18 + r() * 0.25})`)
        g2.addColorStop(1, 'rgba(8,7,6,0)')
        ctx.fillStyle = g2
        ctx.beginPath()
        ctx.arc(x, y, rad, 0, Math.PI * 2)
        ctx.fill()
      }
    },
    { repeat: false },
  )
}

function makePaperTexture() {
  return canvasTexture(
    64,
    96,
    (ctx, w, h) => {
      ctx.fillStyle = '#e8e2d2'
      ctx.fillRect(0, 0, w, h)
      ctx.fillStyle = 'rgba(40,40,44,0.55)'
      for (let y = 14; y < h - 8; y += 9) {
        ctx.fillRect(8, y, w - 16 - (y % 3) * 6, 2)
      }
      ctx.fillStyle = 'rgba(160,50,40,0.5)'
      ctx.fillRect(8, 6, 18, 3)
    },
    { repeat: false },
  )
}

function makeNoticeTexture() {
  return canvasTexture(
    512,
    320,
    (ctx, w, h) => {
      const r = rng(89)
      ctx.fillStyle = '#6e5840' // cork
      ctx.fillRect(0, 0, w, h)
      speckle(ctx, w, h, r, 1400, 0.14, false)
      ctx.strokeStyle = '#3a2c1e'
      ctx.lineWidth = 14
      ctx.strokeRect(7, 7, w - 14, h - 14)
      const sheets = [
        [40, 46, 130, 170, '#efe9d8'],
        [190, 34, 150, 110, '#f5f1e4'],
        [360, 52, 110, 150, '#dfe8e2'],
        [210, 168, 132, 112, '#f2e3c8'],
        [66, 232, 120, 60, '#e6d9c0'],
      ]
      for (const [x, y, sw, sh, col] of sheets) {
        ctx.save()
        ctx.translate(x + sw / 2, y + sh / 2)
        ctx.rotate((r() - 0.5) * 0.08)
        ctx.fillStyle = 'rgba(0,0,0,0.25)'
        ctx.fillRect(-sw / 2 + 3, -sh / 2 + 4, sw, sh)
        ctx.fillStyle = col
        ctx.fillRect(-sw / 2, -sh / 2, sw, sh)
        ctx.fillStyle = 'rgba(40,42,48,0.45)'
        for (let ly = -sh / 2 + 16; ly < sh / 2 - 10; ly += 10) {
          ctx.fillRect(-sw / 2 + 10, ly, sw - 20 - r() * 20, 2)
        }
        ctx.fillStyle = '#c0392b'
        ctx.beginPath()
        ctx.arc(0, -sh / 2 + 6, 4, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
      }
    },
    { repeat: false },
  )
}

/** Evacuation plan poster drawn from the real map grid. */
export function makePlanTexture(map, usualExitId = null) {
  return canvasTexture(
    512,
    640,
    (ctx, w, h) => {
      ctx.fillStyle = '#e9e4d4'
      ctx.fillRect(0, 0, w, h)
      ctx.fillStyle = '#26323e'
      ctx.fillRect(0, 0, w, 74)
      ctx.fillStyle = '#f1ede0'
      ctx.font = '700 30px sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText('EVACUATION PLAN', w / 2, 38)
      ctx.font = '500 14px sans-serif'
      ctx.fillStyle = '#3dff8f'
      ctx.fillText(map.floorLabel || 'GROUND FLOOR', w / 2, 60)

      // plan area
      const pad = 40
      const top = 96
      const availW = w - pad * 2
      const availH = h - top - 70
      const cell = Math.min(availW / map.width, availH / map.height)
      const ox = (w - cell * map.width) / 2
      const oy = top + (availH - cell * map.height) / 2
      for (let y = 0; y < map.height; y++) {
        for (let x = 0; x < map.width; x++) {
          const ch = map.cells[y][x]
          ctx.fillStyle = ch === '#' ? '#38424d' : ch === 'D' ? '#b9c7d0' : '#f6f3e9'
          ctx.fillRect(ox + x * cell, oy + y * cell, cell + 0.5, cell + 0.5)
        }
      }
      // exits
      for (const exit of map.exits ?? []) {
        const blocked = exit.id === usualExitId
        ctx.fillStyle = blocked ? '#d02b2b' : '#1c9e5b'
        ctx.fillRect(ox + exit.x * cell - 1, oy + exit.y * cell - 1, cell + 2, cell + 2)
        ctx.fillStyle = '#ffffff'
        ctx.font = `700 ${Math.max(8, cell * 0.8)}px sans-serif`
        ctx.fillText(exit.id, ox + (exit.x + 0.5) * cell, oy + (exit.y + 0.7) * cell)
      }
      // you are here
      const you = map.youAreHere
      if (you) {
        ctx.fillStyle = '#d02b2b'
        ctx.beginPath()
        ctx.arc(ox + (you.x + 0.5) * cell, oy + (you.y + 0.5) * cell, Math.max(4, cell * 0.45), 0, Math.PI * 2)
        ctx.fill()
      }
      // legend strip
      ctx.fillStyle = '#26323e'
      ctx.font = '600 13px sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText('IN A FIRE USE THE NEAREST SAFE EXIT  •  DO NOT USE LIFTS', w / 2, h - 36)
    },
    { repeat: false },
  )
}

function makeDaylightTexture() {
  return canvasTexture(
    128,
    128,
    (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, 0, h)
      g.addColorStop(0, '#dcecff')
      g.addColorStop(0.55, '#f4f9ff')
      g.addColorStop(0.56, '#c9d6df') // horizon
      g.addColorStop(1, '#9fb0a6') // far ground
      ctx.fillStyle = g
      ctx.fillRect(0, 0, w, h)
      // a couple of soft cloud blobs and a far building silhouette
      ctx.fillStyle = 'rgba(255,255,255,0.65)'
      ctx.beginPath()
      ctx.ellipse(34, 34, 24, 9, 0, 0, Math.PI * 2)
      ctx.ellipse(92, 46, 20, 7, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = 'rgba(110,124,136,0.55)'
      ctx.fillRect(74, 56, 18, 14)
      ctx.fillRect(96, 62, 12, 8)
      ctx.fillRect(12, 64, 16, 8)
    },
    { repeat: false },
  )
}

function makeExtinguisherTexture() {
  return canvasTexture(
    128,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#b3201c'
      ctx.fillRect(0, 0, w, h)
      ctx.fillStyle = '#e9e4d8'
      ctx.fillRect(14, 70, w - 28, 96)
      ctx.fillStyle = '#b3201c'
      ctx.font = '700 26px sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText('FIRE', w / 2, 108)
      ctx.font = '700 18px sans-serif'
      ctx.fillText('EXT.', w / 2, 134)
      ctx.fillStyle = 'rgba(0,0,0,0.25)'
      ctx.fillRect(0, h - 22, w, 22)
    },
    { repeat: false },
  )
}

function makeAlarmTexture() {
  return canvasTexture(
    96,
    128,
    (ctx, w, h) => {
      ctx.fillStyle = '#c42a22'
      ctx.fillRect(0, 0, w, h)
      ctx.strokeStyle = '#f3efe4'
      ctx.lineWidth = 5
      ctx.strokeRect(8, 8, w - 16, h - 16)
      ctx.fillStyle = '#f3efe4'
      ctx.beginPath()
      ctx.arc(w / 2, h * 0.42, 20, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#c42a22'
      ctx.font = '700 15px sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText('FIRE', w / 2, h * 0.45)
      ctx.fillStyle = '#f3efe4'
      ctx.font = '700 12px sans-serif'
      ctx.fillText('PULL', w / 2, h * 0.82)
    },
    { repeat: false },
  )
}

function makeScreenTexture() {
  return canvasTexture(
    128,
    80,
    (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, w, h)
      g.addColorStop(0, '#cfe6ff')
      g.addColorStop(1, '#7fb6e8')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, w, h)
      ctx.fillStyle = 'rgba(20,40,70,0.55)'
      ctx.fillRect(0, 0, w, 14)
      ctx.fillStyle = 'rgba(255,255,255,0.7)'
      for (let y = 24; y < h - 8; y += 10) ctx.fillRect(10, y, w * 0.5 + ((y * 7) % 30), 3)
      ctx.fillStyle = 'rgba(61,255,143,0.85)'
      ctx.fillRect(w - 30, h - 18, 20, 10)
    },
    { repeat: false },
  )
}

function makeWoodTexture() {
  return canvasTexture(256, 256, (ctx, w, h) => {
    const r = rng(101)
    ctx.fillStyle = '#a3825a'
    ctx.fillRect(0, 0, w, h)
    for (let i = 0; i < 70; i++) {
      const y = r() * h
      ctx.strokeStyle = `rgba(${70 + r() * 40},${52 + r() * 28},${28 + r() * 18},0.3)`
      ctx.lineWidth = 1 + r() * 2
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.bezierCurveTo(w * 0.3, y + (r() - 0.5) * 8, w * 0.7, y + (r() - 0.5) * 8, w, y)
      ctx.stroke()
    }
  })
}

function makeMetalTexture() {
  return canvasTexture(128, 128, (ctx, w, h) => {
    const r = rng(113)
    ctx.fillStyle = '#9aa1a8'
    ctx.fillRect(0, 0, w, h)
    for (let i = 0; i < 300; i++) {
      const g = 130 + r() * 60
      ctx.fillStyle = `rgba(${g},${g + 4},${g + 8},0.18)`
      ctx.fillRect(0, r() * h, w, 1)
    }
  })
}

// ---- exit sign with running man (V1 realism) --------------------------------

/** Green (or red, for the blocked exit) EXIT sign: original running man + arrow. */
function makeExitSignTexture(blocked = false) {
  const C = REALISM.exitSign.colors
  return canvasTexture(
    512,
    192,
    (ctx, w, h) => {
      ctx.fillStyle = blocked ? C.fieldBlocked : C.field
      ctx.fillRect(0, 0, w, h)
      // inner border
      ctx.strokeStyle = C.ink
      ctx.globalAlpha = 0.85
      ctx.lineWidth = 6
      ctx.strokeRect(10, 10, w - 20, h - 20)
      ctx.globalAlpha = 1
      // original running-man pictogram (heading right through a doorway)
      ctx.strokeStyle = C.ink
      ctx.fillStyle = C.ink
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      // doorway outline
      ctx.lineWidth = 9
      ctx.strokeRect(30, 34, 62, 124)
      // head
      ctx.beginPath()
      ctx.arc(176, 46, 15, 0, Math.PI * 2)
      ctx.fill()
      // torso + limbs
      ctx.lineWidth = 16
      ctx.beginPath()
      ctx.moveTo(168, 66)
      ctx.lineTo(146, 108)
      ctx.moveTo(164, 76)
      ctx.lineTo(200, 88)
      ctx.lineTo(222, 72)
      ctx.moveTo(158, 80)
      ctx.lineTo(124, 92)
      ctx.lineTo(104, 78)
      ctx.moveTo(148, 106)
      ctx.lineTo(186, 128)
      ctx.lineTo(214, 152)
      ctx.moveTo(146, 106)
      ctx.lineTo(114, 132)
      ctx.lineTo(88, 154)
      ctx.stroke()
      // EXIT lettering
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = '700 86px "Barlow Condensed", "Inter Tight", Arial, sans-serif'
      ctx.fillText('EXIT', 366, 84)
      // arrow pointing right
      ctx.lineWidth = 14
      ctx.beginPath()
      ctx.moveTo(300, 146)
      ctx.lineTo(438, 146)
      ctx.moveTo(404, 122)
      ctx.lineTo(440, 146)
      ctx.lineTo(404, 170)
      ctx.stroke()
    },
    { repeat: false },
  )
}

// ---- belongings glow halo (mechanics 3) ------------------------------------

/** Soft radial warm-white halo for the belongings floor glow. */
function makeGlowTexture() {
  return canvasTexture(
    128,
    128,
    (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h)
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2)
      g.addColorStop(0, 'rgba(255, 245, 225, 0.95)')
      g.addColorStop(0.45, 'rgba(255, 240, 215, 0.4)')
      g.addColorStop(1, 'rgba(255, 235, 205, 0)')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, w, h)
    },
    { repeat: false },
  )
}

// ---- lift / stair signs (mechanics 3) --------------------------------------

/** Wall sign beside lift doors: original pictogram + DO NOT USE IN FIRE. */
function makeLiftSignTexture() {
  return canvasTexture(
    512,
    256,
    (ctx, w, h) => {
      // dark board with a red danger border
      ctx.fillStyle = '#0b0d10'
      ctx.fillRect(0, 0, w, h)
      ctx.strokeStyle = '#ff3b3b'
      ctx.lineWidth = 10
      ctx.strokeRect(8, 8, w - 16, h - 16)

      // original pictogram (left): lift car with up/down chevrons, a flame
      // beside it and a red prohibition slash across the car
      const cx = 118
      const cy = 128
      ctx.strokeStyle = '#e8eef3'
      ctx.lineWidth = 8
      ctx.strokeRect(cx - 46, cy - 62, 92, 124)
      ctx.beginPath()
      ctx.moveTo(cx, cy - 62)
      ctx.lineTo(cx, cy + 62)
      ctx.stroke()
      // up chevron (left door) and down chevron (right door)
      ctx.lineWidth = 9
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.beginPath()
      ctx.moveTo(cx - 30, cy - 12)
      ctx.lineTo(cx - 16, cy - 30)
      ctx.lineTo(cx - 2, cy - 12)
      ctx.moveTo(cx + 2, cy + 12)
      ctx.lineTo(cx + 16, cy + 30)
      ctx.lineTo(cx + 30, cy + 12)
      ctx.stroke()
      // flame glyph at the bottom right of the car
      ctx.fillStyle = '#ff6a1a'
      ctx.beginPath()
      ctx.moveTo(cx + 40, cy + 60)
      ctx.quadraticCurveTo(cx + 14, cy + 52, cx + 28, cy + 28)
      ctx.quadraticCurveTo(cx + 34, cy + 40, cx + 40, cy + 34)
      ctx.quadraticCurveTo(cx + 50, cy + 44, cx + 56, cy + 34)
      ctx.quadraticCurveTo(cx + 68, cy + 52, cx + 40, cy + 60)
      ctx.fill()
      // red prohibition circle + slash over the car
      ctx.strokeStyle = '#ff3b3b'
      ctx.lineWidth = 12
      ctx.beginPath()
      ctx.arc(cx, cy, 78, 0, Math.PI * 2)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(cx - 55, cy - 55)
      ctx.lineTo(cx + 55, cy + 55)
      ctx.stroke()

      // lettering: DO NOT USE / IN FIRE
      ctx.fillStyle = '#f4fff8'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = '700 54px "JetBrains Mono", ui-monospace, monospace'
      ctx.fillText('DO NOT USE', 352, 92)
      ctx.fillStyle = '#ff3b3b'
      ctx.fillText('IN FIRE', 352, 168)
    },
    { repeat: false },
  )
}

/** Stairwell wall sign: STAIRS with an arrow. */
function makeStairSignTexture() {
  return canvasTexture(
    512,
    220,
    (ctx, w, h) => {
      ctx.fillStyle = '#0b0d10'
      ctx.fillRect(0, 0, w, h)
      ctx.strokeStyle = '#3dff8f'
      ctx.lineWidth = 8
      ctx.strokeRect(6, 6, w - 12, h - 12)
      ctx.fillStyle = '#f4fff8'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = '700 88px "JetBrains Mono", ui-monospace, monospace'
      ctx.fillText('STAIRS', 232, h / 2 + 4)
      // arrow
      ctx.strokeStyle = '#3dff8f'
      ctx.fillStyle = '#3dff8f'
      ctx.lineWidth = 16
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(398, h / 2)
      ctx.lineTo(468, h / 2)
      ctx.moveTo(440, h / 2 - 30)
      ctx.lineTo(470, h / 2)
      ctx.lineTo(440, h / 2 + 30)
      ctx.stroke()
    },
    { repeat: false },
  )
}

/** Floor decal at stair cells: KEEP RIGHT with an arrow (transparent backing). */
function makeKeepRightTexture() {
  return canvasTexture(
    512,
    256,
    (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h)
      ctx.fillStyle = 'rgba(61, 255, 143, 0.88)'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = '700 68px "JetBrains Mono", ui-monospace, monospace'
      ctx.fillText('KEEP RIGHT', w / 2, 92)
      // right-pointing arrow underneath
      ctx.strokeStyle = 'rgba(61, 255, 143, 0.88)'
      ctx.lineWidth = 20
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.beginPath()
      ctx.moveTo(140, 184)
      ctx.lineTo(372, 184)
      ctx.moveTo(320, 132)
      ctx.lineTo(376, 184)
      ctx.lineTo(320, 236)
      ctx.stroke()
    },
    { repeat: false },
  )
}

/** Lit floor indicator / call-button arrow (amber, dark backing). */
function makeLiftIndicatorTexture() {
  return canvasTexture(
    256,
    80,
    (ctx, w, h) => {
      ctx.fillStyle = '#0b0d10'
      ctx.fillRect(0, 0, w, h)
      ctx.fillStyle = '#ffb020'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = '700 58px "JetBrains Mono", ui-monospace, monospace'
      ctx.fillText('▲ 2', w / 2, h / 2 + 4)
    },
    { repeat: false },
  )
}

// ---- loader ----------------------------------------------------------------

/**
 * Build the full texture set synchronously (procedural fallbacks), then start
 * loading the CC0 JPGs. Each JPG is copied into its canvas texture in place,
 * so every material already using the texture picks it up with no rebuild.
 */
export function createTextures(renderer) {
  const T = LOOK.textures
  const floor = fallbackLinoleum()
  const plaster = fallbackPlaster()
  const ceiling = fallbackCeiling()
  const door = fallbackDoor()

  const loader = new THREE.TextureLoader()
  const load = (tex, file, repeatX, repeatY) => {
    loader.load(
      `${T.path}${file}`,
      (img) => {
        tex.image = img.image ?? img
        tex.dispose() // free the fallback upload; the JPG re-uploads at its size
        tex.colorSpace = THREE.SRGBColorSpace
        tex.wrapS = THREE.RepeatWrapping
        tex.wrapT = THREE.RepeatWrapping
        tex.repeat.set(repeatX, repeatY)
        tex.anisotropy = renderer?.capabilities?.getMaxAnisotropy?.() ?? 4
        tex.needsUpdate = true
      },
      undefined,
      () => {
        // download/load failed: the procedural fallback already looks right
      },
    )
  }
  load(floor, T.floor, 1, 1)
  load(plaster, T.plaster, 1, 1)
  load(ceiling, T.ceiling, 1, 1)
  load(door, T.door, 1, 1)

  return {
    floor,
    plaster,
    ceiling,
    door,
    roughness: makeRoughnessVariation(),
    soot: makeSootTexture(),
    paper: makePaperTexture(),
    notice: makeNoticeTexture(),
    daylight: makeDaylightTexture(),
    extinguisher: makeExtinguisherTexture(),
    alarm: makeAlarmTexture(),
    screen: makeScreenTexture(),
    wood: makeWoodTexture(),
    metal: makeMetalTexture(),
    liftSign: makeLiftSignTexture(),
    stairSign: makeStairSignTexture(),
    keepRight: makeKeepRightTexture(),
    liftIndicator: makeLiftIndicatorTexture(),
    glowHalo: makeGlowTexture(),
    exitSign: makeExitSignTexture(false),
    exitSignBlocked: makeExitSignTexture(true),
  }
}

/** Dispose a texture set (only the ones createTextures made). */
export function disposeTextures(T) {
  if (!T) return
  for (const v of Object.values(T)) v?.dispose?.()
}
