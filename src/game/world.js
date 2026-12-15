import * as THREE from 'three'
import { COLORS, LIGHT, WALL_HEIGHT } from './constants.js'

const WALKABLE = new Set(['.', 'D', 'E', 'L', 'S'])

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

/**
 * Raise the 2D map into the dark 3D shell: floor, ceiling, one box per wall
 * cell, and a glowing green sign above every exit.
 */
export function buildWorld(scene, map) {
  const { width: W, height: H, cells } = map

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(W, H),
    new THREE.MeshStandardMaterial({ color: COLORS.floor, roughness: 0.95, metalness: 0.02 }),
  )
  floor.rotation.x = -Math.PI / 2
  floor.position.set(W / 2, 0, H / 2)
  scene.add(floor)

  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(W, H),
    new THREE.MeshStandardMaterial({ color: COLORS.ceiling, roughness: 1 }),
  )
  ceiling.rotation.x = Math.PI / 2
  ceiling.position.set(W / 2, WALL_HEIGHT, H / 2)
  scene.add(ceiling)

  const wallCells = []
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (cells[y][x] === '#') wallCells.push([x, y])
    }
  }

  const walls = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, WALL_HEIGHT, 1),
    new THREE.MeshStandardMaterial({ color: COLORS.wall, roughness: 0.88, metalness: 0.06 }),
    wallCells.length,
  )
  const matrix = new THREE.Matrix4()
  wallCells.forEach(([x, y], i) => {
    matrix.makeTranslation(x + 0.5, WALL_HEIGHT / 2, y + 0.5)
    walls.setMatrixAt(i, matrix)
  })
  walls.instanceMatrix.needsUpdate = true
  scene.add(walls)

  const signGeo = new THREE.PlaneGeometry(0.9, 0.3)
  const haloGeo = new THREE.PlaneGeometry(1.5, 0.8)

  for (const exit of map.exits) {
    const dir = inwardDirection(cells, W, H, exit.x, exit.y)
    const rotY = Math.atan2(dir.x, dir.z)
    const pos = new THREE.Vector3(
      exit.x + 0.5 + dir.x * 0.06,
      2.45,
      exit.y + 0.5 + dir.z * 0.06,
    )

    const sign = new THREE.Mesh(
      signGeo,
      new THREE.MeshBasicMaterial({ color: COLORS.exit, toneMapped: false }),
    )
    sign.position.copy(pos)
    sign.rotation.y = rotY
    scene.add(sign)

    const halo = new THREE.Mesh(
      haloGeo,
      new THREE.MeshBasicMaterial({
        color: COLORS.exit,
        transparent: true,
        opacity: 0.16,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    )
    halo.position.copy(pos)
    halo.rotation.y = rotY
    scene.add(halo)

    const glow = new THREE.PointLight(COLORS.exit, LIGHT.exitGlow, 5.5, 2)
    glow.position.set(pos.x + dir.x * 0.5, pos.y, pos.z + dir.z * 0.5)
    scene.add(glow)
  }

  return { walls, floor, ceiling }
}
