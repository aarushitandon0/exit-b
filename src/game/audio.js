// Synthesised sound for Exit B (stage 1 of the polish pack). No audio files:
// every sound is built from oscillators and one shared white-noise buffer with
// the Web Audio API. All numbers live in the SOUND block in constants.js.
//
// One AudioContext is created and resumed on the first user gesture (the
// browser blocks audio before that). A tiny persistent graph (alarm, crackle
// loop, wind, siren, briefing drone, smoke low-pass, master + limiter) is
// reused; one-shot voices (footsteps, pops, taps, ...) are capped at
// SOUND.maxVoices and disconnected when they finish. Everything is silent on
// the landing page, while paused, or when muted (M; saved in localStorage).
//
// The module is safe to import in Node (all browser work is guarded), and the
// pure helpers at the top are unit-tested in tests/audio.test.mjs.

import { REALISM, SOUND } from './constants.js'

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const clamp01 = (v) => clamp(v, 0, 1)

// ---- pure helpers (node-testable) -----------------------------------------

/** Stereo pan (-1 left .. 1 right) for a world point seen from (px,pz,yaw). */
export function panFor(px, pz, yaw, tx, tz, scale = 1) {
  const dx = tx - px
  const dz = tz - pz
  const dist = Math.hypot(dx, dz)
  if (dist < 1e-4) return 0
  // player's right vector for yaw (forward = (-sin yaw, -cos yaw))
  const rightX = Math.cos(yaw)
  const rightZ = -Math.sin(yaw)
  const side = (dx * rightX + dz * rightZ) / dist
  return clamp(side * scale, -1, 1)
}

/** 0..1 closeness of fire at `dist` cells (1 at the fire, 0 at radius). */
export function fireProximity(dist, radius = SOUND.crackle.radius) {
  if (!Number.isFinite(dist) || dist >= radius) return 0
  return clamp01(1 - Math.max(0, dist) / radius)
}

/** Step stride in cells for the current stance. */
export function stepStride(crouching) {
  return crouching ? SOUND.footstep.crouchStrideCells : SOUND.footstep.strideCells
}

/** Low-pass cutoff (Hz) for the whole mix from smoke muffle 0..1. */
export function muffleCutoff(muffle) {
  const m = clamp01(muffle)
  const M = SOUND.muffle
  // exponential sweep sounds more natural than linear
  return M.cutoffNormal * Math.pow(M.cutoffSmoke / M.cutoffNormal, m)
}

/** 0..1 how urgent the low-breath body reactions are (0 at/above threshold). */
export function breathUrgency(breath) {
  const T = SOUND.breath.threshold
  if (!(breath < T)) return 0
  return clamp01((T - breath) / T)
}

/** Pick a random gap between pops for a given fire proximity (0..1). */
export function cracklePopGap(proximity, rng = Math.random) {
  const C = SOUND.crackle
  const p = clamp01(proximity)
  const gap = C.popMaxGap + (C.popMinGap - C.popMaxGap) * p
  return gap * (0.6 + rng() * 0.8)
}

/**
 * Realism alarm pattern (V1): three short bursts, then a pause, repeating.
 * `phase` is seconds into the alarm; returns 1 while a burst sounds, else 0.
 */
export function alarmBurstEnvelope(phase) {
  const A = REALISM.audio.alarm
  const cycle =
    A.bursts * A.burstSeconds + (A.bursts - 1) * A.gapSeconds + A.pauseSeconds
  const p = ((phase % cycle) + cycle) % cycle
  const period = A.burstSeconds + A.gapSeconds
  for (let i = 0; i < A.bursts; i++) {
    const start = i * period
    if (p >= start && p < start + A.burstSeconds) return 1
  }
  return 0
}

/**
 * Realism alarm gain + low-pass cutoff from the nearest sounder distance
 * (cells), closed doors crossed and outdoor amount (0..1). Far and muffled
 * through closed doors, using the existing alarm filter/gain nodes.
 */
