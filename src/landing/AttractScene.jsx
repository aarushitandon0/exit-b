import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { buildWorld } from '../game/world.js'
import { createFireSim, findUsualExit, isWalkable } from '../game/fire.js'
import { createSmokeSim } from '../game/smoke.js'
import { createFireVisuals } from '../game/fireVisuals.js'
import { ATTRACT, COLORS, FIRE, LIGHT, SMOKE } from '../game/constants.js'
import { MOTION } from './storyConfig.js'

const NEIGHBOURS = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
]

const shortestAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a))
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}

/** Unit vector from an exit cell towards the walkable cell inside the building. */
function inwardDirection(cells, width, height, x, y) {
  const dirs = [
    { x: 0, z: 1 },
    { x: 0, z: -1 },
    { x: 1, z: 0 },
    { x: -1, z: 0 },
  ]
  for (const d of dirs) {
    const nx = x + d.x
    const ny = y + d.z
    if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
    if (cells[ny][nx] !== '#') return d
  }
  return { x: 0, z: 1 }
}

/** Shortest BFS walk from one cell to another, as a list of cells. */
function bfsPath(map, from, to) {
  const key = (x, y) => `${x},${y}`
  const prev = new Map([[key(from.x, from.y), null]])
  const queue = [[from.x, from.y]]
  const target = key(to.x, to.y)
  let head = 0
  let found = key(from.x, from.y) === target

  while (head < queue.length && !found) {
    const [x, y] = queue[head++]
    for (const [dx, dy] of NEIGHBOURS) {
      const nx = x + dx
      const ny = y + dy
      if (!isWalkable(map, nx, ny)) continue
      const k = key(nx, ny)
      if (prev.has(k)) continue
      prev.set(k, key(x, y))
      queue.push([nx, ny])
      if (k === target) {
        found = true
        break
      }
    }
  }

  if (!found) return [from, to]

  const path = []
  let cur = target
  while (cur) {
    const [x, y] = cur.split(',').map(Number)
    path.push({ x, y })
    cur = prev.get(cur)
  }
  return path.reverse()
}

/**
 * The live 3D scene behind the landing hero: the real world, fire, smoke and
 * fire visuals, seen by a camera on the BFS path to the blocked usual exit.
 *
 * With `progressRef` (0–1) the camera is pushed along that path by scroll
 * progress instead of time, smoothed so the push feels weighty. Without it the
 * scene falls back to the original time-driven attract walk. Rendering pauses
 * whenever the host is off screen, the tab is hidden, or `apiRef.setActive(false)`
 * is called. No player input, and nothing here writes game state.
 */
