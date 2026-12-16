// Node tests for the synthesised sound helpers (stage 1): pure mixing math and
// the SOUND tunables. Real Web Audio output is browser-only.

import test from 'node:test'
import assert from 'node:assert/strict'
import { SOUND } from '../src/game/constants.js'
import {
  audio,
  panFor,
  fireProximity,
  stepStride,
  muffleCutoff,
  breathUrgency,
  cracklePopGap,
} from '../src/game/audio.js'

test('audio: SOUND tunables are sane (gains quiet, voice cap ~16)', () => {
  assert.ok(SOUND.masterVolume > 0 && SOUND.masterVolume <= 0.8)
  assert.ok(SOUND.maxVoices >= 12 && SOUND.maxVoices <= 20)
  assert.ok(SOUND.alarm.gain < 0.2 && SOUND.alarm.outdoorGain < 1)
  assert.ok(SOUND.alarm.outdoorCutoff < SOUND.alarm.indoorCutoff)
  assert.ok(SOUND.muffle.cutoffSmoke < SOUND.muffle.cutoffNormal)
  assert.equal(SOUND.breath.threshold, 0.3)
  assert.ok(SOUND.storageKey.length > 0)
})

test('audio: panFor puts a source on the right, left or centre', () => {
  // yaw 0 faces -Z; right vector is +X
  assert.ok(panFor(0, 0, 0, 5, 0, 1) > 0.9, 'east is right')
  assert.ok(panFor(0, 0, 0, -5, 0, 1) < -0.9, 'west is left')
  assert.ok(Math.abs(panFor(0, 0, 0, 0, -5, 1)) < 1e-6, 'straight ahead is centred')
  // turning 90 degrees left (yaw = +PI/2) makes east straight ahead
  assert.ok(Math.abs(panFor(0, 0, Math.PI / 2, 5, 0, 1)) < 1e-6)
  assert.ok(Math.abs(panFor(0, 0, 0, 0, 0, 1)) === 0, 'same point is centred')
  assert.ok(Math.abs(panFor(0, 0, 0, 5, 0, 0.8)) <= 0.8)
})

test('audio: fireProximity falls from 1 at the fire to 0 at the radius', () => {
  assert.equal(fireProximity(0), 1)
  assert.equal(fireProximity(SOUND.crackle.radius), 0)
  assert.equal(fireProximity(999), 0)
  assert.equal(fireProximity(Infinity), 0)
  const mid = fireProximity(SOUND.crackle.radius / 2)
  assert.ok(mid > 0.4 && mid < 0.6)
})

test('audio: step stride is longer (softer) when crouching', () => {
  assert.ok(stepStride(true) > stepStride(false))
  assert.equal(stepStride(false), SOUND.footstep.strideCells)
})

test('audio: muffleCutoff drops with smoke exposure', () => {
  assert.equal(muffleCutoff(0), SOUND.muffle.cutoffNormal)
  assert.ok(Math.abs(muffleCutoff(1) - SOUND.muffle.cutoffSmoke) < 1e-6)
  const half = muffleCutoff(0.5)
  assert.ok(half < SOUND.muffle.cutoffNormal && half > SOUND.muffle.cutoffSmoke)
  assert.equal(muffleCutoff(5), SOUND.muffle.cutoffSmoke, 'clamped')
})

test('audio: breath urgency starts below 30% and rises to 1 at zero', () => {
  assert.equal(breathUrgency(0.5), 0)
  assert.equal(breathUrgency(0.3), 0)
  assert.equal(breathUrgency(0), 1)
  assert.ok(breathUrgency(0.15) > 0.4 && breathUrgency(0.15) < 0.6)
})

test('audio: crackle pop gap shortens as the fire gets closer', () => {
  const rng = () => 0.5 // deterministic mid value (0.6 + 0.5*0.8 = 1.0)
  assert.ok(Math.abs(cracklePopGap(1, rng) - SOUND.crackle.popMinGap) < 1e-9)
  assert.ok(Math.abs(cracklePopGap(0, rng) - SOUND.crackle.popMaxGap) < 1e-9)
  assert.ok(cracklePopGap(0.8, rng) < cracklePopGap(0.2, rng))
})

test('audio: module is Node-safe (all browser calls are guarded no-ops)', () => {
  audio.unlock()
  audio.bindGestures()
  audio.setActive(true)
  audio.update(0.016, { elapsed: 1, x: 1, z: 1, yaw: 0, speed: 2, breath: 0.2, fireDist: 1 })
  audio.footstep({ crouching: true, outdoor: true })
  audio.doorFeel(0.2)
  audio.doorOpen(-0.3)
  audio.doorClose(0.1)
  audio.liftDing(0)
  audio.liftDoors(0)
  audio.grab()
  audio.shout()
  audio.cough()
  audio.uiTick()
  audio.startBriefing()
  audio.endBriefing()
  audio.playOutcome(true)
  audio.playOutcome(false)
  audio.resetRound()
  audio.setActive(false)
  assert.equal(audio.isReady(), false)
  const before = audio.isMuted()
  audio.toggleMute()
  assert.equal(audio.isMuted(), !before)
  audio.toggleMute()
  assert.equal(audio.isMuted(), before)
  assert.ok(audio.stats().voicesPeak >= 0)
})