export function alarmToneParams(dist = 0, closedDoors = 0, outdoor = 0) {
  const A = REALISM.audio.alarm
  const S = SOUND.alarm
  const far = clamp01((Number.isFinite(dist) ? Math.max(0, dist) : A.audibleDistance) / A.audibleDistance)
  const doors = Math.min(A.maxDoors, Math.max(0, closedDoors | 0))
  const o = clamp01(outdoor)
  const base = S.indoorCutoff * Math.pow(A.farCutoffRatio, far) * Math.pow(A.doorCutoffRatio, doors)
  const cutoff = Math.max(80, base * (1 - o) + S.outdoorCutoff * 0.7 * o)
  const gain =
    A.gain *
    (1 - (1 - A.farGainFactor) * far) *
    Math.pow(A.doorGainFactor, doors) *
    (1 + (S.outdoorGain - 1) * o)
  return { cutoff, gain }
}

// ---- browser audio engine -------------------------------------------------

const isBrowser = typeof window !== 'undefined'

let ctx = null
let graph = null // persistent nodes
let noiseBuffer = null
let activeVoices = 0
let voiceSeq = 0
let gestureBound = false

let muted = false
let active = false // false on the landing page / after unmount
let paused = false
let phase = 'idle' // 'briefing' | 'playing' | 'result' | 'idle'

let alarmOn = false
let alarmTimer = 0
let alarmHigh = false
let realismOn = REALISM.defaultOn // V1 realism effects (alarm pattern, hiss)
let alarmCycle = 0 // seconds into the realism three-burst alarm cycle

let stepDist = 0
let popTimer = 0.4
let heartTimer = 0
let breatheTimer = 0
let audioHookRef = 0 // smoke.js audioHook.muffle mirrored by Game (setMuffle)

// stats for the CPU-impact report
const stats = {
  created: 0, // AudioContexts created (should stay 1)
  voicesNow: 0,
  voicesPeak: 0,
  voicesTotal: 0,
  updateMs: 0,
  updateCalls: 0,
}

const muteListeners = new Set()

function readMuted() {
  try {
    if (isBrowser) return window.localStorage.getItem(SOUND.storageKey) === '1'
  } catch {
    // storage can be unavailable (private mode) — default to unmuted
  }
  return false
}
function writeMuted(v) {
  try {
    if (isBrowser) window.localStorage.setItem(SOUND.storageKey, v ? '1' : '0')
  } catch {
    // ignore storage failures
  }
}

