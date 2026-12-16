// Runtime outdoor area around the building grid: dark grass + pavement, a low
// fence at the margin edge, street lights (emissive heads + fixtures handed to
// the existing fixed light pool — no new real lights), a night sky background,
// soft red-orange glow on the building exterior near fire, and the ASSEMBLY
// POINT ring + lit sign on a post. Everything is instanced; nothing is stored
// in map JSON.

import * as THREE from 'three'
import { OUTSIDE } from './constants.js'
import { outsideBounds, exitOutwardDirs } from './outside.js'

const TAU = Math.PI * 2

function makeRadialTexture(size = 128, inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)') {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  g.addColorStop(0, inner)
  g.addColorStop(0.45, inner)
  g.addColorStop(1, outer)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function makeSkyTexture() {
  const S = OUTSIDE.sky
  const canvas = document.createElement('canvas')
  canvas.width = S.textureWidth
  canvas.height = S.textureHeight
  const ctx = canvas.getContext('2d')
  const g = ctx.createLinearGradient(0, 0, 0, S.textureHeight)
  g.addColorStop(0, S.top)
  g.addColorStop(0.72, S.horizon)
  g.addColorStop(1, '#0b0f15')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, S.textureWidth, S.textureHeight)
  // deterministic star specks in the upper sky
  let seed = 0x5eed1234
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  ctx.fillStyle = S.starColor
  for (let i = 0; i < S.stars; i++) {
    const x = Math.floor(rnd() * S.textureWidth)
    const y = Math.floor(rnd() * S.textureHeight * 0.6)
    const s = rnd() > 0.8 ? 2 : 1
    ctx.fillRect(x, y, s, s)
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function makeSignTexture() {
  const G = OUTSIDE.sign
  const canvas = document.createElement('canvas')
  canvas.width = G.canvasWidth
  canvas.height = G.canvasHeight
  const ctx = canvas.getContext('2d')
  const w = G.canvasWidth
  const h = G.canvasHeight

  ctx.fillStyle = G.boardColor
  ctx.fillRect(0, 0, w, h)
  // green border + green end bands (green and white sign)
  ctx.strokeStyle = G.accentColor
  ctx.lineWidth = 10
  ctx.strokeRect(5, 5, w - 10, h - 10)
  ctx.fillStyle = G.accentColor
  ctx.fillRect(14, 14, 26, h - 28)
  ctx.fillRect(w - 40, 14, 26, h - 28)

  ctx.fillStyle = G.textColor
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `700 ${Math.round(h * 0.44)}px "Barlow Condensed", "Inter Tight", Arial, sans-serif`
  ctx.fillText(G.text, w / 2, h / 2 + 2)

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/**
 * Build the outdoor margin, assembly point and sky for `map`.
 * Returns { update, reset, dispose, fixtures, assembly } where `fixtures` are
 * street-light fixtures to hand to the existing light pool (world.env.addFixtures).
 */
export function createOutsideVisuals(scene, map, { assembly } = {}) {
  const M = OUTSIDE.margin
  const { width: W, height: H, cells } = map
  const bounds = outsideBounds(map)
  const cols = W + M * 2
  const rows = H + M * 2
  const G = OUTSIDE.ground
  const dummy = new THREE.Object3D()
  const disposables = []
  const track = (obj) => {
    disposables.push(obj)
    return obj
  }

  // ---- night sky + faint fog ----------------------------------------------
  const skyTex = track(makeSkyTexture())
  scene.background = skyTex

  // ---- grass ground --------------------------------------------------------
  const grassGeo = track(new THREE.PlaneGeometry(cols, rows))
  const grassMat = track(
    new THREE.MeshStandardMaterial({
      color: G.grassColor,
      roughness: G.roughness,
      metalness: 0,
      envMapIntensity: G.envIntensity,
    }),
  )
  const grass = new THREE.Mesh(grassGeo, grassMat)
  grass.rotation.x = -Math.PI / 2
  grass.position.set(W / 2, -0.02, H / 2)
  scene.add(grass)

  // ---- pavement apron around the building + a walkway out of each exit ----
  const pw = G.pavementWidth
  const quads = []
  quads.push({ cx: W / 2, cz: -pw / 2, sx: W + pw * 2, sz: pw })
  quads.push({ cx: W / 2, cz: H + pw / 2, sx: W + pw * 2, sz: pw })
  quads.push({ cx: -pw / 2, cz: H / 2, sx: pw, sz: H })
  quads.push({ cx: W + pw / 2, cz: H / 2, sx: pw, sz: H })
  for (const exit of map.exits ?? []) {
    for (const d of exitOutwardDirs(map, exit)) {
      const len = pw + 4
      const ex = exit.x + 0.5 + d.x * (0.5 + len / 2)
      const ez = exit.y + 0.5 + d.y * (0.5 + len / 2)
      if (d.x !== 0) quads.push({ cx: ex, cz: exit.y + 0.5, sx: len, sz: 2.4 })
      else quads.push({ cx: exit.x + 0.5, cz: ez, sx: 2.4, sz: len })
    }
  }
  const paveGeo = track(new THREE.PlaneGeometry(1, 1))
  const paveMat = track(
    new THREE.MeshStandardMaterial({
      color: G.pavementColor,
      roughness: G.roughness,
      metalness: 0,
      envMapIntensity: G.envIntensity,
    }),
  )
  const pavement = new THREE.InstancedMesh(paveGeo, paveMat, quads.length)
  quads.forEach((q, i) => {
    dummy.position.set(q.cx, 0.008, q.cz)
    dummy.rotation.set(-Math.PI / 2, 0, 0)
    dummy.scale.set(q.sx, q.sz, 1)
    dummy.updateMatrix()
    pavement.setMatrixAt(i, dummy.matrix)
  })
  pavement.instanceMatrix.needsUpdate = true
  scene.add(pavement)

  // ---- low fence / kerb at the outer edge of the margin -------------------
  const fenceCells = []
  for (let x = bounds.minX; x <= bounds.maxX; x++) {
    fenceCells.push([x, bounds.minY])
    fenceCells.push([x, bounds.maxY])
  }
  for (let y = bounds.minY + 1; y <= bounds.maxY - 1; y++) {
    fenceCells.push([bounds.minX, y])
    fenceCells.push([bounds.maxX, y])
  }
  const F = OUTSIDE.fence
  const fenceGeo = track(new THREE.BoxGeometry(F.thickness, F.height, F.thickness))
  const fenceMat = track(
    new THREE.MeshStandardMaterial({
      color: OUTSIDE.colors.fence,
      roughness: 0.78,
      metalness: 0.25,
      envMapIntensity: 0.2,
    }),
  )
  const fence = new THREE.InstancedMesh(fenceGeo, fenceMat, fenceCells.length)
  fenceCells.forEach(([x, y], i) => {
    dummy.position.set(x + 0.5, F.height / 2, y + 0.5)
    dummy.rotation.set(0, 0, 0)
    dummy.scale.set(1, 1, 1)
    dummy.updateMatrix()
    fence.setMatrixAt(i, dummy.matrix)
  })
  fence.instanceMatrix.needsUpdate = true
  scene.add(fence)

  // ---- street lights: instanced poles + emissive heads, fixtures for pool --
  const L = OUTSIDE.lamps
  const lampPositions = []
  const northY = bounds.minY + L.inset
  const southY = bounds.maxY - L.inset
  const westX = bounds.minX + L.inset
  const eastX = bounds.maxX - L.inset
  for (let x = bounds.minX + L.inset + 2; x <= bounds.maxX - L.inset - 2; x += L.spacing) {
    lampPositions.push([x, northY])
    lampPositions.push([x, southY])
  }
  for (let y = bounds.minY + L.inset + 2; y <= bounds.maxY - L.inset - 2; y += L.spacing) {
    lampPositions.push([westX, y])
    lampPositions.push([eastX, y])
  }
  const fixtures = lampPositions.map(([x, y]) => ({
    x: x + 0.5,
    z: y + 0.5,
    y: L.height,
    phase: 0,
    base: L.level,
    cutout: 1,
    level: L.level,
    street: true,
    color: L.color,
  }))
  const poleGeo = track(new THREE.BoxGeometry(L.poleWidth, L.height, L.poleWidth))
  const poleMat = track(
    new THREE.MeshStandardMaterial({
      color: OUTSIDE.colors.pole,
      roughness: 0.6,
      metalness: 0.45,
      envMapIntensity: 0.25,
    }),
  )
  const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampPositions.length)
  const headGeo = track(new THREE.BoxGeometry(L.headSize[0], L.headSize[1], L.headSize[2]))
  const headMat = track(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(L.color).multiplyScalar(L.emissive),
      toneMapped: true,
    }),
  )
  const heads = new THREE.InstancedMesh(headGeo, headMat, lampPositions.length)
  lampPositions.forEach(([x, y], i) => {
    dummy.position.set(x + 0.5, L.height / 2, y + 0.5)
    dummy.rotation.set(0, 0, 0)
    dummy.scale.set(1, 1, 1)
    dummy.updateMatrix()
    poles.setMatrixAt(i, dummy.matrix)
    dummy.position.set(x + 0.5, L.height, y + 0.5)
    dummy.updateMatrix()
    heads.setMatrixAt(i, dummy.matrix)
  })
  poles.instanceMatrix.needsUpdate = true
  heads.instanceMatrix.needsUpdate = true
  scene.add(poles, heads)

  // ---- soft red-orange glow on the building exterior near fire ------------
  const Gl = OUTSIDE.glow
  const glowTex = track(makeRadialTexture(128, 'rgba(255,255,255,1)', 'rgba(255,255,255,0)'))
  const glowGeo = track(new THREE.PlaneGeometry(1, 1))
  const glowMat = track(
    new THREE.MeshBasicMaterial({
      map: glowTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
  )
  const glowMesh = new THREE.InstancedMesh(glowGeo, glowMat, Gl.max)
  glowMesh.count = 0
  glowMesh.frustumCulled = false
  scene.add(glowMesh)

  const faces = []
  for (let x = 0; x < W; x++) {
    if (cells[0][x] === '#') faces.push({ cx: x, cy: 0, nx: 0, nz: -1 })
    if (cells[H - 1][x] === '#') faces.push({ cx: x, cy: H - 1, nx: 0, nz: 1 })
  }
  for (let y = 0; y < H; y++) {
    if (cells[y][0] === '#') faces.push({ cx: 0, cy: y, nx: -1, nz: 0 })
    if (cells[y][W - 1] === '#') faces.push({ cx: W - 1, cy: y, nx: 1, nz: 0 })
  }
  let glowCount = 0
  const glowColor = new THREE.Color(Gl.color)
  const tmpGlow = new THREE.Color()

  // ---- assembly point: ground ring, post, lit sign, halo -------------------
  const S = OUTSIDE.sign
  const ax = assembly?.worldX ?? W / 2
  const az = assembly?.worldZ ?? -M / 2
  const toBuildingX = W / 2 - ax
  const toBuildingZ = H / 2 - az
  const faceRotY = Math.atan2(toBuildingX, toBuildingZ)

  const ringGeo = track(new THREE.RingGeometry(S.ringRadius - S.ringThickness, S.ringRadius, 48))
  const ringMat = track(
    new THREE.MeshBasicMaterial({
      color: S.ringColor,
      transparent: true,
      opacity: S.ringOpacity,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    }),
  )
  const ring = new THREE.Mesh(ringGeo, ringMat)
  ring.rotation.x = -Math.PI / 2
  ring.position.set(ax, 0.03, az)
  scene.add(ring)

  const postGeo = track(new THREE.BoxGeometry(S.postWidth, S.postHeight + S.height, S.postWidth))
  const postMat = track(
    new THREE.MeshStandardMaterial({
      color: OUTSIDE.colors.pole,
      roughness: 0.55,
      metalness: 0.5,
      envMapIntensity: 0.3,
    }),
  )
  const post = new THREE.Mesh(postGeo, postMat)
  post.position.set(ax, (S.postHeight + S.height) / 2, az)
  scene.add(post)

  const signTex = track(makeSignTexture())
  const signGeo = track(new THREE.PlaneGeometry(S.width, S.height))
  const signMat = track(
    new THREE.MeshBasicMaterial({
      map: signTex,
      color: new THREE.Color(0xffffff).multiplyScalar(S.brightness),
      side: THREE.DoubleSide,
      toneMapped: false,
    }),
  )
  const sign = new THREE.Mesh(signGeo, signMat)
  const signY = S.postHeight + S.height / 2
  sign.position.set(ax + Math.sin(faceRotY) * 0.07, signY, az + Math.cos(faceRotY) * 0.07)
  sign.rotation.y = faceRotY
  scene.add(sign)

  const haloGeo = track(new THREE.PlaneGeometry(S.width * 1.9, S.height * 3.2))
  const haloMat = track(
    new THREE.MeshBasicMaterial({
      map: glowTex,
      color: S.glowColor,
      transparent: true,
      opacity: S.haloOpacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide,
    }),
  )
  const halo = new THREE.Mesh(haloGeo, haloMat)
  halo.position.set(ax, signY, az)
  halo.rotation.y = faceRotY
  scene.add(halo)

  // ---- per-frame update ----------------------------------------------------
  const update = (dt, t, { burning = [] } = {}) => {
    // exterior fire glow quads
    let n = 0
    if (burning.length > 0) {
      const R = Gl.radius
      const R2 = R * R
      const flicker = 0.82 + 0.18 * Math.sin(t * 13.0)
      for (let f = 0; f < faces.length && n < Gl.max; f++) {
        const face = faces[f]
        let best = 0
        for (let c = 0; c < burning.length; c++) {
          const b = burning[c]
          const dx = b.x - face.cx
          const dz = b.y - face.cy
          const d2 = dx * dx + dz * dz
          if (d2 >= R2) continue
          const inf = 1 - Math.sqrt(d2) / R
          if (inf > best) best = inf
        }
        if (best < 0.04) continue
        dummy.position.set(
          face.cx + 0.5 + face.nx * 0.54,
          1.55,
          face.cy + 0.5 + face.nz * 0.54,
        )
        dummy.rotation.set(0, Math.atan2(face.nx, face.nz), 0)
        dummy.scale.set(Gl.size, Gl.size, 1)
        dummy.updateMatrix()
        glowMesh.setMatrixAt(n, dummy.matrix)
        tmpGlow.copy(glowColor).multiplyScalar(best * Gl.intensity * flicker)
        glowMesh.setColorAt(n, tmpGlow)
        n++
      }
    }
    if (n !== glowCount) {
      glowMesh.count = n
      glowCount = n
    }
    if (n > 0) {
      glowMesh.instanceMatrix.needsUpdate = true
      if (glowMesh.instanceColor) glowMesh.instanceColor.needsUpdate = true
    }

    // assembly ring / halo gentle pulse
    const pulse = 0.5 + 0.5 * Math.sin(t * TAU * 0.35)
    ringMat.opacity = S.ringOpacity * (0.65 + 0.35 * pulse)
    haloMat.opacity = S.haloOpacity * (0.7 + 0.3 * pulse)
  }

  const reset = () => {
    glowMesh.count = 0
    glowCount = 0
  }

  const dispose = () => {
    scene.remove(grass, pavement, fence, poles, heads, glowMesh, ring, post, sign, halo)
    for (const d of disposables) d.dispose?.()
  }

  return { update, reset, dispose, fixtures, assembly }
}
