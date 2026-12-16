// Volumetric smoke rendering. Two renderers, chosen by the existing quality
// presets in LOOK.post (G cycles, auto-drop falls back High -> Medium):
//   medium / low : instanced soft puffs (camera-facing quads, canvas noise
//                  alpha, CPU-lit tint at 10 Hz). Medium adds a depth prepass
//                  for soft-particle fading near geometry; Low skips it.
//   high         : half-resolution raymarched volume (Data3DTexture from the
//                  smoke grid + animated 3D noise, in-scattering from the fire
//                  light and the nearest 3 fixtures), composited in postfx.js.
// All tuning lives in SMOKE_VIS in constants.js.

import * as THREE from 'three'
import { COLORS, FIRE, SMOKE_VIS, WALL_HEIGHT } from './constants.js'
import { isWalkable } from './fire.js'

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v)
const lerp = (a, b, t) => a + (b - a) * t

const smoothstep = (a, b, x) => {
  if (a === b) return x < a ? 0 : 1
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

/** Hex -> linear working-space RGB triple (same conversion THREE.Color uses). */
function linearRgb(hex) {
  const c = new THREE.Color(hex)
  return [c.r, c.g, c.b]
}

const glslFloat = (n) => Number(n).toFixed(4)

// ---------------------------------------------------------------------------
// Canvas noise texture for the puffs: tileable multi-octave value noise.
// RGB is white; alpha carries the noise.
// ---------------------------------------------------------------------------

function makeNoiseTexture(size, octaves) {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  const img = ctx.createImageData(size, size)
  const data = img.data

  const hash = (ix, iy, seed) => {
    const s = Math.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453
    return s - Math.floor(s)
  }
  // periodic value noise: the lattice wraps every `period` cells
  const valueNoise = (u, v, period, seed) => {
    const x = u * period
    const y = v * period
    const x0 = Math.floor(x)
    const y0 = Math.floor(y)
    const fx = x - x0
    const fy = y - y0
    const sx = fx * fx * (3 - 2 * fx)
    const sy = fy * fy * (3 - 2 * fy)
    const w = (ix, iy) => hash(((ix % period) + period) % period, ((iy % period) + period) % period, seed)
    const a = w(x0, y0)
    const b = w(x0 + 1, y0)
    const c = w(x0, y0 + 1)
    const d = w(x0 + 1, y0 + 1)
    return lerp(lerp(a, b, sx), lerp(c, d, sx), sy)
  }

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const u = px / size
      const v = py / size
      let sum = 0
      let amp = 0.5
      let total = 0
      let period = 4
      for (let o = 0; o < octaves; o++) {
        sum += valueNoise(u, v, period, o + 1) * amp
        total += amp
        amp *= 0.5
        period *= 2
      }
      const n = clamp01(sum / total)
      const i = (py * size + px) * 4
      data[i] = 255
      data[i + 1] = 255
      data[i + 2] = 255
      data[i + 3] = Math.round(n * 255)
    }
  }
  ctx.putImageData(img, 0, 0)

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.NoColorSpace
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.generateMipmaps = true
  return texture
}

// ---------------------------------------------------------------------------
// Puff shaders
// ---------------------------------------------------------------------------

const PUFF_VERT = /* glsl */ `
  attribute vec3 aPos;
  attribute vec3 aTint;
  attribute float aSize;
  attribute float aAlpha;
  attribute float aRot;
  attribute float aSeed;

  varying vec2 vUv;
  varying vec3 vTint;
  varying float vAlpha;
  varying float vViewZ;
  varying float vSeed;

  void main() {
    vUv = uv;
    vTint = aTint;
    vAlpha = aAlpha;
    vSeed = aSeed;

    // camera-facing billboard: right/up taken from the view matrix rows
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    float c = cos(aRot);
    float s = sin(aRot);
    vec2 q = vec2(position.x * c - position.y * s, position.x * s + position.y * c);
    vec3 world = aPos + (right * q.x + up * q.y) * aSize;

    vec4 mv = viewMatrix * vec4(world, 1.0);
    vViewZ = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`

