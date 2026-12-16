// Read-only run recorder for the later debrief.
// Samples the player every RESULT.recorder.sampleInterval seconds and keeps
// event timings (alarm start, first movement, time spent crouched/standing in
// smoke, doors touched). No DOM, no Three.js, no UI.
//
// Preallocates every array up front; update() takes positional numbers and
// allocates nothing, so it is safe to call every frame from the game loop.

import { RESULT } from './constants.js'

export function createRunLog() {
  const cap = RESULT.recorder.maxSamples

  // per-sample columns (all length `cap`)
  const time = new Float32Array(cap) // round elapsed seconds
  const x = new Float32Array(cap) // world x, cells
  const z = new Float32Array(cap) // world z, cells
  const stance = new Uint8Array(cap) // 1 = crouched, 0 = standing
  const breath = new Float32Array(cap) // 0..1
  const exposure = new Float32Array(cap) // 0..1 smoke at eye height
  const fireDist = new Float32Array(cap) // metres to nearest burning cell

  const events = {
    alarmStartTime: 0, // round elapsed seconds when the alarm starts (briefing end)
    firstMovementTime: null, // round elapsed seconds of first movement
    preMovementTime: null, // firstMovementTime - alarmStartTime
    secondsCrouchedInSmoke: 0, // seconds crouched with exposure above the smoke threshold
    secondsStandingInSmoke: 0, // seconds standing with exposure above the smoke threshold
    doorsTouched: [], // door ids / cells touched this round (none yet)
  }

  let count = 0 // filled sample slots
  let accum = 0 // seconds since the last recorded sample
  let moved = false

  const reset = () => {
    count = 0
    accum = 0
    moved = false
    events.alarmStartTime = 0
    events.firstMovementTime = null
    events.preMovementTime = null
    events.secondsCrouchedInSmoke = 0
    events.secondsStandingInSmoke = 0
    events.doorsTouched.length = 0
  }

  /** Called when the briefing clears and the round clock starts. */
  const startAlarm = (timeSeconds = 0) => {
    events.alarmStartTime = timeSeconds
  }

  /**
   * Call once per simulated frame while the round is playing.
   * Positional arguments only — no allocation in the hot path.
   */
  const update = (
    dt,
    elapsed,
    px,
    pz,
    crouching,
    breathValue,
    exposureValue,
    nearestFireDist,
    isMoving,
  ) => {
    if (exposureValue > RESULT.recorder.smokeThreshold) {
      if (crouching) events.secondsCrouchedInSmoke += dt
      else events.secondsStandingInSmoke += dt
    }

    if (isMoving && !moved) {
      moved = true
      events.firstMovementTime = elapsed
      events.preMovementTime = elapsed - events.alarmStartTime
    }

    accum += dt
    const interval = RESULT.recorder.sampleInterval
    while (accum >= interval) {
      accum -= interval
      if (count < cap) {
        time[count] = elapsed
        x[count] = px
        z[count] = pz
        stance[count] = crouching ? 1 : 0
        breath[count] = breathValue
        exposure[count] = exposureValue
        fireDist[count] = nearestFireDist
        count += 1
      }
    }
  }

  return {
    reset,
    startAlarm,
    update,
    events,
    arrays: { time, x, z, stance, breath, exposure, fireDist },
    get count() {
      return count
    },
  }
}
