import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { COLORS, DOORS, LIFT, LIGHT, LOOK, REALISM, WALL_HEIGHT } from './constants.js'
import { createTextures, makePlanTexture } from './textures.js'

const WALKABLE = new Set(['.', 'D', 'E', 'L', 'S'])
const TAU = Math.PI * 2
const clamp01 = (v) => Math.min(1, Math.max(0, v))
const smoothstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const hash = (n) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return s - Math.floor(s)
}

/** Unit vector from an exit cell towards the walkable cell inside the building. */
function inwardDirection(cells, width, height, x, y) {
  const neighbours = [
    { x: 0, z: 1 },
    { x: 0, z: -1 },
    { x: 1, z: 0 },
    { x: -1, z: 0 },
  ]
  for (const n of neighbours) {
    const nx = x + n.x
    const ny = y + n.z
    if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
    if (WALKABLE.has(cells[ny][nx])) return n
  }
  return { x: 0, z: 1 }
}

const cellWalkable = (cells, W, H, x, y) =>
  x >= 0 && y >= 0 && x < W && y < H && WALKABLE.has(cells[y][x])

/** Scale a geometry's UVs so a texture tiles at a fixed world size. */
function scaleUV(geo, su, sv) {
  const uv = geo.attributes.uv
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv)
  }
  uv.needsUpdate = true
  return geo
}

/** Add a vertical vertex-colour gradient (dirt near the floor). */
function addVerticalGradient(geo, bottom, top, height) {
  const pos = geo.attributes.position
  const colors = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    const t = clamp01((pos.getY(i) + height / 2) / height)
    const v = bottom + (top - bottom) * t
    colors[i * 3] = v
    colors[i * 3 + 1] = v
    colors[i * 3 + 2] = v
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  return geo
}

/** Nearest wall faces around a floor cell, BFS order. */
function nearestWallFaces(map, from, limit = 2) {
  const { width: W, height: H, cells } = map
  const seen = new Set([`${from.x},${from.y}`])
  const queue = [{ x: from.x, y: from.y, d: 0 }]
  const faces = []
  const faceKeys = new Set()
  const dirs = [
    { x: 0, z: -1 },
    { x: 0, z: 1 },
    { x: 1, z: 0 },
    { x: -1, z: 0 },
  ]
  let head = 0
  while (head < queue.length && faces.length < limit) {
    const cur = queue[head++]
    for (const d of dirs) {
      const wx = cur.x + d.x
      const wy = cur.y + d.z
      if (wx < 0 || wy < 0 || wx >= W || wy >= H) continue
      if (cells[wy][wx] === '#') {
        // wall face looking back at cur
        const key = `${wx},${wy},${-d.x},${-d.z}`
        if (!faceKeys.has(key)) {
          faceKeys.add(key)
          faces.push({ wx, wy, dir: { x: -d.x, z: -d.z }, dist: cur.d })
        }
      } else if (WALKABLE.has(cells[wy][wx])) {
        const k = `${wx},${wy}`
        if (!seen.has(k)) {
          seen.add(k)
          queue.push({ x: wx, y: wy, d: cur.d + 1 })
        }
      }
    }
  }
  return faces
}

/**
 * Raise the 2D map into a lit institutional interior: two-tone walls with a
 * baseboard and floor dirt, glossy linoleum floor, tiled ceiling, door frames
 * with ajar leaves, daylight windows, fluorescent ceiling fixtures, wall props
 * and the exit signs. Returns `usualExitMark` (blocked sign flicker handles)
 * and `env` (per-frame lighting/alarm/soot update).
 */
