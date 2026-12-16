// Exposure dose, ASET and RSET (mechanics 5). Pure — no DOM, node-testable.
//
// The dose accumulates from the same head-height exposure the breath bar
// already uses (smoke.exposureAt, 0..1): dose += k * exposure * dt. The breath
// bar and round.js are unchanged; the dose is an extra recorded quantity.
//
// ASET = the first time the dose reaches the ASET threshold, or the round time
// limit if it never does. RSET = the round elapsed time when the player reached
// the assembly point (so standing still after the alarm, grabbing belongings
// and helping the coworker are all included). Margin = ASET - RSET.
// Simplified teaching model, not a validated simulation. Tunables in ANALYSIS
// (constants.js).

import { ANALYSIS, ROUND } from './constants.js'

const DOSE = ANALYSIS.dose

/** Live per-frame dose accumulator: call step(dt, exposure) every playing frame. */
export function createDoseTracker() {
  let dose = 0
  return {
    get dose() {
      return dose
    },
    step(dt, exposure) {
      if (dt > 0 && exposure > 0) dose += DOSE.k * exposure * dt
    },
    reset() {
      dose = 0
    },
  }
}

/**
 * Dose after each sample of a synthetic timeline [{ t, exposure }] (seconds).
 * The first sample's dt is measured from t = 0.
 */
export function doseTimeline(samples, k = DOSE.k) {
  let dose = 0
  let prevT = 0
  const out = []
  for (const s of samples) {
    const t = Math.max(0, s.t ?? 0)
    const dt = Math.max(0, t - prevT)
    prevT = t
    dose += k * Math.max(0, s.exposure ?? 0) * dt
    out.push({ t, dose })
  }
  return out
}

/** First time the dose reaches `threshold`, or null if it never does. */
export function crossingTime(series, threshold) {
  for (const p of series) {
    if (p.dose >= threshold) return p.t
  }
  return null
}

/**
 * ASET / RSET / margin from a dose series and an RSET time in seconds.
 * rset = null (never reached the assembly point) -> margin null.
 */
export function exposureOutcome({ series, rset = null, timeLimit = ROUND.duration }) {
  const asetCross = crossingTime(series, DOSE.asetThreshold)
  const failureTime = crossingTime(series, DOSE.failureThreshold)
  const aset = asetCross === null ? timeLimit : asetCross
  const rsetValue = rset === null || rset === undefined ? null : rset
  const margin = rsetValue === null ? null : aset - rsetValue
  const finalDose = series.length ? series[series.length - 1].dose : 0
  return {
    aset,
    asetReached: asetCross !== null,
    failureTime,
    rset: rsetValue,
    margin,
    finalDose,
    timeLimit,
  }
}

/** Read the recorded dose timeline from a runLog and build the outcome. */
export function exposureFromRunLog(runLog, { timeLimit = ROUND.duration } = {}) {
  const { time, dose } = runLog.arrays
  const count = runLog.count
  const series = []
  for (let i = 0; i < count; i++) series.push({ t: time[i], dose: dose[i] })
  const rset = runLog.events.timeOfAssemblyClock ?? null
  return exposureOutcome({ series, rset, timeLimit })
}

/** Speed-score fraction (0..1) from the margin: full at marginShare * ASET, 0 at <= 0. */
export function marginScoreFraction(margin, aset, share = ANALYSIS.score.marginShare) {
  if (margin === null || margin === undefined || margin <= 0) return 0
  const full = share * aset
  if (full <= 0) return 0
  return Math.min(1, margin / full)
}
