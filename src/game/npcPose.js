// Pure NPC pose math (no Three.js, no DOM, no allocations in the hot path).
// Builds a friendly, slightly stylised capsule-and-sphere person from instanced
// primitives: rounded tapered capsule limbs, sphere head/hair/hands/shoes,
// and small flat boxes only for props (badge, bags, chair, wheelchair frame,
// clipboard). No face and no stick ID card — smooth, readable, short thick
// neck, head clearly visible. Writes 4x4 matrices into preallocated
// Float32Arrays, one pool per instanced mesh in npcVisuals.js.
//
// Figure nominal height 1.65 m (~6.5 heads), scaled per person by the seeded
// appearance (npcLook.js). Local space: +Y up, forward -Z, right +X; origin at
// the feet. Facing yaw matches npc.js: yaw = atan2(-dx, -dz).
//
// Frame hierarchy (frames 0..9, scratch reused per limb):
//   0 root (feet, yaw)
//   1 hip  (hipY, counter-twist) — legs and pelvis hang off this
//   2 torso (lean + hipTwist) — arms, neck, head pivot, accessories
//   3 head pivot at the neck top (look yaw/pitch)
//   4 head centre (head sphere + hair + face boxes)
//   5..7 limb scratch (hip/knee/shoe, shoulder/elbow/hand, accessories)
//   8 torso-mid (rounded torso capsule)

import { NPC, REFUGE } from './constants.js'
import { generateAppearance } from './npcLook.js'

const TAU = Math.PI * 2
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)
const lerp = (a, b, t) => a + (b - a) * t

// slots per person, one pool per mesh
export const SLOTS = {
  limb: 6, // shirt/skin-material limbs: torso, upperArmL/R, lowerArmL/R, skirtOrHem
  skin: 5, // neck, forearmL/R, shinL/R (bare forearms/shins)
  head: 5, // sphere geometry: head, handL, handR, shoeL, shoeR
  hair: 4, // hair cap, drape/bun/extra, turban/scarf drape, spare
  trouser: 5, // pelvis, thighL/R, shinL/R
  box: 20, // flat chest badge, backpack, bags, carried bag + strap, chair (3); rest unused
  extraBox: 10, // helper wheelchair frame (6) + warden clipboard (2) + spare
  wheel: 2, // helper wheelchair wheels
}

// box sub-indices inside one person's 20 box slots (0..9 stay unused: the old
// shoes and face boxes were removed — shoes are rounded spheres now and the
// figure has no face)
const B = {
  lanyardCard: 11, // small flat badge on the chest (no strap / stick)
  backpack: 12,
  bagBody: 13,
  bagStrap: 14,
  carriedBag: 15,
  chairSeat: 16,
  chairBack: 17,
  chairPost: 18,
  carriedStrap: 19,
}

const MAX_FRAMES = 10

/** Create the pose state for a list of people (coworkers + helper + warden). */
export function createPoseState(people, opts = {}) {
  const n = people.length
  const looks = people.map((p) => {
    const shirt = p.role === 'warden' ? REFUGE.warden.vestColor : p.shirt
    return generateAppearance(p.rngSeed ?? p.index ?? 0, { role: p.role, shirt })
  })
  // helper and warden extra boxes
  let extraBox = 0
  let helperIndex = -1
  let wardenIndex = -1
  for (let i = 0; i < n; i++) {
    if (people[i].role === 'helper') helperIndex = i
    if (people[i].role === 'warden') wardenIndex = i
  }
  const helperBase = extraBox
  if (helperIndex >= 0) extraBox += 6
  const wardenBase = extraBox
  if (wardenIndex >= 0) extraBox += 2

  // chairs: spawned at each desk-worker's spawn cell unless the map already
  // has a chair prop at that spot
  const items = opts.furniture?.items ?? []
  const chairOf = new Int8Array(n).fill(-1)
  for (let i = 0; i < n; i++) {
    const p = people[i]
    if (p.role === 'helper' || p.role === 'warden') continue
    const spec = p.spec ?? {}
    const cx = spec.cx ?? p.x
    const cz = spec.cz ?? p.z
    const cellX = Math.floor(cx)
    const cellY = Math.floor(cz)
    const existing = items.some(
      (it) => it.kind === 'chair' && (it.cells ?? []).some((c) => c.x === cellX && c.y === cellY),
    )
    chairOf[i] = existing ? 0 : 1 // 0 = existing prop (no spawn), 1 = spawn chair
  }

  return {
    n,
    people,
    looks,
    helperIndex,
    wardenIndex,
    helperBase,
    wardenBase,
    extraBoxCount: extraBox,
    chairOf,
    // smoothed per-person animation state
    yaw: new Float32Array(n),
    headYaw: new Float32Array(n),
    headPitch: new Float32Array(n),
    sit: new Float32Array(n), // 1 = seated, 0 = standing (blended)
    walk: new Float32Array(n), // 0 = still, 1 = full walk cycle (blended)
    face: new Uint8Array(n),
    init: false,
    // matrix pools (column-major 4x4, 16 floats per instance)
    out: {
      limb: new Float32Array(n * SLOTS.limb * 16),
      skin: new Float32Array(n * SLOTS.skin * 16),
      head: new Float32Array(n * SLOTS.head * 16),
      hair: new Float32Array(n * SLOTS.hair * 16),
      trouser: new Float32Array(n * SLOTS.trouser * 16),
      box: new Float32Array((n * SLOTS.box + extraBox) * 16),
      wheel: new Float32Array(SLOTS.wheel * 16),
    },
    // scratch frames: [px,py,pz, r00,r01,r02, r10,r11,r12, r20,r21,r22] each
    frames: new Float64Array(MAX_FRAMES * 12),
    // per-person scratch (preallocated)
    tmp: new Float64Array(48),
  }
}