const PUFF_FRAG = /* glsl */ `
  uniform sampler2D uNoise;
  uniform sampler2D uDepth;
  uniform float uTime;
  uniform float uHasDepth;
  uniform float uSoftFade;
  uniform float uNear;
  uniform float uFar;
  uniform vec2 uResolution;
  uniform float uNoiseDrift;
  uniform vec2 uNearFade;

  varying vec2 vUv;
  varying vec3 vTint;
  varying float vAlpha;
  varying float vViewZ;
  varying float vSeed;

  float linearizeDepth(float d) {
    float z = d * 2.0 - 1.0;
    return (2.0 * uNear * uFar) / (uFar + uNear - z * (uFar - uNear));
  }

  void main() {
    // two counter-scrolling noise samples give the puff a slow churn
    vec2 uv1 = vUv + vec2(vSeed * 7.13, uTime * uNoiseDrift + vSeed * 3.37);
    vec2 uv2 = vUv.yx * 1.31 + vec2(-uTime * uNoiseDrift * 0.8 + vSeed * 1.71, vSeed * 5.93);
    float n = texture2D(uNoise, uv1).a * 0.65 + texture2D(uNoise, uv2).a * 0.45;

    // soft radial mask so the quad never shows its square edge
    float r = length(vUv - 0.5) * 2.0;
    float radial = 1.0 - smoothstep(0.15, 1.0, r);
    float alpha = radial * smoothstep(0.22, 0.78, n) * vAlpha;

    // fade out right in front of the camera so puffs never clip the near plane
    alpha *= smoothstep(uNearFade.x, uNearFade.y, vViewZ);

    // soft particles: fade near opaque geometry using the depth prepass
    if (uHasDepth > 0.5) {
      vec2 screenUv = gl_FragCoord.xy / uResolution;
      float sceneZ = linearizeDepth(texture2D(uDepth, screenUv).r);
      alpha *= clamp((sceneZ - vViewZ) / uSoftFade, 0.0, 1.0);
    }

    if (alpha < 0.003) discard;
    gl_FragColor = vec4(vTint, alpha);
  }
`

// ---------------------------------------------------------------------------
// High-quality volume raymarch shaders (half-res, composited in postfx.js)
// ---------------------------------------------------------------------------

