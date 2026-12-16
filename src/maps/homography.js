// Pure planar homography (perspective) helpers for the STRAIGHTEN step.
// No DOM, no canvas, no randomness — every function works on plain numbers and
// RGBA pixel arrays ({ data, width, height }) so it can be unit-tested in Node.
//
// A homography is stored as 8 numbers { a, b, c, d, e, f, g, h } with h33 = 1:
//   x' = (a*x + b*y + c) / (g*x + h*y + 1)
//   y' = (d*x + e*y + f) / (g*x + h*y + 1)

/** Identity transform. */
export function identityHomography() {
  return { a: 1, b: 0, c: 0, d: 0, e: 1, f: 0, g: 0, h: 0 }
}

/**
 * Solve the 8-parameter homography that maps four source points onto four
 * destination points (in the same order). Throws when the system is singular
 * (three collinear points or a degenerate quad).
 *
 * @param {Array<{x:number,y:number}>} src
 * @param {Array<{x:number,y:number}>} dst
 * @returns {{a:number,b:number,c:number,d:number,e:number,f:number,g:number,h:number}}
 */
export function solveHomography(src, dst) {
  if (!Array.isArray(src) || !Array.isArray(dst) || src.length !== 4 || dst.length !== 4) {
    throw new Error('solveHomography needs 4 source and 4 destination points')
  }
  // 8x8 linear system A * [a b c d e f g h]^T = rhs
  const A = []
  const rhs = []
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i]
    const u = dst[i].x
    const v = dst[i].y
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y])
    rhs.push(u)
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y])
    rhs.push(v)
  }
  // Gaussian elimination with partial pivoting.
  const n = 8
  for (let col = 0; col < n; col++) {
    let pivot = col
    let best = Math.abs(A[col][col])
    for (let row = col + 1; row < n; row++) {
      const v = Math.abs(A[row][col])
      if (v > best) {
        best = v
        pivot = row
      }
    }
    if (best < 1e-12) throw new Error('solveHomography: degenerate points')
    if (pivot !== col) {
      ;[A[col], A[pivot]] = [A[pivot], A[col]]
      ;[rhs[col], rhs[pivot]] = [rhs[pivot], rhs[col]]
    }
    const diag = A[col][col]
    for (let row = col + 1; row < n; row++) {
      const factor = A[row][col] / diag
      if (factor === 0) continue
      for (let k = col; k < n; k++) A[row][k] -= factor * A[col][k]
      rhs[row] -= factor * rhs[col]
    }
  }
  const sol = new Array(n).fill(0)
  for (let row = n - 1; row >= 0; row--) {
    let sum = rhs[row]
    for (let k = row + 1; k < n; k++) sum -= A[row][k] * sol[k]
    sol[row] = sum / A[row][row]
  }
  const [a, b, c, d, e, f, g, h] = sol
  return { a, b, c, d, e, f, g, h }
}

/** Apply a homography to one point. */
export function applyHomography(H, x, y) {
  const w = H.g * x + H.h * y + 1
  const inv = w === 0 ? 0 : 1 / w
  return {
    x: (H.a * x + H.b * y + H.c) * inv,
    y: (H.d * x + H.e * y + H.f) * inv,
  }
}

/** Invert a homography (adjugate / determinant of the 3x3 matrix). */
export function invertHomography(H) {
  const m = [
    [H.a, H.b, H.c],
    [H.d, H.e, H.f],
    [H.g, H.h, 1],
  ]
  const c00 = m[1][1] * m[2][2] - m[1][2] * m[2][1]
  const c01 = m[1][2] * m[2][0] - m[1][0] * m[2][2]
  const c02 = m[1][0] * m[2][1] - m[1][1] * m[2][0]
  const det = m[0][0] * c00 + m[0][1] * c01 + m[0][2] * c02
  if (Math.abs(det) < 1e-14) throw new Error('invertHomography: singular matrix')
  const invDet = 1 / det
  // inverse = adjugate^T / det
  const r00 = c00 * invDet
  const r01 = (m[0][2] * m[2][1] - m[0][1] * m[2][2]) * invDet
  const r02 = (m[0][1] * m[1][2] - m[0][2] * m[1][1]) * invDet
  const r10 = c01 * invDet
  const r11 = (m[0][0] * m[2][2] - m[0][2] * m[2][0]) * invDet
  const r12 = (m[0][2] * m[1][0] - m[0][0] * m[1][2]) * invDet
  const r20 = c02 * invDet
  const r21 = (m[0][1] * m[2][0] - m[0][0] * m[2][1]) * invDet
  const r22 = (m[0][0] * m[1][1] - m[0][1] * m[1][0]) * invDet
  const k = r22 === 0 ? 1 : 1 / r22
  return {
    a: r00 * k,
    b: r01 * k,
    c: r02 * k,
    d: r10 * k,
    e: r11 * k,
    f: r12 * k,
    g: r20 * k,
    h: r21 * k,
  }
}

