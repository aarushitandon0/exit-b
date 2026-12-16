// Fire visuals: flames, floor glow and embers for burning cells.
// Reads the fire sim's list of burning cells; never writes simulation state.
// All tuning lives in FIRE_VIS in constants.js.

import * as THREE from 'three'
import { FIRE_VIS } from './constants.js'

const hexToRgb = (hex) => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255]

const glslFloat = (n) => Number(n).toFixed(4)

/** A GLSL vec3 literal with raw sRGB channels — no colour-management conversion. */
const glslVec3 = (hex) => {
  const [r, g, b] = hexToRgb(hex)
  return `vec3(${r.toFixed(4)}, ${g.toFixed(4)}, ${b.toFixed(4)})`
}

const lerp = (a, b, t) => a + (b - a) * t

// ---------------------------------------------------------------------------
// Textures, generated at runtime on a canvas — no image files.
// ---------------------------------------------------------------------------

/** A soft teardrop flame: hot white-yellow core, orange body, deep red tip. */
function makeFlameTexture() {
  const W = 128
  const H = 256

  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')

  // colours: white-yellow at the root, orange through the middle, deep red up top
  const body = ctx.createLinearGradient(0, H, 0, 0)
  body.addColorStop(0, 'rgba(255, 246, 214, 1)')
  body.addColorStop(0.18, 'rgba(255, 226, 138, 1)')
  body.addColorStop(0.42, 'rgba(255, 132, 44, 1)')
  body.addColorStop(0.68, 'rgba(196, 48, 14, 1)')
  body.addColorStop(1, 'rgba(120, 20, 8, 1)')
  ctx.fillStyle = body
  ctx.fillRect(0, 0, W, H)

  // hot core, low and central
  const core = ctx.createRadialGradient(W * 0.5, H * 0.76, 2, W * 0.5, H * 0.76, W * 0.6)
  core.addColorStop(0, 'rgba(255, 255, 244, 1)')
  core.addColorStop(0.35, 'rgba(255, 240, 178, 0.9)')
  core.addColorStop(0.7, 'rgba(255, 190, 92, 0.35)')
  core.addColorStop(1, 'rgba(255, 160, 60, 0)')
  ctx.fillStyle = core
  ctx.fillRect(0, 0, W, H)

  // teardrop alpha mask, wide at the base and tapering to a soft tip.
  // The blur is what keeps every edge soft — there is no hard outline anywhere.
  const mask = document.createElement('canvas')
  mask.width = W
  mask.height = H
  const mctx = mask.getContext('2d')
  mctx.filter = 'blur(12px)'
  mctx.fillStyle = '#fff'
  mctx.beginPath()
  mctx.moveTo(W * 0.5, H * 0.99)
  mctx.bezierCurveTo(W * 0.06, H * 0.95, W * 0.08, H * 0.52, W * 0.5, H * 0.02)
  mctx.bezierCurveTo(W * 0.92, H * 0.52, W * 0.94, H * 0.95, W * 0.5, H * 0.99)
  mctx.closePath()
  mctx.fill()

  ctx.globalCompositeOperation = 'destination-in'
  ctx.drawImage(mask, 0, 0)
  ctx.globalCompositeOperation = 'source-over'

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.NoColorSpace // raw sRGB; the shader does no conversion
  texture.minFilter = THREE.LinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.generateMipmaps = false
  return texture
}

/** A soft white radial falloff, tinted orange in the shader for the floor glow. */
function makeGlowTexture() {
  const S = 128
  const canvas = document.createElement('canvas')
  canvas.width = S
  canvas.height = S
  const ctx = canvas.getContext('2d')

  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2)
  g.addColorStop(0, 'rgba(255, 255, 255, 0.9)')
  g.addColorStop(0.35, 'rgba(255, 255, 255, 0.45)')
  g.addColorStop(0.7, 'rgba(255, 255, 255, 0.12)')
  g.addColorStop(1, 'rgba(255, 255, 255, 0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, S, S)

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.NoColorSpace
  texture.minFilter = THREE.LinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.generateMipmaps = false
  return texture
}