const VOLUME_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`

function volumeFragmentShader() {
  const V = SMOKE_VIS.volume
  return /* glsl */ `
    precision highp float;
    precision highp sampler3D;

    varying vec2 vUv;

    uniform sampler3D uVolume;
    uniform sampler2D uDepth;
    uniform vec2 uMapSize;        // map width, height in cells
    uniform float uWallHeight;
    uniform vec3 uCamPos;
    uniform mat4 uCamWorld;
    uniform float uTanHalfFov;
    uniform float uAspect;
    uniform float uNear;
    uniform float uFar;
    uniform float uTime;

    uniform vec3 uFirePos;
    uniform vec3 uFireColor;
    uniform float uFireIntensity;
    uniform float uFireRadius;

    uniform vec3 uFixturePos[3];
    uniform vec3 uFixtureColor[3];
    uniform float uFixtureIntensity[3];
    uniform float uFixtureRadius;
    uniform float uFixtureCone;

    uniform float uDensity;
    uniform float uNoiseScale;
    uniform float uNoiseSpeed;
    uniform float uNoiseFloor;
    uniform float uNoiseGain;
    uniform vec3 uAmbient;
    uniform float uScatterG;
    uniform float uMaxDistance;
    uniform float uJitter;

    const int STEPS = ${Math.round(V.marchSteps)};

    float linearizeDepth(float d) {
      float z = d * 2.0 - 1.0;
      return (2.0 * uNear * uFar) / (uFar + uNear - z * (uFar - uNear));
    }

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    float hash13(vec3 p3) {
      p3 = fract(p3 * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    float noise3(vec3 p) {
      vec3 i = floor(p);
      vec3 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      float n000 = hash13(i + vec3(0.0, 0.0, 0.0));
      float n100 = hash13(i + vec3(1.0, 0.0, 0.0));
      float n010 = hash13(i + vec3(0.0, 1.0, 0.0));
      float n110 = hash13(i + vec3(1.0, 1.0, 0.0));
      float n001 = hash13(i + vec3(0.0, 0.0, 1.0));
      float n101 = hash13(i + vec3(1.0, 0.0, 1.0));
      float n011 = hash13(i + vec3(0.0, 1.0, 1.0));
      float n111 = hash13(i + vec3(1.0, 1.0, 1.0));
      float x00 = mix(n000, n100, f.x);
      float x10 = mix(n010, n110, f.x);
      float x01 = mix(n001, n101, f.x);
      float x11 = mix(n011, n111, f.x);
      return mix(mix(x00, x10, f.y), mix(x01, x11, f.y), f.z);
    }

    // Henyey-Greenstein phase function (forward scattering toward the light)
    float phaseHG(float cosTheta, float g) {
      float g2 = g * g;
      return (1.0 - g2) / pow(max(1.0 + g2 - 2.0 * g * cosTheta, 0.0001), 1.5);
    }

    void main() {
      vec2 ndc = vUv * 2.0 - 1.0;
      vec3 dirView = vec3(ndc.x * uAspect * uTanHalfFov, ndc.y * uTanHalfFov, -1.0);
      vec3 rayDir = normalize((uCamWorld * vec4(dirView, 0.0)).xyz);

      float sceneDist = linearizeDepth(texture2D(uDepth, vUv).r);
      float maxT = min(sceneDist, uMaxDistance);
      float stepLen = maxT / float(STEPS);
      float jitter = hash12(gl_FragCoord.xy + fract(uTime) * 61.0) * uJitter;
      float t = stepLen * jitter;

      vec3 scatter = vec3(0.0);
      float trans = 1.0;

      for (int i = 0; i < STEPS; i++) {
        vec3 p = uCamPos + rayDir * t;

        if (p.y > 0.02 && p.y < uWallHeight - 0.02) {
          vec3 tc = vec3(p.x / uMapSize.x, p.y / uWallHeight, p.z / uMapSize.y);
          if (tc.x > 0.0 && tc.x < 1.0 && tc.z > 0.0 && tc.z < 1.0) {
            float d = texture(uVolume, tc).r;
            if (d > 0.002) {
              // animated 3D noise breaks the grid up into churning smoke
              vec3 np = p * uNoiseScale + vec3(0.0, -uTime * uNoiseSpeed, uTime * uNoiseSpeed * 0.35);
              float n = noise3(np) * 0.65 + noise3(np * 2.1 + 7.3) * 0.35;
              d *= uNoiseFloor + uNoiseGain * n;

              vec3 light = uAmbient;

              // fire light (one shared point light)
              vec3 toFire = p - uFirePos;
              float fd2 = dot(toFire, toFire);
              float fAtt = 1.0 / (1.0 + fd2 / (uFireRadius * uFireRadius));
              float fCos = dot(rayDir, -normalize(toFire));
              light += uFireColor * uFireIntensity * fAtt * phaseHG(fCos, uScatterG);

              // nearest 3 fluorescent fixtures, each a downward cone
              for (int k = 0; k < 3; k++) {
                vec3 toL = p - uFixturePos[k];
                float d2 = dot(toL, toL) + 0.0001;
                float att = 1.0 / (1.0 + d2 / (uFixtureRadius * uFixtureRadius));
                vec3 ldir = normalize(toL);
                float cone = pow(max(-ldir.y, 0.0), uFixtureCone);
                float lCos = dot(rayDir, -ldir);
                light += uFixtureColor[k] * uFixtureIntensity[k] * att * cone * phaseHG(lCos, uScatterG);
              }

              float sigma = d * uDensity;
              float a = 1.0 - exp(-sigma * stepLen);
              scatter += trans * a * light;
              trans *= 1.0 - a;
              if (trans < 0.02) break;
            }
          }
        }
        t += stepLen;
      }

      gl_FragColor = vec4(scatter, 1.0 - trans);
    }
  `
}

// ---------------------------------------------------------------------------
// The visuals system
// ---------------------------------------------------------------------------

/**
 * Builds the smoke renderers and adds the puff mesh to `scene`.
 * Returns { update, reset, renderPrepass, setQuality, setSize, volumeTexture, dispose }.
 */
export function createSmokeVisuals(scene, renderer, camera, map) {
  const P = SMOKE_VIS.puffs
  const V = SMOKE_VIS.volume
  const W = map.width
  const H = map.height
  const maxPuffs = P.countMedium

  let mode = 'puffs' // 'puffs' | 'low' | 'volume'
  let drawW = 1
  let drawH = 1
  let depthScale = P.softDepthScale

  // ---- shared noise texture ------------------------------------------------
  const noiseTexture = makeNoiseTexture(P.noiseSize, P.noiseOctaves)

  // ---- depth prepass target (soft particles / volume ray distance) ---------
  const depthRT = new THREE.WebGLRenderTarget(1, 1, {
    depthBuffer: true,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthTexture: new THREE.DepthTexture(1, 1),
  })
  depthRT.depthTexture.minFilter = THREE.NearestFilter
  depthRT.depthTexture.magFilter = THREE.NearestFilter
  depthRT.texture.generateMipmaps = false
  const depthMat = new THREE.MeshDepthMaterial()

  // ---- puff mesh -----------------------------------------------------------
  const baseGeo = new THREE.PlaneGeometry(1, 1)
  const puffGeo = new THREE.InstancedBufferGeometry()
  puffGeo.index = baseGeo.index
  puffGeo.setAttribute('position', baseGeo.attributes.position)
  puffGeo.setAttribute('uv', baseGeo.attributes.uv)
  puffGeo.instanceCount = maxPuffs

  const aPos = new Float32Array(maxPuffs * 3)
  const aTint = new Float32Array(maxPuffs * 3)
  const aSize = new Float32Array(maxPuffs)
  const aAlpha = new Float32Array(maxPuffs)
  const aRot = new Float32Array(maxPuffs)
  const aSeed = new Float32Array(maxPuffs)

  const dynAttr = (array, itemSize) =>
    new THREE.InstancedBufferAttribute(array, itemSize).setUsage(THREE.DynamicDrawUsage)
  puffGeo.setAttribute('aPos', dynAttr(aPos, 3))
  puffGeo.setAttribute('aTint', dynAttr(aTint, 3))
  puffGeo.setAttribute('aSize', dynAttr(aSize, 1))
  puffGeo.setAttribute('aAlpha', dynAttr(aAlpha, 1))
  puffGeo.setAttribute('aRot', dynAttr(aRot, 1))
  puffGeo.setAttribute('aSeed', dynAttr(aSeed, 1))

  const puffMat = new THREE.ShaderMaterial({
    vertexShader: PUFF_VERT,
    fragmentShader: PUFF_FRAG,
    uniforms: {
      uNoise: { value: noiseTexture },
      uDepth: { value: depthRT.depthTexture },
      uTime: { value: 0 },
      uHasDepth: { value: 1 },
      uSoftFade: { value: P.softFade },
      uNear: { value: camera.near },
      uFar: { value: camera.far },
      uResolution: { value: new THREE.Vector2(1, 1) },
      uNoiseDrift: { value: P.noiseDrift },
      uNearFade: { value: new THREE.Vector2(P.nearFade[0], P.nearFade[1]) },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending,
  })

  const puffs = new THREE.Mesh(puffGeo, puffMat)
  puffs.frustumCulled = false
  puffs.renderOrder = 4
  scene.add(puffs)

  // puff state (CPU)
  const pX = new Float32Array(maxPuffs)
  const pY = new Float32Array(maxPuffs)
  const pZ = new Float32Array(maxPuffs)
  const pAge = new Float32Array(maxPuffs)
  const pLife = new Float32Array(maxPuffs)
  const pSize = new Float32Array(maxPuffs)
  const pSeed = new Float32Array(maxPuffs)
  const pRot = new Float32Array(maxPuffs)
  const pRotSpeed = new Float32Array(maxPuffs)
  const pActive = new Uint8Array(maxPuffs)
  const pPlume = new Uint8Array(maxPuffs)
  let activeCount = 0
  let spawnCursor = 0

  // ---- volume (High) -------------------------------------------------------
  const volData = new Uint8Array(W * V.depthSlices * H)
  const volumeTexture = new THREE.Data3DTexture(volData, W, V.depthSlices, H)
  volumeTexture.format = THREE.RedFormat
  volumeTexture.type = THREE.UnsignedByteType
  volumeTexture.minFilter = THREE.LinearFilter
  volumeTexture.magFilter = THREE.LinearFilter
  volumeTexture.unpackAlignment = 1
  volumeTexture.needsUpdate = true

  let halfRT = null
  let volumeScene = null
  let volumeCamera = null
  let volumeMat = null

  const buildVolumePass = () => {
    if (volumeMat) return
    halfRT = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    })
    volumeScene = new THREE.Scene()
    volumeCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
    const geo = new THREE.PlaneGeometry(2, 2)
    const fixtureColor = new THREE.Color(SMOKE_VIS.puffs.fixtureTint)
    volumeMat = new THREE.ShaderMaterial({
      vertexShader: VOLUME_VERT,
      fragmentShader: volumeFragmentShader(),
      uniforms: {
        uVolume: { value: volumeTexture },
        uDepth: { value: depthRT.depthTexture },
        uMapSize: { value: new THREE.Vector2(W, H) },
        uWallHeight: { value: WALL_HEIGHT },
        uCamPos: { value: new THREE.Vector3() },
        uCamWorld: { value: new THREE.Matrix4() },
        uTanHalfFov: { value: Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) },
        uAspect: { value: camera.aspect },
        uNear: { value: camera.near },
        uFar: { value: camera.far },
        uTime: { value: 0 },
        uFirePos: { value: new THREE.Vector3(0, 1, 0) },
        uFireColor: { value: new THREE.Vector3(...linearRgb(COLORS.fire)) },
        uFireIntensity: { value: 0 },
        uFireRadius: { value: V.fireRadius },
        uFixturePos: {
          value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()],
        },
        uFixtureColor: {
          value: [
            fixtureColor.clone(),
            fixtureColor.clone(),
            fixtureColor.clone(),
          ],
        },
        uFixtureIntensity: { value: [0, 0, 0] },
        uFixtureRadius: { value: V.fixtureRadius },
        uFixtureCone: { value: V.fixtureCone },
        uDensity: { value: V.density },
        uNoiseScale: { value: V.noiseScale },
        uNoiseSpeed: { value: V.noiseSpeed },
        uNoiseFloor: { value: V.noiseFloor },
        uNoiseGain: { value: V.noiseGain },
        uAmbient: { value: new THREE.Vector3(...linearRgb(V.ambientColor)) },
        uScatterG: { value: V.scatterG },
        uMaxDistance: { value: V.maxDistance },
        uJitter: { value: V.jitter },
      },
      depthTest: false,
      depthWrite: false,
    })
    const quad = new THREE.Mesh(geo, volumeMat)
    quad.frustumCulled = false
    volumeScene.add(quad)
  }

  // ---- tint colours (linear working space) ---------------------------------
  const darkTint = linearRgb(P.darkTint)
  const fireTint = linearRgb(P.fireTint)
  const fixtureTint = linearRgb(P.fixtureTint)

  // ---- transparent scene objects hidden during the depth prepass -----------
  let hiddenCache = null
  const buildHiddenCache = () => {
    hiddenCache = []
    scene.traverse((o) => {
      if (o === puffs || !o.isMesh) return
      const mats = Array.isArray(o.material) ? o.material : [o.material]
      if (mats.some((m) => m && m.transparent)) hiddenCache.push(o)
    })
  }

  // ---- puff simulation -----------------------------------------------------
  const flowTmp = { x: 0, y: 0 }
  const cellOpen = (ch) => ch === 'D' || ch === 'E'

  const computeTint = (i, x, y, z, burning, fixtures, flicker) => {
    let r = darkTint[0]
    let g = darkTint[1]
    let b = darkTint[2]

    // warm fluorescent fixtures
    let bestFix = 0
    for (let f = 0; f < fixtures.length; f++) {
      const fx = fixtures[f]
      if (fx.level < 0.03) continue
      const dx = fx.x - x
      const dz = fx.z - z
      const dy = (WALL_HEIGHT - 0.1) - y
      const d = Math.sqrt(dx * dx + dz * dz + dy * dy * 0.6)
      const inf = (1 - d / P.fixtureTintRadius) * fx.level
      if (inf > bestFix) bestFix = inf
    }
    if (bestFix > 0) {
      const k = clamp01(bestFix) * P.fixtureTintStrength
      r = lerp(r, fixtureTint[0], k)
      g = lerp(g, fixtureTint[1], k)
      b = lerp(b, fixtureTint[2], k)
    }

    // orange near flames and from beneath burning cells
    let fireInf = 0
    for (let f = 0; f < burning.length; f++) {
      const c = burning[f]
      const dx = c.x + 0.5 - x
      const dz = c.y + 0.5 - z
      const dist = Math.sqrt(dx * dx + dz * dz)
      if (dist >= P.fireTintRadius) continue
      const beneath = clamp01(1 - Math.max(0, y - 1.2) / 2.0)
      const inf = Math.pow(1 - dist / P.fireTintRadius, 1.5) * (0.7 + 0.3 * beneath)
      fireInf += inf
    }
    if (fireInf > 0) {
      const k = clamp01(fireInf) * P.fireTintStrength * flicker
      r = lerp(r, fireTint[0], k)
      g = lerp(g, fireTint[1], k)
      b = lerp(b, fireTint[2], k)
    }

    aTint[i * 3] = r
    aTint[i * 3 + 1] = g
    aTint[i * 3 + 2] = b
  }

  const spawnPuff = (i, smokeSim, px, pz, burning, fixtures, flicker) => {
    const cells = map.cells
    const R = P.spawnRadius
    let cx = -1
    let cy = -1
    let cc = 0
    let spillCell = false
    // rejection-sample a smoky walkable cell near the player, weighted by c.
    // The first outdoor cells straight beyond a smoky exit carry a visual-only
    // spill (smokeSim.spillAt) so a little smoke drifts outside the doorway.
    for (let t = 0; t < 10; t++) {
      const tx = Math.floor(px + (Math.random() * 2 - 1) * R)
      const ty = Math.floor(pz + (Math.random() * 2 - 1) * R)
      const walk = isWalkable(map, tx, ty)
      const c = walk
        ? smokeSim.concentrationAt(tx, ty)
        : smokeSim.spillAt
          ? smokeSim.spillAt(tx, ty)
          : 0
      if (c < P.spawnAbove) continue
      if (cx < 0 || Math.random() < c) {
        cx = tx
        cy = ty
        cc = c
        spillCell = !walk
        if (Math.random() < 0.35) break
      }
    }
    if (cx < 0) return false

    const ch = spillCell ? null : cells[cy][cx]
    const opening = !spillCell && cellOpen(ch)
    let adjOpening = false
    if (!spillCell && !opening) {
      if (cellOpen(cells[cy]?.[cx - 1]) || cellOpen(cells[cy]?.[cx + 1]) ||
          cellOpen(cells[cy - 1]?.[cx]) || cellOpen(cells[cy + 1]?.[cx])) {
        adjOpening = true
      }
    }
    const plume = spillCell || ((opening || adjOpening) && Math.random() < P.plumeChance)

    const bottom = smokeSim.layerBottomAt(cx, cy)
    const top = SMOKE_VIS.layer.top
    const thickness = Math.max(0.1, top - bottom)
    const sizeScale = clamp01(0.35 + thickness * P.layerSizeScale)
    const size = lerp(P.sizeMin, P.sizeMax, Math.random()) * Math.max(0.4, sizeScale) *
      (plume ? P.plumeSizeFactor : 1)

    let y
    if (plume) {
      const y0 = SMOKE_VIS.layer.doorwayPlumeBottom
      y = y0 + Math.pow(Math.random(), 1.7) * Math.max(0.1, top - y0 - 0.15)
    } else {
      y = bottom + 0.05 + Math.random() * Math.max(0.05, top - bottom - 0.12)
    }

    const x = cx + 0.5 + (Math.random() - 0.5) * 0.85
    const z = cy + 0.5 + (Math.random() - 0.5) * 0.85

    pX[i] = x
    pY[i] = y
    pZ[i] = z
    pAge[i] = 0
    pLife[i] = lerp(P.lifeMin, P.lifeMax, Math.random())
    pSize[i] = size
    pSeed[i] = Math.random()
    pRot[i] = Math.random() * Math.PI * 2
    pRotSpeed[i] = (Math.random() * 2 - 1) * P.rotationSpeed
    pPlume[i] = plume ? 1 : 0
    pActive[i] = 1
    activeCount++

    computeTint(i, x, y, z, burning, fixtures, flicker)
    aPos[i * 3] = x
    aPos[i * 3 + 1] = y
    aPos[i * 3 + 2] = z
    aSize[i] = size
    aRot[i] = pRot[i]
    aSeed[i] = pSeed[i]
    aAlpha[i] = 0
    return true
  }

  let tintTimer = 0
  let volumeTimer = 1 // force a rebuild on the first update
  const tmpSize = new THREE.Vector2()

  const rebuildVolume = (smokeSim) => {
    const D = V.depthSlices
    const top = WALL_HEIGHT
    const fade = SMOKE_VIS.layer.interface
    const plumeBottom = SMOKE_VIS.layer.doorwayPlumeBottom
    const cells = map.cells
    volData.fill(0)
    for (let z = 0; z < H; z++) {
      for (let x = 0; x < W; x++) {
        const c = smokeSim.concentrationAt(x, z)
        if (c <= 0.001) continue
        let bottom = smokeSim.layerBottomAt(x, z)
        const ch = cells[z][x]
        if (ch === 'D' || ch === 'E') bottom = Math.min(bottom, plumeBottom)
        const base = x + z * W * D
        for (let k = 0; k < D; k++) {
          const h = ((k + 0.5) / D) * top
          const dens = c * smoothstep(bottom - fade, bottom + fade, h)
          volData[base + k * W] = Math.round(clamp01(dens) * 255)
        }
      }
    }
    volumeTexture.needsUpdate = true
  }

  const updateVolumeLights = (camera, burning, fixtures, fireLight) => {
    if (!volumeMat) return
    const u = volumeMat.uniforms
    camera.updateMatrixWorld()
    u.uCamPos.value.copy(camera.position)
    u.uCamWorld.value.copy(camera.matrixWorld)
    u.uTanHalfFov.value = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5))
    u.uAspect.value = camera.aspect
    u.uNear.value = camera.near
    u.uFar.value = camera.far

    // fire light: average of burning cells, flicker matching fireVisuals' light
    if (burning.length > 0 && fireLight) {
      let sx = 0
      let sz = 0
      for (const c of burning) {
        sx += c.x + 0.5
        sz += c.y + 0.5
      }
      u.uFirePos.value.set(sx / burning.length, FIRE.lightHeight, sz / burning.length)
      u.uFireIntensity.value = fireLight.visible
        ? (fireLight.intensity / FIRE.lightIntensity) * V.fireStrength
        : 0
    } else {
      u.uFireIntensity.value = 0
    }

    // nearest 3 lit fixtures to the camera
    const ranked = []
    for (let i = 0; i < fixtures.length; i++) {
      const f = fixtures[i]
      if (f.level < 0.03) continue
      const dx = f.x - camera.position.x
      const dz = f.z - camera.position.z
      ranked.push({ f, d: dx * dx + dz * dz })
    }
    ranked.sort((a, b) => a.d - b.d)
    for (let k = 0; k < 3; k++) {
      const r = ranked[k]
      if (r) {
        u.uFixturePos.value[k].set(r.f.x, WALL_HEIGHT - 0.12, r.f.z)
        u.uFixtureIntensity.value[k] = r.f.level * V.fixtureStrength
      } else {
        u.uFixtureIntensity.value[k] = 0
      }
    }
  }

  /**
   * @param dt        seconds
   * @param time      elapsed scene time (animation)
   * @param camera    active camera
   * @param smokeSim  SmokeSim
   * @param burning   fire sim's burning cells
   * @param fixtures  env.fixtures ([{ x, z, level }])
   * @param fireLight the shared fire PointLight
   */
  const update = (dt, time, camera, smokeSim, burning = [], fixtures = [], fireLight = null) => {
    const px = camera.position.x
    const pz = camera.position.z

    if (mode === 'volume') {
      volumeTimer += dt
      if (volumeTimer >= 1 / V.gridUpdateHz) {
        volumeTimer = 0
        rebuildVolume(smokeSim)
      }
      updateVolumeLights(camera, burning, fixtures, fireLight)
      if (volumeMat) volumeMat.uniforms.uTime.value = time
      return
    }

    // ---- puffs -------------------------------------------------------------
    const count = mode === 'low' ? P.countLow : P.countMedium
    const total = smokeSim.concentration.length
    let sum = 0
    for (let i = 0; i < total; i++) sum += smokeSim.concentration[i]
    const load = sum / total
    const targetActive = Math.round(count * clamp01(load / P.loadForFull))
    const flicker = 0.85 + 0.12 * Math.sin(time * 13) + 0.05 * Math.sin(time * 31)
    const top = SMOKE_VIS.layer.top

    // spawn into free slots (capped per frame so a restart never hitches)
    let spawned = 0
    for (let n = 0; n < maxPuffs && activeCount < targetActive && spawned < 8; n++) {
      const i = (spawnCursor + n) % count
      if (pActive[i]) continue
      if (spawnPuff(i, smokeSim, px, pz, burning, fixtures, flicker)) {
        spawned++
        spawnCursor = (i + 1) % count
      }
    }
    if (activeCount >= targetActive) spawnCursor = (spawnCursor + 1) % count

    // integrate
    const cellX = (v) => Math.floor(v)
    for (let i = 0; i < count; i++) {
      if (!pActive[i]) {
        aAlpha[i] = 0
        continue
      }
      pAge[i] += dt
      if (pAge[i] >= pLife[i]) {
        pActive[i] = 0
        activeCount--
        aAlpha[i] = 0
        continue
      }

      let x = pX[i]
      let y = pY[i]
      let z = pZ[i]
      const cx = cellX(x)
      const cz = cellX(z)
      const walk = isWalkable(map, cx, cz)
      const spill = !walk && smokeSim.spillAt ? smokeSim.spillAt(cx, cz) : 0
      if (!walk && spill <= 0.01) {
        pActive[i] = 0
        activeCount--
        aAlpha[i] = 0
        continue
      }
      const c = walk ? smokeSim.concentrationAt(cx, cz) : spill
      const dxp = x - px
      const dzp = z - pz
      if (c < 0.01 || dxp * dxp + dzp * dzp > (P.spawnRadius + 2) * (P.spawnRadius + 2)) {
        pActive[i] = 0
        activeCount--
        aAlpha[i] = 0
        continue
      }

      const plume = pPlume[i] === 1
      const bottom = walk ? smokeSim.layerBottomAt(cx, cz) : SMOKE_VIS.layer.doorwayPlumeBottom
      let flow
      if (walk) {
        flow = smokeSim.flowAt(cx, cz, flowTmp)
      } else {
        // outdoor spill drifts straight away from the building
        const ox = cx < 0 ? -1 : cx >= W ? 1 : 0
        const oz = cz < 0 ? -1 : cz >= H ? 1 : 0
        const olen = Math.hypot(ox, oz) || 1
        flowTmp.x = ox / olen
        flowTmp.y = oz / olen
        flow = flowTmp
      }
      const speed = (plume ? P.plumeDriftSpeed : P.driftSpeed) * clamp01(c * 1.5)
      const seed = pSeed[i]
      const turb = P.turbulence
      let vx = flow.x * speed + Math.sin(time * 0.7 + seed * 17.3) * turb
      let vz = flow.y * speed + Math.cos(time * 0.6 + seed * 29.1) * turb
      let vy = P.riseSpeed * (plume ? 1.5 : 1) + Math.sin(time * 0.9 + seed * 9.1) * turb * 0.15

      if (!plume) {
        // stay inside the hot layer: nudge up off its bottom, down off the ceiling
        if (y < bottom + 0.05) vy += (bottom + 0.05 - y) * 2.2
        if (y > top - 0.12) vy -= (y - (top - 0.12)) * 3.0
      } else if (y > top - 0.12) {
        vy -= (y - (top - 0.12)) * 3.0
      }

      x += vx * dt
      y += vy * dt
      z += vz * dt
      if (y < 0.15) y = 0.15
      if (y > top - 0.06) y = top - 0.06
      pX[i] = x
      pY[i] = y
      pZ[i] = z
      pRot[i] += pRotSpeed[i] * dt

      const fade =
        smoothstep(0, P.fadeIn, pAge[i]) *
        (1 - smoothstep(pLife[i] - P.fadeOut, pLife[i], pAge[i]))
      const heightFactor = plume
        ? P.plumeOpacity
        : P.layerOpacity * smoothstep(bottom - 0.25, bottom + 0.15, y)
      const alpha = P.opacity * clamp01(c) * fade * heightFactor * (0.75 + 0.25 * seed)

      aPos[i * 3] = x
      aPos[i * 3 + 1] = y
      aPos[i * 3 + 2] = z
      aSize[i] = pSize[i] * (0.85 + 0.3 * clamp01(pAge[i] / pLife[i]))
      aAlpha[i] = alpha
      aRot[i] = pRot[i]
    }

    // ---- CPU tint refresh (~10 Hz) ----------------------------------------
    tintTimer += dt
    const tintInterval = 1 / P.tintHz
    if (tintTimer >= tintInterval) {
      tintTimer = 0
      for (let i = 0; i < count; i++) {
        if (!pActive[i]) continue
        computeTint(i, pX[i], pY[i], pZ[i], burning, fixtures, flicker)
      }
    }

    puffGeo.instanceCount = count
    puffGeo.attributes.aPos.needsUpdate = true
    puffGeo.attributes.aTint.needsUpdate = true
    puffGeo.attributes.aSize.needsUpdate = true
    puffGeo.attributes.aAlpha.needsUpdate = true
    puffGeo.attributes.aRot.needsUpdate = true
    puffGeo.attributes.aSeed.needsUpdate = true

    puffMat.uniforms.uTime.value = time
    puffMat.uniforms.uNear.value = camera.near
    puffMat.uniforms.uFar.value = camera.far
  }

  /** Render depth (and the High volume pass) before the main scene render. */
  const renderPrepass = (renderer, camera) => {
    if (mode === 'low') return
    if (!hiddenCache) buildHiddenCache()

    const prevTarget = renderer.getRenderTarget()
    const prevOverride = scene.overrideMaterial
    const prevShadowAuto = renderer.shadowMap.autoUpdate

    // 1. depth of opaque geometry (transparent objects hidden)
    for (let i = 0; i < hiddenCache.length; i++) {
      const o = hiddenCache[i]
      o.userData.__svVisible = o.visible
      o.visible = false
    }
    puffs.visible = false
    scene.overrideMaterial = depthMat
    renderer.shadowMap.autoUpdate = false
    renderer.setRenderTarget(depthRT)
    renderer.clear()
    renderer.render(scene, camera)
    renderer.setRenderTarget(prevTarget)
    scene.overrideMaterial = prevOverride
    renderer.shadowMap.autoUpdate = prevShadowAuto
    puffs.visible = mode !== 'volume'
    for (let i = 0; i < hiddenCache.length; i++) {
      const o = hiddenCache[i]
      o.visible = o.userData.__svVisible
    }

    // 2. High: half-res raymarch into halfRT (composited later by postfx)
    if (mode === 'volume' && volumeMat && halfRT) {
      renderer.setRenderTarget(halfRT)
      renderer.clear()
      renderer.render(volumeScene, volumeCamera)
      renderer.setRenderTarget(prevTarget)
    }
  }

  const setQuality = (quality) => {
    const next = quality === 'high' ? 'volume' : quality === 'low' ? 'low' : 'puffs'
    mode = next
    if (mode === 'volume') buildVolumePass()
    depthScale = mode === 'volume' ? V.depthScale : P.softDepthScale
    puffs.visible = mode !== 'volume'
    puffMat.uniforms.uHasDepth.value = mode === 'puffs' ? 1 : 0
    // resize the targets for the new scale
    setSize(drawW, drawH)
  }

  const setSize = (w, h) => {
    drawW = Math.max(1, w)
    drawH = Math.max(1, h)
    puffMat.uniforms.uResolution.value.set(drawW, drawH)
    const dw = Math.max(1, Math.round(drawW * depthScale))
    const dh = Math.max(1, Math.round(drawH * depthScale))
    depthRT.setSize(dw, dh)
    if (halfRT) {
      halfRT.setSize(
        Math.max(1, Math.round(drawW * V.halfResScale)),
        Math.max(1, Math.round(drawH * V.halfResScale)),
      )
    }
  }

  const reset = () => {
    for (let i = 0; i < maxPuffs; i++) {
      pActive[i] = 0
      aAlpha[i] = 0
    }
    activeCount = 0
    spawnCursor = 0
    tintTimer = 0
    volumeTimer = 1
    volData.fill(0)
    volumeTexture.needsUpdate = true
    puffGeo.attributes.aAlpha.needsUpdate = true
  }

  const dispose = () => {
    scene.remove(puffs)
    baseGeo.dispose()
    puffGeo.dispose()
    puffMat.dispose()
    noiseTexture.dispose()
    depthRT.depthTexture.dispose()
    depthRT.dispose()
    depthMat.dispose()
    volumeTexture.dispose()
    if (halfRT) halfRT.dispose()
    if (volumeMat) volumeMat.dispose()
  }

  // start in Medium: the default quality preset
  setQuality('medium')

  return {
    update,
    reset,
    renderPrepass,
    setQuality,
    setSize,
    get volumeTexture() {
      return halfRT ? halfRT.texture : null
    },
    get mode() {
      return mode
    },
    dispose,
  }
}