export function resetPose(state) {
  state.init = false
  state.yaw.fill(0)
  state.headYaw.fill(0)
  state.headPitch.fill(0)
  state.sit.fill(0)
  state.walk.fill(0)
  state.face.fill(0)
  state.out.limb.fill(0)
  state.out.skin.fill(0)
  state.out.head.fill(0)
  state.out.hair.fill(0)
  state.out.trouser.fill(0)
  state.out.box.fill(0)
  state.out.wheel.fill(0)
}

// ---- frame math -----------------------------------------------------------

function setRoot(frames, f, x, y, z, yaw) {
  const b = f * 12
  const c = Math.cos(yaw)
  const s = Math.sin(yaw)
  frames[b] = x
  frames[b + 1] = y
  frames[b + 2] = z
  frames[b + 3] = c
  frames[b + 4] = 0
  frames[b + 5] = s
  frames[b + 6] = 0
  frames[b + 7] = 1
  frames[b + 8] = 0
  frames[b + 9] = -s
  frames[b + 10] = 0
  frames[b + 11] = c
}

// child frame = parent * T(o) * Ry(ry) * Rx(rx) * Rz(rz)
function setChild(frames, dst, src, ox, oy, oz, rx, ry, rz) {
  const sb = src * 12
  const db = dst * 12
  const px = frames[sb]
  const py = frames[sb + 1]
  const pz = frames[sb + 2]
  const a00 = frames[sb + 3]
  const a01 = frames[sb + 4]
  const a02 = frames[sb + 5]
  const a10 = frames[sb + 6]
  const a11 = frames[sb + 7]
  const a12 = frames[sb + 8]
  const a20 = frames[sb + 9]
  const a21 = frames[sb + 10]
  const a22 = frames[sb + 11]
  frames[db] = px + a00 * ox + a01 * oy + a02 * oz
  frames[db + 1] = py + a10 * ox + a11 * oy + a12 * oz
  frames[db + 2] = pz + a20 * ox + a21 * oy + a22 * oz
  if (rx === 0 && ry === 0 && rz === 0) {
    frames[db + 3] = a00
    frames[db + 4] = a01
    frames[db + 5] = a02
    frames[db + 6] = a10
    frames[db + 7] = a11
    frames[db + 8] = a12
    frames[db + 9] = a20
    frames[db + 10] = a21
    frames[db + 11] = a22
    return
  }
  const cx = Math.cos(rx)
  const sx = Math.sin(rx)
  const cy = Math.cos(ry)
  const sy = Math.sin(ry)
  const cz = Math.cos(rz)
  const sz = Math.sin(rz)
  // L = Ry * Rx * Rz
  const l00 = cy * cz + sy * sx * sz
  const l01 = -cy * sz + sy * sx * cz
  const l02 = sy * cx
  const l10 = cx * sz
  const l11 = cx * cz
  const l12 = -sx
  const l20 = -sy * cz + cy * sx * sz
  const l21 = sy * sz + cy * sx * cz
  const l22 = cy * cx
  // R = A * L
  frames[db + 3] = a00 * l00 + a01 * l10 + a02 * l20
  frames[db + 4] = a00 * l01 + a01 * l11 + a02 * l21
  frames[db + 5] = a00 * l02 + a01 * l12 + a02 * l22
  frames[db + 6] = a10 * l00 + a11 * l10 + a12 * l20
  frames[db + 7] = a10 * l01 + a11 * l11 + a12 * l21
  frames[db + 8] = a10 * l02 + a11 * l12 + a12 * l22
  frames[db + 9] = a20 * l00 + a21 * l10 + a22 * l20
  frames[db + 10] = a20 * l01 + a21 * l11 + a22 * l21
  frames[db + 11] = a20 * l02 + a21 * l12 + a22 * l22
}