function ensureGraph() {
  if (ctx || !isBrowser) return false
  const AC = window.AudioContext || window.webkitAudioContext
  if (!AC) return false
  try {
    ctx = new AC()
  } catch {
    ctx = null
    return false
  }
  stats.created += 1

  // shared white-noise buffer
  const len = Math.max(1, Math.floor(ctx.sampleRate * SOUND.noiseSeconds))
  noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate)
  const data = noiseBuffer.getChannelData(0)
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1

  // mix -> smoke low-pass -> master -> limiter -> destination
  const mix = ctx.createGain()
  mix.gain.value = 1
  const muffle = ctx.createBiquadFilter()
  muffle.type = 'lowpass'
  muffle.frequency.value = SOUND.muffle.cutoffNormal
  muffle.Q.value = 0.6
  const master = ctx.createGain()
  master.gain.value = 0
  const comp = ctx.createDynamicsCompressor()
  comp.threshold.value = SOUND.compressor.threshold
  comp.knee.value = SOUND.compressor.knee
  comp.ratio.value = SOUND.compressor.ratio
  comp.attack.value = SOUND.compressor.attack
  comp.release.value = SOUND.compressor.release
  mix.connect(muffle)
  muffle.connect(master)
  master.connect(comp)
  comp.connect(ctx.destination)

  const panNode = (pan = 0) => {
    if (typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner()
      p.pan.value = clamp(pan, -1, 1)
      return p
    }
    const g = ctx.createGain()
    g.gain.value = 1
    return g
  }

  // ---- persistent nodes ---------------------------------------------------
  const noiseLoop = (filterType, freq, q) => {
    const src = ctx.createBufferSource()
    src.buffer = noiseBuffer
    src.loop = true
    const f = ctx.createBiquadFilter()
    f.type = filterType
    f.frequency.value = freq
    f.Q.value = q
    const g = ctx.createGain()
    g.gain.value = 0
    src.connect(f)
    f.connect(g)
    g.connect(mix)
    src.start(0)
    return { src, filter: f, gain: g }
  }

  // alarm: triangle oscillator through its own low-pass
  const alarmOsc = ctx.createOscillator()
  alarmOsc.type = realismOn ? REALISM.audio.alarm.type : SOUND.alarm.type
  alarmOsc.frequency.value = realismOn ? REALISM.audio.alarm.freq : SOUND.alarm.toneA
  const alarmFilter = ctx.createBiquadFilter()
  alarmFilter.type = 'lowpass'
  alarmFilter.frequency.value = SOUND.alarm.indoorCutoff
  alarmFilter.Q.value = 0.7
  const alarmGain = ctx.createGain()
  alarmGain.gain.value = 0
  alarmOsc.connect(alarmFilter)
  alarmFilter.connect(alarmGain)
  alarmGain.connect(mix)
  alarmOsc.start(0)

  // fire crackle: looping noise -> band-pass -> gain -> pan
  const crackleSrc = ctx.createBufferSource()
  crackleSrc.buffer = noiseBuffer
  crackleSrc.loop = true
  const crackleFilter = ctx.createBiquadFilter()
  crackleFilter.type = 'lowpass'
  crackleFilter.frequency.value = SOUND.crackle.cutoffFar
  crackleFilter.Q.value = 0.6
  const crackleGain = ctx.createGain()
  crackleGain.gain.value = 0
  const cracklePan = panNode(0)
  crackleSrc.connect(crackleFilter)
  crackleFilter.connect(crackleGain)
  crackleGain.connect(cracklePan)
  cracklePan.connect(mix)
  crackleSrc.start(0)

  // wind: looping low-passed noise
  const wind = noiseLoop('lowpass', SOUND.ambience.windCutoff, SOUND.ambience.windQ)

  // sprinkler spray hiss: looping band-passed noise (realism, V1)
  const sprinklerHiss = noiseLoop(
    'bandpass',
    REALISM.audio.sprinkler.hissFreq,
    REALISM.audio.sprinkler.hissQ,
  )

  // distant siren: triangle oscillator through low-pass
  const sirenOsc = ctx.createOscillator()
  sirenOsc.type = SOUND.ambience.sirenType
  sirenOsc.frequency.value = SOUND.ambience.sirenMinHz
  const sirenFilter = ctx.createBiquadFilter()
  sirenFilter.type = 'lowpass'
  sirenFilter.frequency.value = SOUND.ambience.sirenCutoff
  const sirenGain = ctx.createGain()
  sirenGain.gain.value = 0
  sirenOsc.connect(sirenFilter)
  sirenFilter.connect(sirenGain)
  sirenGain.connect(mix)
  sirenOsc.start(0)

  // briefing drone: two low sines through a low-pass
  const droneGain = ctx.createGain()
  droneGain.gain.value = 0
  const droneFilter = ctx.createBiquadFilter()
  droneFilter.type = 'lowpass'
  droneFilter.frequency.value = SOUND.briefing.droneCutoff
  const droneA = ctx.createOscillator()
  droneA.type = 'sine'
  droneA.frequency.value = SOUND.briefing.droneHzA
  const droneB = ctx.createOscillator()
  droneB.type = 'sine'
  droneB.frequency.value = SOUND.briefing.droneHzB
  droneA.connect(droneFilter)
  droneB.connect(droneFilter)
  droneFilter.connect(droneGain)
  droneGain.connect(mix)
  droneA.start(0)
  droneB.start(0)

  graph = {
    mix,
    muffle,
    master,
    alarm: { osc: alarmOsc, filter: alarmFilter, gain: alarmGain },
    crackle: { src: crackleSrc, filter: crackleFilter, gain: crackleGain, pan: cracklePan },
    wind,
    sprinklerHiss,
    siren: { osc: sirenOsc, filter: sirenFilter, gain: sirenGain },
    drone: { gain: droneGain },
    panNode,
  }
  return true
}

function setParam(param, value, tc = SOUND.smoothing) {
  if (!ctx || !param) return
  const t = ctx.currentTime
  try {
    param.setTargetAtTime(value, t, tc)
  } catch {
    param.value = value
  }
}

