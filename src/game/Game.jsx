import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { buildWorld } from './world.js'
import { furnishMap, buildFurniture } from './furnish.js'
import { createPost } from './postfx.js'
import { moveWithCollision } from './collision.js'
import { createFireSim, findUsualExit } from './fire.js'
import { audioHook, createSmokeSim } from './smoke.js'
import { createSmokeVisuals } from './smokeVisuals.js'
import { createFireVisuals } from './fireVisuals.js'
import { Round } from './round.js'
import { createRunLog } from './runLog.js'
import Hud from './Hud.jsx'
import { Briefing, ResultScreen } from './EndScreens.jsx'
import {
  COLORS,
  CROUCH,
  EDITOR,
  FIRE,
  HUD,
  LIGHT,
  LOOK,
  PLAYER,
  RESULT,
  ROUND,
  SMOKE_VIS,
} from './constants.js'

/** Map mode from localStorage: 'training' (default) or 'real'. */
function readMapMode() {
  try {
    return window.localStorage.getItem(HUD.map.storageKey) === 'real' ? 'real' : 'training'
  } catch {
    return 'training'
  }
}

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi)
const clamp01 = (v) => Math.min(1, Math.max(0, v))
const smoothstep01 = (a, b, x) => {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

const FORWARD_KEYS = ['KeyW', 'ArrowUp']
const BACK_KEYS = ['KeyS', 'ArrowDown']
const LEFT_KEYS = ['KeyA', 'ArrowLeft']
const RIGHT_KEYS = ['KeyD', 'ArrowRight']
const CROUCH_KEYS = ['KeyC']
const CAPTURED = new Set([
  ...FORWARD_KEYS,
  ...BACK_KEYS,
  ...LEFT_KEYS,
  ...RIGHT_KEYS,
  ...CROUCH_KEYS,
])

export default function Game({ map, onExit, onNextSeat }) {
  const hostRef = useRef(null)
  // Auto-furnish once per map (deterministic, runtime only). Attached to the
  // map object so the minimap can draw furniture cells; never written to JSON.
  const furnish = useMemo(() => {
    const result = furnishMap(map)
    map.furniture = result
    return result
  }, [map])
  // Live sim state for the HUD. Written every frame, read at ~10 Hz by Hud.
  const hudStateRef = useRef({})
  // Warm irritation tint when the player's eyes are inside the smoke layer.
  const irritationRef = useRef(null)
  // Briefing overlay (round start) and result overlay (round end). Rare state
  // changes only — the game loop never re-renders React per frame.
  const [briefing, setBriefing] = useState(true)
  const [result, setResult] = useState(null)

  // ---- pause / map overlay / map mode (React state changes are rare) ------
  const [paused, setPaused] = useState(false)
  const [mapOpen, setMapOpen] = useState(false)
  const [mode, setMode] = useState(readMapMode)
  const pausedRef = useRef(false)
  const mapOpenRef = useRef(false)
  const modeRef = useRef(mode)
  const roundRef = useRef(null)
  const actionsRef = useRef({})

  const setPausedBoth = useCallback((v) => {
    pausedRef.current = v
    setPaused(v)
  }, [])
  const setMapOpenBoth = useCallback((v) => {
    mapOpenRef.current = v
    setMapOpen(v)
  }, [])
  const changeMode = useCallback((next) => {
    const v = next === 'real' ? 'real' : 'training'
    modeRef.current = v
    setMode(v)
    try {
      window.localStorage.setItem(HUD.map.storageKey, v)
    } catch {
      // storage can be unavailable (private mode); the mode still applies
    }
  }, [])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    // ---- renderer / scene -------------------------------------------------
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = LOOK.light.exposure
    renderer.info.autoReset = false // count every pass's draw calls per frame
    renderer.shadowMap.enabled = LOOK.shadow.enabled
    renderer.shadowMap.type = THREE.PCFShadowMap
    renderer.domElement.className = 'canvas'
    host.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(COLORS.background)

    const clearColor = new THREE.Color(COLORS.background)
    const hazeColor = new THREE.Color(SMOKE_VIS.fog.haze)
    // Only a small base fog: the smoke itself is volumetric (smokeVisuals.js).
    scene.fog = new THREE.FogExp2(SMOKE_VIS.fog.haze, SMOKE_VIS.fog.baseDensity)

    const camera = new THREE.PerspectiveCamera(72, 1, 0.05, 100)
    camera.rotation.order = 'YXZ'

    // The "usual exit" is the one with the shortest walking path from the seat.
    // That is the exit the drill blocks.
    const usualExit = findUsualExit(map, map.youAreHere, furnish.blocked)
    if (usualExit) {
      console.log(
        `[Exit B] usual exit: ${usualExit.id} at (${usualExit.x}, ${usualExit.y}) ` +
          `— ${usualExit.distance} cells away, blocked`,
      )
    } else {
      console.warn('[Exit B] no reachable exit found from youAreHere')
    }

    const world = buildWorld(scene, map, { usualExitId: usualExit?.id, renderer })
    const usualExitMark = world.usualExitMark
    const env = world.env

    // auto-furnisher props (blocked cells already applied to collision/BFS)
    buildFurniture(scene, map, furnish, world.textures)
    console.log(
      `[Exit B] furnish: ${furnish.report.placed} items in ${furnish.report.rooms} rooms ` +
        `(${JSON.stringify(furnish.report.types)}), removed ${furnish.report.removed}, ` +
        `exits reachable: ${furnish.report.exitsReachable} (${furnish.report.reachableExits.join(',')}), ` +
        `rooms connected: ${furnish.report.roomsConnected}`,
    )

    // ---- lighting (fixture pool + hemisphere live in world.js) ------------
    const playerLight = new THREE.PointLight(
      COLORS.warm,
      LOOK.light.playerIntensity,
      LOOK.light.playerDistance,
      2,
    )
    scene.add(playerLight)

    const cone = new THREE.SpotLight(
      COLORS.warm,
      LOOK.light.coneIntensity,
      LOOK.light.coneDistance,
      LIGHT.coneAngle,
      LIGHT.conePenumbra,
      2,
    )
    scene.add(cone)
    scene.add(cone.target)

    // ---- player state -----------------------------------------------------
    const spawn = {
      x: map.youAreHere.x + 0.5,
      z: map.youAreHere.y + 0.5,
      yaw: 0, // 0 faces -Z (north on the map)
      pitch: 0,
    }
    const player = { ...spawn, speed: 0, turnVel: 0, bobPhase: 0 }

    // Put the camera at the desk before the first frame so the briefing
    // backdrop shows the spawn view (update() repositions it every frame).
    const placeCameraAtSpawn = () => {
      camera.position.set(spawn.x, PLAYER.eyeHeight, spawn.z)
      camera.rotation.set(0, 0, 0)
      playerLight.position.set(spawn.x, PLAYER.eyeHeight + 0.4, spawn.z)
      cone.position.set(spawn.x, PLAYER.eyeHeight, spawn.z)
      cone.target.position.set(spawn.x, 1.1, spawn.z - LIGHT.coneReach)
      cone.target.updateMatrixWorld()
    }
    placeCameraAtSpawn()

    let crouchAmount = 0 // 0 = standing, 1 = fully crouched
    let touchedFireLogged = false
    let logTimer = 0
    let roundId = 1 // bumps on restart so the HUD clears its fog of war

    // ---- briefing / result / run recorder ---------------------------------
    // Read-only recorder for the later debrief (no UI reads it except stats).
    const runLog = createRunLog()
    let briefingActive = true
    let briefingUntil = performance.now() + RESULT.briefing.duration * 1000
    let resultActive = false
    let reachedExitId = null

    /** Briefing cleared (timed out or skipped): the round clock starts now. */
    const endBriefing = () => {
      if (!briefingActive) return
      briefingActive = false
      setBriefing(false)
      // the alarm arc (env.update) and the round timer both read round.elapsed,
      // which stays 0 until the briefing ends
      runLog.startAlarm(0)
    }

    // ---- simulations ------------------------------------------------------
    let sim = createFireSim(map, { usualExit })
    const smoke = createSmokeSim(map)
    const round = new Round()
    roundRef.current = round

    // ---- fire visuals (read sim state, never write it) ---------------------
    const fireVisuals = createFireVisuals(scene, renderer)

    // One shared light for the whole blaze, not one per cell.
    const fireLight = new THREE.PointLight(
      COLORS.fire,
      FIRE.lightIntensity,
      FIRE.lightDistance,
      2,
    )
    fireLight.visible = false
    scene.add(fireLight)

    // ---- volumetric smoke visuals (puffs on Medium/Low, raymarch on High) ---
    const smokeVisuals = createSmokeVisuals(scene, renderer, camera, map)

    // feel: cough jitter + irritation overlay + audio hook (no sound yet)
    const irritationEl = irritationRef.current
    let coughTimer = 1.5
    let coughTime = 0

    // ---- input ------------------------------------------------------------
    const keys = new Set()

    /** R / pause menu: restart the round — player, fire, smoke and timer reset. */
    const resetRound = () => {
      Object.assign(player, spawn, { speed: 0, turnVel: 0, bobPhase: 0 })
      keys.clear()
      sim = createFireSim(map, { usualExit })
      smoke.reset()
      round.reset()
      crouchAmount = 0
      touchedFireLogged = false
      logTimer = 0
      roundId += 1
      reachedExitId = null
      runLog.reset()
      // every new round (first start, Restart, Play again, R) opens on the briefing
      resultActive = false
      setResult(null)
      briefingActive = true
      briefingUntil = performance.now() + RESULT.briefing.duration * 1000
      setBriefing(true)
      placeCameraAtSpawn()
      fireVisuals.reset()
      smokeVisuals.reset()
      env.reset()
      coughTimer = 1.5
      coughTime = 0
      if (irritationEl) irritationEl.style.opacity = '0'
      audioHook.set(0)
    }

    // PLAY AGAIN: on a multi-seat map the map loader (App) rotates to the next
    // seat and remounts Game, so a different exit becomes the blocked one;
    // single-seat maps restart in place exactly as before.
    const playAgain = () => {
      if (onNextSeat) {
        onNextSeat()
        return
      }
      resetRound()
    }

    actionsRef.current = {
      restart: () => {
        resetRound()
        setMapOpenBoth(false)
        setPausedBoth(false)
      },
      playAgain,
    }

    const onKeyDown = (e) => {
      // briefing: any key skips straight into the round (never pauses/restarts)
      if (briefingActive) {
        e.preventDefault()
        endBriefing()
        return
      }
      // result screen: R / Enter = play again, Esc = back to menu. Esc here
      // must never fall through and open the pause panel on top.
      if (resultActive) {
        if (e.code === 'Escape') {
          e.preventDefault()
          onExit?.()
          return
        }
        if (e.code === 'KeyR' || e.code === 'Enter' || e.code === 'NumpadEnter') {
          e.preventDefault()
          playAgain()
        }
        return
      }
      if (e.code === 'Escape') {
        e.preventDefault()
        if (mapOpenRef.current) {
          setMapOpenBoth(false)
          return
        }
        if (pausedRef.current) {
          setPausedBoth(false)
          return
        }
        keys.clear()
        dragging = false
        renderer.domElement.classList.remove('dragging')
        setPausedBoth(true)
        return
      }
      if (e.code === 'Tab') {
        // while paused, let Tab move focus through the pause panel
        if (pausedRef.current) return
        e.preventDefault()
        if (e.repeat) return
        if (mapOpenRef.current) {
          setMapOpenBoth(false)
          return
        }
        // REAL mode: no live map after the first realModeSeconds of the round
        if (
          modeRef.current === 'real' &&
          (roundRef.current?.elapsed ?? 0) >= HUD.map.realModeSeconds
        ) {
          return
        }
        setMapOpenBoth(true)
        return
      }
      if (pausedRef.current) return
      if (e.code === 'KeyG') {
        // cycle quality preset: high -> medium -> low -> high
        e.preventDefault()
        const order = LOOK.post.order
        const next = order[(order.indexOf(quality) + 1) % order.length]
        applyQuality(next)
        return
      }
      if (e.code === 'KeyR') {
        e.preventDefault()
        resetRound()
        return
      }
      if (!CAPTURED.has(e.code)) return
      e.preventDefault()
      keys.add(e.code)
    }
    const onKeyUp = (e) => {
      keys.delete(e.code)
    }
    const onBlur = () => keys.clear()

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)

    // drag-to-look, no pointer lock
    let dragging = false
    let lastX = 0
    let lastY = 0

    const onPointerDown = (e) => {
      // any click skips the briefing (and never starts a drag)
      if (briefingActive) {
        endBriefing()
        return
      }
      if (pausedRef.current || resultActive) return
      dragging = true
      lastX = e.clientX
      lastY = e.clientY
      renderer.domElement.classList.add('dragging')
      renderer.domElement.setPointerCapture?.(e.pointerId)
    }
    const onPointerMove = (e) => {
      if (!dragging) return
      const dx = e.clientX - lastX
      const dy = e.clientY - lastY
      lastX = e.clientX
      lastY = e.clientY
      player.yaw -= dx * PLAYER.dragSensitivity
      player.pitch = clamp(
        player.pitch - dy * PLAYER.dragSensitivity,
        -PLAYER.pitchLimit,
        PLAYER.pitchLimit,
      )
    }
    const endDrag = (e) => {
      if (!dragging) return
      dragging = false
      renderer.domElement.classList.remove('dragging')
      if (e?.pointerId !== undefined) renderer.domElement.releasePointerCapture?.(e.pointerId)
    }

    renderer.domElement.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', endDrag)
    window.addEventListener('pointercancel', endDrag)

    // ---- resize + quality presets (G cycles, auto-drop on slow frames) ----
    let post = null
    let quality = LOOK.post.default

    const drawSize = new THREE.Vector2()
    const resize = () => {
      const w = host.clientWidth || 1
      const h = host.clientHeight || 1
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      post?.setSize(w, h)
      renderer.getDrawingBufferSize(drawSize)
      smokeVisuals.setSize(drawSize.x, drawSize.y)
    }

    const applyQuality = (next) => {
      quality = next
      const preset = LOOK.post.presets[quality] ?? LOOK.post.presets.medium
      if (post) {
        post.dispose()
        post = null
      }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, preset.dprCap))
      // one quality choice drives both post-processing and the smoke renderer
      smokeVisuals.setQuality(quality)
      if (preset.post === false) {
        // Low: no post-processing, render straight to the canvas with ACES
        renderer.toneMapping = THREE.ACESFilmicToneMapping
        renderer.toneMappingExposure = LOOK.light.exposure
      } else {
        renderer.toneMapping = THREE.NoToneMapping
        renderer.toneMappingExposure = LOOK.light.exposure
        post = createPost(renderer, scene, camera, quality, {
          volumeTexture: smokeVisuals.volumeTexture,
        })
      }
      resize()
      window.__exitbQuality = quality
      console.log(`[Exit B] quality: ${quality} (smoke: ${smokeVisuals.mode})`)
    }

    applyQuality(quality)
    const observer = new ResizeObserver(resize)
    observer.observe(host)

    // ---- simulation -------------------------------------------------------
    const held = (...codes) => codes.some((c) => keys.has(c))

    const update = (dt) => {
      const forwardInput = (held(...FORWARD_KEYS) ? 1 : 0) - (held(...BACK_KEYS) ? 1 : 0)
      const turnInput = (held(...LEFT_KEYS) ? 1 : 0) - (held(...RIGHT_KEYS) ? 1 : 0)
      const crouching = held(...CROUCH_KEYS)

      // crouch eases in and out so the camera never snaps
      crouchAmount += ((crouching ? 1 : 0) - crouchAmount) * (1 - Math.exp(-CROUCH.smoothing * dt))

      // turning: ease the angular velocity in and out
      const targetTurn = turnInput * PLAYER.turnRate
      player.turnVel += (targetTurn - player.turnVel) * (1 - Math.exp(-PLAYER.turnSmoothing * dt))
      player.yaw += player.turnVel * dt

      // walking: accelerate towards target speed, decelerate when releasing
      const speedScale = 1 - crouchAmount * (1 - CROUCH.speedFactor)
      const targetSpeed = forwardInput * PLAYER.speed * speedScale
      const rate = Math.abs(targetSpeed) > Math.abs(player.speed) ? PLAYER.accel : PLAYER.decel
      player.speed += (targetSpeed - player.speed) * (1 - Math.exp(-rate * dt))
      if (targetSpeed === 0 && Math.abs(player.speed) < 0.005) player.speed = 0

      const fwdX = -Math.sin(player.yaw)
      const fwdZ = -Math.cos(player.yaw)

      const moved = moveWithCollision(
        map,
        player.x,
        player.z,
        fwdX * player.speed * dt,
        fwdZ * player.speed * dt,
        PLAYER.radius,
        furnish.blocked,
      )
      player.x = moved.x
      player.z = moved.z

      // fire spreads on its own clock
      sim.step(dt)
      const onFire = sim.checkPlayer(player.x, player.z)
      if (onFire && !touchedFireLogged) {
        touchedFireLogged = true
        console.log('[Exit B] playerTouchedFire = true')
      }

      // smoke trails the fire, then thickens. The HUD/minimap still read the
      // per-cell concentration; breath and visibility read what the player's
      // head is actually in at eye height (crouching puts you under the layer).
      smoke.step(dt, sim.burning)
      const localSmoke = smoke.concentrationAtWorld(player.x, player.z)
      const eyeHeight = PLAYER.eyeHeight - crouchAmount * (PLAYER.eyeHeight - CROUCH.height)
      const smokeExposure = smoke.exposureAt(player.x, player.z, eyeHeight)

      round.update(dt, { smoke: smokeExposure, crouching: crouchAmount > 0.5, burned: onFire })

      if (map.cells[Math.floor(player.z)]?.[Math.floor(player.x)] === 'E') {
        const exit = map.exits?.find(
          (ex) => ex.x === Math.floor(player.x) && ex.y === Math.floor(player.z),
        )
        reachedExitId = exit?.id ?? null
        round.reachExit()
      }

      // REAL mode: the map overlay closes itself once the live map window ends
      if (
        modeRef.current === 'real' &&
        round.elapsed >= HUD.map.realModeSeconds &&
        mapOpenRef.current
      ) {
        setMapOpenBoth(false)
      }

      // is fire close enough for the low-breath red edge pulse? Also track the
      // nearest burning cell for the run recorder.
      let fireNear = false
      let nearestFireDist = RESULT.recorder.noFireDistance
      let nearestD2 = Infinity
      const nearR2 = HUD.vignette.fireNearCells * HUD.vignette.fireNearCells
      for (const cell of sim.burning) {
        const dx = cell.x + 0.5 - player.x
        const dz = cell.y + 0.5 - player.z
        const d2 = dx * dx + dz * dz
        if (d2 < nearestD2) {
          nearestD2 = d2
          nearestFireDist = Math.sqrt(d2)
        }
        if (d2 <= nearR2) fireNear = true
      }

      // read-only run recorder for the later debrief (preallocated, no allocs)
      runLog.update(
        dt,
        round.elapsed,
        player.x,
        player.z,
        crouchAmount > 0.5,
        round.breath,
        smokeExposure,
        nearestFireDist,
        Math.abs(player.speed) > RESULT.recorder.moveSpeed,
      )

      // round just ended: freeze the sims and raise the result overlay over
      // the last frame (the HUD status line keeps its ESCAPED / FAILED text)
      if (round.status !== 'playing' && !resultActive) {
        resultActive = true
        setMapOpenBoth(false)
        setPausedBoth(false)
        setResult({
          status: round.status,
          endReason: round.endReason,
          exitId: reachedExitId,
          timeTaken: round.elapsed,
          breathLeft: round.breath,
          secondsInSmoke:
            runLog.events.secondsCrouchedInSmoke + runLog.events.secondsStandingInSmoke,
        })
      }

      // HUD reads these refs at its own 10 Hz pace — never through React state
      const hud = hudStateRef.current
      hud.round = round
      hud.fire = sim
      hud.smoke = smoke
      hud.player = player
      hud.localSmoke = localSmoke
      hud.smokeExposure = smokeExposure
      hud.crouching = crouchAmount > 0.5
      hud.usualExit = usualExit
      hud.roundId = roundId
      hud.fireNear = fireNear

      logTimer += dt
      if (logTimer >= ROUND.logInterval) {
        logTimer -= ROUND.logInterval
        console.log(
          `[Exit B] t=${round.timeLeft.toFixed(1)}s ` +
            `breath=${round.breath.toFixed(2)} ` +
            `smoke=${localSmoke.toFixed(2)} exposure=${smokeExposure.toFixed(2)} ` +
            `status=${round.status}`,
        )
      }

      // only a small base fog plus a little extra haze at head height; the
      // smoke volume itself is drawn by smokeVisuals. Crouching under the layer
      // drops exposure to ~0, so the air clears and distant geometry returns.
      const fogTarget =
        SMOKE_VIS.fog.baseDensity + smokeExposure * SMOKE_VIS.fog.exposureDensity
      scene.fog.density +=
        (fogTarget - scene.fog.density) * (1 - Math.exp(-SMOKE_VIS.fog.smoothing * dt))
      scene.fog.color.copy(clearColor).lerp(hazeColor, smokeExposure)

      // ---- feel: eyes in the layer ------------------------------------------
      const FEEL = SMOKE_VIS.feel
      const irritation = smoothstep01(FEEL.irritationStart, FEEL.irritationFull, smokeExposure)
      if (irritationEl) irritationEl.style.opacity = (irritation * FEEL.irritationMax).toFixed(3)

      // small cough jitter now and then while the eyes are in the smoke
      coughTimer -= dt
      if (smokeExposure > FEEL.coughExposure && coughTimer <= 0) {
        coughTimer = FEEL.coughMinGap + Math.random() * (FEEL.coughMaxGap - FEEL.coughMinGap)
        coughTime = FEEL.coughDuration
      }
      let coughYaw = 0
      let coughPitch = 0
      if (coughTime > 0) {
        coughTime -= dt
        const p = 1 - Math.max(0, coughTime) / FEEL.coughDuration
        const amp = (1 - p) * Math.sin(p * Math.PI * 2.5)
        coughYaw = amp * FEEL.coughYaw
        coughPitch = amp * FEEL.coughPitch
      }

      // hook for a muffled audio filter later — no sound is played here
      audioHook.set(clamp01((smokeExposure - 0.1) / 0.9) * FEEL.muffleFull)

      // subtle head-bob, scaled by how fast we are actually walking
      const speedRatio = Math.min(1, Math.abs(player.speed) / PLAYER.speed)
      player.bobPhase += Math.abs(player.speed) * dt * PLAYER.bobFrequency
      const bob =
        Math.sin(player.bobPhase) * PLAYER.bobStrength * speedRatio * (1 - 0.6 * crouchAmount)

      const eyeY = eyeHeight

      camera.position.set(player.x, eyeY + bob, player.z)
      camera.rotation.set(player.pitch + coughPitch, player.yaw + coughYaw, 0)

      playerLight.position.set(player.x, eyeY + 0.4 + bob * 0.5, player.z)

      cone.position.set(player.x, eyeY + bob, player.z)
      cone.target.position.set(
        player.x + fwdX * LIGHT.coneReach,
        1.1,
        player.z + fwdZ * LIGHT.coneReach,
      )
      cone.target.updateMatrixWorld()

      const t = clock.elapsedTime

      // environment: fixture flicker/cut-out, alarm arc, pooled lights, soot
      env.update(dt, t, player, sim.burning, round.elapsed)

      // fire: billboarded flames, floor glow and embers; light the blaze from
      // the average of all burning cells with one shared light
      fireVisuals.update(dt, t, camera, sim.burning)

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
          FIRE.lightIntensity * (0.85 + Math.sin(t * 13) * 0.12 + Math.sin(t * 31) * 0.05)
      } else {
        fireLight.visible = false
      }

      // the blocked exit's sign stutters red
      if (usualExitMark) {
        const wobble = Math.abs(Math.sin(t * 7.3) * Math.sin(t * 2.1))
        const dropout = Math.sin(t * 11.7) > 0.93 ? 0.3 : 1
        const flick = (0.6 + 0.4 * wobble) * dropout
        usualExitMark.signMat.opacity = flick
        if (usualExitMark.barMat) usualExitMark.barMat.opacity = flick
        usualExitMark.haloMat.opacity = 0.18 * flick
        usualExitMark.glow.intensity = LIGHT.exitGlow * flick
      }

      // volumetric smoke: puffs (Medium/Low) or the density grid + lights (High)
      smokeVisuals.update(dt, t, camera, smoke, sim.burning, env.fixtures, fireLight)
    }

    const clock = new THREE.Clock()
    let raf = 0
    const perf = { avgMs: 0, calls: 0, frames: 0, overMs: 0 }

    const render = () => {
      renderer.info.reset()
      // depth prepass for soft particles / ray distance (+ High volume pass)
      smokeVisuals.renderPrepass(renderer, camera)
      if (post) post.render()
      else renderer.render(scene, camera)
    }

    const frame = () => {
      raf = requestAnimationFrame(frame)
      const rawDt = clock.getDelta()
      const dt = Math.min(rawDt, 0.05)
      // paused: keep consuming time so resume does not jump, freeze sims
      if (pausedRef.current) return
      // briefing: sims, fire, smoke and the timer stay frozen; the scene still
      // renders behind the overlay until the briefing times out or is skipped
      if (briefingActive) {
        if (performance.now() < briefingUntil) {
          render()
          return
        }
        endBriefing()
      }
      // result: freeze the sims and keep drawing the last frame behind the fade
      if (!resultActive) update(dt)
      render()
      // rolling frame time + draw calls for the perf report
      const ms = rawDt * 1000
      perf.avgMs += (ms - perf.avgMs) * 0.05
      perf.calls = renderer.info.render.calls
      perf.frames += 1

      // auto-drop one quality level if the rolling average stays slow
      const drop = LOOK.post.autoDrop
      if (drop.enabled && perf.avgMs > drop.frameMs) perf.overMs += rawDt
      else perf.overMs = 0
      if (perf.overMs >= drop.seconds) {
        perf.overMs = 0
        const order = LOOK.post.order
        const i = order.indexOf(quality)
        if (i >= 0 && i < order.length - 1) applyQuality(order[i + 1])
      }
      window.__exitbStats = {
        avgMs: perf.avgMs,
        calls: perf.calls,
        frames: perf.frames,
        quality,
      }
    }
    frame()

    // ---- teardown ---------------------------------------------------------
    return () => {
      cancelAnimationFrame(raf)
      actionsRef.current = {}
      roundRef.current = null
      observer.disconnect()
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', endDrag)
      window.removeEventListener('pointercancel', endDrag)
      renderer.domElement.removeEventListener('pointerdown', onPointerDown)
      fireVisuals.dispose()
      smokeVisuals.dispose()
      audioHook.set(0)
      post?.dispose()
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
  }, [map, onExit, onNextSeat, furnish])

  const gameVars = {
    '--hud-vignette-sat': HUD.vignette.desaturate,
    '--hud-vignette-pulse': `${HUD.vignette.pulseSeconds}s`,
    '--hud-vignette-pulse-min': HUD.vignette.pulseMinOpacity,
    '--hud-vignette-pulse-max': HUD.vignette.pulseMaxOpacity,
    '--hud-vignette-red': HUD.vignette.red,
    '--smoke-irritation': SMOKE_VIS.feel.irritationTint,
  }

  return (
    <div className="game" style={gameVars}>
      <div className="stage" ref={hostRef} />
      <div className="vignette" aria-hidden="true" />
      <div className="vignette-narrow" aria-hidden="true" />
      <div className="vignette-fire" aria-hidden="true" />
      <div className="smoke-irritation" ref={irritationRef} aria-hidden="true" />
      <Hud
        map={map}
        stateRef={hudStateRef}
        paused={paused}
        mapOpen={mapOpen}
        mode={mode}
        onResume={() => setPausedBoth(false)}
        onRestart={() => actionsRef.current.restart?.()}
        onBackToMenu={() => onExit?.()}
        onModeChange={changeMode}
      />
      {briefing && (
        <Briefing
          floorLabel={map.floorLabel || HUD.floorFallback}
          seatLabel={
            map.seatTotal > 1 ? EDITOR.seats.label(map.seatIndex, map.seatTotal) : null
          }
        />
      )}
      {result && (
        <ResultScreen
          result={result}
          onPlayAgain={() => actionsRef.current.playAgain?.()}
          onBackToMenu={() => onExit?.()}
        />
      )}
    </div>
  )
}