// write frame `f` with scale into out[base..base+15]
function writePart(out, base, frames, f, sx, sy, sz) {
  const b = f * 12
  out[base] = frames[b + 3] * sx
  out[base + 1] = frames[b + 6] * sx
  out[base + 2] = frames[b + 9] * sx
  out[base + 3] = 0
  out[base + 4] = frames[b + 4] * sy
  out[base + 5] = frames[b + 7] * sy
  out[base + 6] = frames[b + 10] * sy
  out[base + 7] = 0
  out[base + 8] = frames[b + 5] * sz
  out[base + 9] = frames[b + 8] * sz
  out[base + 10] = frames[b + 11] * sz
  out[base + 11] = 0
  out[base + 12] = frames[b]
  out[base + 13] = frames[b + 1]
  out[base + 14] = frames[b + 2]
  out[base + 15] = 1
}

const wrapAngle = (a) => {
  while (a > Math.PI) a -= TAU
  while (a < -Math.PI) a += TAU
  return a
}

// ---- the per-frame pose pass ---------------------------------------------

/**
 * Pose every person and write all instance matrices into state.out.
 * ctx (optional): { player: {x, z}, alarm: {x, z} | null }
 * No allocations. Safe to call every frame at 60 fps; dt-driven blends keep
 * motion frame-rate independent.
 */