/** Create/resume the AudioContext. Call from a user gesture. */
function unlock() {
  if (!isBrowser) return
  if (!ensureGraph()) return
  if (ctx.state === 'suspended') ctx.resume().catch(() => {})
}

function applyGate() {
  if (!graph) return
  const on = active && !paused && !muted
  setParam(graph.master.gain, on ? SOUND.masterVolume : 0, 0.04)
}

// ---- one-shot voices (capped) ---------------------------------------------

function canVoice() {
  return Boolean(ctx && graph) && activeVoices < SOUND.maxVoices
}

function releaseVoice(nodes, sources) {
  for (const s of sources) {
    try {
      s.onended = null
      s.stop()
    } catch {
      // already stopped
    }
  }
  for (const n of nodes) {
    try {
      n.disconnect()
    } catch {
      // ignore
    }
  }
}

function trackVoice(sources, nodes) {
  activeVoices += 1
  stats.voicesNow = activeVoices
  stats.voicesTotal += 1
  if (activeVoices > stats.voicesPeak) stats.voicesPeak = activeVoices
  const main = sources[0]
  const done = () => {
    activeVoices = Math.max(0, activeVoices - 1)
    stats.voicesNow = activeVoices
    for (const n of nodes) {
      try {
        n.disconnect()
      } catch {
        // ignore
      }
    }
  }
  if (main) main.onended = done
  else done()
}

/** Short filtered-noise burst (footstep, rustle, cough, pop, slam noise...). */
function noiseBurst({
  duration,
  gain,
  type = 'bandpass',
  freq = 1000,
  freqEnd = null,
  q = 1,
  pan = 0,
  attack = 0.004,
  offset = null,
}) {
  if (!canVoice() || !noiseBuffer) return
  const t = ctx.currentTime
  const src = ctx.createBufferSource()
  src.buffer = noiseBuffer
  const f = ctx.createBiquadFilter()
  f.type = type
  f.frequency.setValueAtTime(freq, t)
  if (freqEnd) f.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + duration)
  f.Q.value = q
  const g = ctx.createGain()
  g.gain.setValueAtTime(0.0001, t)
  g.gain.linearRampToValueAtTime(Math.max(0.0002, gain), t + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, t + duration)
  const p = graph.panNode(pan)
  src.connect(f)
  f.connect(g)
  g.connect(p)
  p.connect(graph.mix)
  src.start(t, offset ?? Math.random() * Math.max(0, SOUND.noiseSeconds - duration - 0.05))
  src.stop(t + duration + 0.05)
  trackVoice([src], [src, f, g, p])
}

/** Short oscillator tone (dings, thumps, taps, chord notes, fail sweep). */
function tone({
  type = 'sine',
  freq,
  freqEnd = null,
  duration,
  gain,
  attack = 0.006,
  pan = 0,
  delay = 0,
  cutoff = null,
}) {
  if (!canVoice()) return
  const t = ctx.currentTime + delay
  const osc = ctx.createOscillator()
  osc.type = type
  osc.frequency.setValueAtTime(Math.max(20, freq), t)
  if (freqEnd) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + duration)
  const g = ctx.createGain()
  g.gain.setValueAtTime(0.0001, t)
  g.gain.linearRampToValueAtTime(Math.max(0.0002, gain), t + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, t + duration)
  const nodes = [osc, g]
  let head = osc
  if (cutoff) {
    const f = ctx.createBiquadFilter()
    f.type = 'lowpass'
    f.frequency.value = cutoff
    head.connect(f)
    head = f
    nodes.push(f)
  }
  head.connect(g)
  let tail = g
  if (pan !== 0) {
    const p = graph.panNode(pan)
    g.connect(p)
    tail = p
    nodes.push(p)
  }
  tail.connect(graph.mix)
  osc.start(t)
  osc.stop(t + duration + 0.05)
  trackVoice([osc], nodes)
}

// ---- public event sounds --------------------------------------------------

function doorFeel(pan = 0) {
  const D = SOUND.door
  tone({ type: 'triangle', freq: D.tapFreq, freqEnd: D.tapFreqEnd, duration: D.tapSeconds, gain: D.tapGain, pan })
  noiseBurst({ duration: 0.03, gain: D.tapGain * 0.4, freq: 900, q: 1.2, pan })
}

