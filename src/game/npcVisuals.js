// Coworker NPC visuals: friendly capsule-and-sphere people built from
// instanced primitives (8 draw calls total: limb/shirt, skin, sphere
// head+hands+shoes, hair, trousers, small props (badge, bags, chairs,
// wheelchair frame, clipboard), wheels, and one instanced speech-bubble quad
// with a text atlas). Every person — coworkers, helper, warden — near or far,
// on every quality preset, uses this same rounded rig; there is no box
// fallback. Pose math is pure and lives in npcPose.js; appearance seeds and
// bubble wrapping live in npcLook.js. No images, no downloaded models.
// Rendering only — npc.js owns all state.

import * as THREE from 'three'
import { NPC } from './constants.js'
import { lineOfSight } from './npc.js'
import { createPoseState, posePeople, resetPose, SLOTS } from './npcPose.js'
import { layoutBubble, shade } from './npcLook.js'

// Rounded tapered limb capsule: origin at the top, extends 1 unit down -Y,
// radius 1 near the top tapering gently to ~0.86 at the bottom, with round
// caps at both ends (shoulders, elbows, knees and hips read as soft joints,
// never flat-cut tubes).
function makeLimbGeometry() {
  const profile = [
    [0, -1],
    [0.26, -0.997],
    [0.5, -0.986],
    [0.7, -0.95],
    [0.84, -0.86],
    [0.9, -0.72],
    [0.9, -0.5],
    [0.96, -0.3],
    [1.0, -0.18],
    [0.92, -0.085],
    [0.7, -0.035],
    [0.38, -0.008],
    [0, 0],
  ].map(([r, y]) => new THREE.Vector2(r, y))
  return new THREE.LatheGeometry(profile, 18)
}

const TAU = Math.PI * 2
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)

function makeBubbleAtlas() {
  const B = NPC.bubble
  const rows = B.maxAlive
  const canvas = document.createElement('canvas')
  canvas.width = B.atlasCellW
  canvas.height = B.atlasCellH * rows
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return { canvas, texture, rows }
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  if (ctx.roundRect) {
    ctx.roundRect(x, y, w, h, rr)
  } else {
    ctx.moveTo(x + rr, y)
    ctx.lineTo(x + w - rr, y)
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr)
    ctx.lineTo(x + w, y + h - rr)
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h)
    ctx.lineTo(x + rr, y + h)
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr)
    ctx.lineTo(x, y + rr)
    ctx.quadraticCurveTo(x, y, x + rr, y)
    ctx.closePath()
  }
}

/**
 * Draw one speech bubble into atlas row `row`, sized to the measured text and
 * word-wrapped to NPC.bubble.maxTextWidth so nothing is ever cropped.
 */
function drawBubbleRow(atlas, row, text) {
  const B = NPC.bubble
  const L = NPC.look
  const ctx = atlas.canvas.getContext('2d')
  const cellW = B.atlasCellW
  const cellH = B.atlasCellH
  const top = row * cellH
  ctx.clearRect(0, top, cellW, cellH)

  const font = `600 ${B.fontSize}px ${L.bubbleFont}`
  ctx.font = font
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const measure = (s) => ctx.measureText(s).width
  const lay = layoutBubble(text, measure)

  const boxX = Math.round((cellW - lay.boxW) / 2)
  const boxY = Math.round(top + Math.max(B.edgePad, (cellH - B.tail - lay.boxH) / 2))
  const boxW = lay.boxW
  const boxH = lay.boxH
  const r = lay.radius

  // bubble body
  roundRectPath(ctx, boxX, boxY, boxW, boxH, r)
  ctx.fillStyle = L.bubbleBg
  ctx.fill()
  ctx.lineWidth = B.borderWidth
  ctx.strokeStyle = L.bubbleBorder
  ctx.stroke()

  // pointer tail at the bottom centre, merged into the box outline
  const tx = cellW / 2
  const tailY = boxY + boxH
  ctx.beginPath()
  ctx.moveTo(tx - 14, tailY - B.borderWidth * 0.5)
  ctx.lineTo(tx, tailY + B.tail)
  ctx.lineTo(tx + 14, tailY - B.borderWidth * 0.5)
  ctx.closePath()
  ctx.fillStyle = L.bubbleBg
  ctx.fill()
  ctx.strokeStyle = L.bubbleBorder
  ctx.lineWidth = B.borderWidth
  ctx.stroke()
  // cover the seam line where the tail joins the box
  ctx.beginPath()
  ctx.rect(tx - 12, tailY - B.borderWidth, 24, B.borderWidth * 1.2)
  ctx.fillStyle = L.bubbleBg
  ctx.fill()

  // text: every wrapped line, centred, never clipped
  ctx.fillStyle = L.bubbleText
  ctx.font = font
  ctx.textAlign = 'center'
  for (let li = 0; li < lay.lines.length; li++) {
    const ly = boxY + B.padY + B.lineHeight * (li + 0.5)
    ctx.fillText(lay.lines[li], cellW / 2, ly)
  }
}