export function posePeople(state, dt, t, ctx) {
  const L = NPC.look
  const people = state.people
  const n = state.n
  const out = state.out
  const frames = state.frames
  out.limb.fill(0)
  out.skin.fill(0)
  out.head.fill(0)
  out.hair.fill(0)
  out.trouser.fill(0)
  out.box.fill(0)
  out.wheel.fill(0)

  const player = ctx?.player ?? null
  const alarm = ctx?.alarm ?? null

  for (let i = 0; i < n; i++) {
    const npc = people[i]
    const look = state.looks[i]
    const isHelper = npc.role === 'helper'
    const isWarden = npc.role === 'warden'
    const down = npc.state === 'down'
    const working = npc.state === 'working'
    const alerted = npc.state === 'alerted'
    const evacuating = npc.state === 'evacuating'
    const moving = Boolean(npc.moving)
    const rolling = isHelper && moving
    const milling = Boolean(npc.milling)
    const confident = npc.role === 'follower' && !npc.redirected && !milling && evacuating && moving
    const inSmoke = Boolean(npc.inSmoke) && !down
    const coughing = Boolean(npc.coughing) && !down
    const phase = npc.phase
    const hScale = look.heightScale
    const bScale = look.buildScale
    const hr = L.headRadius * hScale

    // ---- smoothed yaw (turning in place) ---------------------------------
    if (!state.init) state.yaw[i] = npc.yaw
    const dyaw = wrapAngle(npc.yaw - state.yaw[i])
    const maxTurn = L.turnRate * dt
    state.yaw[i] += clamp(dyaw, -maxTurn, maxTurn)
    const yaw = state.yaw[i]

    // ---- seated blend (stand up before walking) --------------------------
    let seatedTarget = isHelper ? 1 : isWarden ? 0 : working || down ? 1 : 0
    // Regular workers react straight from WORKING into walking, so start
    // rising from the chair for the last standSeconds of their reaction delay
    // and they are on their feet before the first step (the doubter passes
    // through ALERTED, where the same target already lets them stand up).
    if (working && !down && !isHelper && !isWarden && npc.role !== 'doubter') {
      const rt = npc.reactionTimer
      if (typeof rt === 'number' && rt <= L.standSeconds) seatedTarget = 0
    }
    if (!state.init) state.sit[i] = seatedTarget
    if (seatedTarget > state.sit[i]) state.sit[i] = Math.min(1, state.sit[i] + dt * L.sitDownRate)
    else if (seatedTarget < state.sit[i]) state.sit[i] = Math.max(0, state.sit[i] - dt / L.standSeconds)
    const sit = state.sit[i]

    // ---- walk blend (start / stop the stride smoothly) --------------------
    const walkTarget = moving && !isHelper ? 1 : 0
    if (!state.init) state.walk[i] = walkTarget
    const dw = walkTarget - state.walk[i]
    state.walk[i] += clamp(dw, -dt * L.walkBlendRate, dt * L.walkBlendRate)
    const walk = state.walk[i]

    // ---- expression (0 calm, 1 worried, 2 coughing, 3 alarmed) ----------
    let face = 0
    if (down) face = 1
    else if (coughing) face = 2
    else if (alerted || milling || (isHelper && npc.state === 'needs-help')) face = 3
    else if (evacuating || isHelper || isWarden) face = 1
    state.face[i] = face

    // ---- animation parameters --------------------------------------------
    const stumblePhase = npc.bumpTimer > 0 ? 1 - clamp(npc.bumpTimer / L.stumbleSeconds, 0, 1) : 0
    const lurch = stumblePhase > 0 ? Math.sin(Math.PI * stumblePhase) : 0
    const stride = (inSmoke ? L.smokeStride : 1) * (confident ? L.confidentSwing : 1)
    const bob = Math.abs(Math.sin(phase)) * L.bobHeight * hScale * walk
    const hipTwist = Math.sin(phase) * L.hipTwist * walk

    // base lean forward (radians, + = forward)
    let lean = 0.03 + (confident ? -0.02 : 0) + (inSmoke ? L.smokeHunch : 0) + lurch * L.stumbleLean
    if (coughing) lean += 0.12
    // sitting pose overrides lean toward desk / collapse
    const sitLean = down ? L.downLean : L.sitLean + (isHelper ? 0.04 : 0)
    lean = lerp(lean, sitLean, sit)

    const hipYStand = L.hipHeight * hScale + bob
    const hipYSit = down ? L.downHipHeight : isHelper ? L.wheelHipHeight : L.sitHipHeight
    const hipY = lerp(hipYStand, hipYSit, sit)

    // leg angles: standing swing vs seated / collapsed
    const legA = L.legSwing * stride * walk
    const thighStandL = Math.sin(phase) * legA
    const thighStandR = -Math.sin(phase) * legA
    const kneeStandL = 0.06 + L.kneeBend * Math.max(0, Math.sin(phase + 0.5)) * walk
    const kneeStandR = 0.06 + L.kneeBend * Math.max(0, Math.sin(phase + Math.PI + 0.5)) * walk
    const thighSit = down ? L.downThigh : isHelper ? L.wheelThigh : L.sitThigh
    const kneeSit = down ? L.downKnee : isHelper ? L.wheelKnee : L.sitKnee
    const thighL = lerp(thighStandL, thighSit, sit) + lurch * 0.25
    const thighR = lerp(thighStandR, thighSit, sit) - lurch * 0.15
    const kneeL = lerp(kneeStandL, kneeSit, sit)
    const kneeR = lerp(kneeStandR, kneeSit, sit)

    // arm angles: upper arm rotX, elbow bend (relative)
    const armA = moving && !isHelper ? L.armSwing * stride * walk : 0
    let upLStand = 0.06 - Math.sin(phase) * armA
    let upRStand = 0.06 + Math.sin(phase) * armA
    let elLStand = L.elbowBend + Math.max(0, -Math.sin(phase)) * 0.25 * walk
    let elRStand = L.elbowBend + Math.max(0, Math.sin(phase)) * 0.25 * walk
    if (inSmoke) {
      upLStand += 0.28
      upRStand += 0.28
      elLStand += 0.5
      elRStand += 0.5
    }
    // seated typing idle (doubter & coworkers at desks): hands on the keyboard
    const typeWob = Math.sin(t * L.typingSpeed + i * 1.9)
    const upLSit = isHelper ? 0.55 : isWarden ? 0.72 : L.sitUpperArm
    const upRSit = isHelper ? 0.55 : isWarden ? 0.72 : L.sitUpperArm
    let elLSit = isHelper ? 0.5 : isWarden ? 1.05 : L.sitElbow + typeWob * 0.05
    let elRSit = isHelper ? 0.5 : isWarden ? 1.05 : L.sitElbow - typeWob * 0.05
    if (down) {
      elLSit = 0.35
      elRSit = 0.35
    }
    if (isHelper && rolling) {
      const push = Math.sin(phase * 1.0 + i)
      upLStand = upLSit + push * 0.22
      upRStand = upRSit - push * 0.22
      elLSit = 0.42 - push * 0.18
      elRSit = 0.42 + push * 0.18
    }
    let upL = lerp(upLStand, upLSit + (down ? -0.5 : 0), sit)
    let upR = lerp(upRStand, upRSit + (down ? -0.5 : 0), sit)
    let elL = lerp(elLStand, elLSit, sit)
    let elR = lerp(elRStand, elRSit, sit)
    let armOutL = -0.09
    let armOutR = 0.09
    if (confident) {
      armOutL = -0.12
      armOutR = 0.12
    }
    // seated arms angle slightly inward so both hands meet at the keyboard
    const sitIn = isHelper ? 0.05 : isWarden ? 0.12 : 0.17
    armOutL = lerp(armOutL, sitIn, sit)
    armOutR = lerp(armOutR, -sitIn, sit)
    // stumble: arms flail out
    if (lurch > 0) {
      upL -= lurch * 0.5
      upR -= lurch * 0.5
      armOutL -= lurch * 0.5
      armOutR += lurch * 0.5
    }
    // cough: cover mouth with right sleeve
    if (coughing) {
      upR = lerp(upR, 1.3, 0.95)
      elR = lerp(elR, 2.2, 0.95)
      armOutR = lerp(armOutR, -0.34, 0.95)
    }

    // ---- head look-at -----------------------------------------------------
    let targetHeadYaw = 0
    let targetLookDown = 0.02
    if (down) {
      targetLookDown = 0.55
    } else if (working) {
      if (npc.role === 'doubter') {
        // typing at the screen with occasional glances around
        targetHeadYaw = Math.sin(t * L.lookAroundHz * TAU + i * 1.3) * 0.42
        targetLookDown = 0.1 + Math.sin(t * 0.7 + i) * 0.05
      } else {
        // alarm just went off: head turns toward the sound during the pause
        targetLookDown = -0.1
        if (alarm) {
          const ty = Math.atan2(-(alarm.x - npc.x), -(alarm.z - npc.z))
          targetHeadYaw = clamp(wrapAngle(ty - yaw), -L.headMaxYaw, L.headMaxYaw)
        }
      }
    } else if (alerted) {
      targetLookDown = -0.08
      const fx = player && Math.hypot(player.x - npc.x, player.z - npc.z) < 6 ? player : alarm
      if (fx) {
        const ty = Math.atan2(-(fx.x - npc.x), -(fx.z - npc.z))
        targetHeadYaw = clamp(wrapAngle(ty - yaw), -L.headMaxYaw, L.headMaxYaw)
      }
    } else if (milling) {
      targetHeadYaw = Math.sin(t * 1.6 + i * 2.1) * 0.55
      targetLookDown = 0
    } else if (isHelper || isWarden) {
      const near = player && Math.hypot(player.x - npc.x, player.z - npc.z) < 11
      if (near) {
        const ty = Math.atan2(-(player.x - npc.x), -(player.z - npc.z))
        targetHeadYaw = clamp(wrapAngle(ty - yaw), -L.headMaxYaw, L.headMaxYaw)
        targetLookDown = 0
      } else {
        targetHeadYaw = Math.sin(t * 0.5 + i * 1.1) * 0.45
        targetLookDown = isWarden ? 0.05 : 0.02
      }
    } else {
      targetHeadYaw = Math.sin(t * 0.9 + i * 1.7) * 0.12
      targetLookDown = inSmoke ? 0.3 : 0.02
    }
    if (coughing) targetLookDown += 0.3
    if (lurch > 0) targetLookDown += 0.25 * lurch
    const hk = Math.min(1, dt * L.headTurnRate)
    state.headYaw[i] += (targetHeadYaw - state.headYaw[i]) * hk
    state.headPitch[i] += (targetLookDown - state.headPitch[i]) * hk
    let headYaw = state.headYaw[i]
    const headLookDown = state.headPitch[i]
    if (coughing) headYaw += Math.sin(t * 46 + i * 1.7) * 0.05

    // ---- frames ------------------------------------------------------------
    // 0 root, 1 hip, 2 torso, 3 head pivot, 4 head centre, 5..7 scratch, 8 torso-mid
    const torsoTop = L.torsoHeight * hScale
    const neckPivot = torsoTop + L.neckLength * hScale
    setRoot(frames, 0, npc.x, 0, npc.z, yaw)
    setChild(frames, 1, 0, 0, hipY, 0, 0, -hipTwist * 0.5, 0)
    setChild(frames, 2, 1, 0, 0, 0, -lean, hipTwist, 0)

    // torso (limb slot 0): rounded tapered capsule, hip to shoulder
    const torsoR = L.torsoTopRadius * bScale
    const torsoZ = torsoR * 0.72
    setChild(frames, 8, 2, 0, torsoTop * 0.5, 0, 0, 0, 0)
    writePart(out.limb, i * SLOTS.limb * 16, frames, 8, torsoR, torsoTop, torsoZ)

    // head pivot at the neck top, head centre above it. The head sits low on
    // the torso dome (short thick neck, head clearly visible).
    setChild(frames, 3, 2, 0, neckPivot, 0, -headLookDown, headYaw, 0)
    setChild(frames, 4, 3, 0, hr * 0.74, 0, 0, 0, 0)
    const headOff = i * SLOTS.head * 16
    writePart(out.head, headOff, frames, 4, hr * (0.96 + 0.04 * bScale), hr * 1.02, hr * 0.98)

    // hair (sphere geometry), slots: 0 cap, 1 drape/bun/extra, 2 spare, 3 spare
    const hairBase = i * SLOTS.hair * 16
    const hs = look.hairStyle
    if (hs !== 'bald') {
      // cap covers the top and back of the head; the front hairline sits just
      // above the middle of the head so the smooth face area stays clear
      setChild(frames, 5, 4, 0, 0.25 * hr, 0.05 * hr, 0, 0, 0)
      writePart(out.hair, hairBase, frames, 5, hr * 1.06, hr * 1.05, hr * 1.06)
    }
    if (hs === 'long') {
      setChild(frames, 5, 4, 0, -0.5 * hr, 0.56 * hr, 0, 0, 0)
      writePart(out.hair, hairBase + 16, frames, 5, hr * 1.04, hr * 1.85, hr * 0.64)
    } else if (hs === 'tied') {
      setChild(frames, 5, 4, 0, 0.42 * hr, 0.92 * hr, 0, 0, 0)
      writePart(out.hair, hairBase + 16, frames, 5, hr * 0.5, hr * 0.52, hr * 0.5)
    } else if (hs === 'scarf') {
      // headscarf wraps the head and falls to the shoulders, face left open
      setChild(frames, 5, 4, 0, -0.2 * hr, 0.24 * hr, 0, 0, 0)
      writePart(out.hair, hairBase + 16, frames, 5, hr * 1.22, hr * 1.32, hr * 1.04)
    } else if (hs === 'turban') {
      setChild(frames, 5, 4, 0, 0.4 * hr, 0.06 * hr, 0, 0, 0)
      writePart(out.hair, hairBase + 16, frames, 5, hr * 1.12, hr * 0.9, hr * 1.12)
    }

    // ---- no face: the smooth sphere head reads friendly and never uncanny --
    const boxBase = i * SLOTS.box * 16

    // ---- neck (skin slot 0): short and thick, from the head base into the
    // torso dome (no long thin neck) -----------------------------------------
    setChild(frames, 5, 2, 0, torsoTop + hr * 0.72, 0, 0, 0, 0)
    writePart(
      out.skin,
      i * SLOTS.skin * 16,
      frames,
      5,
      L.neckRadius * bScale,
      hr * 0.72 + 0.08 * hScale,
      L.neckRadius * bScale,
    )

    // ---- torso accessories (children of torso frame 2) -------------------
    const chestZ = -torsoZ * 0.94
    if (look.lanyard) {
      // small flat badge resting on the chest (no strap, no stick)
      setChild(frames, 5, 2, 0, torsoTop * 0.64, chestZ, 0, 0, 0)
      writePart(out.box, boxBase + B.lanyardCard * 16, frames, 5, 0.075, 0.095, 0.022)
    }
    if (look.backpack) {
      setChild(frames, 5, 2, 0, torsoTop * 0.56, torsoZ * 0.92, 0, 0, 0)
      writePart(out.box, boxBase + B.backpack * 16, frames, 5, 0.27 * bScale, 0.34 * hScale, 0.14)
    }
    if (look.shoulderBag) {
      const side = i % 2 === 0 ? 1 : -1
      setChild(frames, 5, 2, side * (torsoR * 0.92), 0.1, 0, 0, 0, 0)
      writePart(out.box, boxBase + B.bagBody * 16, frames, 5, 0.09, 0.25, 0.26)
      setChild(frames, 5, 2, side * 0.12 * bScale, torsoTop * 0.62, chestZ, 0, 0, side * 0.35)
      writePart(out.box, boxBase + B.bagStrap * 16, frames, 5, 0.035, 0.42, 0.02)
    }

    // ---- pelvis + skirt (children of hip frame 1) -------------------------
    setChild(frames, 5, 1, 0, 0.085, 0, 0, 0, 0)
    writePart(out.trouser, i * SLOTS.trouser * 16, frames, 5, 0.15 * bScale, 0.19, 0.115 * bScale)

    const skirt = look.trouserStyle === 'skirt' || look.trouserStyle === 'skirtLong'
    const shorts = look.trouserStyle === 'shorts'
    const skirtLen = look.trouserStyle === 'skirtLong' ? 0.72 : 0.44
    if (skirt) {
      // skirt (limb slot 5): hangs down standing, drapes over the thighs seated
      setChild(frames, 5, 1, 0, 0.08, 0, sit * 1.25, 0, 0)
      writePart(out.limb, i * SLOTS.limb * 16 + 5 * 16, frames, 5, 0.21 * bScale, skirtLen * hScale, 0.16 * bScale)
    }

    // ---- legs (children of hip frame 1 so torso lean never tilts them) -----
    const hipX = L.hipSpread * bScale
    const thighLen = L.thighLength * hScale
    const shinLen = L.shinLength * hScale
    const legR = L.legRadius * bScale
    const trouserBase = i * SLOTS.trouser * 16
    const skinBase = i * SLOTS.skin * 16
    for (let side = 0; side < 2; side++) {
      const sx = side === 0 ? -hipX : hipX
      const thighRot = side === 0 ? thighL : thighR
      const knee = side === 0 ? kneeL : kneeR
      setChild(frames, 5, 1, sx, 0.02, 0, thighRot, 0, 0)
      if (skirt) {
        // hidden under the skirt
      } else if (shorts) {
        writePart(out.trouser, trouserBase + (1 + side) * 16, frames, 5, legR, thighLen * 0.45, legR)
      } else {
        writePart(out.trouser, trouserBase + (1 + side) * 16, frames, 5, legR, thighLen, legR)
      }
      setChild(frames, 6, 5, 0, -thighLen, 0, -knee, 0, 0)
      if (skirt || shorts) {
        writePart(out.skin, skinBase + (3 + side) * 16, frames, 6, legR * 0.82, shinLen, legR * 0.82)
      } else {
        writePart(out.trouser, trouserBase + (3 + side) * 16, frames, 6, legR * 0.82, shinLen, legR * 0.82)
      }
      // shoe (rounded sphere), resting on the floor and pointing forward (-Z)
      const shoeH = L.shoeHeight * hScale
      setChild(frames, 7, 6, 0, -shinLen + shoeH * 0.5, -L.shoeLength * 0.18, 0, 0, 0)
      writePart(
        out.head,
        i * SLOTS.head * 16 + (3 + side) * 16,
        frames,
        7,
        L.shoeWidth * 0.5 * bScale,
        shoeH * 0.5,
        L.shoeLength * 0.5,
      )
    }

    // ---- arms (children of torso frame 2) ---------------------------------
    const shX = L.shoulderSpread * bScale
    const shY = torsoTop - 0.06 * hScale
    const upLen = L.upperArmLength * hScale
    const foreLen = L.forearmLength * hScale
    const armR = L.armRadius * bScale
    const longSleeve = look.shirtStyle === 'long' || look.shirtStyle === 'formal' || look.shirtStyle === 'kurta'
    const limbBase = i * SLOTS.limb * 16
    for (let side = 0; side < 2; side++) {
      const sx = side === 0 ? -shX : shX
      const upRot = side === 0 ? upL : upR
      const elRot = side === 0 ? elL : elR
      const outRot = side === 0 ? armOutL : armOutR
      setChild(frames, 5, 2, sx, shY, 0, upRot, 0, outRot)
      writePart(out.limb, limbBase + (1 + side) * 16, frames, 5, armR * 1.08, upLen, armR * 1.08)
      setChild(frames, 6, 5, 0, -upLen, 0, elRot, 0, 0)
      if (longSleeve) {
        writePart(out.limb, limbBase + (3 + side) * 16, frames, 6, armR * 0.92, foreLen, armR * 0.92)
      } else {
        writePart(out.skin, skinBase + (1 + side) * 16, frames, 6, armR * 0.78, foreLen, armR * 0.78)
      }
      // hand (sphere, head-mesh slot 1/2)
      setChild(frames, 7, 6, 0, -foreLen, 0, 0, 0, 0)
      const handR = L.handRadius * bScale
      writePart(out.head, i * SLOTS.head * 16 + (1 + side) * 16, frames, 7, handR, handR * 1.12, handR * 0.86)
    }

    // carried bag while evacuating (visual only): small bag slung at the side
    // of the torso, never attached to the arm (so a cough never lifts it to the face)
    if (look.carriesBag && !down && sit < 0.5 && (evacuating || npc.state === 'guided')) {
      const bagX = torsoR + 0.075 * bScale
      setChild(frames, 5, 2, bagX, 0.13, 0.03, 0, 0, 0.06)
      writePart(out.box, boxBase + B.carriedBag * 16, frames, 5, 0.085 * bScale, 0.23 * hScale, 0.17)
      setChild(frames, 5, 2, torsoR * 0.72, torsoTop * 0.66, 0.01, 0, 0, -0.16)
      writePart(out.box, boxBase + B.carriedStrap * 16, frames, 5, 0.026, torsoTop * 0.72, 0.03)
    }

    // kurta hem (limb slot 5 for kurta shirt style; skirt uses slot 5 too)
    if (look.shirtStyle === 'kurta' && !skirt) {
      setChild(frames, 5, 2, 0, 0.06, 0, 0, 0, 0)
      writePart(out.limb, limbBase + 5 * 16, frames, 5, torsoR * 1.06, 0.3 * hScale, torsoZ * 0.9)
    }

    // ---- chair at the spawn cell (box slots 16..18) -----------------------
    if (state.chairOf[i] === 1) {
      const spec = npc.spec ?? {}
      const cx = spec.cx ?? npc.x
      const cz = spec.cz ?? npc.z
      setRoot(frames, 0, cx, 0, cz, spec.yaw ?? npc.yaw)
      setChild(frames, 5, 0, 0, L.chairSeatHeight - 0.025, 0, 0, 0, 0)
      writePart(out.box, boxBase + B.chairSeat * 16, frames, 5, L.chairWidth, 0.05, L.chairWidth)
      setChild(frames, 5, 0, 0, L.chairSeatHeight + L.chairBackHeight * 0.5, L.chairWidth * 0.48, 0, 0, 0)
      writePart(out.box, boxBase + B.chairBack * 16, frames, 5, L.chairWidth, L.chairBackHeight, 0.05)
      setChild(frames, 5, 0, 0, L.chairSeatHeight * 0.5 - 0.02, 0, 0, 0, 0)
      writePart(out.box, boxBase + B.chairPost * 16, frames, 5, 0.07, L.chairSeatHeight - 0.04, 0.07)
    }
  }

  // ---- helper wheelchair frame + wheels (extra boxes) ---------------------
  if (state.helperIndex >= 0) {
    const hi = state.helperIndex
    const helper = people[hi]
    setRoot(frames, 0, helper.x, 0, helper.z, state.yaw[hi])
    const eb = (state.n * SLOTS.box + state.helperBase) * 16
    const w = (slot, ox, oy, oz, sx, sy, sz, rx = 0) => {
      setChild(frames, 5, 0, ox, oy, oz, rx, 0, 0)
      writePart(out.box, eb + slot * 16, frames, 5, sx, sy, sz)
    }
    w(0, 0, 0.5, 0.03, 0.46, 0.07, 0.46) // seat
    w(1, 0, 0.8, 0.25, 0.46, 0.56, 0.06) // backrest
    w(2, 0, 0.18, -0.42, 0.38, 0.05, 0.24) // footrest
    w(3, -0.3, 0.72, -0.02, 0.05, 0.05, 0.36) // armrest L
    w(4, 0.3, 0.72, -0.02, 0.05, 0.05, 0.36) // armrest R
    w(5, 0, 0.32, 0.05, 0.44, 0.05, 0.05) // cross bar
    const spin = helper.phase / (L.walkPhaseRate * L.wheelRadius)
    for (let side = 0; side < 2; side++) {
      setChild(frames, 5, 0, side === 0 ? -0.31 : 0.31, L.wheelRadius, 0.08, spin, 0, 0)
      writePart(out.wheel, side * 16, frames, 5, 0.06, L.wheelRadius, L.wheelRadius)
    }
  }

  // ---- warden clipboard (extra boxes) -------------------------------------
  if (state.wardenIndex >= 0) {
    const wi = state.wardenIndex
    const warden = people[wi]
    const hScale = state.looks[wi].heightScale
    setRoot(frames, 0, warden.x, 0, warden.z, state.yaw[wi])
    setChild(frames, 1, 0, 0, L.hipHeight * hScale, 0, -0.02, 0, 0)
    const eb = (state.n * SLOTS.box + state.wardenBase) * 16
    setChild(frames, 5, 1, 0, L.torsoHeight * hScale * 0.72, -0.27, -0.55, 0, 0)
    writePart(out.box, eb, frames, 5, 0.3, 0.4, 0.025)
    setChild(frames, 5, 1, 0, L.torsoHeight * hScale * 0.72, -0.3, -0.55, 0, 0)
    writePart(out.box, eb + 16, frames, 5, 0.24, 0.32, 0.012)
  }

  state.init = true
}