function doorOpen(pan = 0) {
  const D = SOUND.door
  tone({
    type: 'sawtooth',
    freq: D.creakFreq,
    freqEnd: D.creakFreqEnd,
    duration: D.creakSeconds,
    gain: D.creakGain,
    attack: 0.03,
    pan,
    cutoff: D.creakCutoff,
  })
  noiseBurst({ duration: 0.22, gain: D.creakGain * 0.5, freq: 520, freqEnd: 300, q: 1, pan })
}

function doorClose(pan = 0) {
  const D = SOUND.door
  tone({ type: 'sine', freq: D.slamFreq, freqEnd: D.slamFreqEnd, duration: D.slamSeconds, gain: D.slamGain, pan })
  noiseBurst({ duration: 0.12, gain: D.slamNoiseGain, type: 'lowpass', freq: D.slamNoiseFreq, q: 0.6, pan })
}

function liftDing(pan = 0) {
  const L = SOUND.lift
  tone({ type: 'sine', freq: L.dingFreqA, duration: L.dingSeconds, gain: L.dingGain, pan })
  tone({ type: 'sine', freq: L.dingFreqB, duration: L.dingSeconds, gain: L.dingGain, pan, delay: L.dingGap })
}

function liftDoors(pan = 0) {
  const L = SOUND.lift
  noiseBurst({
    duration: L.slideSeconds,
    gain: L.slideGain,
    freq: L.slideFreq,
    freqEnd: L.slideFreqEnd,
    q: L.slideQ,
    attack: 0.08,
    pan,
  })
}

function grab() {
  const G = SOUND.grab
  noiseBurst({ duration: G.duration, gain: G.gain, freq: G.freq, q: G.q })
  noiseBurst({ duration: G.duration * 0.7, gain: G.gain * 0.7, freq: G.freq * 0.75, q: G.q, offset: 0.1 })
}

function shout() {
  const S = SOUND.shout
  tone({ type: 'triangle', freq: S.freq, freqEnd: S.freqEnd, duration: S.seconds, gain: S.gain, attack: 0.01, pan: S.pan })
  noiseBurst({ duration: S.seconds * 0.6, gain: S.noiseGain, freq: S.noiseFreq, q: 1.5, pan: S.pan })
}

function cough() {
  const C = SOUND.cough
  noiseBurst({ duration: C.duration, gain: C.gain, freq: C.freq, q: C.q, pan: C.pan, attack: 0.015 })
}

function uiTick() {
  if (!active || paused) return
  const U = SOUND.ui
  tone({ type: 'sine', freq: U.freq, duration: U.seconds, gain: U.gain, attack: 0.002 })
}

// V1 realism cues: soft click + hum drop when a zone loses normal power, and a
// short hiss burst when a sprinkler head opens.
function powerCut(pan = 0) {
  const P = REALISM.audio.powerCut
  noiseBurst({ duration: P.clickSeconds, gain: P.clickGain, freq: P.clickFreq, q: 1.2, pan, attack: 0.002 })
  tone({
    type: 'sine',
    freq: P.humFrom,
    freqEnd: P.humTo,
    duration: P.humSeconds,
    gain: P.humGain,
    attack: 0.02,
    pan,
  })
}

function sprinklerStart(pan = 0) {
  const H = REALISM.audio.sprinkler
  noiseBurst({
    duration: H.startSeconds,
    gain: H.startGain,
    freq: H.hissFreq,
    q: H.hissQ,
    pan,
    attack: 0.04,
  })
}

function footstep({ crouching = false, outdoor = false } = {}) {
  const F = SOUND.footstep
  noiseBurst({
    duration: F.duration,
    gain: F.gain * (crouching ? F.crouchGain : 1) * (outdoor ? F.outdoorGain : 1),
    type: 'lowpass',
    freq: outdoor ? F.freqOutdoor : F.freqIndoor,
    q: F.q,
    pan: (Math.random() - 0.5) * 0.2,
  })
}

// ---- lifecycle ------------------------------------------------------------