export default function AttractScene({ map, progressRef = null, apiRef = null }) {
  const hostRef = useRef(null)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const scrollMode = Boolean(progressRef)

    // ---- renderer / scene -------------------------------------------------
    // No WebGL (old browser / hardware acceleration off): skip the 3D hero and
    // leave the static landing page working; the game shows its own message.
    let renderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    } catch {
      return
    }
    // cap high-DPI rendering lower than the in-game canvas: the hero is a
    // cinematic backdrop and this keeps the scroll push smooth on integrated GPUs
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, ATTRACT.maxPixelRatio, 1.25))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = LIGHT.exposure * ATTRACT.exposure
    renderer.domElement.className = 'attract-canvas'
    host.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(COLORS.background)

    const clearColor = new THREE.Color(COLORS.background)
    const hazeColor = new THREE.Color(SMOKE.haze)
    scene.fog = new THREE.FogExp2(SMOKE.haze, SMOKE.fogBase)

    const camera = new THREE.PerspectiveCamera(ATTRACT.fov, 1, 0.05, 100)
    camera.rotation.order = 'YXZ'

    // ---- the same building the game uses, with the usual exit blocked -----
    const usualExit = findUsualExit(map, map.youAreHere)
    const world = buildWorld(scene, map, { usualExitId: usualExit?.id })
    const usualExitMark = world.usualExitMark

    scene.add(new THREE.AmbientLight(COLORS.ambient, LIGHT.ambientIntensity))

    // a warm light travelling with the camera, so the corridor reads
    const carried = new THREE.PointLight(
      COLORS.warm,
      LIGHT.playerIntensity * 0.7,
      LIGHT.playerDistance,
      2,
    )
    scene.add(carried)

    // ---- fire and smoke, pre-warmed so flames are already going -----------
    const sim = createFireSim(map, { usualExit })
    const smoke = createSmokeSim(map)
    const prewarmSteps = Math.round(ATTRACT.prewarmSeconds / 0.2)
    for (let i = 0; i < prewarmSteps; i++) {
      sim.step(0.2)
      smoke.step(0.2, sim.burning)
    }

    const visuals = createFireVisuals(scene, renderer)

    const fireLight = new THREE.PointLight(COLORS.fire, FIRE.lightIntensity, FIRE.lightDistance, 2)
    fireLight.visible = false
    scene.add(fireLight)

    // ---- the scripted path: seat → corridor → blocked exit ----------------
    const destination = usualExit ?? map.exits?.[0] ?? map.youAreHere
    const cells = bfsPath(map, map.youAreHere, destination)
    const points = cells.map(
      (c) => new THREE.Vector3(c.x + 0.5, ATTRACT.eyeHeight, c.y + 0.5),
    )
    if (points.length < 2) points.push(points[0].clone().add(new THREE.Vector3(1, 0, 0)))

    const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal', 0.5)
    const curveLength = Math.max(curve.getLength(), 0.001)

    // where the blocked exit's sign sits, so the push can end looking at it
    const signDir = inwardDirection(map.cells, map.width, map.height, destination.x, destination.y)
    const signPos = new THREE.Vector3(
      destination.x + 0.5 + signDir.x * 0.06,
      2.45,
      destination.y + 0.5 + signDir.z * 0.06,
    )
    let scrollEndT = 0.95
    let scrollStartT = ATTRACT.pathStart
    let scrollEndCamX = signPos.x + signDir.x
    let scrollEndCamZ = signPos.z + signDir.z

    /** Stop the push close enough that the sign fills the frame width. */
    const updateScrollEnd = (aspect) => {
      const cam = MOTION.camera
      const tanHalf = Math.tan(THREE.MathUtils.degToRad(cam.fovEnd / 2))
      const stopDistance = clamp(
        0.45 / (tanHalf * Math.max(aspect, 0.2) * cam.signFill),
        cam.minStop,
        cam.maxStop,
      )
      let endT = 0.5
      const samples = 800
      for (let i = samples; i >= 0; i--) {
        const u = i / samples
        const p = curve.getPointAt(u)
        if (Math.hypot(p.x - signPos.x, p.z - signPos.z) >= stopDistance) {
          endT = u
          break
        }
      }
      scrollEndT = Math.max(endT, ATTRACT.pathStart + 0.01)
      scrollStartT = ATTRACT.pathStart
      // finish exactly on the doorway axis so no jamb can cover the sign
      scrollEndCamX = signPos.x + signDir.x * stopDistance
      scrollEndCamZ = signPos.z + signDir.z * stopDistance
    }

    let pathT = 0
    let direction = 1
    let bobPhase = 0
    const startTangent = curve.getTangentAt(0)
    let yaw = Math.atan2(-startTangent.x, -startTangent.z)

    // scroll-driven camera state
    let scrollP = scrollMode ? clamp(progressRef.current ?? 0, 0, 1) : 0
    let currentFov = ATTRACT.fov

    // ---- smoke motes ------------------------------------------------------
    const moteCount = SMOKE.particles.count
    const motePositions = new Float32Array(moteCount * 3)
    const startPoint = curve.getPointAt(0)
    for (let i = 0; i < moteCount; i++) {
      motePositions[i * 3] = startPoint.x + (Math.random() - 0.5) * SMOKE.particles.radius * 2
      motePositions[i * 3 + 1] = Math.random() * SMOKE.particles.height
      motePositions[i * 3 + 2] = startPoint.z + (Math.random() - 0.5) * SMOKE.particles.radius * 2
    }
    const moteGeo = new THREE.BufferGeometry()
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3))
    const moteMat = new THREE.PointsMaterial({
      color: 0x9aa3ae,
      size: SMOKE.particles.size,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    })
    const motes = new THREE.Points(moteGeo, moteMat)
    motes.frustumCulled = false
    motes.visible = false
    scene.add(motes)

    // ---- camera poses -----------------------------------------------------
    // time-driven attract walk (used when no progressRef is supplied)
    const poseAt = (t, dt) => {
      const p = curve.getPointAt(t)
      const tangent = curve.getTangentAt(t)
      const targetYaw = Math.atan2(-tangent.x * direction, -tangent.z * direction)
      yaw += shortestAngle(targetYaw - yaw) * (1 - Math.exp(-ATTRACT.turnSmoothing * dt))
      bobPhase += ATTRACT.speed * dt * ATTRACT.bobFrequency
      const bob = Math.sin(bobPhase) * ATTRACT.bobStrength
      camera.position.set(p.x, ATTRACT.eyeHeight + bob, p.z)
      camera.rotation.set(0, yaw, 0)
    }

    // scroll-driven push down the BFS path, ending on the blocked exit sign
    const poseScroll = (targetP, dt) => {
      if (dt > 0) scrollP += (targetP - scrollP) * (1 - Math.exp(-MOTION.camera.smoothing * dt))
      else scrollP = targetP

      const eased = scrollP * scrollP * (3 - 2 * scrollP)
      const t = THREE.MathUtils.lerp(scrollStartT, scrollEndT, eased)
      const p = curve.getPointAt(t)
      // ease onto the doorway axis for the final approach
      const align = smoothstep(0.52, 0.94, eased)
      p.x = THREE.MathUtils.lerp(p.x, scrollEndCamX, align)
      p.z = THREE.MathUtils.lerp(p.z, scrollEndCamZ, align)
      const tangent = curve.getTangentAt(t)
      const targetYaw = Math.atan2(-tangent.x, -tangent.z)
      yaw += shortestAngle(targetYaw - yaw) * (1 - Math.exp(-ATTRACT.turnSmoothing * dt))

      bobPhase += dt * ATTRACT.speed * ATTRACT.bobFrequency * (1 - eased * 0.6)
      const bob = Math.sin(bobPhase) * ATTRACT.bobStrength * (1 - eased * 0.85)
      const eyeY = ATTRACT.eyeHeight + bob
      camera.position.set(p.x, eyeY, p.z)

      // tilt up and settle on the sign as the camera arrives
      const look = smoothstep(MOTION.camera.lookStart, MOTION.camera.lookEnd, eased)
      const dx = signPos.x - p.x
      const dy = signPos.y - eyeY
      const dz = signPos.z - p.z
      const yawToSign = Math.atan2(-dx, -dz)
      const pitchToSign = Math.atan2(dy, Math.hypot(dx, dz))
      const finalYaw = yaw + shortestAngle(yawToSign - yaw) * look
      camera.rotation.set(pitchToSign * look, finalYaw, 0)

      const fov = THREE.MathUtils.lerp(
        ATTRACT.fov,
        MOTION.camera.fovEnd,
        smoothstep(0.12, 0.94, eased),
      )
      if (Math.abs(fov - currentFov) > 0.004) {
        currentFov = fov
        camera.fov = fov
        camera.updateProjectionMatrix()
      }
    }

    // ---- one frame of simulation -----------------------------------------
    let time = ATTRACT.prewarmSeconds

    const update = (dt) => {
      time += dt

      if (scrollMode) {
        poseScroll(clamp(progressRef.current ?? 0, 0, 1), dt)
      } else {
        pathT += (direction * ATTRACT.speed * dt) / curveLength
        if (pathT >= 1) {
          pathT = 1
          direction = -1
        } else if (pathT <= 0) {
          pathT = 0
          direction = 1
        }
        poseAt(pathT, dt)
      }

      visuals.update(dt, time, camera, sim.burning)
      smoke.step(dt, sim.burning)

      const localSmoke = smoke.concentrationAtWorld(camera.position.x, camera.position.z)
      const fogTarget = SMOKE.fogBase + (SMOKE.fogMax - SMOKE.fogBase) * localSmoke
      scene.fog.density +=
        (fogTarget - scene.fog.density) * (1 - Math.exp(-SMOKE.fogSmoothing * dt))
      scene.fog.color.copy(clearColor).lerp(hazeColor, localSmoke)

      // carried light and smoke motes follow the camera
      carried.position.set(camera.position.x, ATTRACT.eyeHeight + 0.4, camera.position.z)

      const R = SMOKE.particles.radius
      for (let i = 0; i < moteCount; i++) {
        const i3 = i * 3
        motePositions[i3 + 1] += SMOKE.particles.riseSpeed * dt
        motePositions[i3] += Math.sin(time * 0.7 + i) * SMOKE.particles.driftSpeed * dt
        motePositions[i3 + 2] += Math.cos(time * 0.6 + i * 1.7) * SMOKE.particles.driftSpeed * dt
        if (motePositions[i3 + 1] > SMOKE.particles.height) motePositions[i3 + 1] = 0.1

        const dx = motePositions[i3] - camera.position.x
        if (dx > R) motePositions[i3] -= 2 * R
        else if (dx < -R) motePositions[i3] += 2 * R
        const dz = motePositions[i3 + 2] - camera.position.z
        if (dz > R) motePositions[i3 + 2] -= 2 * R
        else if (dz < -R) motePositions[i3 + 2] += 2 * R
      }
      moteGeo.attributes.position.needsUpdate = true
      moteMat.opacity = localSmoke * SMOKE.particles.maxOpacity
      motes.visible = moteMat.opacity > 0.01

      // the blocked exit's sign stutters red; it burns brighter as we arrive
      if (usualExitMark) {
        const arrive = scrollMode ? smoothstep(0.58, 0.96, scrollP) : 0
        const wobble = Math.abs(Math.sin(time * 7.3) * Math.sin(time * 2.1))
        const dropout = Math.sin(time * 11.7) > 0.93 ? 0.3 : 1
        const flick = Math.min(1, (0.6 + 0.4 * wobble) * dropout * (1 + arrive * 0.75))
        usualExitMark.signMat.opacity = flick
        if (usualExitMark.barMat) usualExitMark.barMat.opacity = flick
        usualExitMark.haloMat.opacity = (0.18 + 0.2 * arrive) * flick
        usualExitMark.glow.intensity = LIGHT.exitGlow * flick * (1 + arrive * 0.6)
      }

      // one shared fire light at the average of all burning cells
      const burning = sim.burning
      if (burning.length > 0) {
        let sumX = 0
        let sumZ = 0
        for (const cell of burning) {
          sumX += cell.x + 0.5
          sumZ += cell.y + 0.5
        }
        fireLight.visible = true
        fireLight.position.set(sumX / burning.length, FIRE.lightHeight, sumZ / burning.length)
        fireLight.intensity =
          FIRE.lightIntensity * (0.85 + Math.sin(time * 13) * 0.12 + Math.sin(time * 31) * 0.05)
      } else {
        fireLight.visible = false
      }
    }

    // grow the pre-warmed flames to full size before the first frame
    visuals.update(1 / 60, 0, camera, sim.burning)
    visuals.update(1 / 60, ATTRACT.prewarmSeconds, camera, sim.burning)

    const resize = () => {
      const w = host.clientWidth || 1
      const h = host.clientHeight || 1
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      if (scrollMode) {
        updateScrollEnd(camera.aspect)
        if (!reducedMotion) poseScroll(clamp(progressRef.current ?? 0, 0, 1), 0)
      } else if (currentFov !== ATTRACT.fov) {
        currentFov = ATTRACT.fov
        camera.fov = ATTRACT.fov
      }
      camera.updateProjectionMatrix()
      if (reducedMotion) {
        poseAt(ATTRACT.pathStart, 1)
        camera.rotation.set(0, yaw, 0)
        camera.position.y = ATTRACT.eyeHeight
        renderer.render(scene, camera)
      }
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(host)

    // ---- loop, paused when hidden, off screen, or inactive ----------------
    let raf = 0
    let inView = true
    let active = true
    let last = 0

    const frame = (now) => {
      raf = requestAnimationFrame(frame)
      const dt = last ? Math.min((now - last) / 1000, 0.05) : 0.016
      last = now
      update(dt)
      renderer.render(scene, camera)
    }

    const canRun = () => !reducedMotion && inView && active && !document.hidden
    const start = () => {
      if (raf || !canRun()) return
      last = 0
      raf = requestAnimationFrame(frame)
    }
    const stop = () => {
      if (raf) cancelAnimationFrame(raf)
      raf = 0
    }
    const sync = () => {
      if (canRun()) start()
      else stop()
    }

    const api = {
      setActive(value) {
        active = Boolean(value)
        sync()
      },
    }
    if (apiRef) apiRef.current = api

    const onVisibility = () => sync()
    document.addEventListener('visibilitychange', onVisibility)

    const intersection = new IntersectionObserver(
      (entries) => {
        inView = entries.some((entry) => entry.isIntersecting)
        sync()
      },
      { threshold: 0.01 },
    )
    intersection.observe(host)

    if (reducedMotion) {
      poseAt(ATTRACT.pathStart, 1)
      camera.rotation.set(0, yaw, 0)
      camera.position.y = ATTRACT.eyeHeight
      renderer.render(scene, camera)
    } else {
      start()
    }

    // ---- teardown ---------------------------------------------------------
    return () => {
      stop()
      observer.disconnect()
      intersection.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      if (apiRef && apiRef.current === api) apiRef.current = null
      visuals.dispose()
      scene.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose()
        if (obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
          mats.forEach((m) => m.dispose())
        }
      })
      renderer.dispose()
      renderer.domElement.remove()
    }
  }, [map, progressRef, apiRef])

  return <div className="attract" ref={hostRef} aria-hidden="true" />
}
