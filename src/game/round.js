// Pure round state: the 60-second drill timer and the breath meter.
// No Three.js, no DOM — the game loop feeds it smoke and crouch state.

import { CROUCH, ROUND } from './constants.js'

/**
 * status is 'playing' until the round ends:
 *   'won'  — the player reached an exit
 *   'lost' — burned, out of breath, or out of time
 * endReason (read-only) says why: 'reached-exit' | 'burned' | 'no-breath' | 'time-up'.
 */
export class Round {
  constructor() {
    this.reset()
  }

  reset() {
    this.timeLeft = ROUND.duration
    this.breath = 1.0
    this.status = 'playing'
    this.endReason = null
  }

  get elapsed() {
    return ROUND.duration - this.timeLeft
  }

  /**
   * @param dt        seconds since the last frame
   * @param smoke     local smoke concentration (0..1) in the player's cell
   * @param crouching true while the player is crouched — smoke rises, so the
   *                  air is clearer and breath lasts longer
   * @param burned    true when the player is standing in a burning cell
   *                  (optional; existing callers that omit it are unchanged)
   */
  update(dt, { smoke = 0, crouching = false, burned = false } = {}) {
    if (this.status !== 'playing') return

    if (burned) {
      this.status = 'lost'
      this.endReason = 'burned'
      return
    }

    this.timeLeft = Math.max(0, this.timeLeft - dt)

    if (smoke > ROUND.smokeThreshold) {
      const drain = ROUND.breathDrain * (crouching ? CROUCH.breathDrainFactor : 1)
      this.breath = Math.max(0, this.breath - drain * dt)
    } else {
      this.breath = Math.min(1, this.breath + ROUND.breathRecovery * dt)
    }

    if (this.breath <= 0) {
      this.status = 'lost'
      this.endReason = 'no-breath'
    } else if (this.timeLeft <= 0) {
      this.status = 'lost'
      this.endReason = 'time-up'
    }
  }

  /** Call when the player stands in an exit cell. */
  reachExit() {
    if (this.status === 'playing') {
      this.status = 'won'
      this.endReason = 'reached-exit'
    }
  }
}
