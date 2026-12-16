// Node tests for the pure homography helpers used by STRAIGHTEN.
// Run with: npm test   (node --test tests/)

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  identityHomography,
  solveHomography,
  applyHomography,
  invertHomography,
  sampleBilinear,
  straightenedSize,
  warpPerspective,
} from '../src/maps/homography.js'

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`)
const nearPt = (p, q, eps = 1e-6) => {
  near(p.x, q.x, eps)
  near(p.y, q.y, eps)
}

const UNIT = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
]

test('homography: identity maps points to themselves', () => {
  const H = identityHomography()
  nearPt(applyHomography(H, 3, 7), { x: 3, y: 7 })
  nearPt(applyHomography(H, -2.5, 4.25), { x: -2.5, y: 4.25 })
})

test('homography: known affine transform (scale + translate) from 4 point pairs', () => {
  const dst = UNIT.map((p) => ({ x: p.x * 3 + 10, y: p.y * 2 - 4 }))
  const H = solveHomography(UNIT, dst)
  near(H.a, 3)
  near(H.b, 0)
  near(H.c, 10)
  near(H.d, 0)
  near(H.e, 2)
  near(H.f, -4)
  near(H.g, 0)
  near(H.h, 0)
  for (let i = 0; i < 4; i++) nearPt(applyHomography(H, UNIT[i].x, UNIT[i].y), dst[i])
  nearPt(applyHomography(H, 0.5, 0.25), { x: 11.5, y: -3.5 })
})

test('homography: known perspective quad maps the four corners exactly', () => {
  const dst = [
    { x: 12, y: 8 },
    { x: 210, y: 30 },
    { x: 190, y: 170 },
    { x: 4, y: 150 },
  ]
  const H = solveHomography(UNIT, dst)
  for (let i = 0; i < 4; i++) nearPt(applyHomography(H, UNIT[i].x, UNIT[i].y), dst[i], 1e-5)
  // a true perspective transform has a non-zero g/h (not affine)
  assert.ok(Math.abs(H.g) + Math.abs(H.h) > 1e-3)
  // straight lines stay straight: the image of the top edge lies on the line dst[0]-dst[1]
  const mid = applyHomography(H, 0.5, 0)
  const cross = (mid.x - dst[0].x) * (dst[1].y - dst[0].y) - (mid.y - dst[0].y) * (dst[1].x - dst[0].x)
  near(cross, 0, 1e-5)
})

test('homography: inverse round-trips random points through a perspective quad', () => {
  const dst = [
    { x: 40, y: 25 },
    { x: 380, y: 60 },
    { x: 350, y: 310 },
    { x: 10, y: 280 },
  ]
  const H = solveHomography(UNIT, dst)
  const inv = invertHomography(H)
  const pts = [
    { x: 0.1, y: 0.2 },
    { x: 0.5, y: 0.5 },
    { x: 0.9, y: 0.85 },
    { x: 0.25, y: 0.7 },
  ]
  for (const p of pts) {
    const fwd = applyHomography(H, p.x, p.y)
    const back = applyHomography(inv, fwd.x, fwd.y)
    nearPt(back, p, 1e-5)
  }
})

test('homography: degenerate (collinear) points throw', () => {
  const bad = [
    { x: 0, y: 0 },
    { x: 1, y: 1 },
    { x: 2, y: 2 },
    { x: 0, y: 1 },
  ]
  assert.throws(() => solveHomography(bad, UNIT))
})

test('homography: bilinear sampling blends four neighbours and clamps edges', () => {
  // 2x2 image: red, green / blue, white
  const img = {
    width: 2,
    height: 2,
    data: new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]),
  }
  const out = [0, 0, 0, 0]
  sampleBilinear(img, 0, 0, out)
  assert.deepEqual(out, [255, 0, 0, 255])
  sampleBilinear(img, 1, 1, out)
  assert.deepEqual(out, [255, 255, 255, 255])
  sampleBilinear(img, 0.5, 0.5, out)
  near(out[0], 127.5, 1)
  near(out[1], 127.5, 1)
  near(out[2], 127.5, 1)
  near(out[3], 255, 1)
  sampleBilinear(img, -5, -5, out)
  assert.deepEqual(out, [255, 0, 0, 255])
  sampleBilinear(img, 99, 99, out)
  assert.deepEqual(out, [255, 255, 255, 255])
})

test('homography: warpPerspective straightens a perspective quad into a flat rectangle', () => {
  // Source 200x160: white background with a 40x40 black square at (20..60, 20..60).
  const W = 200
  const H = 160
  const src = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4) }
  for (let i = 0; i < W * H; i++) {
    src.data[i * 4] = 255
    src.data[i * 4 + 1] = 255
    src.data[i * 4 + 2] = 255
    src.data[i * 4 + 3] = 255
  }
  for (let y = 20; y < 60; y++) {
    for (let x = 20; x < 60; x++) {
      const p = (y * W + x) * 4
      src.data[p] = 0
      src.data[p + 1] = 0
      src.data[p + 2] = 0
    }
  }
  // quad is exactly the top-left 100x100 region of the source
  const quad = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 0, y: 100 },
  ]
  const size = straightenedSize(quad, 100)
  assert.deepEqual(size, { width: 100, height: 100 })
  const out = warpPerspective(src, quad, { outWidth: 100, outHeight: 100 })
  assert.equal(out.width, 100)
  assert.equal(out.height, 100)
  // black square stays at (20..60, 20..60)
  const px = (x, y) => {
    const p = (y * out.width + x) * 4
    return out.data[p]
  }
  assert.equal(px(10, 10), 255)
  assert.equal(px(40, 40), 0)
  assert.equal(px(80, 80), 255)
  // pixel outside the source quad clamps to the edge (white)
  assert.equal(px(99, 99), 255)
})

test('homography: warpPerspective maps a skewed quad back to an upright square', () => {
  // Draw the same black square into a skewed quad using the forward transform,
  // then warp it flat and check the square is upright again.
  const W = 300
  const H = 300
  const src = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4).fill(255) }
  const quad = [
    { x: 30, y: 20 },
    { x: 270, y: 50 },
    { x: 250, y: 280 },
    { x: 20, y: 240 },
  ]
  // map unit square -> quad, and paint a black unit square [0.25..0.5]^2
  const Hf = solveHomography(UNIT, quad)
  const inv = invertHomography(Hf)
  const inside = (u, v) => u >= 0.25 && u < 0.5 && v >= 0.25 && v < 0.5
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = (inv.a * x + inv.b * y + inv.c) / (inv.g * x + inv.h * y + 1)
      const v = (inv.d * x + inv.e * y + inv.f) / (inv.g * x + inv.h * y + 1)
      if (inside(u, v)) {
        const p = (y * W + x) * 4
        src.data[p] = 0
        src.data[p + 1] = 0
        src.data[p + 2] = 0
      }
    }
  }
  const out = warpPerspective(src, quad, { outWidth: 200, outHeight: 200 })
  const px = (x, y) => out.data[(y * 200 + x) * 4]
  // centre of the black unit square (0.375, 0.375) -> (75, 75) is black
  assert.ok(px(75, 75) < 40, `expected dark at centre, got ${px(75, 75)}`)
  // outside the unit square is white
  assert.ok(px(150, 150) > 200)
  assert.ok(px(30, 30) > 200)
})