function setActive(v) {
  active = Boolean(v)
  if (!active) {
    alarmOn = false
    phase = 'idle'
  }
  applyGate()
}

function setPaused(v) {
  paused = Boolean(v)
  applyGate()
}

function setMuted(v, persist = true) {
  muted = Boolean(v)
  if (persist) writeMuted(muted)
  applyGate()
  for (const fn of muteListeners) fn(muted)
}

function toggleMute() {
  setMuted(!muted)
  return muted
}

function startBriefing() {
  phase = 'briefing'
  alarmOn = false
  stepDist = 0
  applyGate()
}

function endBriefing() {
  phase = 'playing'
  alarmOn = true
  alarmTimer = 0
  alarmCycle = 0
  applyGate()
}

/** Toggle V1 realism effects (three-burst alarm pattern, muffling, hiss). */
function setRealism(v) {
  realismOn = Boolean(v)
  if (!realismOn) alarmCycle = 0
}

function stopAlarm() {
  alarmOn = false
}

function resetRound() {
  alarmOn = false
  alarmTimer = 0
  alarmHigh = false
  alarmCycle = 0
  stepDist = 0
  popTimer = 0.4
  heartTimer = 0
  breatheTimer = 0
  phase = 'briefing'
  if (graph) {
    setParam(graph.alarm.gain.gain, 0, 0.05)
    setParam(graph.crackle.gain.gain, 0, 0.08)
    setParam(graph.wind.gain.gain, 0, 0.1)
    setParam(graph.siren.gain.gain, 0, 0.1)
    setParam(graph.sprinklerHiss.gain.gain, 0, 0.1)
  }
}

/** Result stinger: calm chord on ESCAPED, descending tone on FAILED. */
function playOutcome(won) {
  phase = 'result'
  alarmOn = false
  if (graph) {
    setParam(graph.alarm.gain.gain, 0, 0.05)
    setParam(graph.crackle.gain.gain, 0, 0.08)
    setParam(graph.wind.gain.gain, 0, 0.1)
    setParam(graph.siren.gain.gain, 0, 0.1)
    setParam(graph.sprinklerHiss.gain.gain, 0, 0.1)
  }
  if (!ctx || !active) return
  const O = SOUND.outcome
  if (won) {
    for (let i = 0; i < O.chordNotes.length; i++) {
      const f = O.chordNotes[i]
      tone({
        type: 'sine',
        freq: f,
        duration: O.chordRelease + O.chordAttack,
        gain: O.chordGain,
        attack: O.chordAttack,
        delay: i * O.chordStagger,
      })
    }
  } else {
    tone({
      type: O.failType,
      freq: O.failFrom,
      freqEnd: O.failTo,
      duration: O.failSeconds,
      gain: O.failGain,
      attack: 0.02,
      cutoff: 1200,
    })
  }
}

/**
 * Per-frame update. `s` may be null (briefing / paused / result): only the
 * persistent envelope is smoothed. When playing, Game passes:
 * { phase, elapsed, x, z, yaw, speed, crouching, outdoor, fireDist, fireX, fireZ, breath, exposure }
 */