// ---------------------------------------------------------------------------
// Shaders. Per-layer values are baked in from FIRE_VIS so tuning stays there.
// ---------------------------------------------------------------------------

function flameVertexShader() {
  const { layers, flickerMin, flickerMax, sway, growTime } = FIRE_VIS

  const branch = (index, layer) => {
    const head =
      index === 0 ? 'if (aLayer < 0.5)' : index === 1 ? 'else if (aLayer < 1.5)' : 'else'
    return `${head} {
      layerHeight = ${glslFloat(layer.height)};
      layerWidth = ${glslFloat(layer.width)};
      layerOpacity = ${glslFloat(layer.opacity)};
      tint = mix(vec3(1.0), ${glslVec3(layer.color)}, ${glslFloat(layer.tint)});
    }`
  }

  return `
    attribute vec3 aBase;   // world position of the flame's base
    attribute float aPhase;
    attribute float aSpeed;
    attribute float aHeight; // this cell's base height in metres
    attribute float aLayer;  // 0 back, 1 mid, 2 front
    attribute float aBirth;  // time this cell ignited

    uniform float uTime;
    uniform vec3 uCameraPos;

    varying vec2 vUv;
    varying vec3 vTint;
    varying float vOpacity;

    void main() {
      vUv = uv;

      float layerHeight;
      float layerWidth;
      float layerOpacity;
      vec3 tint;

      ${branch(0, layers.back)}
      ${branch(1, layers.mid)}
      ${branch(2, layers.front)}

      vTint = tint;
      vOpacity = layerOpacity;

      // grow from nothing over growTime after this cell ignites
      float age = max(uTime - aBirth, 0.0);
      float grow = clamp(age / ${glslFloat(growTime)}, 0.0, 1.0);
      grow = grow * grow * (3.0 - 2.0 * grow);

      // smooth, layered flicker — never a random jump
      float t = uTime * aSpeed + aPhase;
      float wobble = sin(t) * 0.6 + sin(t * 2.3 + 1.7) * 0.3 + sin(t * 4.7 + 3.1) * 0.1;
      float flicker = mix(${glslFloat(flickerMin)}, ${glslFloat(flickerMax)},
                          clamp(wobble * 0.5 + 0.5, 0.0, 1.0));

      float height = aHeight * layerHeight * flicker * grow;
      float width = aHeight * layerWidth * grow;

      // cylindrical billboard: face the camera, stay upright, base on the floor
      vec2 toCam = uCameraPos.xz - aBase.xz;
      float len = max(length(toCam), 0.0001);
      toCam /= len;
      vec3 right = vec3(toCam.y, 0.0, -toCam.x);

      // lean the tip sideways a little; the base stays put
      float sway = sin(uTime * 1.3 + aPhase * 2.0) * ${glslFloat(sway)} * layerHeight;

      vec3 local = vec3(position.x * width + sway * position.y, position.y * height, 0.0);
      vec3 worldPos = aBase + right * local.x + vec3(0.0, local.y, 0.0);

      gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
    }
  `
}

const FLAME_FRAG = `
  uniform sampler2D uTexture;

  varying vec2 vUv;
  varying vec3 vTint;
  varying float vOpacity;

  void main() {
    vec4 tex = texture2D(uTexture, vUv);
    float alpha = tex.a * vOpacity;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(tex.rgb * vTint, alpha);
  }
`

const GLOW_VERT = `
  attribute float aPhase;
  attribute float aSpeed;
  attribute float aBirth;

  uniform float uTime;

  varying vec2 vUv;
  varying float vOpacity;

  void main() {
    vUv = uv;

    float age = max(uTime - aBirth, 0.0);
    float grow = clamp(age / ${glslFloat(FIRE_VIS.growTime)}, 0.0, 1.0);
    float flicker = mix(${glslFloat(FIRE_VIS.glow.opacityMin)},
                        ${glslFloat(FIRE_VIS.glow.opacityMax)},
                        sin(uTime * aSpeed + aPhase) * 0.5 + 0.5);
    vOpacity = flicker * grow;

    vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`

