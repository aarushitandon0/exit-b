import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { buildWorld } from './world.js'
import { moveWithCollision } from './collision.js'
import { COLORS, LIGHT, PLAYER } from './constants.js'

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi)

const FORWARD_KEYS = ['KeyW', 'ArrowUp']
const BACK_KEYS = ['KeyS', 'ArrowDown']
const LEFT_KEYS = ['KeyA', 'ArrowLeft']
const RIGHT_KEYS = ['KeyD', 'ArrowRight']
const CAPTURED = new Set([...FORWARD_KEYS, ...BACK_KEYS, ...LEFT_KEYS, ...RIGHT_KEYS])

export default function Game({ map }) {
  const hostRef = useRef(null)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    // ---- renderer / scene -------------------------------------------------
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = LIGHT.exposure
    renderer.domElement.className = 'canvas'
    host.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(COLORS.background)
    scene.fog = new THREE.FogExp2(COLORS.smoke, LIGHT.fogDensity)

    const camera = new THREE.PerspectiveCamera(72, 1, 0.05, 100)
    camera.rotation.order = 'YXZ'

    buildWorld(scene, map)

    // ---- lighting ---------------------------------------------------------
    scene.add(new THREE.AmbientLight(COLORS.ambient, LIGHT.ambientIntensity))

    const playerLight = new THREE.PointLight(
      COLORS.warm,
      LIGHT.playerIntensity,
      LIGHT.playerDistance,
      2,
    )
    scene.add(playerLight)

    const cone = new THREE.SpotLight(
      COLORS.warm,
      LIGHT.coneIntensity,
      LIGHT.coneDistance,
      LIGHT.coneAngle,
      LIGHT.conePenumbra,
      2,
    )
    scene.add(cone)
    scene.add(cone.target)

    // ---- player state -----------------------------------------------------
    const player = {
      x: map.youAreHere.x + 0.5,
      z: map.youAreHere.y + 0.5,
      yaw: 0, // 0 faces -Z (north on the map)
      pitch: 0,
      speed: 0,
      turnVel: 0,
      bobPhase: 0,
    }

    // ---- input ------------------------------------------------------------
    const keys = new Set()

    const onKeyDown = (e) => {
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

    // ---- resize -----------------------------------------------------------
    const resize = () => {
      const w = host.clientWidth || 1
      const h = host.clientHeight || 1
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(host)

    // ---- simulation -------------------------------------------------------
    const held = (...codes) => codes.some((c) => keys.has(c))

    const update = (dt) => {
      const forwardInput = (held(...FORWARD_KEYS) ? 1 : 0) - (held(...BACK_KEYS) ? 1 : 0)
      const turnInput = (held(...LEFT_KEYS) ? 1 : 0) - (held(...RIGHT_KEYS) ? 1 : 0)

      // turning: ease the angular velocity in and out
      const targetTurn = turnInput * PLAYER.turnRate
      player.turnVel += (targetTurn - player.turnVel) * (1 - Math.exp(-PLAYER.turnSmoothing * dt))
      player.yaw += player.turnVel * dt

      // walking: accelerate towards target speed, decelerate when releasing
      const targetSpeed = forwardInput * PLAYER.speed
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
      )
      player.x = moved.x
      player.z = moved.z

      // subtle head-bob, scaled by how fast we are actually walking
      const speedRatio = Math.min(1, Math.abs(player.speed) / PLAYER.speed)
      player.bobPhase += Math.abs(player.speed) * dt * PLAYER.bobFrequency
      const bob = Math.sin(player.bobPhase) * PLAYER.bobStrength * speedRatio

      camera.position.set(player.x, PLAYER.eyeHeight + bob, player.z)
      camera.rotation.set(player.pitch, player.yaw, 0)

      playerLight.position.set(player.x, 2.0 + bob * 0.5, player.z)

      cone.position.set(player.x, PLAYER.eyeHeight + bob, player.z)
      cone.target.position.set(
        player.x + fwdX * LIGHT.coneReach,
        1.1,
        player.z + fwdZ * LIGHT.coneReach,
      )
      cone.target.updateMatrixWorld()
    }

    const clock = new THREE.Clock()
    let raf = 0

    const frame = () => {
      raf = requestAnimationFrame(frame)
      const dt = Math.min(clock.getDelta(), 0.05)
      update(dt)
      renderer.render(scene, camera)
    }
    frame()

    // ---- teardown ---------------------------------------------------------
    return () => {
      cancelAnimationFrame(raf)
      observer.disconnect()
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', endDrag)
      window.removeEventListener('pointercancel', endDrag)
      renderer.domElement.removeEventListener('pointerdown', onPointerDown)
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
  }, [map])

  return (
    <div className="game">
      <div className="stage" ref={hostRef} />
      <div className="vignette" aria-hidden="true" />
      <p className="hint">W/S walk · A/D or drag turn</p>
    </div>
  )
}
