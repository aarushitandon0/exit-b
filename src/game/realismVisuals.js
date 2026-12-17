// V1 realism visuals — instanced, unlit/emissive meshes driven by the pure
// RealismSystem (realism.js). No new real-time shadow lights: the emergency
// wall lights join the existing fixed light pool via world.env.addFixtures.
//
// Draw calls added (all instanced): sounder housing + lens + halo (3),
// emergency wall lights (1), floor strips + chevrons (1), door-frame markers
// (1), sprinkler heads (1), spray droplets (1), wet floor patches (1) = 9.
// The exit signs reuse the existing sign meshes (texture swap in world.js).
//
// Strobe safety: the beacon pulse is REALISM.alarm.strobeHz (1 Hz, never
// above 2 Hz), local to the beacon lens and its additive halo (never a
// full-screen flash), and it is disabled when prefers-reduced-motion is set.

import * as THREE from 'three'
import { REALISM, WALL_HEIGHT } from './constants.js'
import { hash01 } from './realism.js'

const TAU = Math.PI * 2

function makeCanvasTexture(width, height, draw) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  draw(ctx, width, height)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/** Soft radial glow for the strobe halo (additive). */
function makeHaloTexture() {
  return makeCanvasTexture(128, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h)
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2)
    g.addColorStop(0, 'rgba(255,255,255,0.95)')
    g.addColorStop(0.35, 'rgba(255,255,255,0.45)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, w, h)
  })
}

/**
 * Glowing green floor strip: TWO evenly spaced chevrons pointing along +Y
 * (travel dir). One strip fills a 1 m corridor cell edge to edge, so the
 * chevrons repeat at an even 0.5 m pitch with a consistent gap along a run.
 */
function makeStripTexture() {
  const C = REALISM.marking
  return makeCanvasTexture(96, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    const chevron = (top, bottom) => {
      const span = bottom - top
      const tip = top + span * 0.06
      const headY = top + span * 0.42
      const cx = w / 2
      const headW = w * 0.27
      // outer glow
      ctx.shadowColor = C.glow
      ctx.shadowBlur = 18
      ctx.strokeStyle = C.color
      ctx.lineWidth = 9
      ctx.beginPath()
      ctx.moveTo(cx, bottom)
      ctx.lineTo(cx, tip)
      ctx.moveTo(cx - headW, headY)
      ctx.lineTo(cx, tip)
      ctx.lineTo(cx + headW, headY)
      ctx.stroke()
      // bright core
      ctx.shadowBlur = 4
      ctx.strokeStyle = 'rgba(225, 255, 238, 0.95)'
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.moveTo(cx, bottom - span * 0.02)
      ctx.lineTo(cx, tip + span * 0.03)
      ctx.moveTo(cx - headW * 0.92, headY + span * 0.015)
      ctx.lineTo(cx, tip + span * 0.03)
      ctx.lineTo(cx + headW * 0.92, headY + span * 0.015)
      ctx.stroke()
    }
    // two chevrons, equal size, equal gap at both ends and between them
    chevron(h * 0.04, h * 0.46)
    chevron(h * 0.54, h * 0.96)
  })
}

/** Small green low-level door-frame marker with a chevron. */
function makeDoorMarkerTexture() {
  const C = REALISM.marking
  return makeCanvasTexture(128, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h)
    ctx.shadowColor = C.glow
    ctx.shadowBlur = 14
    ctx.strokeStyle = C.color
    ctx.lineWidth = 8
    ctx.strokeRect(14, 14, w - 28, h - 28)
    ctx.lineWidth = 8
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(w / 2 - 22, h / 2 + 12)
    ctx.lineTo(w / 2, h / 2 - 14)
    ctx.lineTo(w / 2 + 22, h / 2 + 12)
    ctx.stroke()
  })
}

/** Soft white droplet streak for the spray quads. */
function makeDropletTexture() {
  return makeCanvasTexture(32, 64, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h)
    const g = ctx.createLinearGradient(0, 0, 0, h)
    g.addColorStop(0, 'rgba(255,255,255,0.05)')
    g.addColorStop(0.35, 'rgba(255,255,255,0.85)')
    g.addColorStop(1, 'rgba(255,255,255,0.15)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.ellipse(w / 2, h / 2, w * 0.28, h * 0.44, 0, 0, TAU)
    ctx.fill()
  })
}

