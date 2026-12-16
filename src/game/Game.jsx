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
import { createDoors, doorSideCells, findDoorInFront } from './doors.js'
import { createOutsideVisuals } from './outsideVisuals.js'
import { isOutdoorWalkable, placeAssemblyPoint } from './outside.js'
import {
  belongingsDistance,
  canGrabBelongings,
  fastForward,
  findLiftTrigger,
  findLookedLift,
  nearestLiftDistance,
} from './liftBelongings.js'
import { createNpcSystem } from './npc.js'
import { createNpcVisuals } from './npcVisuals.js'
import { clearInteraction, setInteraction, setTeam } from './hudStore.js'
import Hud from './Hud.jsx'
import { Briefing, ResultScreen } from './EndScreens.jsx'
import {
  BELONGINGS,
  COLORS,
  CROUCH,
  DOORS,
  EDITOR,
  FIRE,
  HUD,
  LIFT,
  LIGHT,
  LOOK,
  NPC,
  OUTSIDE,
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
  // Brief warm/cool screen tint after feeling a door.
  const doorTintRef = useRef(null)
  // Lift trap fade-to-black overlay.
  const liftFadeRef = useRef(null)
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

    // Assembly point: placed at runtime, deterministically from the map, on the
    // outdoor side away from the blocked usual exit (never stored in map JSON).
    const assembly = placeAssemblyPoint(map, { blockedExitId: usualExit?.id ?? null })
    console.log(
      `[Exit B] assembly point: (${assembly.x}, ${assembly.y}) on the ${assembly.side} side, ` +
        `${assembly.distanceFromEdge.toFixed(1)} cells from the building edge`,
    )

    const world = buildWorld(scene, map, { usualExitId: usualExit?.id, renderer })
    const usualExitMark = world.usualExitMark
    const env = world.env

    // Outdoor margin, night sky, street lights and assembly point visuals.
    // Street lights join the existing fixed light pool (no new real lights).
    const outside = createOutsideVisuals(scene, map, { assembly, renderer, textures: world.textures })
    env.addFixtures(outside.fixtures)
    const outsideOpt = { margin: OUTSIDE.margin }

    // auto-furnisher props (blocked cells already applied to collision/BFS)
    const furnitureFx = buildFurniture(scene, map, furnish, world.textures)
    const belongingsFx = furnitureFx.belongings // glow pulse + hide on grab
    const belongingsSpot = furnish.belongings // { kind, x, y, cx, cz, rot } or null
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
    // outdoor / stay-out state
    let triggerExit = null // the exit cell that started the outside phase
    let steppedOutdoor = false // true once the player has stood in the outdoor margin
    let outdoorAmount = 0 // 0 = inside, 1 = outdoors (smoothed for fog)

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

    // ---- doors (runtime state from the map's D cells) ---------------------
    const doors = createDoors(map, map.youAreHere)
    const doorTintEl = doorTintRef.current
    const liftFadeEl = liftFadeRef.current

    // ---- simulations ------------------------------------------------------
    let sim = createFireSim(map, { usualExit, doors })
    const smoke = createSmokeSim(map)
    smoke.setDoors(doors)
    const round = new Round()
    roundRef.current = round

    // ---- mechanics 4: coworker NPCs (runtime only, never in map JSON) -----
    const npcs = createNpcSystem(map, {
      blocked: furnish.blocked,
      usualExit,
      assembly,
      seat: map.youAreHere,
      doors,
      belongings: furnish.belongings,
      hooks: {
        onEvacuate: () => runLog.npcEvacuated(),
        onSafe: () => runLog.npcSafe(),
        onDown: () => runLog.npcDown(),
        onStartMove: (npc, time) => runLog.npcStartedMoving(npc.index, time),
        onAlertedByShout: () => runLog.npcAlertedByShout(),
      },
    })

    // Door leaf swing: update only the instance matrix of doors whose
    // openAmount changed (no per-door meshes).
    const syncDoorLeaves = (force = false) => {
      for (const door of doors.doors) {
        if (force || door.appliedAmount !== door.openAmount) {
          door.appliedAmount = door.openAmount
          world.doorLeaves.setOpen(door.key, door.openAmount)
        }
      }
    }
    syncDoorLeaves(true)

    // One shared light for the orange flash when a hot door is opened.
    const doorFlashLight = new THREE.PointLight(
      DOORS.colors.flash,
      0,
      DOORS.hotOpen.flashDistance,
      2,
    )
    doorFlashLight.visible = false
    scene.add(doorFlashLight)
    let doorFlashTime = 0

    // Door interaction state
    let lookedDoor = null // door nearest the crosshair this frame
    let feeling = null // { door, elapsed } while F is testing a door
    let doorTint = { color: DOORS.colors.tintCool, time: 0, duration: 1 }
    let lastPromptKey = ''
    const doorReadingObj = { text: '', tone: 'testing' }
    const TINT_BY_READING = {
      cool: DOORS.colors.tintCool,
      warm: DOORS.colors.tintWarm,
      hot: DOORS.colors.tintHot,
    }

    // ---- mechanics 3: lift trap + belongings ------------------------------
    let liftFade = null // { x, y, t } while the lift doors open and the screen fades
    let liftOpen = null // { x, y, amount } last lift whose doors were slid open
    let grabHold = null // { elapsed, ff, chunks, totalChunks } while GRABBING...
    let grabCandidate = false // belongings are the nearer E target this frame
    let grabbed = false // belongings already grabbed (one time only)
    let carrying = false // carrying the laptop + bag (slower walk)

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

    // ---- coworker visuals: 4 instanced body meshes + pooled bubble sprites --
    const npcVisuals = createNpcVisuals(scene, npcs, { map, doors })
    npcVisuals.update(0, 0, player)

    // shout / bump / team state
    let shoutCooldown = 0
    let shoutSeq = 0
    let shoutAt = 0
    let playerBumpTimer = 0
    let teamTimer = 0
    let lastTeamKey = ''
    const npcCtx = { fire: null, smoke: null, doors: null, player: null, time: 0 }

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
      sim = createFireSim(map, { usualExit, doors })
      smoke.reset()
      doors.reset()
      syncDoorLeaves(true)
      feeling = null
      lookedDoor = null
      doorTint.time = 0
      doorFlashTime = 0
      doorFlashLight.visible = false
      doorFlashLight.intensity = 0
      lastPromptKey = ''
      clearInteraction()
      if (doorTintEl) doorTintEl.style.opacity = '0'
      // mechanics 3 reset: close the lift doors, clear fade/hold/carrying
      if (world.liftDoors && liftOpen) world.liftDoors.setOpen(`${liftOpen.x},${liftOpen.y}`, 0)
      liftFade = null
      liftOpen = null
      grabHold = null
      grabCandidate = false
      grabbed = false
      carrying = false
      belongingsFx?.setVisible(true)
      if (liftFadeEl) liftFadeEl.style.opacity = '0'
      round.reset()
      crouchAmount = 0
      touchedFireLogged = false
      logTimer = 0
      roundId += 1
      reachedExitId = null
      triggerExit = null
      steppedOutdoor = false
      outdoorAmount = 0
      outside.reset()
      // mechanics 4 reset: NPCs back to their desks, shout/bump/team cleared
      npcs.reset()
      npcVisuals.reset()
      shoutCooldown = 0
      shoutSeq = 0
      shoutAt = 0
      playerBumpTimer = 0
      teamTimer = 0
      lastTeamKey = ''
      setTeam([])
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
      if (e.code === 'KeyF') {
        // FEEL DOOR (closed doors only): starts the short hand-on-door test
        e.preventDefault()
        if (e.repeat) return
        if (grabHold || liftFade) return
        if (lookedDoor && lookedDoor.state === 'closed' && !feeling) {
          feeling = { door: lookedDoor, elapsed: 0 }
        }
        return
      }
      if (e.code === 'KeyE') {
        // GRAB BELONGINGS when they win the prompt; otherwise OPEN / CLOSE DOOR
        e.preventDefault()
        if (e.repeat) return
        if (grabHold || liftFade) return
        if (grabCandidate && !grabbed) {
          // start the grab: hold the player; the sims fast-forward in chunks
          grabbed = true
          grabHold = {
            elapsed: 0,
            ff: 0,
            chunks: 0,
            totalChunks: Math.max(
              1,
              Math.round(BELONGINGS.penaltySeconds / BELONGINGS.fastForwardChunk),
            ),
          }
          runLog.belongingsGrabbed(round.elapsed)
          return
        }
        const door = lookedDoor
        if (!door) return
        if (door.state === 'closed') {
          const wasHot = door.hot
          if (doors.open(door)) {
            runLog.doorOpened(round.elapsed, wasHot)
            if (wasHot) {
              // smoke bursts into the player's side (nearest side cells)
              const sides = doorSideCells(map, door.x, door.y)
              let near = null
              let nearD = Infinity
              for (const s of sides) {
                const d = (s.x + 0.5 - player.x) ** 2 + (s.y + 0.5 - player.z) ** 2
                if (d < nearD) {
                  nearD = d
                  near = s
                }
              }
              if (near) smoke.addBurst(near.x, near.y, DOORS.hotOpen.burstAmount)
              smoke.addBurst(Math.floor(player.x), Math.floor(player.z), DOORS.hotOpen.burstPlayerAmount)
              // orange flash through the gap
              doorFlashTime = DOORS.hotOpen.flashSeconds
              doorFlashLight.position.set(door.x + 0.5, 1.35, door.y + 0.5)
              doorFlashLight.intensity = DOORS.hotOpen.flashIntensity
              doorFlashLight.visible = true
              // short cough jitter
              coughTime = DOORS.hotOpen.coughSeconds
            }
          }
        } else if (doors.canClose(door, player.x, player.z, PLAYER.radius)) {
          const behind = doors.passedRecently(door, round.elapsed)
          if (doors.close(door) && behind) runLog.doorClosedBehind(round.elapsed)
        }
        return
      }
      if (e.code === 'KeyQ') {
        // SHOUT "FIRE!": alerts WORKING / milling NPCs in range
        e.preventDefault()
        if (e.repeat) return
        if (grabHold || liftFade) return
        if (round.status !== 'playing' || shoutCooldown > 0) return
        shoutCooldown = NPC.shout.cooldownSeconds
        shoutSeq += 1
        shoutAt = performance.now()
        runLog.shout(round.elapsed)
        npcs.shout(player.x, player.z, round.elapsed)
        const hud = hudStateRef.current
        hud.shoutSeq = shoutSeq
        hud.shoutAt = shoutAt
        return
      }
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

    // small debug hooks (same idea as window.__exitbStats) for browser tests
    window.__exitbNpcs = npcs
    window.__exitbPlayer = player

    // ---- simulation -------------------------------------------------------
    const held = (...codes) => codes.some((c) => keys.has(c))

    // Advance the coworker NPCs against the current sim state (logic ticks at
    // 10 Hz inside npcs.update; movement is interpolated every frame).
    const updateNpcs = (dt) => {
      npcCtx.fire = sim
      npcCtx.smoke = smoke
      npcCtx.doors = doors
      npcCtx.player = player
      npcCtx.time = round.elapsed
      npcs.update(dt, npcCtx)
    }

    // Team status list: only push to the HUD store when a name/state changes.
    const syncTeam = () => {
      let key = ''
      for (const npc of npcs.npcs) key += `${npc.index}:${npc.teamState}|`
      if (key === lastTeamKey) return
      lastTeamKey = key
      setTeam(npcs.npcs.map((npc) => ({ id: npc.id, name: npc.name, state: npc.teamState })))
    }

    // One fast-forward chunk of the existing sims (belongings grab penalty):
    // fire spreads, smoke steps, doors re-check and the round timer loses the
    // same chunk. Called by fastForward() during the GRABBING hold.
    const stepSimsChunk = (chunk) => {
      if (round.status !== 'playing') return
      doors.update(chunk, { fire: sim, smoke, playerX: player.x, playerZ: player.z })
      doors.notePlayer(player.x, player.z, round.elapsed)
      sim.step(chunk)
      smoke.step(chunk, sim.burning)
      const onFireChunk = sim.checkPlayer(player.x, player.z)
      const eye = PLAYER.eyeHeight - crouchAmount * (PLAYER.eyeHeight - CROUCH.height)
      const exp = smoke.exposureAt(player.x, player.z, eye)
      round.update(chunk, { smoke: exp, crouching: crouchAmount > 0.5, burned: onFireChunk })
      updateNpcs(chunk)
    }

    // Round just ended: freeze the sims and raise the result overlay over the
    // last frame (the HUD status line keeps its ESCAPED / FAILED text).
    const raiseResult = () => {
      if (resultActive) return
      resultActive = true
      clearInteraction()
      lastPromptKey = ''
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

    const update = (dt) => {
      // ---- lift trap: doors slide open, screen fades to black, then FAILED --
      if (liftFade) {
        liftFade.t += dt
        const openP = clamp01(liftFade.t / LIFT.doorOpenSeconds)
        liftOpen.amount = openP
        world.liftDoors?.setOpen(`${liftFade.x},${liftFade.y}`, openP)
        if (liftFadeEl) liftFadeEl.style.opacity = clamp01(liftFade.t / LIFT.fadeSeconds).toFixed(3)
        if (liftFade.t >= LIFT.fadeSeconds) {
          round.takeLift()
          runLog.liftEntered(round.elapsed)
          liftFade = null
        }
        const hud = hudStateRef.current
        hud.round = round
        hud.fire = sim
        hud.smoke = smoke
        hud.player = player
        hud.localSmoke = 0
        hud.smokeExposure = 0
        hud.crouching = crouchAmount > 0.5
        hud.usualExit = usualExit
        hud.roundId = roundId
        hud.fireNear = false
        hud.doors = doors
        hud.lookedDoor = null
        hud.doorReading = null
        hud.assembly = assembly
        hud.stayOutWarning = false
        hud.liftWarning = false
        hud.grabReading = false
        hud.carrying = carrying
        hud.npcs = npcs.npcs
        hud.shoutSeq = shoutSeq
        hud.shoutAt = shoutAt
        if (round.status !== 'playing') raiseResult()
        return
      }

      // shout cooldown + bump slowdown timers
      if (shoutCooldown > 0) shoutCooldown = Math.max(0, shoutCooldown - dt)
      if (playerBumpTimer > 0) playerBumpTimer = Math.max(0, playerBumpTimer - dt)

      const heldNow = grabHold !== null
      let liftWarning = false // set by the look-at check further down
      const forwardInput = heldNow
        ? 0
        : (held(...FORWARD_KEYS) ? 1 : 0) - (held(...BACK_KEYS) ? 1 : 0)
      const turnInput = heldNow
        ? 0
        : (held(...LEFT_KEYS) ? 1 : 0) - (held(...RIGHT_KEYS) ? 1 : 0)
      const crouching = !heldNow && held(...CROUCH_KEYS)

      // crouch eases in and out so the camera never snaps
      crouchAmount += ((crouching ? 1 : 0) - crouchAmount) * (1 - Math.exp(-CROUCH.smoothing * dt))

      // turning: ease the angular velocity in and out
      const targetTurn = turnInput * PLAYER.turnRate
      player.turnVel += (targetTurn - player.turnVel) * (1 - Math.exp(-PLAYER.turnSmoothing * dt))
      player.yaw += player.turnVel * dt

      // walking: accelerate towards target speed, decelerate when releasing.
      // Carrying the laptop and bag slows the walk by BELONGINGS.carrySpeedFactor.
      const carryScale = carrying ? BELONGINGS.carrySpeedFactor : 1
      const bumpScale = playerBumpTimer > 0 ? NPC.bump.playerSlowFactor : 1
      const speedScale = (1 - crouchAmount * (1 - CROUCH.speedFactor)) * carryScale * bumpScale
      const targetSpeed = forwardInput * PLAYER.speed * speedScale
      const rate = Math.abs(targetSpeed) > Math.abs(player.speed) ? PLAYER.accel : PLAYER.decel
      player.speed += (targetSpeed - player.speed) * (1 - Math.exp(-rate * dt))
      if (targetSpeed === 0 && Math.abs(player.speed) < 0.005) player.speed = 0
      if (heldNow) player.speed = 0 // held in place while grabbing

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
        doors.closedMask,
        outsideOpt,
        npcs.npcs, // NPC circles: the player cannot walk through people
      )
      player.x = moved.x
      player.z = moved.z

      // player–NPC contact: both slow briefly (a small bump slowdown)
      for (const npc of npcs.npcs) {
        const bdx = npc.x - player.x
        const bdz = npc.z - player.z
        const touch = PLAYER.radius + NPC.radius + NPC.bump.slop
        if (bdx * bdx + bdz * bdz <= touch * touch) {
          if (npcs.bump(npc)) {
            playerBumpTimer = NPC.bump.slowSeconds
            runLog.bump()
          }
        }
      }

      const cellX = Math.floor(player.x)
      const cellY = Math.floor(player.z)
      const inBuilding = cellX >= 0 && cellY >= 0 && cellX < map.width && cellY < map.height
      const onExitCell = inBuilding && map.cells[cellY][cellX] === 'E'
      const outdoorCell = isOutdoorWalkable(map, cellX, cellY)

      const eyeHeight = PLAYER.eyeHeight - crouchAmount * (PLAYER.eyeHeight - CROUCH.height)
      let onFire = false
      let localSmoke = 0
      let smokeExposure = 0
      let grabDip = 0

      if (grabHold) {
        // GRABBING...: the player is held; the round timer loses
        // BELONGINGS.penaltySeconds while fire and smoke advance by the same
        // amount, stepped in 0.25 s chunks inside this one hold.
        grabHold.elapsed += dt
        const holdP = clamp01(grabHold.elapsed / BELONGINGS.grabHoldSeconds)
        grabDip = Math.sin(holdP * Math.PI)
        const chunk = BELONGINGS.fastForwardChunk
        grabHold.ff += dt * (BELONGINGS.penaltySeconds / BELONGINGS.grabHoldSeconds)
        while (
          grabHold.ff >= chunk &&
          grabHold.chunks < grabHold.totalChunks &&
          round.status === 'playing'
        ) {
          stepSimsChunk(chunk)
          grabHold.ff -= chunk
          grabHold.chunks += 1
        }
        if (grabHold.elapsed >= BELONGINGS.grabHoldSeconds) {
          // pay any remainder so the full penalty is always applied
          if (round.status === 'playing' && grabHold.chunks < grabHold.totalChunks) {
            fastForward(
              (grabHold.totalChunks - grabHold.chunks) * chunk,
              chunk,
              stepSimsChunk,
            )
            grabHold.chunks = grabHold.totalChunks
          }
          grabHold = null
          carrying = true
          belongingsFx?.setVisible(false) // the items vanish
        }
        syncDoorLeaves()
        onFire = sim.checkPlayer(player.x, player.z)
        localSmoke = smoke.concentrationAtWorld(player.x, player.z)
        smokeExposure = smoke.exposureAt(player.x, player.z, eyeHeight)
      } else {
        // doors: swing animation, hot re-check (~1 Hz), pass-through tracking
        doors.update(dt, { fire: sim, smoke, playerX: player.x, playerZ: player.z })
        doors.notePlayer(player.x, player.z, round.elapsed)
        syncDoorLeaves()

        // fire spreads on its own clock
        sim.step(dt)
        onFire = sim.checkPlayer(player.x, player.z)
        if (onFire && !touchedFireLogged) {
          touchedFireLogged = true
          console.log('[Exit B] playerTouchedFire = true')
        }

        // smoke trails the fire, then thickens. The HUD/minimap still read the
        // per-cell concentration; breath and visibility read what the player's
        // head is actually in at eye height (crouching puts you under the layer).
        smoke.step(dt, sim.burning)
        localSmoke = smoke.concentrationAtWorld(player.x, player.z)
        smokeExposure = smoke.exposureAt(player.x, player.z, eyeHeight)

        round.update(dt, { smoke: smokeExposure, crouching: crouchAmount > 0.5, burned: onFire })

        // coworker NPCs: logic at 10 Hz, movement interpolated every frame
        updateNpcs(dt)
        syncDoorLeaves() // doors opened by NPCs swing the same frame
      }

      // ---- exit → outside phase → assembly point / stay-out rule ----------
      let stayOutWarning = false
      if (round.status === 'playing') {
        if (round.phase === 'inside') {
          if (onExitCell) {
            const exit = map.exits?.find((ex) => ex.x === cellX && ex.y === cellY)
            reachedExitId = exit?.id ?? null
            triggerExit = { x: cellX, y: cellY }
            steppedOutdoor = false
            round.reachExit()
            runLog.exitReached(round.elapsed, reachedExitId)
          }
        } else if (round.phase === 'outside') {
          const onTriggerDoorway =
            triggerExit !== null &&
            !steppedOutdoor &&
            cellX === triggerExit.x &&
            cellY === triggerExit.y
          if (onTriggerDoorway) {
            // still standing in the doorway that started the outside phase
          } else if (outdoorCell) {
            steppedOutdoor = true
          } else if (inBuilding) {
            // stepped back onto an exit cell or into the building interior
            round.reenter()
            runLog.markReEntered()
          }
          if (round.status === 'playing') {
            const adx = player.x - assembly.worldX
            const adz = player.z - assembly.worldZ
            const ar = OUTSIDE.assembly.radius
            if (adx * adx + adz * adz <= ar * ar) {
              round.reachAssembly()
              runLog.assemblyReached(round.elapsed)
            }
          }
          // warning when close to an exit from outside
          if (round.status === 'playing' && steppedOutdoor) {
            let nearest = Infinity
            for (const ex of map.exits ?? []) {
              const dx = ex.x + 0.5 - player.x
              const dz = ex.y + 0.5 - player.z
              const d = Math.sqrt(dx * dx + dz * dz)
              if (d < nearest) nearest = d
            }
            stayOutWarning = nearest <= OUTSIDE.stayOut.warnDistance
          }
        }
      }

      // ---- lift trap: stepping into an 'L' cell (within triggerRadius of its
      // centre) starts the door slide + fade to black; the round ends 'lift' --
      if (
        round.status === 'playing' &&
        round.phase === 'inside' &&
        !grabHold &&
        findLiftTrigger(map, player.x, player.z)
      ) {
        const trig = findLiftTrigger(map, player.x, player.z)
        liftFade = { x: trig.x, y: trig.y, t: 0 }
        liftOpen = { x: trig.x, y: trig.y, amount: 0 }
        grabCandidate = false
        clearInteraction()
        lastPromptKey = ''
      }

      // smooth "how outdoors are we" for the faint outdoor night fog
      outdoorAmount += ((outdoorCell ? 1 : 0) - outdoorAmount) * (1 - Math.exp(-4 * dt))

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
      runLog.noteLiftDistance(nearestLiftDistance(map, player.x, player.z))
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
      if (round.status !== 'playing') raiseResult()

      // team status list refresh (~10 Hz, only writes the store when it changes)
      teamTimer += dt
      if (teamTimer >= 1 / HUD.updateHz) {
        teamTimer = 0
        syncTeam()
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
      hud.doors = doors
      hud.lookedDoor = lookedDoor
      hud.assembly = assembly
      hud.stayOutWarning = stayOutWarning
      hud.liftWarning = false // updated below once the look-at check has run
      hud.grabReading = grabHold !== null
      hud.carrying = carrying
      hud.npcs = npcs.npcs
      hud.shoutSeq = shoutSeq
      hud.shoutAt = shoutAt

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
      const indoorFog = SMOKE_VIS.fog.baseDensity + smokeExposure * SMOKE_VIS.fog.exposureDensity
      const fogTarget = indoorFog + (OUTSIDE.fog.density - indoorFog) * outdoorAmount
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

      // ---- doors: look-at, feel test, prompt, reading, tint, flash ---------
      const looked = findDoorInFront(doors, player.x, player.z, player.yaw)
      lookedDoor = looked
      if (feeling) {
        if (feeling.door !== looked || feeling.door.state !== 'closed') {
          feeling = null // looked away or door changed mid-test
        } else {
          feeling.elapsed += dt
          if (feeling.elapsed >= DOORS.feel.duration) {
            const door = feeling.door
            door.feltByPlayer = true
            const r = doors.readingFor(door)
            doorTint = {
              color: TINT_BY_READING[r],
              time: DOORS.feel.tintSeconds,
              duration: DOORS.feel.tintSeconds,
            }
            runLog.doorFelt(round.elapsed)
            feeling = null
          }
        }
      }
      const leanP = feeling ? Math.min(1, feeling.elapsed / DOORS.feel.duration) : 0
      const lean = feeling ? Math.sin(leanP * Math.PI) : 0

      // thermal reading line: TESTING while feeling; result stays visible
      // while looking at a door that has been felt
      let reading = null
      if (feeling) {
        doorReadingObj.text = DOORS.strings.testing
        doorReadingObj.tone = 'testing'
        reading = doorReadingObj
      } else if (looked && looked.state === 'closed' && looked.feltByPlayer) {
        const r = doors.readingFor(looked)
        doorReadingObj.text = DOORS.strings[r]
        doorReadingObj.tone = r
        reading = doorReadingObj
      }
      hudStateRef.current.doorReading = reading

      // lift warning: within LIFT.warnDistance of a lift and looking at it
      const lookedLift = findLookedLift(map, player.x, player.z, player.yaw)
      liftWarning = Boolean(lookedLift) && round.status === 'playing' && round.phase === 'inside'
      hudStateRef.current.liftWarning = liftWarning

      // interaction prompt (only touch the store when the prompt changes).
      // E priority: if a door and the belongings are both in range, the nearer
      // one wins the prompt. [Q] SHOUT shows when an unalerted NPC is in shout
      // range and no door or belongings prompt is nearer.
      let promptKey = ''
      let prompt = null
      grabCandidate = false
      const grabInRange =
        !grabbed &&
        !grabHold &&
        round.status === 'playing' &&
        canGrabBelongings(belongingsSpot, player.x, player.z)
      const belDist = grabInRange ? belongingsDistance(belongingsSpot, player.x, player.z) : Infinity
      const doorDist = looked
        ? Math.hypot(looked.x + 0.5 - player.x, looked.y + 0.5 - player.z)
        : Infinity
      let ePrompt = null
      let eDist = Infinity
      if (grabInRange && belDist <= doorDist) {
        grabCandidate = true
        ePrompt = { key: 'E', label: BELONGINGS.strings.prompt }
        eDist = belDist
      } else if (looked) {
        if (looked.state === 'closed') {
          ePrompt = !looked.feltByPlayer
            ? { key: DOORS.keys.feel, label: DOORS.strings.feelDoor }
            : { key: DOORS.keys.open, label: DOORS.strings.openDoor }
        } else {
          ePrompt = { key: DOORS.keys.open, label: DOORS.strings.closeDoor }
        }
        eDist = doorDist
      }
      const shoutInfo =
        round.status === 'playing' && !grabHold ? npcs.unalertedInRange(player.x, player.z) : null
      if (shoutInfo && shoutInfo.nearest < eDist) {
        prompt = { key: 'Q', label: NPC.strings.prompt }
      } else {
        prompt = ePrompt
      }
      if (prompt) promptKey = `${prompt.key}|${prompt.label}`
      if (promptKey !== lastPromptKey) {
        lastPromptKey = promptKey
        if (prompt) setInteraction(prompt)
        else clearInteraction()
      }

      // brief warm/cool screen tint after the result
      if (doorTintEl) {
        if (doorTint.time > 0) {
          doorTint.time = Math.max(0, doorTint.time - dt)
          const a = (doorTint.time / doorTint.duration) * DOORS.feel.tintOpacity
          doorTintEl.style.background = doorTint.color
          doorTintEl.style.opacity = a.toFixed(3)
        } else if (doorTintEl.style.opacity !== '0') {
          doorTintEl.style.opacity = '0'
        }
      }

      // orange flash through the gap after a hot door is opened
      if (doorFlashTime > 0) {
        doorFlashTime = Math.max(0, doorFlashTime - dt)
        doorFlashLight.intensity =
          DOORS.hotOpen.flashIntensity * (doorFlashTime / DOORS.hotOpen.flashSeconds)
        if (doorFlashTime <= 0) doorFlashLight.visible = false
      }

      // subtle head-bob, scaled by how fast we are actually walking
      const speedRatio = Math.min(1, Math.abs(player.speed) / PLAYER.speed)
      player.bobPhase += Math.abs(player.speed) * dt * PLAYER.bobFrequency
      const bob =
        Math.sin(player.bobPhase) * PLAYER.bobStrength * speedRatio * (1 - 0.6 * crouchAmount)

      // camera dip while GRABBING... (grabDip is 0 outside the hold)
      const dipY = grabDip * BELONGINGS.dip.height
      const dipPitch = grabDip * BELONGINGS.dip.pitch
      const eyeY = eyeHeight - dipY

      camera.position.set(player.x, eyeY + bob, player.z)
      camera.rotation.set(
        player.pitch + coughPitch + lean * DOORS.feel.leanPitch + dipPitch,
        player.yaw + coughYaw,
        lean * DOORS.feel.leanRoll,
      )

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

      // outdoor margin: exterior fire glow on the building, assembly ring pulse
      outside.update(dt, t, { burning: sim.burning, player, outdoorAmount })

      // volumetric smoke: puffs (Medium/Low) or the density grid + lights (High)
      smokeVisuals.update(dt, t, camera, smoke, sim.burning, env.fixtures, fireLight)

      // coworker poses (walk cycle / seated), bubbles (pooled sprites)
      npcVisuals.update(dt, t, player)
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
      // belongings glow pulse: runs even during the briefing so the warm-white
      // outline reads through the dark overlay
      if (belongingsFx) {
        const g = BELONGINGS.glow
        const pulse = 0.5 + 0.5 * Math.sin((performance.now() / 1000) * g.pulseHz * Math.PI * 2)
        const op = g.minOpacity + (g.maxOpacity - g.minOpacity) * pulse
        belongingsFx.glowMat.opacity = op
        if (belongingsFx.haloMat) belongingsFx.haloMat.opacity = op
      }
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
      npcVisuals.dispose()
      outside.dispose()
      setTeam([])
      window.__exitbNpcs = null
      window.__exitbPlayer = null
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
    '--lift-fade': LIFT.colors.fade,
  }

  return (
    <div className="game" style={gameVars}>
      <div className="stage" ref={hostRef} />
      <div className="vignette" aria-hidden="true" />
      <div className="vignette-narrow" aria-hidden="true" />
      <div className="vignette-fire" aria-hidden="true" />
      <div className="smoke-irritation" ref={irritationRef} aria-hidden="true" />
      <div className="door-tint" ref={doorTintRef} aria-hidden="true" />
      <div className="lift-fade" ref={liftFadeRef} aria-hidden="true" />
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
