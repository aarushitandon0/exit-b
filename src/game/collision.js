// Grid collision. The player is a circle; solid cells are unit squares.
// Pure functions over the map JSON — no Three.js involved.

const SOLID = new Set(['#'])

// `blocked` is an optional furniture mask (Uint8Array, 1 = furniture cell).
// When omitted, behaviour is exactly the original walls-only collision.
export function isSolid(map, x, y, blocked = null) {
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return true
  if (blocked && blocked[y * map.width + x]) return true
  return SOLID.has(map.cells[y][x])
}

/** Does a circle at (px, pz) with radius r overlap any solid cell? */
export function circleHitsSolid(map, px, pz, r, blocked = null) {
  const minX = Math.floor(px - r)
  const maxX = Math.floor(px + r)
  const minY = Math.floor(pz - r)
  const maxY = Math.floor(pz + r)

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (!isSolid(map, x, y, blocked)) continue
      // closest point on the cell square to the circle centre
      const cx = Math.min(Math.max(px, x), x + 1)
      const cy = Math.min(Math.max(pz, y), y + 1)
      const dx = px - cx
      const dy = pz - cy
      if (dx * dx + dy * dy < r * r) return true
    }
  }
  return false
}

/**
 * Move a circle by (dx, dz), resolving each axis separately so the player
 * slides along walls instead of sticking to them. Sub-steps keep fast
 * movement from tunnelling through thin walls.
 */
export function moveWithCollision(map, x, z, dx, dz, radius, blocked = null) {
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.2))
  const stepX = dx / steps
  const stepZ = dz / steps

  let nx = x
  let nz = z

  for (let i = 0; i < steps; i++) {
    if (!circleHitsSolid(map, nx + stepX, nz, radius, blocked)) nx += stepX
    if (!circleHitsSolid(map, nx, nz + stepZ, radius, blocked)) nz += stepZ
  }

  return { x: nx, z: nz }
}