const GLOW_FRAG = `
  uniform sampler2D uTexture;
  uniform vec3 uColor;

  varying vec2 vUv;
  varying float vOpacity;

  void main() {
    vec4 tex = texture2D(uTexture, vUv);
    float alpha = tex.a * vOpacity;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(uColor, alpha);
  }
`

const EMBER_VERT = `
  attribute vec3 aColor;
  attribute float aAlpha;
  attribute float aSize;

  uniform float uPointScale;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vColor = aColor;
    vAlpha = aAlpha;

    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uPointScale / max(-mv.z, 0.1);
  }
`

const EMBER_FRAG = `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float a = smoothstep(0.5, 0.05, length(c)) * vAlpha;
    if (a < 0.004) discard;
    gl_FragColor = vec4(vColor, a);
  }
`

// ---------------------------------------------------------------------------
// The visuals system.
// ---------------------------------------------------------------------------

/**
 * Builds the flame, glow and ember renderers and adds them to `scene`.
 * `renderer` is only used to size ember points on screen.
 *
 * Returns { update, reset, dispose }:
 *   update(dt, time, camera, burning) — call every frame
 *   reset()                          — call on R, before the next update
 *   dispose()                        — call on teardown
 */
export function createFireVisuals(scene, renderer) {
  const maxCells = FIRE_VIS.maxCells
  const maxFlames = maxCells * 3

  const flameTexture = makeFlameTexture()
  const glowTexture = makeGlowTexture()

  // ---- flames: one InstancedMesh for all three layers ----------------------
  const flameGeo = new THREE.PlaneGeometry(1, 1)
  flameGeo.translate(0, 0.5, 0) // pivot at the bottom of the flame

  const baseArr = new Float32Array(maxFlames * 3)
  const phaseArr = new Float32Array(maxFlames)
  const speedArr = new Float32Array(maxFlames)
  const heightArr = new Float32Array(maxFlames)
  const layerArr = new Float32Array(maxFlames)
  const birthArr = new Float32Array(maxFlames)

  const dynamic = (array, itemSize) =>
    new THREE.InstancedBufferAttribute(array, itemSize).setUsage(THREE.DynamicDrawUsage)

  flameGeo.setAttribute('aBase', dynamic(baseArr, 3))
  flameGeo.setAttribute('aPhase', dynamic(phaseArr, 1))
  flameGeo.setAttribute('aSpeed', dynamic(speedArr, 1))
  flameGeo.setAttribute('aHeight', dynamic(heightArr, 1))
  flameGeo.setAttribute('aLayer', dynamic(layerArr, 1))
  flameGeo.setAttribute('aBirth', dynamic(birthArr, 1))

  const flameMat = new THREE.ShaderMaterial({
    vertexShader: flameVertexShader(),
    fragmentShader: FLAME_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uCameraPos: { value: new THREE.Vector3() },
      uTexture: { value: flameTexture },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true, // walls still hide fire behind them
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  })

  const flames = new THREE.InstancedMesh(flameGeo, flameMat, maxFlames)
  flames.count = 0
  flames.frustumCulled = false
  flames.renderOrder = 2
  scene.add(flames)

  // ---- floor glow: one InstancedMesh of flat radial decals -----------------
  const glowGeo = new THREE.PlaneGeometry(1, 1)
  glowGeo.rotateX(-Math.PI / 2) // lie flat on the floor

  const glowPhaseArr = new Float32Array(maxCells)
  const glowSpeedArr = new Float32Array(maxCells)
  const glowBirthArr = new Float32Array(maxCells)

  glowGeo.setAttribute('aPhase', dynamic(glowPhaseArr, 1))
  glowGeo.setAttribute('aSpeed', dynamic(glowSpeedArr, 1))
  glowGeo.setAttribute('aBirth', dynamic(glowBirthArr, 1))

  const glowMat = new THREE.ShaderMaterial({
    vertexShader: GLOW_VERT,
    fragmentShader: GLOW_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uTexture: { value: glowTexture },
      uColor: { value: new THREE.Vector3(...hexToRgb(FIRE_VIS.glow.color)) },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  })

  const glow = new THREE.InstancedMesh(glowGeo, glowMat, maxCells)
  glow.count = 0
  glow.frustumCulled = false
  glow.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  glow.renderOrder = 1
  scene.add(glow)

  // ---- embers: one shared pool of points -----------------------------------
  const emberCount = FIRE_VIS.embers.count
  const emberPos = new Float32Array(emberCount * 3)
  const emberColor = new Float32Array(emberCount * 3)
  const emberAlpha = new Float32Array(emberCount)
  const emberSize = new Float32Array(emberCount)

  const emberGeo = new THREE.BufferGeometry()
  const dynAttr = (array, itemSize) =>
    new THREE.BufferAttribute(array, itemSize).setUsage(THREE.DynamicDrawUsage)
  emberGeo.setAttribute('position', dynAttr(emberPos, 3))
  emberGeo.setAttribute('aColor', dynAttr(emberColor, 3))
  emberGeo.setAttribute('aAlpha', dynAttr(emberAlpha, 1))
  emberGeo.setAttribute('aSize', dynAttr(emberSize, 1))

  const emberMat = new THREE.ShaderMaterial({
    vertexShader: EMBER_VERT,
    fragmentShader: EMBER_FRAG,
    uniforms: { uPointScale: { value: 1 } },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  })

  const embers = new THREE.Points(emberGeo, emberMat)
  embers.frustumCulled = false
  embers.renderOrder = 3
  scene.add(embers)

  const emberState = Array.from({ length: emberCount }, () => ({
    x: 0,
    y: -999,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    age: 0,
    life: 0,
    alive: false,
  }))

  const hot = hexToRgb(FIRE_VIS.embers.colorHot)
  const cool = hexToRgb(FIRE_VIS.embers.colorCool)

  // ---- per-cell state: ignition time plus stable random motion seeds ------
  const births = new Map() // "x,y" -> { birth, phase, speed, height, glowPhase, glowSpeed }
  const cellKey = (cell) => `${cell.x},${cell.y}`

  const respawnEmber = (e, burning) => {
    const em = FIRE_VIS.embers
    const cell = burning[(Math.random() * burning.length) | 0]
    e.x = cell.x + 0.5 + (Math.random() - 0.5) * 0.5
    e.z = cell.y + 0.5 + (Math.random() - 0.5) * 0.5
    e.y = 0.25 + Math.random() * 0.8
    e.vx = (Math.random() - 0.5) * em.drift
    e.vz = (Math.random() - 0.5) * em.drift
    e.vy = lerp(em.speedMin, em.speedMax, Math.random())
    e.age = 0
    e.life = lerp(em.lifeMin, em.lifeMax, Math.random())
    e.alive = true
  }

  const tmpMatrix = new THREE.Matrix4()
  const tmpPos = new THREE.Vector3()
  const tmpQuat = new THREE.Quaternion()
  const tmpScale = new THREE.Vector3()
  const drawSize = new THREE.Vector2()

  const update = (dt, time, camera, burning) => {
    // Cap the number of cells; past the cap the back layer goes first.
    const dropBack = burning.length > maxCells
    const cells = dropBack ? burning.slice(0, maxCells) : burning

    // remember when each cell ignited and how it moves
    const live = new Set()
    for (const cell of cells) {
      const k = cellKey(cell)
      live.add(k)
      if (births.has(k)) continue
      births.set(k, {
        birth: time,
        phase: Math.random() * Math.PI * 2,
        speed: lerp(FIRE_VIS.flickerSpeedMin, FIRE_VIS.flickerSpeedMax, Math.random()),
        height: lerp(FIRE_VIS.baseHeightMin, FIRE_VIS.baseHeightMax, Math.random()),
        glowPhase: Math.random() * Math.PI * 2,
        glowSpeed: FIRE_VIS.glow.speed * (0.8 + Math.random() * 0.4),
      })
    }
    for (const k of births.keys()) if (!live.has(k)) births.delete(k)

    // ---- flames -----------------------------------------------------------
    const firstLayer = dropBack ? 1 : 0
    let fi = 0
    for (const cell of cells) {
      const b = births.get(cellKey(cell))
      for (let layer = firstLayer; layer < 3; layer++) {
        baseArr[fi * 3] = cell.x + 0.5
        baseArr[fi * 3 + 1] = 0
        baseArr[fi * 3 + 2] = cell.y + 0.5
        // each layer gets its own phase/speed so the stack never pulses as one
        phaseArr[fi] = b.phase + layer * 2.1
        speedArr[fi] = b.speed * (0.85 + layer * 0.12)
        heightArr[fi] = b.height
        layerArr[fi] = layer
        birthArr[fi] = b.birth
        fi++
      }
    }
    flames.count = fi
    for (const attr of Object.values(flameGeo.attributes)) attr.needsUpdate = true

    flameMat.uniforms.uTime.value = time
    flameMat.uniforms.uCameraPos.value.copy(camera.position)

    // ---- floor glow -------------------------------------------------------
    let gi = 0
    for (const cell of cells) {
      const b = births.get(cellKey(cell))
      tmpPos.set(cell.x + 0.5, 0.02, cell.y + 0.5)
      tmpScale.set(FIRE_VIS.glow.size, 1, FIRE_VIS.glow.size)
      tmpMatrix.compose(tmpPos, tmpQuat, tmpScale)
      glow.setMatrixAt(gi, tmpMatrix)
      glowPhaseArr[gi] = b.glowPhase
      glowSpeedArr[gi] = b.glowSpeed
      glowBirthArr[gi] = b.birth
      gi++
    }
    glow.count = gi
    glow.instanceMatrix.needsUpdate = true
    glowGeo.attributes.aPhase.needsUpdate = true
    glowGeo.attributes.aSpeed.needsUpdate = true
    glowGeo.attributes.aBirth.needsUpdate = true

    glowMat.uniforms.uTime.value = time

    // ---- embers -----------------------------------------------------------
    for (let i = 0; i < emberCount; i++) {
      const e = emberState[i]
      if (!e.alive) {
        // stagger spawns so the pool fills in rather than popping at once
        if (burning.length > 0 && Math.random() < dt * 2.5) respawnEmber(e, burning)
      } else {
        e.age += dt
        if (e.age >= e.life) {
          e.alive = false
          e.age = 0
        } else {
          e.x += (e.vx + Math.sin(time * 1.7 + i) * 0.08) * dt
          e.z += (e.vz + Math.cos(time * 1.3 + i * 1.7) * 0.08) * dt
          e.y += e.vy * dt
        }
      }

      let alpha = 0
      let r = hot[0]
      let g = hot[1]
      let b = hot[2]
      if (e.alive) {
        const p = e.age / e.life
        alpha = Math.min(1, p * 8) * (1 - p) // quick fade in, slow fade out
        r = lerp(hot[0], cool[0], p)
        g = lerp(hot[1], cool[1], p)
        b = lerp(hot[2], cool[2], p)
      }

      emberPos[i * 3] = e.x
      emberPos[i * 3 + 1] = e.y
      emberPos[i * 3 + 2] = e.z
      emberColor[i * 3] = r
      emberColor[i * 3 + 1] = g
      emberColor[i * 3 + 2] = b
      emberAlpha[i] = alpha
      emberSize[i] = FIRE_VIS.embers.size
    }

    emberGeo.attributes.position.needsUpdate = true
    emberGeo.attributes.aColor.needsUpdate = true
    emberGeo.attributes.aAlpha.needsUpdate = true
    emberGeo.attributes.aSize.needsUpdate = true

    renderer.getDrawingBufferSize(drawSize)
    emberMat.uniforms.uPointScale.value = 0.5 * drawSize.y * camera.projectionMatrix.elements[5]
  }

  const reset = () => {
    births.clear()
    flames.count = 0
    glow.count = 0
    for (const e of emberState) {
      e.alive = false
      e.age = 0
      e.y = -999
    }
    for (let i = 0; i < emberCount; i++) emberAlpha[i] = 0
    emberGeo.attributes.aAlpha.needsUpdate = true
  }

  const dispose = () => {
    scene.remove(flames, glow, embers)
    flameGeo.dispose()
    flameMat.dispose()
    flameTexture.dispose()
    glowGeo.dispose()
    glowMat.dispose()
    glowTexture.dispose()
    emberGeo.dispose()
    emberMat.dispose()
  }

  return { update, reset, dispose }
}