/** Soft radial wet-floor patch (alpha mask; colour comes from the material). */
function makeWetTexture() {
  return makeCanvasTexture(128, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h)
    const g = ctx.createRadialGradient(w / 2, h / 2, w * 0.12, w / 2, h / 2, w / 2)
    g.addColorStop(0, 'rgba(255,255,255,0.95)')
    g.addColorStop(0.62, 'rgba(255,255,255,0.75)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, w, h)
  })
}

/**
 * Build the realism visuals for a map.
 * @param scene THREE.Scene
 * @param map   map JSON
 * @param opts  { system: RealismSystem, reducedMotion: boolean }
 */
export function createRealismVisuals(scene, map, { system, reducedMotion = false } = {}) {
  const disposables = []
  const track = (o) => {
    disposables.push(o)
    return o
  }
  const dummy = new THREE.Object3D()
  dummy.rotation.order = 'YXZ'

  const A = REALISM.alarm
  const E = REALISM.emergency
  const M = REALISM.marking
  const S = REALISM.sprinkler

  // ---- 1. alarm sounder-strobes (housing + lens + halo) ---------------------
  const sounders = system.sounders
  const sCount = sounders.length
  let housingMesh = null
  let lensMesh = null
  let haloMesh = null
  if (sCount > 0) {
    const housingMat = track(
      new THREE.MeshStandardMaterial({
        color: A.colors.housing,
        roughness: 0.5,
        metalness: 0.2,
      }),
    )
    housingMesh = new THREE.InstancedMesh(
      track(new THREE.BoxGeometry(A.housing.w, A.housing.h, A.housing.d)),
      housingMat,
      sCount,
    )
    const lensMat = track(
      new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: false }),
    )
    lensMesh = new THREE.InstancedMesh(
      track(new THREE.CylinderGeometry(A.lensRadius, A.lensRadius, 0.02, 12)),
      lensMat,
      sCount,
    )
    const haloMat = track(
      new THREE.MeshBasicMaterial({
        map: track(makeHaloTexture()),
        transparent: true,
        opacity: 1,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        fog: false,
      }),
    )
    haloMesh = new THREE.InstancedMesh(
      track(new THREE.PlaneGeometry(1, 1)),
      haloMat,
      sCount,
    )
    haloMesh.renderOrder = 2
    sounders.forEach((s, i) => {
      dummy.position.set(s.cx, s.py, s.cz)
      dummy.rotation.set(0, 0, 0)
      dummy.scale.set(1, 1, 1)
      dummy.updateMatrix()
      housingMesh.setMatrixAt(i, dummy.matrix)
      dummy.position.set(s.cx, s.py - A.housing.h / 2 - 0.015, s.cz)
      dummy.updateMatrix()
      lensMesh.setMatrixAt(i, dummy.matrix)
      dummy.position.set(s.cx, s.py - A.housing.h / 2 - 0.035, s.cz)
      dummy.rotation.set(Math.PI / 2, 0, 0) // face down
      dummy.scale.set(A.haloSize, A.haloSize, 1)
      dummy.updateMatrix()
      haloMesh.setMatrixAt(i, dummy.matrix)
      lensMesh.setColorAt(i, new THREE.Color(0, 0, 0))
      haloMesh.setColorAt(i, new THREE.Color(0, 0, 0))
    })
    housingMesh.instanceMatrix.needsUpdate = true
    lensMesh.instanceMatrix.needsUpdate = true
    haloMesh.instanceMatrix.needsUpdate = true
    lensMesh.instanceColor.needsUpdate = true
    haloMesh.instanceColor.needsUpdate = true
    housingMesh.frustumCulled = false
    lensMesh.frustumCulled = false
    haloMesh.frustumCulled = false
    scene.add(housingMesh, lensMesh, haloMesh)
  }

  // ---- 2. emergency wall lights --------------------------------------------
  // Dull grey, unlit housings while their zone has mains power; they only
  // glow cool white once their zone loses power (zoneOff < 1). One instanced
  // mesh, colours updated per zone state (no extra draw call).
  const eLights = system.emergencyLights
  let emergencyMesh = null
  const eHousing = new THREE.Color(E.housingColor)
  const eGlow = new THREE.Color(E.lightColor).multiplyScalar(E.lightBrightness * 1.8)
  const eColor = new THREE.Color()
  const eLast = new Float32Array(eLights.length).fill(-1)
  if (eLights.length > 0) {
    const mat = track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.55,
        metalness: 0.25,
        emissive: 0x000000,
      }),
    )
    // tinted self-glow: the instance colour drives both diffuse and emissive
    // (dark grey housing ≈ no glow; cool white glow when power is lost)
    const lift = E.fixtureEmissiveLift
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader
        .replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = vec3( 0.0 );')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>\n\ttotalEmissiveRadiance = diffuseColor.rgb * ${lift.toFixed(3)};`,
        )
    }
    mat.customProgramCacheKey = () => 'exitb-real-emergency'
    emergencyMesh = new THREE.InstancedMesh(track(new THREE.BoxGeometry(1, 1, 1)), mat, eLights.length)
    eLights.forEach((l, i) => {
      dummy.position.set(l.x, l.y, l.z)
      dummy.rotation.set(0, l.rotY, 0)
      dummy.scale.set(E.lightSize[0], E.lightSize[1], E.lightSize[2])
      dummy.updateMatrix()
      emergencyMesh.setMatrixAt(i, dummy.matrix)
      emergencyMesh.setColorAt(i, eHousing)
    })
    emergencyMesh.instanceMatrix.needsUpdate = true
    emergencyMesh.instanceColor.needsUpdate = true
    emergencyMesh.frustumCulled = false
    scene.add(emergencyMesh)
  }

  // ---- 3. escape-path marking: floor strips + door markers ------------------
  const { strips, doorMarkers } = system.guidance
  let stripMesh = null
  if (strips.length > 0) {
    const mat = track(
      new THREE.MeshBasicMaterial({
        map: track(makeStripTexture()),
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        fog: false,
        color: new THREE.Color().setScalar(M.brightness),
      }),
    )
    stripMesh = new THREE.InstancedMesh(track(new THREE.PlaneGeometry(1, 1)), mat, strips.length)
    strips.forEach((s, i) => {
      dummy.position.set(s.x, s.y, s.z)
      dummy.rotation.set(-Math.PI / 2, s.yaw, 0)
      dummy.scale.set(M.strip.width, M.strip.length, 1)
      dummy.updateMatrix()
      stripMesh.setMatrixAt(i, dummy.matrix)
    })
    stripMesh.instanceMatrix.needsUpdate = true
    stripMesh.frustumCulled = false
    stripMesh.renderOrder = 2
    scene.add(stripMesh)
  }
  let markerMesh = null
  if (doorMarkers.length > 0) {
    const mat = track(
      new THREE.MeshBasicMaterial({
        map: track(makeDoorMarkerTexture()),
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        fog: false,
        side: THREE.DoubleSide,
        color: new THREE.Color().setScalar(M.brightness),
      }),
    )
    markerMesh = new THREE.InstancedMesh(track(new THREE.PlaneGeometry(1, 1)), mat, doorMarkers.length)
    doorMarkers.forEach((m, i) => {
      dummy.position.set(m.x, m.y, m.z)
      dummy.rotation.set(0, m.rotY, 0)
      dummy.scale.set(M.doorMarker.width, M.doorMarker.height, 1)
      dummy.updateMatrix()
      markerMesh.setMatrixAt(i, dummy.matrix)
    })
    markerMesh.instanceMatrix.needsUpdate = true
    markerMesh.frustumCulled = false
    markerMesh.renderOrder = 2
    scene.add(markerMesh)
  }

  // ---- 4. sprinklers: heads, spray particles, wet floor ---------------------
  const sprinkler = system.sprinklers
  const heads = sprinkler.enabled ? sprinkler.heads : []
  let headMesh = null
  let sprayMesh = null
  let wetMesh = null
  let sprayUsed = 0
  let wetBuiltFor = -1
  if (heads.length > 0) {
    const headMat = track(
      new THREE.MeshStandardMaterial({
        color: S.headColor,
        roughness: S.headRoughness,
        metalness: S.headMetalness,
      }),
    )
    // pendant head: tiny dull brass sprinkler — a short slim stem from the
    // ceiling, a small flat deflector disc and a thin ceiling plate (one lathe
    // geometry, still one instanced draw call; small and subtle, not a hat)
    const r = S.headRadius
    const dr = S.deflectorRadius
    const hh = S.headHeight
    const profile = [
      [0, -hh],
      [dr * 0.6, -hh],
      [dr, -hh + 0.006],
      [dr, -hh + 0.012],
      [dr * 0.62, -hh + 0.018],
      [r * 1.7, -hh + 0.026],
      [r, -hh * 0.56],
      [r, -hh * 0.3],
      [r * 2.3, -hh * 0.22],
      [r * 2.3, -hh * 0.1],
      [r * 2.3, -0.003],
      [0, 0],
    ].map(([x, y]) => new THREE.Vector2(x, y))
    headMesh = new THREE.InstancedMesh(track(new THREE.LatheGeometry(profile, 12)), headMat, heads.length)
    heads.forEach((h, i) => {
      dummy.position.set(h.cx, WALL_HEIGHT - 0.01, h.cz)
      dummy.rotation.set(0, 0, 0)
      dummy.scale.set(1, 1, 1)
      dummy.updateMatrix()
      headMesh.setMatrixAt(i, dummy.matrix)
    })
    headMesh.instanceMatrix.needsUpdate = true
    headMesh.frustumCulled = false
    scene.add(headMesh)

    const sprayMat = track(
      new THREE.MeshBasicMaterial({
        map: track(makeDropletTexture()),
        color: S.spray.color,
        transparent: true,
        opacity: S.spray.opacity,
        depthWrite: false,
        toneMapped: false,
        fog: false,
        side: THREE.DoubleSide,
      }),
    )
    sprayMesh = new THREE.InstancedMesh(
      track(new THREE.PlaneGeometry(S.spray.dropWidth, S.spray.dropHeight)),
      sprayMat,
      S.spray.maxParticles,
    )
    sprayMesh.count = 0
    sprayMesh.frustumCulled = false
    sprayMesh.renderOrder = 3
    scene.add(sprayMesh)

    const wetMat = track(
      new THREE.MeshStandardMaterial({
        map: track(makeWetTexture()),
        color: S.wet.color,
        transparent: true,
        opacity: S.wet.opacity,
        roughness: S.wet.roughness,
        metalness: S.wet.metalness,
        envMapIntensity: S.wet.envIntensity,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    )
    wetMesh = new THREE.InstancedMesh(track(new THREE.PlaneGeometry(1, 1)), wetMat, S.wet.maxCells)
    wetMesh.count = 0
    wetMesh.frustumCulled = false
    wetMesh.renderOrder = 1
    scene.add(wetMesh)
  }

  const rebuildWet = () => {
    if (!wetMesh) return
    let idx = 0
    const W = map.width
    for (const h of heads) {
      if (!h.active) continue
      for (let k = 0; k < h.cover.length; k++) {
        if (idx >= S.wet.maxCells) break
        const i = h.cover[k]
        const x = (i % W) + 0.5
        const z = Math.floor(i / W) + 0.5
        dummy.position.set(x, S.wet.height, z)
        dummy.rotation.set(-Math.PI / 2, 0, 0)
        dummy.scale.set(S.wet.size, S.wet.size, 1)
        dummy.updateMatrix()
        wetMesh.setMatrixAt(idx, dummy.matrix)
        idx += 1
      }
    }
    wetMesh.count = idx
    wetMesh.instanceMatrix.needsUpdate = true
  }

  // ---- per-frame update ------------------------------------------------------
  const lensColor = new THREE.Color()
  const haloBase = new THREE.Color(A.colors.halo)
  const haloColor = new THREE.Color()
  let lastLens = -1
  let lastHalo = -1

  function update(dt, t, ctx = {}) {
    // strobe: soft local pulse on the beacon lens + halo, ≤ 2 Hz, off with
    // prefers-reduced-motion (steady dim glow instead)
    if (lensMesh && haloMesh) {
      const alarmOn = Boolean(ctx.alarmOn)
      let pulse = 0
      if (alarmOn) {
        if (reducedMotion) pulse = 0.5
        else {
          const s = 0.5 - 0.5 * Math.cos(t * TAU * A.strobeHz)
          pulse = s * s * s
        }
      }
      const lensV = alarmOn ? A.strobeMin + (A.strobeMax - A.strobeMin) * pulse : A.strobeMin * 0.25
      const haloV = alarmOn ? A.haloMax * pulse : 0
      if (Math.abs(lensV - lastLens) > 0.01 || Math.abs(haloV - lastHalo) > 0.005) {
        lastLens = lensV
        lastHalo = haloV
        lensColor.setRGB(lensV, lensV, lensV)
        haloColor.copy(haloBase).multiplyScalar(haloV)
        for (let i = 0; i < sCount; i++) {
          lensMesh.setColorAt(i, lensColor)
          haloMesh.setColorAt(i, haloColor)
        }
        lensMesh.instanceColor.needsUpdate = true
        haloMesh.instanceColor.needsUpdate = true
      }
    }

    // emergency wall fixtures: dull grey housing while their zone has mains
    // power, cool-white glow once it loses power (follows zoneOff incl. flicker)
    if (emergencyMesh) {
      const zoneOff = system.emergency?.zoneOff
      let changed = false
      for (let i = 0; i < eLights.length; i++) {
        const zid = eLights[i].zone
        const off = zoneOff && zid >= 0 && zid < zoneOff.length ? 1 - zoneOff[zid] : 0
        const q = Math.round(Math.max(0, Math.min(1, off)) * 20) / 20
        if (q !== eLast[i]) {
          eLast[i] = q
          if (q <= 0) eColor.copy(eHousing)
          else eColor.copy(eHousing).lerp(eGlow, q)
          emergencyMesh.setColorAt(i, eColor)
          changed = true
        }
      }
      if (changed) emergencyMesh.instanceColor.needsUpdate = true
    }

    // sprinklers: spray droplets + wet floor patches
    if (sprayMesh && wetMesh) {
      if (sprinkler.activeCount !== wetBuiltFor) {
        wetBuiltFor = sprinkler.activeCount
        rebuildWet()
      }
      const camera = ctx.camera
      const camX = camera ? camera.position.x : 0
      const camZ = camera ? camera.position.z : 0
      const maxParticles = S.spray.maxParticles
      const perHead = S.spray.perHead
      let used = 0
      for (let hi = 0; hi < heads.length && used < maxParticles; hi++) {
        const h = heads[hi]
        if (!h.active) continue
        const seed = (h.x * 73856093) ^ (h.y * 19349663)
        for (let p = 0; p < perHead && used < maxParticles; p++) {
          const r1 = hash01(seed, p, 1)
          const r2 = hash01(seed, p, 2)
          const r3 = hash01(seed, p, 3)
          const r4 = hash01(seed, p, 4)
          const angle = r1 * TAU
          const radial = 0.2 + 0.8 * Math.sqrt(r2)
          const speed = S.spray.speed * (0.85 + 0.3 * r4)
          const u = (t * speed + r3) % 1
          const radius = S.spray.coneRadius * radial * Math.pow(u, 0.85)
          const px = h.cx + Math.cos(angle) * radius
          const pz = h.cz + Math.sin(angle) * radius
          const py = WALL_HEIGHT - 0.14 - (WALL_HEIGHT - 0.2) * u
          dummy.position.set(px, py, pz)
          dummy.rotation.set(0, Math.atan2(camX - px, camZ - pz), 0)
          const sc = 0.8 + 0.5 * u
          dummy.scale.set(sc, sc, 1)
          dummy.updateMatrix()
          sprayMesh.setMatrixAt(used, dummy.matrix)
          used += 1
        }
      }
      if (used !== sprayUsed || used > 0) {
        sprayMesh.count = used
        if (used > 0) sprayMesh.instanceMatrix.needsUpdate = true
        sprayUsed = used
      }
    }
  }

  function reset() {
    wetBuiltFor = -1
    sprayUsed = 0
    if (sprayMesh) sprayMesh.count = 0
    if (wetMesh) wetMesh.count = 0
    lastLens = -1
    lastHalo = -1
    if (emergencyMesh) {
      eLast.fill(-1)
      for (let i = 0; i < eLights.length; i++) emergencyMesh.setColorAt(i, eHousing)
      emergencyMesh.instanceColor.needsUpdate = true
    }
  }

  function dispose() {
    for (const m of [housingMesh, lensMesh, haloMesh, emergencyMesh, stripMesh, markerMesh, headMesh, sprayMesh, wetMesh]) {
      if (m) scene.remove(m)
    }
    for (const d of disposables) d.dispose?.()
  }

  return {
    update,
    reset,
    dispose,
    drawCalls: 9, // max added instanced draw calls when everything is in view
    meshes: { housingMesh, lensMesh, haloMesh, emergencyMesh, stripMesh, markerMesh, headMesh, sprayMesh, wetMesh },
  }
}