function update(dt, s = null) {
  if (!ctx || !graph) return
  const t0 = typeof performance !== 'undefined' ? performance.now() : 0
  const A = graph
  const playing = phase === 'playing' && !paused && active && !muted

  // smoke muffle (from smoke.js audioHook.muffle) + outdoor slightly damped
  const muffleAmt = clamp01(typeof audioHookRef === 'number' ? audioHookRef : 0)
  setParam(A.muffle.frequency, muffleCutoff(muffleAmt), 0.06)

  // briefing drone
  const droneTarget = phase === 'briefing' && active && !paused && !muted ? SOUND.briefing.droneGain : 0
  setParam(A.drone.gain.gain, droneTarget, 0.25)

  if (!playing || !s) {
    // fade continuous loops when not playing
    setParam(A.alarm.gain.gain, 0, 0.08)
    setParam(A.crackle.gain.gain, 0, 0.1)
    setParam(A.wind.gain.gain, 0, 0.15)
    setParam(A.siren.gain.gain, 0, 0.15)
    setParam(A.sprinklerHiss.gain.gain, 0, 0.12)
    stats.updateMs += (typeof performance !== 'undefined' ? performance.now() : 0) - t0
    stats.updateCalls += 1
    return
  }

  const outdoor = clamp01(s.outdoor ?? 0)

  // ---- alarm ---------------------------------------------------------------
  if (alarmOn) {
    const AL = SOUND.alarm
    if (realismOn) {
      // V1: three short bursts then a pause, muffled by distance and closed
      // doors (Game passes the nearest sounder distance + closed door count)
      alarmCycle += dt
      const RA = REALISM.audio.alarm
      const env = alarmBurstEnvelope(alarmCycle)
      try {
        A.alarm.osc.frequency.setTargetAtTime(RA.freq, ctx.currentTime, 0.01)
      } catch {
        // ignore
      }
      const p = alarmToneParams(s.alarmDist ?? 0, s.alarmDoors ?? 0, outdoor)
      setParam(A.alarm.gain.gain, p.gain * env, env > 0.5 ? 0.012 : 0.02)
      setParam(A.alarm.filter.frequency, p.cutoff, 0.1)
    } else {
      // original two-tone loop, muffled once outside
      alarmTimer += dt
      if (alarmTimer >= AL.toneSeconds) {
        alarmTimer -= AL.toneSeconds
        alarmHigh = !alarmHigh
        try {
          A.alarm.osc.frequency.setTargetAtTime(alarmHigh ? AL.toneB : AL.toneA, ctx.currentTime, 0.01)
        } catch {
          // ignore
        }
      }
      setParam(A.alarm.gain.gain, AL.gain * (1 + (AL.outdoorGain - 1) * outdoor), 0.06)
      setParam(A.alarm.filter.frequency, AL.indoorCutoff + (AL.outdoorCutoff - AL.indoorCutoff) * outdoor, 0.1)
    }
  } else {
    setParam(A.alarm.gain.gain, 0, 0.06)
  }

  // ---- sprinkler hiss: louder near an active head (V1) ---------------------
  const sprinklerProx = realismOn ? clamp01(s.sprinklerProx ?? 0) : 0
  setParam(A.sprinklerHiss.gain.gain, REALISM.audio.sprinkler.hissGain * sprinklerProx, 0.12)

  // ---- fire crackle: louder / brighter / panned toward the nearest fire ----
  const C = SOUND.crackle
  const prox = fireProximity(s.fireDist ?? Infinity, C.radius)
  setParam(A.crackle.gain.gain, C.gainMax * prox, 0.1)
  setParam(A.crackle.filter.frequency, C.cutoffFar + (C.cutoffNear - C.cutoffFar) * prox, 0.12)
  let firePan = 0
  if (s.fireX !== undefined && s.fireZ !== undefined) {
    firePan = panFor(s.x, s.z, s.yaw, s.fireX, s.fireZ, C.panScale)
  }
  setParam(A.crackle.pan.pan, firePan, 0.12)
  if (prox > 0.03) {
    popTimer -= dt
    if (popTimer <= 0) {
      popTimer = cracklePopGap(prox)
      const freq = C.popFreqMin + Math.random() * (C.popFreqMax - C.popFreqMin)
      noiseBurst({
        duration: C.popDuration,
        gain: C.popGain * (0.4 + 0.6 * prox),
        freq,
        q: C.popQ,
        pan: firePan,
        attack: 0.002,
      })
    }
  }

  // ---- outdoor night ambience: wind + distant siren ------------------------
  const AM = SOUND.ambience
  setParam(A.wind.gain.gain, AM.windGain * outdoor, 0.2)
  setParam(A.siren.gain.gain, AM.sirenGain * outdoor, 0.3)
  if (outdoor > 0.01) {
    const cyc = (s.elapsed ?? 0) / AM.sirenPeriod
    const wave = 0.5 + 0.5 * Math.sin(cyc * Math.PI * 2)
    const f = AM.sirenMinHz + (AM.sirenMaxHz - AM.sirenMinHz) * wave
    try {
      A.siren.osc.frequency.setTargetAtTime(f, ctx.currentTime, 0.15)
    } catch {
      // ignore
    }
  }

  // ---- footsteps: distance-based cadence tied to walking speed -------------
  const speed = Math.abs(s.speed ?? 0)
  if (speed > 0.05) {
    stepDist += speed * dt
    const stride = stepStride(Boolean(s.crouching))
    if (stepDist >= stride) {
      stepDist -= stride
      footstep({ crouching: Boolean(s.crouching), outdoor: outdoor > 0.5 })
    }
  } else {
    stepDist = Math.min(stepDist, stepStride(Boolean(s.crouching)) * 0.9)
  }

  // ---- low breath: heartbeat + fast breathing ------------------------------
  const urg = breathUrgency(s.breath ?? 1)
  if (urg > 0) {
    const B = SOUND.breath
    const beatRate = B.heartbeatMinRate + (B.heartbeatMaxRate - B.heartbeatMinRate) * urg
    heartTimer -= dt
    if (heartTimer <= 0) {
      heartTimer = 1 / beatRate
      tone({ type: 'sine', freq: B.heartbeatHz, duration: B.heartbeatSeconds, gain: B.heartbeatGain, attack: 0.01 })
      tone({
        type: 'sine',
        freq: B.heartbeatHz * 0.9,
        duration: B.heartbeatSeconds * 0.85,
        gain: B.heartbeatGain * 0.7,
        attack: 0.01,
        delay: B.heartbeatGap,
      })
    }
    const breathRate = B.breatheMinRate + (B.breatheMaxRate - B.breatheMinRate) * urg
    breatheTimer -= dt
    if (breatheTimer <= 0) {
      breatheTimer = 1 / breathRate
      noiseBurst({
        duration: B.breatheDuration,
        gain: B.breatheGain,
        freq: B.breatheFreq,
        freqEnd: B.breatheFreq * 0.7,
        q: B.breatheQ,
        attack: 0.05,
      })
    }
  } else {
    heartTimer = 0
    breatheTimer = 0
  }

  stats.updateMs += (typeof performance !== 'undefined' ? performance.now() : 0) - t0
  stats.updateCalls += 1
}

