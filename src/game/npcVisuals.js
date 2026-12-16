// Coworker NPC visuals: stylised capsule people (4 instanced draw calls:
// torso, head, legs, arms) with a simple walk cycle (leg swing + body bob),
// a seated pose for people working at desks (and for NOT RESPONDING), plus a
// pool of up to NPC.bubble.maxAlive speech-bubble sprites with canvas text.
// No images, no downloaded models. Rendering only — npc.js owns all state.

import * as THREE from 'three'
import { NPC, REFUGE } from './constants.js'
import { lineOfSight } from './npc.js'

const TAU = Math.PI * 2

function makeBubbleTexture() {
  const B = NPC.bubble
  const canvas = document.createElement('canvas')
  canvas.width = B.canvasWidth
  canvas.height = B.canvasHeight
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return { canvas, texture }
}

function drawBubble(canvas, text) {
  const B = NPC.bubble
  const L = NPC.look
  const ctx = canvas.getContext('2d')
  const w = canvas.width
  const h = canvas.height
  ctx.clearRect(0, 0, w, h)
  ctx.font = `600 ${B.fontSize}px ${L.bubbleFont}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const tw = ctx.measureText(text).width
  const padX = 26
  const boxW = Math.min(w - 8, tw + padX * 2)
  const boxH = h - 18
  const x = (w - boxW) / 2
  const y = 6
  const r = 14

  ctx.beginPath()
  if (ctx.roundRect) {
    ctx.roundRect(x, y, boxW, boxH, r)
  } else {
    ctx.moveTo(x + r, y)
    ctx.lineTo(x + boxW - r, y)
    ctx.quadraticCurveTo(x + boxW, y, x + boxW, y + r)
    ctx.lineTo(x + boxW, y + boxH - r)
    ctx.quadraticCurveTo(x + boxW, y + boxH, x + boxW - r, y + boxH)
    ctx.lineTo(x + r, y + boxH)
    ctx.quadraticCurveTo(x, y + boxH, x, y + boxH - r)
    ctx.lineTo(x, y + r)
    ctx.quadraticCurveTo(x, y, x + r, y)
    ctx.closePath()
  }
  ctx.fillStyle = L.bubbleBg
  ctx.fill()
  ctx.lineWidth = 3
  ctx.strokeStyle = L.bubbleBorder
  ctx.stroke()

  // little pointer triangle at the bottom centre
  ctx.beginPath()
  ctx.moveTo(w / 2 - 10, y + boxH - 1)
  ctx.lineTo(w / 2, y + boxH + 9)
  ctx.lineTo(w / 2 + 10, y + boxH - 1)
  ctx.closePath()
  ctx.fillStyle = L.bubbleBg
  ctx.fill()

  ctx.fillStyle = L.bubbleText
  ctx.fillText(text, w / 2, y + boxH / 2 + 1)
}

/**
 * Build the NPC renderer. Returns { update(dt, t, player), reset(), dispose() }.
 * `options`: { map, doors } for bubble visibility (distance + line of sight).
 */
export function createNpcVisuals(scene, npcSystem, { map, doors } = {}) {
  const L = NPC.look
  const B = NPC.bubble
  const npcs = npcSystem.npcs
  // mechanics 4, part 2: the helper and the floor warden reuse the same four
  // instanced body meshes (no extra draw calls for people); only the
  // wheelchair parts and the warden's clipboard use the two prop meshes.
  const people = npcs.slice()
  if (npcSystem.helper) people.push(npcSystem.helper)
  if (npcSystem.warden) people.push(npcSystem.warden)
  const n = Math.max(1, people.length)
  const dummy = new THREE.Object3D()
  dummy.rotation.order = 'YXZ'
  const disposables = []
  const track = (o) => {
    disposables.push(o)
    return o
  }

  // ---- instanced body parts (4 draw calls) --------------------------------
  const torsoLen = L.torsoLength + L.torsoRadius * 2
  const legGeo = track(new THREE.CapsuleGeometry(L.legRadius, Math.max(0.01, L.legLength - L.legRadius * 2), 3, 8))
  legGeo.translate(0, -L.legLength / 2, 0) // pivot at the hip
  const armGeo = track(new THREE.CapsuleGeometry(L.armRadius, Math.max(0.01, L.armLength - L.armRadius * 2), 3, 8))
  armGeo.translate(0, -L.armLength / 2, 0) // pivot at the shoulder
  const torsoGeo = track(new THREE.CapsuleGeometry(L.torsoRadius, L.torsoLength, 4, 10))
  const headGeo = track(new THREE.SphereGeometry(L.headRadius, 12, 10))

  const shirtMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: L.roughness,
      metalness: L.metalness,
      emissive: 0xffffff,
      emissiveIntensity: L.emissiveIntensity,
    }),
  )
  const headMat = track(
    new THREE.MeshStandardMaterial({
      color: L.skin,
      roughness: L.roughness,
      metalness: L.metalness,
      emissive: L.skin,
      emissiveIntensity: 0.22,
    }),
  )
  const legMat = track(
    new THREE.MeshStandardMaterial({
      color: L.trousers,
      roughness: L.roughness,
      metalness: L.metalness,
      emissive: L.trousers,
      emissiveIntensity: 0.2,
    }),
  )

  const makeInstanced = (geo, mat, count) => {
    const mesh = new THREE.InstancedMesh(geo, mat, count)
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    mesh.frustumCulled = false
    scene.add(mesh)
    return mesh
  }
  const torsoMesh = makeInstanced(torsoGeo, shirtMat, n)
  const headMesh = makeInstanced(headGeo, headMat, n)
  const legMesh = makeInstanced(legGeo, legMat, n * 2)
  const armMesh = makeInstanced(armGeo, shirtMat, n * 2)

  // per-NPC shirt colours (torso + arms share the shirt material)
  const color = new THREE.Color()
  for (let i = 0; i < people.length; i++) {
    const person = people[i]
    color.setHex(person.role === 'warden' ? REFUGE.warden.vestColor : person.shirt)
    torsoMesh.setColorAt(i, color)
    armMesh.setColorAt(i * 2, color)
    armMesh.setColorAt(i * 2 + 1, color)
  }
  if (torsoMesh.instanceColor) torsoMesh.instanceColor.needsUpdate = true
  if (armMesh.instanceColor) armMesh.instanceColor.needsUpdate = true
  if (people.length === 0) {
    torsoMesh.visible = false
    headMesh.visible = false
    legMesh.visible = false
    armMesh.visible = false
  }

  // ---- extra props: wheelchair (3 parts + 2 wheels) and clipboard (2 parts)
  // Two instanced draw calls total (propMesh + wheelMesh), shared by the helper
  // and the warden. Instance colours give the steel frame, board and paper.
  const propCount = (npcSystem.helper ? 3 : 0) + (npcSystem.warden ? 2 : 0)
  const wheelCount = npcSystem.helper ? 2 : 0
  const propGeo = track(new THREE.BoxGeometry(1, 1, 1))
  const wheelGeo = track(new THREE.CylinderGeometry(0.29, 0.29, 0.055, 14))
  wheelGeo.rotateZ(Math.PI / 2) // axle along local X
  const propMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.72,
      metalness: 0.25,
      emissive: 0xffffff,
      emissiveIntensity: 0.06,
    }),
  )
  const wheelMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1c2026,
      roughness: 0.85,
      metalness: 0.1,
      emissive: 0x1c2026,
      emissiveIntensity: 0.08,
    }),
  )
  const propMesh = makeInstanced(propGeo, propMat, Math.max(1, propCount))
  const wheelMesh = makeInstanced(wheelGeo, wheelMat, Math.max(1, wheelCount))
  propMesh.visible = propCount > 0
  wheelMesh.visible = wheelCount > 0
  if (propCount > 0) {
    const propColors = []
    if (npcSystem.helper) propColors.push(0x3c434d, 0x3c434d, 0x3c434d) // steel frame parts
    if (npcSystem.warden) propColors.push(0x6b4a2f, 0xd9d6c8) // board, paper
    for (let i = 0; i < propColors.length; i++) {
      color.setHex(propColors[i])
      propMesh.setColorAt(i, color)
    }
    if (propMesh.instanceColor) propMesh.instanceColor.needsUpdate = true
  }

  // ---- speech-bubble sprite pool (at most NPC.bubble.maxAlive alive) ------
  const spriteWorldW = B.spriteHeight * (B.canvasWidth / B.canvasHeight)
  const bubbles = []
  for (let i = 0; i < B.maxAlive; i++) {
    const { canvas, texture } = makeBubbleTexture()
    const material = track(
      new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        depthTest: true,
      }),
    )
    const sprite = new THREE.Sprite(material)
    sprite.scale.set(spriteWorldW, B.spriteHeight, 1)
    sprite.visible = false
    sprite.renderOrder = 6
    scene.add(sprite)
    bubbles.push({ sprite, canvas, texture, npcIndex: -1, text: '', opacity: 0, target: 0 })
    track(texture)
  }

  const localToWorld = (npc, lx, lz) => {
    const c = Math.cos(npc.yaw)
    const s = Math.sin(npc.yaw)
    return { x: npc.x + lx * c + lz * s, z: npc.z - lx * s + lz * c }
  }

  function poseNpc(npc, i, t) {
    dummy.scale.set(1, 1, 1)
    const isHelper = npc.role === 'helper'
    const isWarden = npc.role === 'warden'
    const down = npc.state === 'down'
    // the helper always sits in the wheelchair (even while being guided)
    const sitting = isHelper ? true : npc.state === 'working' || down
    const walking = !isHelper && !isWarden && npc.state === 'evacuating' && npc.moving
    const rolling = isHelper && npc.moving
    const yaw = npc.yaw
    const lean = down ? -L.slump : sitting ? -L.sitLean : -0.03
    const hipY = sitting ? (down ? L.sitHipHeight - 0.08 : L.sitHipHeight) : L.hipHeight
    const bob = rolling
      ? Math.abs(Math.sin(npc.phase)) * L.bobHeight * 0.5
      : walking
        ? Math.abs(Math.sin(npc.phase)) * L.bobHeight
        : 0
    const cosL = Math.cos(lean)
    const sinL = Math.sin(-lean) // forward (local -Z) offset per metre up the torso
    const swing = walking ? Math.sin(npc.phase) * L.legSwing : 0
    const armSwing = walking ? Math.sin(npc.phase) * L.armSwing : 0

    // torso (capsule centred on its own origin)
    const torsoCenterY = hipY + bob + (torsoLen / 2) * cosL
    const torsoFwd = (torsoLen / 2) * sinL
    let p = localToWorld(npc, 0, -torsoFwd)
    dummy.position.set(p.x, torsoCenterY, p.z)
    dummy.rotation.set(lean, yaw, 0)
    dummy.updateMatrix()
    torsoMesh.setMatrixAt(i, dummy.matrix)

    // head (round, above the torso)
    const headLocalX = npc.coughing ? Math.sin(t * 46 + i * 1.7) * L.coughShake : 0
    const headLocalY = hipY + bob + torsoLen * cosL + L.headRadius * 0.72 - (down ? 0.1 : 0)
    const headLocalZ = -(torsoLen * sinL + L.headRadius * 0.12)
    p = localToWorld(npc, headLocalX, headLocalZ)
    dummy.position.set(p.x, headLocalY, p.z)
    dummy.rotation.set(lean * 0.6, yaw, 0)
    dummy.updateMatrix()
    headMesh.setMatrixAt(i, dummy.matrix)

    // legs: pivot at the hip, geometry hangs down -Y
    const legRotBase = sitting ? 1.32 : 0
    for (let side = 0; side < 2; side++) {
      const sx = side === 0 ? -L.legSpread : L.legSpread
      p = localToWorld(npc, sx, 0)
      dummy.position.set(p.x, hipY + bob * 0.4, p.z)
      const rotX = sitting ? legRotBase : side === 0 ? swing : -swing
      dummy.rotation.set(rotX, yaw, 0)
      dummy.updateMatrix()
      legMesh.setMatrixAt(i * 2 + side, dummy.matrix)
    }

    // arms: pivot at the shoulder
    const shoulderY = hipY + bob + (torsoLen - 0.1) * cosL
    const shoulderFwd = (torsoLen - 0.1) * sinL
    for (let side = 0; side < 2; side++) {
      const sx = side === 0 ? -L.shoulderSpread : L.shoulderSpread
      p = localToWorld(npc, sx, -shoulderFwd)
      dummy.position.set(p.x, shoulderY, p.z)
      let rotX
      if (isWarden) rotX = 1.05 // both arms out front holding the clipboard
      else if (sitting) rotX = down ? 0.25 : 0.95
      else rotX = side === 0 ? -armSwing : armSwing
      dummy.rotation.set(rotX, yaw, 0)
      dummy.updateMatrix()
      armMesh.setMatrixAt(i * 2 + side, dummy.matrix)
    }
  }

  function poseProps(t) {
    if (!propMesh.visible && !wheelMesh.visible) return
    let pi = 0
    const helper = npcSystem.helper
    if (helper) {
      // wheelchair: seat, backrest, footrest (local -Z is forward)
      const parts = [
        { p: [0, 0.52, 0.02], s: [0.46, 0.07, 0.46] },
        { p: [0, 0.82, 0.24], s: [0.46, 0.56, 0.06] },
        { p: [0, 0.18, -0.4], s: [0.38, 0.05, 0.26] },
      ]
      for (const part of parts) {
        const w = localToWorld(helper, part.p[0], part.p[2])
        dummy.position.set(w.x, part.p[1], w.z)
        dummy.rotation.set(0, helper.yaw, 0)
        dummy.scale.set(part.s[0], part.s[1], part.s[2])
        dummy.updateMatrix()
        propMesh.setMatrixAt(pi++, dummy.matrix)
      }
      // two wheels spinning with the roll phase
      for (let side = 0; side < 2; side++) {
        const lx = side === 0 ? -0.3 : 0.3
        const w = localToWorld(helper, lx, 0.08)
        dummy.position.set(w.x, 0.3, w.z)
        dummy.rotation.set(helper.phase * 1.6, helper.yaw, 0)
        dummy.scale.set(1, 1, 1)
        dummy.updateMatrix()
        wheelMesh.setMatrixAt(side, dummy.matrix)
      }
    }
    const warden = npcSystem.warden
    if (warden) {
      // clipboard: board + paper held in front of the chest
      const board = localToWorld(warden, 0, -0.28)
      dummy.position.set(board.x, 1.12, board.z)
      dummy.rotation.set(-0.55, warden.yaw, 0)
      dummy.scale.set(0.3, 0.4, 0.025)
      dummy.updateMatrix()
      propMesh.setMatrixAt(pi++, dummy.matrix)
      const paper = localToWorld(warden, 0, -0.3)
      dummy.position.set(paper.x, 1.12, paper.z)
      dummy.rotation.set(-0.55, warden.yaw, 0)
      dummy.scale.set(0.24, 0.32, 0.012)
      dummy.updateMatrix()
      propMesh.setMatrixAt(pi++, dummy.matrix)
    }
    if (propMesh.visible) propMesh.instanceMatrix.needsUpdate = true
    if (wheelMesh.visible) wheelMesh.instanceMatrix.needsUpdate = true
  }

  function updateBubbles(dt, t, player) {
    const px = player?.x ?? 0
    const pz = player?.z ?? 0
    const maxD = B.maxDistance
    // which NPCs want a bubble this frame (in range and visible)?
    const desired = []
    for (const npc of people) {
      if (!npc.bubbleText) continue
      const dx = npc.x - px
      const dz = npc.z - pz
      if (dx * dx + dz * dz > maxD * maxD) continue
      if (map && !lineOfSight(map, doors, px, pz, npc.x, npc.z)) continue
      desired.push(npc)
    }

    // keep existing slots for NPCs still wanting a bubble, release the rest
    const used = new Set()
    for (const slot of bubbles) {
      if (slot.npcIndex >= 0) {
        const npc = desired.find((d) => d.index === slot.npcIndex)
        if (npc && !used.has(npc.index)) {
          used.add(npc.index)
          slot.target = 1
        } else {
          slot.npcIndex = -1
          slot.target = 0
        }
      }
    }
    // assign free slots to remaining desired NPCs (nearest first)
    const rest = desired
      .filter((npc) => !used.has(npc.index))
      .sort((a, b) => (a.x - px) ** 2 + (a.z - pz) ** 2 - ((b.x - px) ** 2 + (b.z - pz) ** 2))
    let r = 0
    for (const slot of bubbles) {
      if (slot.npcIndex >= 0 || r >= rest.length) continue
      const npc = rest[r++]
      slot.npcIndex = npc.index
      slot.target = 1
      slot.text = ''
    }

    for (const slot of bubbles) {
      const npc = slot.npcIndex >= 0 ? people[slot.npcIndex] : null
      if (npc) {
        if (slot.text !== npc.bubbleText) {
          slot.text = npc.bubbleText
          drawBubble(slot.canvas, slot.text)
          slot.texture.needsUpdate = true
        }
        const down = npc.state === 'down'
        const isHelper = npc.role === 'helper'
        const isWarden = npc.role === 'warden'
        const sitting = isHelper || (!isWarden && (npc.state === 'working' || down))
        const baseY = down ? B.downHeight : sitting ? B.seatedHeight : B.standingHeight
        slot.sprite.position.set(npc.x, baseY + Math.sin(t * 2.2 + npc.index) * 0.02, npc.z)
      }
      const rate = dt / Math.max(0.01, B.fadeSeconds)
      if (slot.opacity < slot.target) slot.opacity = Math.min(slot.target, slot.opacity + rate)
      else if (slot.opacity > slot.target) slot.opacity = Math.max(slot.target, slot.opacity - rate)
      slot.sprite.material.opacity = slot.opacity
      slot.sprite.visible = slot.opacity > 0.01 && slot.npcIndex >= 0
      if (slot.opacity <= 0.01 && slot.npcIndex < 0) {
        slot.sprite.visible = false
        slot.text = ''
      }
    }
  }

  function update(dt, t, player) {
    for (let i = 0; i < people.length; i++) poseNpc(people[i], i, t)
    torsoMesh.instanceMatrix.needsUpdate = true
    headMesh.instanceMatrix.needsUpdate = true
    legMesh.instanceMatrix.needsUpdate = true
    armMesh.instanceMatrix.needsUpdate = true
    poseProps(t)
    updateBubbles(dt, t, player)
  }

  function reset() {
    for (const slot of bubbles) {
      slot.npcIndex = -1
      slot.target = 0
      slot.opacity = 0
      slot.text = ''
      slot.sprite.material.opacity = 0
      slot.sprite.visible = false
    }
  }

  function dispose() {
    scene.remove(torsoMesh, headMesh, legMesh, armMesh, propMesh, wheelMesh)
    for (const slot of bubbles) scene.remove(slot.sprite)
    for (const d of disposables) {
      if (d.dispose) d.dispose()
    }
  }

  return {
    update,
    reset,
    dispose,
    get aliveBubbles() {
      return bubbles.filter((b) => b.sprite.visible).length
    },
  }
}
