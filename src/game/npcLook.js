// Pure NPC look helpers (no Three.js, no DOM): deterministic seeded appearance
// (body build, skin, hair, clothes, accessories) and speech-bubble text layout
// (word wrapping + measured bubble box so text is never clipped).
// Node-testable. Rendering lives in npcVisuals.js; pose math in npcPose.js.

import { NPC } from './constants.js'

function hashString(str) {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function mulberry32(a) {
  let state = a >>> 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const pick = (arr, r) => arr[Math.min(arr.length - 1, Math.floor(r * arr.length))]
const lerp = (a, b, t) => a + (b - a) * t

/**
 * Deterministic appearance for one person, seeded by spec.rngSeed.
 * Returns a plain object; every field is a hex number or a small string/enum.
 * The rng call order is fixed, so the same seed always gives the same person.
 */
export function generateAppearance(seed, opts = {}) {
  const A = NPC.appearance
  const role = opts.role ?? 'coworker'
  const rng = mulberry32((hashString(`look:${seed}`) ^ A.seed) >>> 0)

  const heightScale = lerp(A.heights[0], A.heights[1], rng())
  const buildScale = lerp(A.builds[0], A.builds[1], rng())
  const skin = pick(A.skinTones, rng())
  const hairStyle = pick(A.hairStyles, rng())
  const hairColor = pick(A.hairColors, rng())
  const headwearColor = pick(A.scarfColors, rng())
  const shirtStyle = role === 'warden' ? 'long' : pick(A.shirtStyles, rng())
  const shirtColor = opts.shirt ?? pick(NPC.shirts, rng())
  // helper (wheelchair) and warden always wear trousers so the silhouette reads cleanly
  const trouserStyle = role === 'warden' || role === 'helper' ? 'trousers' : pick(A.trouserStyles, rng())
  const trouserColor = pick(A.trouserColors, rng())
  const skirtColor = pick(A.skirtColors, rng())
  const shoeColor = pick(A.shoeColors, rng())

  const glasses = rng() < A.accessoryChance.glasses
  const lanyard = rng() < A.accessoryChance.lanyard
  const backpack = rng() < A.accessoryChance.backpack
  const shoulderBag = !backpack && rng() < A.accessoryChance.shoulderBag
  const bagColor = pick(A.bagColors, rng())
  const carriesBag = role !== 'doubter' && role !== 'helper' && role !== 'warden' && rng() < A.carryChance

  const covered = hairStyle === 'scarf' || hairStyle === 'turban'
  return {
    seed,
    heightScale,
    buildScale,
    skin,
    hairStyle,
    hairColor: covered ? headwearColor : hairColor,
    shirtStyle,
    shirtColor,
    trouserStyle,
    trouserColor,
    skirtColor,
    shoeColor,
    glasses,
    lanyardColor: pick(A.lanyardColors, rng()),
    lanyard,
    backpack,
    shoulderBag,
    bagColor,
    carriesBag,
    // derived face colours (precomputed so no per-frame colour math)
    noseColor: shade(skin, 0.82),
    mouthColor: A.mouthColor,
    eyeColor: A.eyeColor,
    browColor: covered ? headwearColor : hairColor,
  }
}

/** Darken a 0xRRGGBB colour by a factor (pure). */
export function shade(hex, f) {
  const r = Math.min(255, Math.round(((hex >> 16) & 255) * f))
  const g = Math.min(255, Math.round(((hex >> 8) & 255) * f))
  const b = Math.min(255, Math.round((hex & 255) * f))
  return (r << 16) | (g << 8) | b
}

// ---------------------------------------------------------------------------
// speech-bubble text layout (pure; `measure(text)` returns px width)
// ---------------------------------------------------------------------------

/**
 * Greedy word wrap to maxWidth px. Words wider than maxWidth are broken by
 * character so nothing is ever cropped. Returns an array of lines (always ≥ 1).
 */
export function wrapText(text, maxWidth, measure) {
  const words = String(text ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (words.length === 0) return ['']
  const lines = []
  let line = ''
  const pushLine = () => {
    if (line) lines.push(line)
    line = ''
  }
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word
    if (measure(candidate) <= maxWidth) {
      line = candidate
      continue
    }
    pushLine()
    if (measure(word) <= maxWidth) {
      line = word
      continue
    }
    // single word too wide: break it by character
    let chunk = ''
    for (const ch of word) {
      if (chunk && measure(chunk + ch) > maxWidth) {
        lines.push(chunk)
        chunk = ch
      } else {
        chunk += ch
      }
    }
    line = chunk
  }
  pushLine()
  return lines.length ? lines : ['']
}

/**
 * Measure + lay out a speech bubble. All sizes come from NPC.bubble unless
 * overridden in `opts`. Returns { lines, lineWidths, textWidth, boxW, boxH,
 * width, height, fontSize, lineHeight, padX, padY, radius, tail }.
 */
export function layoutBubble(text, measure, opts = {}) {
  const B = { ...NPC.bubble, ...opts }
  const lines = wrapText(text, B.maxTextWidth, measure)
  const lineWidths = lines.map((l) => measure(l))
  const textWidth = Math.max(0, ...lineWidths)
  const boxW = Math.min(B.atlasCellW - B.edgePad * 2, Math.ceil(textWidth + B.padX * 2))
  const boxH = Math.ceil(lines.length * B.lineHeight + B.padY * 2)
  return {
    lines,
    lineWidths,
    textWidth,
    boxW,
    boxH,
    width: boxW,
    height: boxH + B.tail,
    fontSize: B.fontSize,
    lineHeight: B.lineHeight,
    padX: B.padX,
    padY: B.padY,
    radius: B.radius,
    tail: B.tail,
  }
}

/** True when a laid-out bubble fits inside one atlas cell (never cropped). */
export function bubbleFits(layout, opts = {}) {
  const B = { ...NPC.bubble, ...opts }
  return (
    layout.boxW <= B.atlasCellW - B.edgePad * 2 &&
    layout.boxH + B.tail <= B.atlasCellH - B.edgePad
  )
}