/** Bilinear sample one RGBA pixel; out-of-bounds clamps to the edge. */
export function sampleBilinear(image, x, y, out) {
  const { data, width, height } = image
  const cx = Math.min(Math.max(x, 0), width - 1)
  const cy = Math.min(Math.max(y, 0), height - 1)
  const x0 = Math.floor(cx)
  const y0 = Math.floor(cy)
  const x1 = Math.min(x0 + 1, width - 1)
  const y1 = Math.min(y0 + 1, height - 1)
  const fx = cx - x0
  const fy = cy - y0
  const w00 = (1 - fx) * (1 - fy)
  const w10 = fx * (1 - fy)
  const w01 = (1 - fx) * fy
  const w11 = fx * fy
  const i00 = (y0 * width + x0) * 4
  const i10 = (y0 * width + x1) * 4
  const i01 = (y1 * width + x0) * 4
  const i11 = (y1 * width + x1) * 4
  for (let k = 0; k < 4; k++) {
    out[k] = data[i00 + k] * w00 + data[i10 + k] * w10 + data[i01 + k] * w01 + data[i11 + k] * w11
  }
  return out
}

/** Output size for a straightened quad: same aspect as the quad, long side = outLongSide. */
export function straightenedSize(quad, outLongSide = 1000) {
  const [tl, tr, br, bl] = quad
  const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y)
  const w = (dist(tl, tr) + dist(bl, br)) / 2
  const h = (dist(tl, bl) + dist(tr, br)) / 2
  const long = Math.max(w, h, 1)
  const scale = outLongSide / long
  const width = Math.max(1, Math.round(w * scale))
  const height = Math.max(1, Math.round(h * scale))
  return { width, height }
}

/**
 * Warp the quadrilateral `quad` ([tl, tr, br, bl] in source pixels) into a flat
 * RGBA rectangle. Each destination pixel is inverse-mapped into the source and
 * bilinearly sampled.
 *
 * @param {{data:Uint8ClampedArray|Uint8Array,width:number,height:number}} src
 * @param {Array<{x:number,y:number}>} quad [tl, tr, br, bl]
 * @param {{ outWidth?: number, outHeight?: number, outLongSide?: number }} [opts]
 * @returns {{data:Uint8ClampedArray,width:number,height:number}}
 */
export function warpPerspective(src, quad, opts = {}) {
  const size =
    opts.outWidth && opts.outHeight
      ? { width: opts.outWidth, height: opts.outHeight }
      : straightenedSize(quad, opts.outLongSide ?? 1000)
  const { width: W, height: H } = size
  const dstPts = [
    { x: 0, y: 0 },
    { x: W, y: 0 },
    { x: W, y: H },
    { x: 0, y: H },
  ]
  // destination -> source (the inverse map we sample with)
  const inv = solveHomography(dstPts, quad)
  const out = new Uint8ClampedArray(W * H * 4)
  const px = [0, 0, 0, 0]
  let o = 0
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const w = inv.g * x + inv.h * y + 1
      const iw = w === 0 ? 0 : 1 / w
      const sx = (inv.a * x + inv.b * y + inv.c) * iw
      const sy = (inv.d * x + inv.e * y + inv.f) * iw
      sampleBilinear(src, sx, sy, px)
      out[o++] = px[0]
      out[o++] = px[1]
      out[o++] = px[2]
      out[o++] = px[3]
    }
  }
  return { data: out, width: W, height: H }
}

export default { solveHomography, applyHomography, invertHomography, sampleBilinear, warpPerspective }