// smoke.js audioHook.muffle is mirrored here by Game each frame (setMuffle)
function setMuffle(v) {
  audioHookRef = clamp01(v)
}

function bindGestures() {
  if (!isBrowser || gestureBound) return
  gestureBound = true
  const onGesture = () => unlock()
  window.addEventListener('pointerdown', onGesture, { capture: true, passive: true })
  window.addEventListener('keydown', onGesture, { capture: true, passive: true })
  window.addEventListener('touchstart', onGesture, { capture: true, passive: true })
  // soft UI tick on button clicks (only while active in the game)
  document.addEventListener(
    'click',
    (e) => {
      const el = e.target && e.target.closest ? e.target.closest('button') : null
      if (el && active && !paused) uiTick()
    },
    true,
  )
}

export const audio = {
  // lifecycle
  unlock,
  bindGestures,
  setActive,
  setPaused,
  startBriefing,
  endBriefing,
  stopAlarm,
  resetRound,
  playOutcome,
  update,
  setMuffle,
  setRealism,
  // state
  isMuted: () => muted,
  setMuted,
  toggleMute,
  onMuteChange(fn) {
    muteListeners.add(fn)
    return () => muteListeners.delete(fn)
  },
  isReady: () => Boolean(ctx),
  getContextState: () => (ctx ? ctx.state : 'none'),
  // events
  footstep,
  doorFeel,
  doorOpen,
  doorClose,
  liftDing,
  liftDoors,
  grab,
  shout,
  cough,
  uiTick,
  powerCut,
  sprinklerStart,
  // helpers/stats
  stats: () => ({ ...stats, activeVoices, peak: stats.voicesPeak, ctxState: ctx ? ctx.state : 'none' }),
  resetStats() {
    stats.voicesPeak = activeVoices
    stats.voicesTotal = 0
    stats.updateMs = 0
    stats.updateCalls = 0
  },
  _debug: () => ({ phase, active, paused, muted, alarmOn, ctx: ctx ? ctx.state : 'none', voices: activeVoices }),
}

// Load the saved mute choice lazily (safe in Node — readMuted checks isBrowser).
muted = readMuted()