export function buildWorld(
  scene,
  map,
  { usualExitId = null, renderer = null, textures = null, realism = false } = {},
) {
  const { width: W, height: H, cells } = map
  const S = LOOK.surfaces
  const tex = textures ?? createTextures(renderer)

  // ---- environment map for glossy floor reflections -----------------------
  if (renderer) {
    const pmrem = new THREE.PMREMGenerator(renderer)
    const room = new RoomEnvironment()
    const envTex = pmrem.fromScene(room, 0.04).texture
    scene.environment = envTex
    scene.environmentIntensity = 0.32
    room.traverse?.((o) => {
      o.geometry?.dispose?.()
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material]
        mats.forEach((m) => m.dispose())
      }
    })
    pmrem.dispose()
  }

  // ---- floor: glossy linoleum with roughness variation ---------------------
  const floorGeo = scaleUV(new THREE.PlaneGeometry(W, H), W / 2, H / 2)
  const floorMat = new THREE.MeshStandardMaterial({
    map: tex.floor,
    color: S.floorColor,
    roughness: S.floorRoughness,
    roughnessMap: tex.roughness,
    metalness: S.floorMetalness,
    envMapIntensity: S.floorEnvIntensity,
  })
  const floor = new THREE.Mesh(floorGeo, floorMat)
  floor.rotation.x = -Math.PI / 2
  floor.position.set(W / 2, 0, H / 2)
  floor.receiveShadow = true
  scene.add(floor)

  // ---- ceiling: acoustic tiles with a grid --------------------------------
  const ceilGeo = scaleUV(new THREE.PlaneGeometry(W, H), W / 2, H / 2)
  const ceiling = new THREE.Mesh(
    ceilGeo,
    new THREE.MeshStandardMaterial({
      map: tex.ceiling,
      color: S.ceilingColor,
      roughness: S.ceilingRoughness,
      envMapIntensity: S.ceilingEnvIntensity,
    }),
  )
  ceiling.rotation.x = Math.PI / 2
  ceiling.position.set(W / 2, WALL_HEIGHT, H / 2)
  scene.add(ceiling)

  // ---- walls: brown paint band + dirt, plaster above, baseboard ------------
  const wallCells = []
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (cells[y][x] === '#') wallCells.push([x, y])
    }
  }

  const bandH = S.bandHeight
  const baseH = S.baseboardHeight
  const upperH = WALL_HEIGHT - bandH
  const dummy = new THREE.Object3D()

  const bandGeo = addVerticalGradient(
    scaleUV(new THREE.BoxGeometry(1, bandH, 1), 1, 1),
    S.dirtBottom,
    S.dirtTop,
    bandH,
  )
  const bandMat = new THREE.MeshStandardMaterial({
    map: tex.plaster,
    color: S.bandColor,
    roughness: S.wallRoughness,
    vertexColors: true,
    envMapIntensity: 0.4,
  })
  const bands = new THREE.InstancedMesh(bandGeo, bandMat, wallCells.length)

  const upperGeo = scaleUV(new THREE.BoxGeometry(1, upperH, 1), 1, upperH / 1.2)
  const upperMat = new THREE.MeshStandardMaterial({
    map: tex.plaster,
    color: S.plasterColor,
    roughness: S.wallRoughness,
    envMapIntensity: 0.35,
  })
  const uppers = new THREE.InstancedMesh(upperGeo, upperMat, wallCells.length)

  const baseGeo = new THREE.BoxGeometry(1.04, baseH, 1.04)
  const baseMat = new THREE.MeshStandardMaterial({
    color: S.baseboardColor,
    roughness: 0.55,
    envMapIntensity: 0.4,
  })
  const bases = new THREE.InstancedMesh(baseGeo, baseMat, wallCells.length)

  wallCells.forEach(([x, y], i) => {
    dummy.position.set(x + 0.5, bandH / 2, y + 0.5)
    dummy.rotation.set(0, 0, 0)
    dummy.updateMatrix()
    bands.setMatrixAt(i, dummy.matrix)
    dummy.position.set(x + 0.5, bandH + upperH / 2, y + 0.5)
    dummy.updateMatrix()
    uppers.setMatrixAt(i, dummy.matrix)
    dummy.position.set(x + 0.5, baseH / 2, y + 0.5)
    dummy.updateMatrix()
    bases.setMatrixAt(i, dummy.matrix)
  })
  for (const m of [bands, uppers, bases]) {
    m.instanceMatrix.needsUpdate = true
    m.castShadow = true
    m.receiveShadow = true
    scene.add(m)
  }

  // ---- shared trim instances: door frames, window frames, plan frame ------
  const trimInstances = []
  const addTrim = (px, py, pz, sx, sy, sz, rotY = 0) => {
    trimInstances.push({ px, py, pz, sx, sy, sz, rotY })
  }

  // ---- doors: frames + leaves that swing on the door system's state --------
  // Every door leaf is one instance of a single InstancedMesh; opening and
  // closing updates only that door's instance matrix (no meshes per door).
  const D = LOOK.doors
  const leafMatrices = []
  const doorEntries = new Map() // "x,y" -> { index, hingeX, hingeZ, closedRot, openRot }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (cells[y][x] !== 'D') continue
      const cx = x + 0.5
      const cz = y + 0.5
      const wallsX = cells[y]?.[x - 1] === '#' && cells[y]?.[x + 1] === '#'
      const wallsZ = cells[y - 1]?.[x] === '#' && cells[y + 1]?.[x] === '#'
      const alongX = wallsX || !wallsZ
      const frameDepth = 0.16
      const postH = D.leafHeight + D.frameWidth
      let hingeX
      let hingeZ
      let closedRot
      let openRot
      if (alongX) {
        // doorway in an X-running wall: jambs left/right, leaf hinged on left
        addTrim(cx - 0.5, postH / 2, cz, D.frameWidth, postH, frameDepth)
        addTrim(cx + 0.5, postH / 2, cz, D.frameWidth, postH, frameDepth)
        addTrim(cx, postH, cz, 1 + D.frameWidth, D.frameWidth, frameDepth)
        hingeX = cx - 0.46
        hingeZ = cz
        closedRot = 0
        openRot = DOORS.open.swingAngle
      } else {
        // doorway in a Y-running wall: jambs north/south, leaf hinged north
        addTrim(cx, postH / 2, cz - 0.5, frameDepth, postH, D.frameWidth)
        addTrim(cx, postH / 2, cz + 0.5, frameDepth, postH, D.frameWidth)
        addTrim(cx, postH, cz, frameDepth, D.frameWidth, 1 + D.frameWidth)
        hingeX = cx
        hingeZ = cz - 0.46
        closedRot = -Math.PI / 2
        openRot = -Math.PI / 2 + DOORS.open.swingAngle
      }
      dummy.position.set(hingeX, D.leafHeight / 2, hingeZ)
      dummy.rotation.set(0, closedRot, 0)
      dummy.scale.set(1, 1, 1)
      dummy.updateMatrix()
      const index = leafMatrices.length
      leafMatrices.push(dummy.matrix.clone())
      doorEntries.set(`${x},${y}`, { index, hingeX, hingeZ, closedRot, openRot })
    }
  }
  let leafMesh = null
  if (leafMatrices.length > 0) {
    const leafGeo = scaleUV(new THREE.BoxGeometry(0.92, D.leafHeight, D.leafThickness), 1, 1)
    leafGeo.translate(0.46, 0, 0) // hinge at the origin edge
    leafMesh = new THREE.InstancedMesh(
      leafGeo,
      new THREE.MeshStandardMaterial({
        map: tex.door,
        color: D.leafColor,
        roughness: D.leafRoughness,
        envMapIntensity: 0.3,
      }),
      leafMatrices.length,
    )
    leafMatrices.forEach((m, i) => leafMesh.setMatrixAt(i, m))
    leafMesh.instanceMatrix.needsUpdate = true
    leafMesh.castShadow = true
    leafMesh.receiveShadow = true
    scene.add(leafMesh)
  }

  // Door leaf controller: setOpen(key, 0..1) swings one leaf by updating its
  // instance matrix in the shared mesh.
  const leafDummy = new THREE.Object3D()
  const doorLeaves = {
    entries: doorEntries,
    mesh: leafMesh,
    setOpen(key, amount) {
      const entry = doorEntries.get(key)
      if (!entry || !leafMesh) return
      const t = clamp01(amount)
      leafDummy.position.set(entry.hingeX, D.leafHeight / 2, entry.hingeZ)
      leafDummy.rotation.set(0, entry.closedRot + (entry.openRot - entry.closedRot) * t, 0)
      leafDummy.scale.set(1, 1, 1)
      leafDummy.updateMatrix()
      leafMesh.setMatrixAt(entry.index, leafDummy.matrix)
      leafMesh.instanceMatrix.needsUpdate = true
    },
  }

  // ---- windows on outer wall cells: bright daylight panes ------------------
  const Wn = LOOK.windows
  const windowPanes = []
  let windowCounter = 0
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (cells[y][x] !== '#') continue
      const boundary = x === 0 || y === 0 || x === W - 1 || y === H - 1
      if (!boundary) continue
      // find an adjacent interior walkable cell
      let dir = null
      for (const d of [
        { x: 0, z: 1 },
        { x: 0, z: -1 },
        { x: 1, z: 0 },
        { x: -1, z: 0 },
      ]) {
        const nx = x + d.x
        const ny = y + d.z
        if (nx <= 0 || ny <= 0 || nx >= W - 1 || ny >= H - 1) continue
        if (cellWalkable(cells, W, H, nx, ny)) {
          dir = d
          break
        }
      }
      if (!dir) continue
      if (windowCounter++ % Wn.every !== 0) continue

      const px = x + 0.5 + dir.x * 0.51
      const pz = y + 0.5 + dir.z * 0.51
      const rotY = Math.atan2(dir.x, dir.z)
      const cy = Wn.sillHeight + Wn.height / 2
      windowPanes.push({ px, py: cy, pz, rotY })
      // frame: two side posts + sill + head
      const tangentX = dir.z
      const tangentZ = -dir.x
      const half = Wn.width / 2 + 0.04
      addTrim(px + tangentX * half, cy, pz + tangentZ * half, 0.07, Wn.height + 0.12, 0.1, rotY)
      addTrim(px - tangentX * half, cy, pz - tangentZ * half, 0.07, Wn.height + 0.12, 0.1, rotY)
      addTrim(px, cy + Wn.height / 2 + 0.05, pz, Wn.width + 0.14, 0.07, 0.12, rotY)
      addTrim(px, cy - Wn.height / 2 - 0.05, pz, Wn.width + 0.16, 0.08, 0.14, rotY)
      // mullion
      addTrim(px, cy, pz, 0.04, Wn.height, 0.08, rotY)
    }
  }
  if (windowPanes.length > 0) {
    const paneGeo = new THREE.PlaneGeometry(1, 1)
    const paneMat = new THREE.MeshBasicMaterial({
      map: tex.daylight,
      color: new THREE.Color(Wn.daylight).multiplyScalar(Wn.brightness),
    })
    const panes = new THREE.InstancedMesh(paneGeo, paneMat, windowPanes.length)
    windowPanes.forEach((p, i) => {
      dummy.position.set(p.px, p.py, p.pz)
      dummy.rotation.set(0, p.rotY, 0)
      dummy.scale.set(Wn.width, Wn.height, 1)
      dummy.updateMatrix()
      panes.setMatrixAt(i, dummy.matrix)
    })
    panes.instanceMatrix.needsUpdate = true
    scene.add(panes)
  }

  // ---- fluorescent ceiling fixtures ----------------------------------------
  const F = LOOK.fixtures
  const fixtures = []
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!cellWalkable(cells, W, H, x, y)) continue
      if (x % F.spacing !== 1 || y % F.spacing !== 1) continue
      fixtures.push({
        x: x + 0.5,
        z: y + 0.5,
        phase: hash(x * 13.7 + y * 7.3) * TAU,
        base: 0.94 + hash(x * 3.1 + y * 5.7) * 0.08,
        cutout: 1, // eases to 0 when fire gets close
        level: 1,
      })
    }
  }
  let fixtureMesh = null
  let fixtureFrameMesh = null
  if (fixtures.length > 0) {
    fixtureMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(F.width, 0.04, F.length),
      new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: true }),
      fixtures.length,
    )
    fixtureFrameMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(F.width + 0.12, 0.05, F.length + 0.1),
      new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.6, metalness: 0.4 }),
      fixtures.length,
    )
    fixtures.forEach((f, i) => {
      dummy.position.set(f.x, WALL_HEIGHT - F.drop, f.z)
      dummy.rotation.set(0, 0, 0)
      dummy.scale.set(1, 1, 1)
      dummy.updateMatrix()
      fixtureMesh.setMatrixAt(i, dummy.matrix)
      fixtureMesh.setColorAt(i, new THREE.Color(1, 1, 1))
      dummy.position.y = WALL_HEIGHT - F.drop + 0.025
      dummy.updateMatrix()
      fixtureFrameMesh.setMatrixAt(i, dummy.matrix)
    })
    fixtureMesh.instanceMatrix.needsUpdate = true
    fixtureMesh.instanceColor.needsUpdate = true
    fixtureFrameMesh.instanceMatrix.needsUpdate = true
    scene.add(fixtureFrameMesh, fixtureMesh)
  }

  // ---- exit signs (existing look: green, blocked one red with an X) --------
  const signGeo = new THREE.PlaneGeometry(0.9, 0.3)
  const haloGeo = new THREE.PlaneGeometry(1.5, 0.8)
  const barGeo = new THREE.PlaneGeometry(0.38, 0.07)

  let usualExitMark = null
  const extinguisherSpots = []

  for (const exit of map.exits ?? []) {
    const dir = inwardDirection(cells, W, H, exit.x, exit.y)
    const rotY = Math.atan2(dir.x, dir.z)
    const pos = new THREE.Vector3(
      exit.x + 0.5 + dir.x * 0.06,
      2.45,
      exit.y + 0.5 + dir.z * 0.06,
    )

    const blocked = usualExitId !== null && exit.id === usualExitId
    const color = blocked ? COLORS.alarm : COLORS.exit

    // V1 realism: green running-man EXIT sign (red + X when blocked), emissive
    // and brighter than its surroundings; off keeps the original plain sign.
    const signMat = realism
      ? new THREE.MeshBasicMaterial({
          map: blocked ? tex.exitSignBlocked : tex.exitSign,
          color: new THREE.Color().setScalar(REALISM.exitSign.brightness),
          toneMapped: false,
          transparent: true,
          fog: false,
        })
      : new THREE.MeshBasicMaterial({ color, toneMapped: false, transparent: true })
    const sign = new THREE.Mesh(signGeo, signMat)
    sign.position.copy(pos)
    sign.rotation.y = rotY
    scene.add(sign)

    const haloMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
    const halo = new THREE.Mesh(haloGeo, haloMat)
    halo.position.copy(pos)
    halo.rotation.y = rotY
    scene.add(halo)

    // the blocked exit gets a dark X cut across its red sign
    let barMat = null
    if (blocked) {
      barMat = new THREE.MeshBasicMaterial({
        color: COLORS.background,
        toneMapped: false,
        transparent: true,
      })
      const bars = new THREE.Group()
      for (const angle of [Math.PI / 4, -Math.PI / 4]) {
        const bar = new THREE.Mesh(barGeo, barMat)
        bar.rotation.z = angle
        bar.position.z = 0.012 // just in front of the sign face
        bars.add(bar)
      }
      bars.position.copy(pos)
      bars.rotation.y = rotY
      scene.add(bars)
    }

    const glow = new THREE.PointLight(color, LIGHT.exitGlow, 5.5, 2)
    glow.position.set(pos.x + dir.x * 0.5, pos.y, pos.z + dir.z * 0.5)
    scene.add(glow)

    if (blocked) usualExitMark = { signMat, haloMat, barMat, glow }

    // fire extinguisher box on the wall beside this exit
    const perp = { x: dir.z, z: -dir.x }
    for (const sign of [1, -1]) {
      const wx = exit.x + perp.x * sign
      const wy = exit.y + perp.z * sign
      if (wx < 0 || wy < 0 || wx >= W || wy >= H) continue
      if (cells[wy][wx] !== '#') continue
      extinguisherSpots.push({
        px: wx + 0.5 + dir.x * 0.55,
        py: LOOK.props.extinguisherHeight,
        pz: wy + 0.5 + dir.z * 0.55,
        rotY,
      })
      break
    }
  }

  // ---- wall props near the player's seat -----------------------------------
  const seat = map.youAreHere
  const faces = seat ? nearestWallFaces(map, seat, 2) : []

  const alarmSpots = []
  let planMesh = null
  if (faces[0]) {
    const f = faces[0]
    const px = f.wx + 0.5 + f.dir.x * 0.52
    const pz = f.wy + 0.5 + f.dir.z * 0.52
    const rotY = Math.atan2(f.dir.x, f.dir.z)
    alarmSpots.push({ px, py: LOOK.props.alarmStationHeight, pz, rotY })

    // framed evacuation plan on the next face (or beside the alarm)
    const pf = faces[1] ?? faces[0]
    const ppx = pf.wx + 0.5 + pf.dir.x * 0.53
    const ppz = pf.wy + 0.5 + pf.dir.z * 0.53
    const protY = Math.atan2(pf.dir.x, pf.dir.z)
    const [pw, ph] = LOOK.props.planSize
    const planMat = new THREE.MeshStandardMaterial({
      map: makePlanTexture(map, usualExitId),
      roughness: 0.75,
      emissive: 0xffffff,
      emissiveIntensity: 0.12,
      emissiveMap: null,
    })
    planMesh = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), planMat)
    planMesh.position.set(ppx, LOOK.props.planHeight, ppz)
    planMesh.rotation.y = protY
    scene.add(planMesh)
    // frame around the plan (in the shared trim mesh)
    const tx = pf.dir.z
    const tz = -pf.dir.x
    const fw = 0.05
    addTrim(ppx + tx * (pw / 2 + fw / 2), LOOK.props.planHeight, ppz + tz * (pw / 2 + fw / 2), fw, ph + fw * 2, 0.06, protY)
    addTrim(ppx - tx * (pw / 2 + fw / 2), LOOK.props.planHeight, ppz - tz * (pw / 2 + fw / 2), fw, ph + fw * 2, 0.06, protY)
    addTrim(ppx, LOOK.props.planHeight + ph / 2 + fw / 2, ppz, pw + fw * 2, fw, 0.06, protY)
    addTrim(ppx, LOOK.props.planHeight - ph / 2 - fw / 2, ppz, pw + fw * 2, fw, 0.06, protY)
  }

  if (alarmSpots.length > 0) {
    const [sw, sh, sd] = LOOK.props.alarmStationSize
    const mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ map: tex.alarm, roughness: 0.45, metalness: 0.15 }),
      alarmSpots.length,
    )
    alarmSpots.forEach((p, i) => {
      dummy.position.set(p.px, p.py, p.pz)
      dummy.rotation.set(0, p.rotY, 0)
      dummy.scale.set(sw, sh, sd)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
    })
    mesh.instanceMatrix.needsUpdate = true
    scene.add(mesh)
  }

  if (extinguisherSpots.length > 0) {
    const [ew, eh, ed] = LOOK.props.extinguisherSize
    const mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ map: tex.extinguisher, roughness: 0.5, metalness: 0.2 }),
      extinguisherSpots.length,
    )
    extinguisherSpots.forEach((p, i) => {
      dummy.position.set(p.px, p.py, p.pz)
      dummy.rotation.set(0, p.rotY, 0)
      dummy.scale.set(ew, eh, ed)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
    })
    mesh.instanceMatrix.needsUpdate = true
    mesh.castShadow = true
    scene.add(mesh)
  }

  // ---- lifts ('L' cells): brushed-steel double doors, call panel, indicator
  // and a DO NOT USE IN FIRE sign. Emissive only — no real lights are added.
  const Li = LIFT.look
  const liftDoorEntries = []
  const liftByKey = new Map()
  const liftGlowList = []
  const liftSignList = []
  const liftIndicatorList = []
  const stairSignList = []
  const keepRightList = []

  const faceOf = (f, offset = 0.52) => ({
    x: f.wx + 0.5 + f.dir.x * offset,
    z: f.wy + 0.5 + f.dir.z * offset,
    rotY: Math.atan2(f.dir.x, f.dir.z),
  })

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const ch = cells[y][x]
      if (ch !== 'L' && ch !== 'S') continue
      const faces = nearestWallFaces(map, { x, y }, 3)
      const f = faces[0]
      if (!f) continue
      const dir = f.dir
      const px = f.wx + 0.5 + dir.x * 0.52
      const pz = f.wy + 0.5 + dir.z * 0.52
      const rotY = Math.atan2(dir.x, dir.z)
      const tx = dir.z // tangent along the wall (local +X after rotY)
      const tz = -dir.x

      if (ch === 'S') {
        // stairwell look: STAIRS sign on the wall + KEEP RIGHT floor decal
        stairSignList.push({ x: px, y: Li.stairSignHeightY, z: pz, rotY })
        keepRightList.push({ x: x + 0.5, y: Li.keepRightLift, z: y + 0.5, rotZ: Math.atan2(dir.x, dir.z) })
        continue
      }

      // lift: two sliding steel panels flush with the wall
      const key = `${x},${y}`
      const list = []
      for (const side of [-1, 1]) {
        const baseX = px + tx * side * (Li.doorWidth / 2 + 0.01)
        const baseZ = pz + tz * side * (Li.doorWidth / 2 + 0.01)
        const entry = { side, baseX, baseZ, tx, tz, rotY, index: liftDoorEntries.length }
        liftDoorEntries.push(entry)
        list.push(entry)
      }
      liftByKey.set(key, list)

      // faint warm glow from the shaft, behind the doors
      liftGlowList.push({
        x: px - dir.x * 0.012,
        y: Li.shaftGlowHeight / 2 + 0.04,
        z: pz - dir.z * 0.012,
        rotY,
      })

      // frame: jambs, header, call-button plate, indicator housing (shared trim)
      const jambH = Li.doorHeight + 0.1
      const halfW = Li.doorWidth + 0.04
      addTrim(px + tx * halfW, jambH / 2, pz + tz * halfW, Li.jambWidth, jambH, Li.frameDepth, rotY)
      addTrim(px - tx * halfW, jambH / 2, pz - tz * halfW, Li.jambWidth, jambH, Li.frameDepth, rotY)
      addTrim(px, jambH + 0.02, pz, Li.doorWidth * 2 + 0.2, Li.jambWidth, Li.frameDepth, rotY)
      addTrim(
        px + tx * Li.panelSide + dir.x * 0.03,
        Li.panelHeight,
        pz + tz * Li.panelSide + dir.z * 0.03,
        Li.panelSize[0],
        Li.panelSize[1],
        Li.panelSize[2],
        rotY,
      )
      addTrim(px, Li.indicatorHeight, pz, Li.indicatorSize[0], Li.indicatorSize[1], Li.indicatorSize[2], rotY)

      // lit floor indicator above the doors + lit arrow on the call panel
      liftIndicatorList.push({
        x: px + dir.x * 0.045,
        y: Li.indicatorHeight,
        z: pz + dir.z * 0.045,
        rotY,
        sx: Li.indicatorSizeWorld[0],
        sy: Li.indicatorSizeWorld[1],
      })
      liftIndicatorList.push({
        x: px + tx * Li.panelSide + dir.x * 0.05,
        y: Li.panelHeight,
        z: pz + tz * Li.panelSide + dir.z * 0.05,
        rotY,
        sx: Li.callArrowSize[0],
        sy: Li.callArrowSize[1],
      })

      // DO NOT USE IN FIRE sign beside the doors: on the next wall cell along
      // the same wall if there is one, else on the next nearest wall face
      let signPos = null
      for (const s of [1, -1]) {
        const wx = f.wx + tx * s
        const wy = f.wy + tz * s
        if (wx >= 0 && wy >= 0 && wx < W && wy < H && cells[wy][wx] === '#') {
          signPos = faceOf({ wx, wy, dir })
          break
        }
      }
      if (!signPos && faces[1]) signPos = faceOf(faces[1])
      if (!signPos) signPos = { x: px + tx * 0.62, z: pz + tz * 0.62, rotY }
      liftSignList.push({ x: signPos.x, y: Li.signHeightY, z: signPos.z, rotY: signPos.rotY })
    }
  }

  // lift doors (instanced; opening updates only the two panels of that lift)
  let liftDoors = null
  if (liftDoorEntries.length > 0) {
    const doorGeo = new THREE.BoxGeometry(Li.doorWidth, Li.doorHeight, Li.doorThickness)
    const doorMat = new THREE.MeshStandardMaterial({
      map: tex.metal,
      color: Li.doorColor,
      roughness: Li.doorRoughness,
      metalness: Li.doorMetalness,
      envMapIntensity: 0.9,
    })
    const doorMesh = new THREE.InstancedMesh(doorGeo, doorMat, liftDoorEntries.length)
    for (const e of liftDoorEntries) {
      dummy.position.set(e.baseX, Li.doorHeight / 2, e.baseZ)
      dummy.rotation.set(0, e.rotY, 0)
      dummy.scale.set(1, 1, 1)
      dummy.updateMatrix()
      doorMesh.setMatrixAt(e.index, dummy.matrix)
    }
    doorMesh.instanceMatrix.needsUpdate = true
    scene.add(doorMesh)

    const liftDummy = new THREE.Object3D()
    liftDoors = {
      mesh: doorMesh,
      entries: liftDoorEntries,
      /** Slide the doors of lift cell `key` ("x,y") open by 0..1. */
      setOpen(key, amount) {
        const list = liftByKey.get(key)
        if (!list) return
        const t = clamp01(amount)
        for (const e of list) {
          const slide = e.side * Li.doorSlide * t
          liftDummy.position.set(
            e.baseX + e.tx * slide,
            Li.doorHeight / 2,
            e.baseZ + e.tz * slide,
          )
          liftDummy.rotation.set(0, e.rotY, 0)
          liftDummy.scale.set(1, 1, 1)
          liftDummy.updateMatrix()
          doorMesh.setMatrixAt(e.index, liftDummy.matrix)
        }
        doorMesh.instanceMatrix.needsUpdate = true
      },
    }
  }

  const makeSignInstances = (list, mat, place) => {
    if (!list.length) return null
    const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, list.length)
    list.forEach((p, i) => {
      place(p)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
    })
    mesh.instanceMatrix.needsUpdate = true
    scene.add(mesh)
    return mesh
  }

  // warm glow from the shaft (additive emissive quad, no real light)
  makeSignInstances(
    liftGlowList,
    new THREE.MeshBasicMaterial({
      color: Li.shaftGlowColor,
      transparent: true,
      opacity: Li.shaftGlowOpacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide,
    }),
    (p) => {
      dummy.position.set(p.x, p.y, p.z)
      dummy.rotation.set(0, p.rotY, 0)
      dummy.scale.set(Li.shaftGlowWidth, Li.shaftGlowHeight, 1)
    },
  )
  // DO NOT USE IN FIRE signs
  makeSignInstances(
    liftSignList,
    new THREE.MeshBasicMaterial({
      map: tex.liftSign,
      color: new THREE.Color(1, 1, 1).multiplyScalar(Li.signBrightness),
      toneMapped: false,
      side: THREE.DoubleSide,
    }),
    (p) => {
      dummy.position.set(p.x, p.y, p.z)
      dummy.rotation.set(0, p.rotY, 0)
      dummy.scale.set(Li.signWidth, Li.signHeight, 1)
    },
  )
  // lit floor indicator + call-button arrow
  makeSignInstances(
    liftIndicatorList,
    new THREE.MeshBasicMaterial({
      map: tex.liftIndicator,
      color: new THREE.Color(1, 1, 1).multiplyScalar(Li.indicatorScale),
      toneMapped: false,
      side: THREE.DoubleSide,
    }),
    (p) => {
      dummy.position.set(p.x, p.y, p.z)
      dummy.rotation.set(0, p.rotY, 0)
      dummy.scale.set(p.sx, p.sy, 1)
    },
  )
  // STAIRS wall signs
  makeSignInstances(
    stairSignList,
    new THREE.MeshBasicMaterial({
      map: tex.stairSign,
      color: new THREE.Color(1, 1, 1).multiplyScalar(Li.signBrightness),
      toneMapped: false,
      side: THREE.DoubleSide,
    }),
    (p) => {
      dummy.position.set(p.x, p.y, p.z)
      dummy.rotation.set(0, p.rotY, 0)
      dummy.scale.set(Li.stairSignWidth, Li.stairSignHeight, 1)
    },
  )
  // KEEP RIGHT floor decals at stair cells
  makeSignInstances(
    keepRightList,
    new THREE.MeshBasicMaterial({
      map: tex.keepRight,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      side: THREE.DoubleSide,
    }),
    (p) => {
      dummy.position.set(p.x, p.y, p.z)
      dummy.rotation.set(-Math.PI / 2, 0, p.rotZ)
      dummy.scale.set(Li.keepRightWidth, Li.keepRightHeight, 1)
    },
  )

  // ---- shared trim InstancedMesh (door/window/plan frames) -----------------
  if (trimInstances.length > 0) {
    const trim = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ color: D.frameColor, roughness: 0.62, metalness: 0.08 }),
      trimInstances.length,
    )
    trimInstances.forEach((t, i) => {
      dummy.position.set(t.px, t.py, t.pz)
      dummy.rotation.set(0, t.rotY, 0)
      dummy.scale.set(t.sx, t.sy, t.sz)
      dummy.updateMatrix()
      trim.setMatrixAt(i, dummy.matrix)
    })
    trim.instanceMatrix.needsUpdate = true
    trim.castShadow = true
    scene.add(trim)
  }

  // ---- soot decals (pooled instanced quads on walls near fire) -------------
  const So = LOOK.soot
  const sootMesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({
      map: tex.soot,
      transparent: true,
      opacity: So.opacity,
      depthWrite: false,
      color: So.color,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
    So.max,
  )
  sootMesh.count = 0
  sootMesh.frustumCulled = false
  scene.add(sootMesh)
  const burnStart = new Map() // "x,y" -> time first seen burning
  let sootDirty = true

  // ---- fixed light pool: 5 points + 1 soft-shadow spot ---------------------
  const L = LOOK.light
  const hemisphere = new THREE.HemisphereLight(L.ambientColor, L.groundColor, L.ambientIntensity)
  scene.add(hemisphere)

  const pool = []
  for (let i = 0; i < L.lightPool; i++) {
    if (i === L.lightPool - 1 && LOOK.shadow.enabled) {
      const spot = new THREE.SpotLight(0xffffff, 0, LOOK.shadow.distance, LOOK.shadow.angle, LOOK.shadow.penumbra, 2)
      spot.castShadow = true
      spot.shadow.mapSize.set(LOOK.shadow.mapSize, LOOK.shadow.mapSize)
      spot.shadow.camera.near = LOOK.shadow.near
      spot.shadow.camera.far = LOOK.shadow.far
      spot.shadow.bias = LOOK.shadow.bias
      spot.shadow.normalBias = LOOK.shadow.normalBias
      spot.shadow.radius = LOOK.shadow.radius
      scene.add(spot)
      scene.add(spot.target)
      pool.push({ light: spot, isSpot: true })
    } else {
      const p = new THREE.PointLight(0xffffff, 0, L.fixtureDistance, L.fixtureDecay)
      scene.add(p)
      pool.push({ light: p, isSpot: false })
    }
  }

  // ---- per-frame environment update ----------------------------------------
  const white = new THREE.Color(F.color)
  const amber = new THREE.Color(F.alarmColor)
  const red = new THREE.Color(COLORS.alarm)
  const tmpColor = new THREE.Color()
  const tmpAlarm = new THREE.Color()
  const fixtureOrder = fixtures.map((_, i) => i)
  const ambientCalm = new THREE.Color(L.ambientColor)
  const ambientAlarm = new THREE.Color(0x6e2c26)
  const lastFire = new Map()
  let sootCount = -1
  let sootTime = 0

  const env = {
    fixtures,
    lights: pool,
    hemisphere,
    /** Add extra fixtures (e.g. outdoor street lamps) to the existing light pool. */
    addFixtures(list) {
      if (!list || list.length === 0) return
      fixtures.push(...list)
      fixtureOrder.length = fixtures.length
      for (let i = 0; i < fixtureOrder.length; i++) fixtureOrder[i] = i
    },
    reset() {
      burnStart.clear()
      lastFire.clear()
      for (const f of fixtures) f.cutout = 1
      sootMesh.count = 0
      sootCount = 0
      sootDirty = true
    },
    /**
     * @param dt seconds
     * @param t  elapsed scene time (for flicker phases)
     * @param playerPos {x, z}
     * @param burningCells iterable of {x, y}
     * @param roundElapsed seconds into the round (drives the alarm arc)
     * @param realismState optional V1 state { zoneOff: Float32Array } — normal
     *        fixtures in a zone whose power has cut multiply their level by
     *        zoneOff[zone] (1 = normal, 0 = off); emergency fixtures stay dim
     */
    update(dt, t, playerPos, burningCells = [], roundElapsed = 0, realismState = null) {
      const alarm = smoothstep(L.alarmDelay, L.alarmDelay + L.alarmRamp, roundElapsed)
      const strobe = 1 - alarm * L.strobeDepth * (0.5 + 0.5 * Math.sin(t * L.strobeHz * TAU))
      const burnList = burningCells.length ? burningCells : null
      const zoneOff = realismState?.zoneOff ?? null
      const E = REALISM.emergency

      // fixture brightness: calm → alarm flicker → cut out near fire
      let active = 0
      for (let i = 0; i < fixtures.length; i++) {
        const f = fixtures[i]
        if (f.street) {
          // outdoor street lamps (outsideVisuals.js) stay steady and never cut out
          f.level = f.base ?? 1
          active++
          continue
        }
        if (f.emergency) {
          // V1 emergency wall light: small dim cool-white fixture that stays on
          // when its zone's normal lights cut out (feeds the existing pool)
          f.level = E.fixtureLevel
          active++
          continue
        }
        let near = false
        if (burnList) {
          const cutR2 = F.cutoutCells * F.cutoutCells
          for (const c of burnList) {
            const dx = f.x - (c.x + 0.5)
            const dz = f.z - (c.y + 0.5)
            if (dx * dx + dz * dz <= cutR2) {
              near = true
              break
            }
          }
        }
        const target = near ? 0 : 1
        f.cutout += (target - f.cutout) * (1 - Math.exp(-dt / Math.max(0.05, F.cutoutFade)))
        if (f.cutout < 0.002) f.cutout = 0

        // alarm flicker: slow wobble + occasional dropouts
        const wave = 0.5 + 0.5 * Math.sin(t * F.flickerHz * TAU + f.phase)
        const dropout = Math.sin(t * 17.3 + f.phase * 3.1) > 0.86 ? 0.25 : 1
        const flick = 1 - alarm * F.flickerDepth * (0.35 + 0.65 * wave) * dropout
        let level = clamp01(f.base * f.cutout * flick * strobe * (1 - alarm * (1 - L.alarmFixtureScale)))
        // V1 emergency lighting: zone power cut (seeded delay, flicker, off)
        if (zoneOff && f.zone !== undefined && f.zone >= 0) {
          const off = zoneOff[f.zone]
          if (off !== undefined && off < 1) level *= off
        }
        f.level = level
        if (level > 0.02) active++

        if (fixtureMesh) {
          tmpColor.copy(white)
          if (alarm > 0.001) {
            // amber / red strobe alternation
            const mix = 0.5 + 0.5 * Math.sin(t * L.strobeHz * TAU)
            tmpAlarm.copy(amber).lerp(red, mix)
            tmpColor.lerp(tmpAlarm, alarm)
          }
          const b = level * F.emissiveBase
          tmpColor.multiplyScalar(b)
          if (i < fixtureMesh.count) fixtureMesh.setColorAt(i, tmpColor)
        }
      }
      if (fixtureMesh) fixtureMesh.instanceColor.needsUpdate = true

      // ambient: calm fill dims and warms slightly during the alarm
      hemisphere.intensity = L.ambientIntensity * (1 - alarm * (1 - L.alarmAmbientScale))
      hemisphere.color.copy(ambientCalm).lerp(ambientAlarm, alarm * 0.6)

      // reassign the fixed light pool to the nearest lit fixtures
      const px = playerPos?.x ?? W / 2
      const pz = playerPos?.z ?? H / 2
      if (fixtureOrder.length !== fixtures.length) {
        fixtureOrder.length = fixtures.length
        for (let i = 0; i < fixtureOrder.length; i++) fixtureOrder[i] = i
      }
      for (let i = 0; i < fixtureOrder.length; i++) fixtureOrder[i] = i
      fixtureOrder.sort((a, b) => {
        const fa = fixtures[a]
        const fb = fixtures[b]
        const da = (fa.x - px) ** 2 + (fa.z - pz) ** 2 + (1 - fa.level) * 6
        const db = (fb.x - px) ** 2 + (fb.z - pz) ** 2 + (1 - fb.level) * 6
        return da - db
      })
      for (let k = 0; k < pool.length; k++) {
        const { light, isSpot } = pool[k]
        const f = fixtures[fixtureOrder[k]]
        if (!f) {
          light.intensity = 0
          continue
        }
        light.position.set(f.x, f.y ?? WALL_HEIGHT - 0.12, f.z)
        if (isSpot) {
          light.target.position.set(f.x, 0, f.z)
          light.target.updateMatrixWorld()
          light.intensity = L.fixtureIntensity * LOOK.shadow.intensity * f.level
        } else {
          light.intensity = L.fixtureIntensity * f.level
        }
        if (f.street) {
          // street lamps keep their warm sodium colour, no alarm strobe
          light.color.setHex(f.color ?? 0xffffff)
          continue
        }
        if (f.emergency) {
          // emergency wall lights stay cool white
          light.color.setHex(f.color ?? E.lightColor)
          continue
        }
        tmpColor.copy(white)
        if (alarm > 0.001) {
          const mix = 0.5 + 0.5 * Math.sin(t * L.strobeHz * TAU)
          tmpAlarm.copy(amber).lerp(red, mix)
          tmpColor.lerp(tmpAlarm, alarm)
        }
        light.color.copy(tmpColor)
      }

      // soot decals on walls next to burning cells, growing with burn age
      if (burnList) {
        sootTime = t
        for (const c of burnList) {
          const k = `${c.x},${c.y}`
          if (!burnStart.has(k)) burnStart.set(k, t)
        }
        const dirs = [
          { x: 0, z: -1 },
          { x: 0, z: 1 },
          { x: 1, z: 0 },
          { x: -1, z: 0 },
        ]
        let idx = 0
        for (const c of burnList) {
          if (idx >= So.max) break
          const age = t - (burnStart.get(`${c.x},${c.y}`) ?? t)
          const grow = smoothstep(0, So.growSeconds, age)
          if (grow <= 0.01) continue
          for (const d of dirs) {
            if (idx >= So.max) break
            const wx = c.x + d.x
            const wy = c.y + d.z
            if (wx < 0 || wy < 0 || wx >= W || wy >= H) continue
            if (cells[wy][wx] !== '#') continue
            const size = So.maxSize * (0.35 + 0.65 * grow)
            dummy.position.set(
              wx + 0.5 - d.x * 0.512,
              Math.min(1.5, 0.55 + 0.45 * grow),
              wy + 0.5 - d.z * 0.512,
            )
            dummy.rotation.set(0, Math.atan2(-d.x, -d.z), 0)
            dummy.scale.set(size, size, 1)
            dummy.updateMatrix()
            sootMesh.setMatrixAt(idx, dummy.matrix)
            idx++
          }
        }
        if (idx !== sootCount) {
          sootMesh.count = idx
          sootCount = idx
        }
        if (idx > 0) sootMesh.instanceMatrix.needsUpdate = true
      } else if (sootCount !== 0) {
        sootMesh.count = 0
        sootCount = 0
      }
    },
  }

  // start in the calm, well-lit state around the player's seat
  env.update(0, 0, seat ? { x: seat.x + 0.5, z: seat.y + 0.5 } : null, [], 0)

  return { walls: bands, floor, ceiling, usualExitMark, env, doorLeaves, liftDoors, textures: tex }
}