/**
 * Build the NPC renderer. Returns { update(dt, t, player, ctx), reset(), dispose() }.
 * `options`: { map, doors, furniture, alarm } for bubble visibility and head look-at.
 */
export function createNpcVisuals(scene, npcSystem, { map, doors, furniture, alarm } = {}) {
  const L = NPC.look
  const B = NPC.bubble
  const npcs = npcSystem.npcs
  const people = npcs.slice()
  if (npcSystem.helper) people.push(npcSystem.helper)
  if (npcSystem.warden) people.push(npcSystem.warden)
  const n = people.length
  const state = createPoseState(people, { furniture })
  const disposables = []
  const track = (o) => {
    disposables.push(o)
    return o
  }
  const alarmPoint = alarm ?? npcSystem.usualExit ?? null

  // ---- geometries ---------------------------------------------------------
  // limb: rounded tapered capsule along -Y (origin at top, length 1, radius 1)
  const limbGeo = track(makeLimbGeometry())
  const sphereGeo = track(new THREE.SphereGeometry(1, 18, 14))
  const boxGeo = track(new THREE.BoxGeometry(1, 1, 1))
  const wheelGeo = track(new THREE.CylinderGeometry(1, 1, 1, 16))
  wheelGeo.rotateZ(Math.PI / 2) // axle along local X

  // ---- materials (white base + per-instance colours) ----------------------
  // Emissive is tinted by the instance colour (not a flat white lift) so skin
  // and clothes keep their hue and shading in dark rooms instead of washing out.
  const makeMat = (lift, roughness = L.roughness, metalness = L.metalness, key = 'mat') => {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness,
      metalness,
      emissive: 0x000000,
    })
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader
        .replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = vec3( 0.0 );')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>\n\ttotalEmissiveRadiance = diffuseColor.rgb * ${lift.toFixed(3)};`,
        )
    }
    mat.customProgramCacheKey = () => `exitb-npc-${key}`
    return track(mat)
  }
  const shirtMat = makeMat(L.emissiveIntensity, L.roughness, L.metalness, 'shirt')
  const skinMat = makeMat(L.skinEmissive, 0.82, 0, 'skin')
  const hairMat = makeMat(L.hairEmissive, 0.9, 0, 'hair')
  const trouserMat = makeMat(L.emissiveIntensity, 0.92, 0, 'trouser')
  const propMat = makeMat(L.emissiveIntensity, 0.78, 0.06, 'prop')
  const wheelMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1c2026,
      roughness: 0.85,
      metalness: 0.1,
      emissive: 0x1c2026,
      emissiveIntensity: 0.08,
    }),
  )

  const makeInstanced = (geo, mat, count) => {
    const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, count))
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    mesh.frustumCulled = false
    scene.add(mesh)
    return mesh
  }
  const limbMesh = makeInstanced(limbGeo, shirtMat, n * SLOTS.limb)
  const skinMesh = makeInstanced(limbGeo, skinMat, n * SLOTS.skin)
  const headMesh = makeInstanced(sphereGeo, skinMat, n * SLOTS.head)
  const hairMesh = makeInstanced(sphereGeo, hairMat, n * SLOTS.hair)
  const trouserMesh = makeInstanced(limbGeo, trouserMat, n * SLOTS.trouser)
  const boxCount = n * SLOTS.box + state.extraBoxCount
  const boxMesh = makeInstanced(boxGeo, propMat, boxCount)
  const wheelMesh = makeInstanced(wheelGeo, wheelMat, SLOTS.wheel)
  const bodyMeshes = [limbMesh, skinMesh, headMesh, hairMesh, trouserMesh, boxMesh, wheelMesh]
  if (n === 0) for (const m of bodyMeshes) m.visible = false
  if (state.helperIndex < 0) wheelMesh.visible = false

  // ---- per-instance colours (static, set once) ----------------------------
  const color = new THREE.Color()
  const fill = (mesh, start, count, hex) => {
    color.setHex(hex)
    for (let k = 0; k < count; k++) mesh.setColorAt(start + k, color)
  }
  for (let i = 0; i < n; i++) {
    const look = state.looks[i]
    const limbBase = i * SLOTS.limb
    fill(limbMesh, limbBase, 1, look.shirtColor) // torso
    fill(limbMesh, limbBase + 1, 4, shade(look.shirtColor, 0.9)) // sleeves: slightly darker
    fill(
      limbMesh,
      limbBase + 5,
      1,
      shade(look.shirtStyle === 'kurta' ? look.shirtColor : look.skirtColor, 0.94),
    )
    fill(skinMesh, i * SLOTS.skin, SLOTS.skin, look.skin)
    // sphere pool: head + hands (skin), then the two rounded shoes
    fill(headMesh, i * SLOTS.head, 3, look.skin)
    fill(headMesh, i * SLOTS.head + 3, 2, look.shoeColor)
    fill(hairMesh, i * SLOTS.hair, 1, look.hairColor) // hair cap
    fill(hairMesh, i * SLOTS.hair + 1, SLOTS.hair - 1, shade(look.hairColor, 0.88))
    fill(trouserMesh, i * SLOTS.trouser, 3, look.trouserColor) // pelvis + thighs
    fill(trouserMesh, i * SLOTS.trouser + 3, 2, shade(look.trouserColor, 0.9)) // shins

    const bb = i * SLOTS.box
    fill(boxMesh, bb + 11, 1, NPC.appearance.idCardColor) // small flat chest badge
    fill(boxMesh, bb + 12, 1, look.bagColor) // backpack
    fill(boxMesh, bb + 13, 1, look.bagColor) // shoulder bag
    fill(boxMesh, bb + 14, 1, shade(look.bagColor, 0.72)) // shoulder strap
    fill(boxMesh, bb + 15, 1, look.bagColor) // carried bag
    fill(boxMesh, bb + 16, 3, 0x23272d) // chair seat, back, post
    fill(boxMesh, bb + 19, 1, shade(look.bagColor, 0.72)) // carried bag strap
  }
  if (state.helperIndex >= 0) {
    fill(boxMesh, n * SLOTS.box + state.helperBase, 6, 0x3c434d) // wheelchair steel frame
  }
  if (state.wardenIndex >= 0) {
    fill(boxMesh, n * SLOTS.box + state.wardenBase, 1, 0x6b4a2f) // clipboard board
    fill(boxMesh, n * SLOTS.box + state.wardenBase + 1, 1, 0xd9d6c8) // paper
  }
  for (const m of bodyMeshes) {
    if (m.instanceColor) m.instanceColor.needsUpdate = true
  }

  // ---- speech bubbles: one instanced quad + text atlas (1 draw call) ------
  const atlas = makeBubbleAtlas()
  const bubbleGeo = track(new THREE.PlaneGeometry(1, 1))
  bubbleGeo.translate(0, 0.5, 0) // origin at the bottom centre (tail tip)
  const aRow = new THREE.InstancedBufferAttribute(new Float32Array(B.maxAlive), 1)
  aRow.setUsage(THREE.DynamicDrawUsage)
  const aAlpha = new THREE.InstancedBufferAttribute(new Float32Array(B.maxAlive), 1)
  aAlpha.setUsage(THREE.DynamicDrawUsage)
  bubbleGeo.setAttribute('aRow', aRow)
  bubbleGeo.setAttribute('aAlpha', aAlpha)
  const rows = atlas.rows
  const bubbleMat = track(
    new THREE.MeshBasicMaterial({
      map: atlas.texture,
      transparent: true,
      depthWrite: false,
      depthTest: false, // bubbles always draw on top: text is never clipped by walls
      toneMapped: false,
      side: THREE.DoubleSide,
    }),
  )
  bubbleMat.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'attribute float aRow;\nattribute float aAlpha;\nvarying float vRow;\nvarying float vAlpha;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n  vRow = aRow;\n  vAlpha = aAlpha;',
      )
    shader.fragmentShader =
      'varying float vRow;\nvarying float vAlpha;\n' +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP\n  vec4 sampledDiffuseColor = texture2D( map, vec2( vMapUv.x, ( vMapUv.y + float(${rows} - 1) - vRow ) / float(${rows}) ) );\n  diffuseColor *= sampledDiffuseColor;\n#endif\n  diffuseColor.a *= vAlpha;`,
      )
  }
  bubbleMat.customProgramCacheKey = () => 'exitb-npc-bubble'
  const bubbleMesh = new THREE.InstancedMesh(bubbleGeo, bubbleMat, B.maxAlive)
  bubbleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  bubbleMesh.frustumCulled = false
  bubbleMesh.renderOrder = 20
  bubbleMesh.visible = false
  scene.add(bubbleMesh)

  // pooled bubble slots (preallocated; no per-frame allocations)
  const slots = []
  for (let i = 0; i < B.maxAlive; i++) {
    slots.push({ npcIndex: -1, row: i, text: '', opacity: 0, target: 0, dist: 0 })
  }
  const desiredIdx = new Int32Array(Math.max(1, n))
  const desiredDist = new Float32Array(Math.max(1, n))

  function updateBubbles(dt, t, player) {
    const px = player?.x ?? 0
    const pz = player?.z ?? 0
    const maxD2 = B.maxDistance * B.maxDistance
    let want = 0
    for (let i = 0; i < n; i++) {
      const npc = people[i]
      if (!npc.bubbleText) continue
      const dx = npc.x - px
      const dz = npc.z - pz
      const d2 = dx * dx + dz * dz
      if (d2 > maxD2) continue
      if (map && !lineOfSight(map, doors, px, pz, npc.x, npc.z)) continue
      desiredIdx[want] = i
      desiredDist[want] = d2
      want++
    }
    // keep existing slots for NPCs still wanting a bubble, release the rest
    for (let s = 0; s < slots.length; s++) {
      const slot = slots[s]
      if (slot.npcIndex < 0) continue
      let still = false
      for (let k = 0; k < want; k++) {
        if (desiredIdx[k] === slot.npcIndex) {
          desiredDist[k] = -1 // claim it
          still = true
          break
        }
      }
      if (still) slot.target = 1
      else {
        slot.npcIndex = -1
        slot.target = 0
      }
    }
    // assign free slots to the nearest remaining NPCs (tiny insertion sort)
    for (let k = 0; k < want; k++) {
      if (desiredDist[k] < 0) continue
      // find free slot
      let free = -1
      for (let s = 0; s < slots.length; s++) {
        if (slots[s].npcIndex < 0 && slots[s].target === 0 && slots[s].opacity <= 0.01) {
          free = s
          break
        }
      }
      if (free < 0) continue
      // nearest first: pick the min-distance unclaimed entry
      let best = k
      for (let j = k; j < want; j++) {
        if (desiredDist[j] >= 0 && desiredDist[j] < desiredDist[best]) best = j
      }
      const tmpD = desiredDist[k]
      desiredDist[k] = desiredDist[best]
      desiredDist[best] = tmpD
      const tmpI = desiredIdx[k]
      desiredIdx[k] = desiredIdx[best]
      desiredIdx[best] = tmpI
      const npcIndex = desiredIdx[k]
      desiredDist[k] = -1
      const slot = slots[free]
      slot.npcIndex = npcIndex
      slot.target = 1
      slot.text = ''
    }

    let active = 0
    const rate = dt / Math.max(0.01, B.fadeSeconds)
    for (let s = 0; s < slots.length; s++) {
      const slot = slots[s]
      const npc = slot.npcIndex >= 0 ? people[slot.npcIndex] : null
      if (npc) {
        if (slot.text !== npc.bubbleText) {
          slot.text = npc.bubbleText
          drawBubbleRow(atlas, slot.row, slot.text)
          atlas.texture.needsUpdate = true
        }
      }
      if (slot.opacity < slot.target) slot.opacity = Math.min(slot.target, slot.opacity + rate)
      else if (slot.opacity > slot.target) slot.opacity = Math.max(slot.target, slot.opacity - rate)
      if (slot.opacity > 0.01 && npc) {
        // distance-scaled size: readable far away, never huge up close
        const dx = npc.x - px
        const dz = npc.z - pz
        const dist = Math.sqrt(dx * dx + dz * dz)
        const scale = clamp(dist / B.refDistance, B.minScale, B.maxScale)
        const h = B.spriteHeight * scale
        const w = h * (B.atlasCellW / B.atlasCellH)
        const isHelper = npc.role === 'helper'
        const isWarden = npc.role === 'warden'
        const down = npc.state === 'down'
        const seated = !isHelper && !isWarden && (npc.state === 'working' || down)
        const baseY = down
          ? B.downHeight
          : isHelper
            ? B.wheelHeight
            : seated
              ? B.seatedHeight
              : B.standingHeight
        const bobY = Math.sin(t * 2.2 + npc.index) * 0.015
        // float slightly toward the player so the bubble clears the speaker's head
        const bx = npc.x + (px - npc.x) * (B.forwardOffset / Math.max(0.5, dist))
        const bz = npc.z + (pz - npc.z) * (B.forwardOffset / Math.max(0.5, dist))
        // billboard toward the player on the yaw axis (upright, readable)
        const yaw = Math.atan2(px - bx, pz - bz)
        const c = Math.cos(yaw)
        const sn = Math.sin(yaw)
        const m = bubbleMesh.instanceMatrix.array
        const o = active * 16
        m[o] = c * w
        m[o + 1] = 0
        m[o + 2] = -sn * w
        m[o + 3] = 0
        m[o + 4] = 0
        m[o + 5] = h
        m[o + 6] = 0
        m[o + 7] = 0
        m[o + 8] = sn * w
        m[o + 9] = 0
        m[o + 10] = c * w
        m[o + 11] = 0
        m[o + 12] = bx
        m[o + 13] = baseY + bobY
        m[o + 14] = bz
        m[o + 15] = 1
        aRow.array[active] = slot.row
        aAlpha.array[active] = slot.opacity
        active++
      }
      if (slot.opacity <= 0.01 && slot.npcIndex < 0) slot.text = ''
    }
    bubbleMesh.count = active
    bubbleMesh.visible = active > 0
    if (active > 0) {
      bubbleMesh.instanceMatrix.needsUpdate = true
      aRow.needsUpdate = true
      aAlpha.needsUpdate = true
    }
  }

  function update(dt, t, player, ctx) {
    if (n > 0) {
      posePeople(state, dt, t, { player, alarm: ctx?.alarm ?? alarmPoint })
      limbMesh.instanceMatrix.array.set(state.out.limb)
      skinMesh.instanceMatrix.array.set(state.out.skin)
      headMesh.instanceMatrix.array.set(state.out.head)
      hairMesh.instanceMatrix.array.set(state.out.hair)
      trouserMesh.instanceMatrix.array.set(state.out.trouser)
      boxMesh.instanceMatrix.array.set(state.out.box)
      wheelMesh.instanceMatrix.array.set(state.out.wheel)
      for (const m of bodyMeshes) m.instanceMatrix.needsUpdate = true
    }
    updateBubbles(dt, t, player)
  }

  function reset() {
    resetPose(state)
    for (const slot of slots) {
      slot.npcIndex = -1
      slot.target = 0
      slot.opacity = 0
      slot.text = ''
    }
    bubbleMesh.count = 0
    bubbleMesh.visible = false
  }

  function dispose() {
    for (const m of bodyMeshes) scene.remove(m)
    scene.remove(bubbleMesh)
    for (const d of disposables) {
      if (d.dispose) d.dispose()
    }
  }

  return {
    update,
    reset,
    dispose,
    get aliveBubbles() {
      let c = 0
      for (const s of slots) if (s.opacity > 0.01 && s.npcIndex >= 0) c++
      return c
    },
    get drawCalls() {
      let c = 0
      for (const m of bodyMeshes) if (m.visible) c++
      if (bubbleMesh.visible) c++
      return c
    },
    state,
  }
}
