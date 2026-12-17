// Debrief logic (mechanics 5): score out of 100, safety checklist and the
// replay data, built from the run recorder + the map. Pure — no DOM, no
// Three.js, node-testable. Drawing lives in debriefDraw.js, the screen in
// Debrief.jsx. All weights, thresholds and strings live in DEBRIEF
// (constants.js).

import { ANALYSIS, DEBRIEF, LIFT, OUTSIDE, PLAYER, REALISM, RESULT, ROUND } from './constants.js'
import { analyzeBuilding } from './buildingAnalysis.js'
import { exposureFromRunLog, marginScoreFraction } from './exposure.js'

/** One-line reason shown on the result screen and the debrief top line. */
export function reasonText(result) {
  switch (result.endReason) {
    case 'reached-exit':
      return RESULT.reasons.reachedExit(result.exitId)
    case 'reached-assembly':
      return OUTSIDE.strings.reasonAssembly
    case 're-entered':
      return OUTSIDE.strings.reasonReEntered
    case 'lift':
      return LIFT.strings.reason
    case 'burned':
      return RESULT.reasons.burned
    case 'no-breath':
      return RESULT.reasons.noBreath
    case 'time-up':
      return RESULT.reasons.timeUp
    default:
      return ''
  }
}

const clamp01 = (v) => Math.min(1, Math.max(0, v))
const fmt1 = (v) => (Math.round(v * 10) / 10).toFixed(1)

function mapHasCell(map, ch) {
  for (let y = 0; y < map.height; y++) {
    if (map.cells[y].includes(ch)) return true
  }
  return false
}

/** Total distance walked (cells), from the seat centre through every sample. */
export function actualPathLength(runLog, seat) {
  const { x, z, time } = runLog.arrays
  const count = runLog.count
  if (!seat) return 0
  let px = seat.x + 0.5
  let pz = seat.y + 0.5
  let total = 0
  for (let i = 0; i < count; i++) {
    const dx = x[i] - px
    const dz = z[i] - pz
    total += Math.hypot(dx, dz)
    px = x[i]
    pz = z[i]
  }
  return total
}

/** Share (0..1) of recorded samples whose head-height exposure was in smoke. */
export function smokeSampleShare(runLog) {
  const count = runLog.count
  if (count <= 0) return 1
  const exp = runLog.arrays.exposure
  let inSmoke = 0
  for (let i = 0; i < count; i++) {
    if (exp[i] > RESULT.recorder.smokeThreshold) inSmoke += 1
  }
  return inSmoke / count
}

/**
 * Did the player walk toward the blocked usual exit shortly after the alarm?
 * Only meaningful when the blocked exit is near the seat.
 */
function walkedToBlockedExit(runLog, seat, blockedExit) {
  if (!seat || !blockedExit) return false
  const { x, z, time } = runLog.arrays
  const count = runLog.count
  const T = DEBRIEF.thresholds
  const alarm = runLog.events.alarmStartTime ?? 0
  const ex = blockedExit.x + 0.5
  const ey = blockedExit.y + 0.5
  for (let i = 0; i < count; i++) {
    const dt = time[i] - alarm
    if (dt < 0 || dt > T.crowdWindowSeconds) continue
    if (Math.hypot(x[i] - ex, z[i] - ey) <= T.crowdVisitCells) return true
  }
  return false
}

/**
 * Safety checklist: one entry per rule with status 'done' | 'missed' | 'na',
 * a one-line why and a detail of what happened.
 */
export function buildChecklist({
  map,
  blockedExitId = null,
  result,
  runLog,
  hasBelongings = false,
  npcTotal = null,
  helper = undefined,
  rollCall = undefined,
}) {
  const S = DEBRIEF.strings.checklist
  const T = DEBRIEF.thresholds
  const ev = runLog.events
  const seat = map.youAreHere
  const won = result.status === 'won'
  const hasDoors = mapHasCell(map, 'D')
  const hasLift = mapHasCell(map, 'L')
  const npcCount = npcTotal ?? ev.npcTotal ?? 0
  const blockedExit = (map.exits ?? []).find((e) => e.id === blockedExitId) ?? null

  const items = []
  const add = (id, status, detail) => {
    const def = S.items[id]
    items.push({ id, label: def.label, why: def.why, status, detail })
  }

  // 1. Moved right after the alarm
  {
    const pre = ev.preMovementTime
    if (pre === null || pre === undefined) {
      add('move', 'missed', S.items.move.neverMoved)
    } else if (pre <= T.quickMoveSeconds) {
      add('move', 'done', S.items.move.movedAfter(fmt1(pre)))
    } else {
      add('move', 'missed', S.items.move.stoodStill(fmt1(pre)))
    }
  }

  // 2. Took a route that avoided smoke where one existed (low exposure along path)
  {
    const share = smokeSampleShare(runLog)
    const pct = Math.round(share * 100)
    add('smokeRoute', share <= T.maxSmokeShare ? 'done' : 'missed', S.items.smokeRoute.share(pct))
  }

  // 3. Crouched when in smoke
  {
    const crouched = ev.secondsCrouchedInSmoke
    const standing = ev.secondsStandingInSmoke
    const total = crouched + standing
    if (total < T.minSmokeSeconds) {
      add('crouch', 'na', S.items.crouch.na)
    } else {
      const share = crouched / total
      add(
        'crouch',
        share >= T.crouchShare ? 'done' : 'missed',
        S.items.crouch.detail(fmt1(crouched), fmt1(standing)),
      )
    }
  }

  // 4. Felt doors before opening them
  if (ev.doorsOpened <= 0) {
    add('felt', 'na', S.items.felt.na)
  } else {
    add(
      'felt',
      ev.doorsFelt >= ev.doorsOpened ? 'done' : 'missed',
      S.items.felt.detail(ev.doorsFelt, ev.doorsOpened),
    )
  }

  // 5. Did not open a hot door
  if (!hasDoors) {
    add('hotDoor', 'na', S.items.hotDoor.na)
  } else if (ev.hotDoorsOpened === 0) {
    add('hotDoor', 'done', S.items.hotDoor.done)
  } else {
    add('hotDoor', 'missed', S.items.hotDoor.detail(ev.hotDoorsOpened))
  }

  // 6. Closed doors behind you
  if (!hasDoors || ev.doorsOpened <= 0) {
    add('closedBehind', 'na', S.items.closedBehind.na)
  } else if (ev.doorsClosedBehind > 0) {
    add('closedBehind', 'done', S.items.closedBehind.detail(ev.doorsClosedBehind))
  } else {
    add('closedBehind', 'missed', S.items.closedBehind.none)
  }

  // 7. Did not use the lift (only if the map has a lift)
  if (!hasLift) {
    add('lift', 'na', S.items.lift.na)
  } else if (ev.liftEntered) {
    add('lift', 'missed', S.items.lift.used)
  } else {
    add('lift', 'done', S.items.lift.done)
  }

  // 8. Did not stop for belongings (only if the map has belongings)
  if (!hasBelongings) {
    add('belongings', 'na', S.items.belongings.na)
  } else if (ev.belongingsGrabbed) {
    add('belongings', 'missed', S.items.belongings.grabbed)
  } else {
    add('belongings', 'done', S.items.belongings.done)
  }

  // 9. Warned others (only if the map has coworkers)
  if (npcCount <= 0) {
    add('warned', 'na', S.items.warned.na)
  } else if (ev.shoutsCount > 0 && ev.npcsAlertedByShout > 0) {
    add('warned', 'done', S.items.warned.detail(ev.shoutsCount, ev.npcsAlertedByShout))
  } else if (ev.shoutsCount > 0) {
    add('warned', 'missed', S.items.warned.unheard)
  } else {
    add('warned', 'missed', S.items.warned.none)
  }

  // 10. Went to the assembly point and stayed out
  {
    const stayed = won && !ev.reEntered && result.endReason === 'reached-assembly'
    let detail
    if (stayed) detail = S.items.assembly.done
    else if (ev.reEntered || result.endReason === 're-entered') detail = S.items.assembly.reentered
    else detail = S.items.assembly.failed
    add('assembly', stayed ? 'done' : 'missed', detail)
  }

  // 11. Did not follow the crowd to the blocked exit (only when it was near)
  {
    if (!blockedExit || !seat) {
      add('crowd', 'na', S.items.crowd.na)
    } else {
      const d = Math.hypot(blockedExit.x + 0.5 - (seat.x + 0.5), blockedExit.y + 0.5 - (seat.y + 0.5))
      if (d > T.blockedExitNearCells) {
        add('crowd', 'na', S.items.crowd.na)
      } else if (walkedToBlockedExit(runLog, seat, blockedExit)) {
        add('crowd', 'missed', S.items.crowd.walked)
      } else {
        add('crowd', 'done', S.items.crowd.otherWay)
      }
    }
  }

  // 12. Helped the coworker who needed help (mechanics 4, part 2). Included
  // only when the caller passes helper info, so older callers keep the same
  // checklist.
  if (helper !== undefined) {
    if (!helper || !helper.present) {
      add('helped', 'na', S.items.helped.na)
    } else if (helper.sheltered || helper.safe) {
      // sheltered in the area of refuge (wheelchair) or, for a helper who can
      // walk, escorted all the way to the assembly point
      add('helped', 'done', helper.safe && !helper.sheltered ? S.items.helped.doneSafe : S.items.helped.done)
    } else {
      add('helped', 'missed', S.items.helped.missed)
    }
  }

  // 13. Reported who was missing and where (floor warden roll call)
  if (rollCall !== undefined) {
    const rc = rollCall ?? {}
    if (!rc.applicable) {
      add('rollCall', 'na', S.items.rollCall.na)
    } else if (rc.correct) {
      add('rollCall', 'done', S.items.rollCall.done)
    } else if (rc.submitted) {
      const pct = Math.round((rc.partial ?? 0) * 100)
      add('rollCall', 'missed', S.items.rollCall.partial(pct, rc.earned ?? 0, rc.total ?? 0))
    } else {
      add('rollCall', 'missed', S.items.rollCall.missed)
    }
  }

  return items
}

/** Time marks every DEBRIEF.replay.timestampEvery seconds along the samples. */
function replayTimestamps(runLog, duration) {
  const out = []
  const { time, x, z } = runLog.arrays
  const count = runLog.count
  if (count === 0) return out
  const every = DEBRIEF.replay.timestampEvery
  for (let mark = every; mark <= duration + 1e-6; mark += every) {
    // first sample at or after the mark (falls back to the last sample)
    let pick = count - 1
    for (let i = 0; i < count; i++) {
      if (time[i] >= mark - 1e-6) {
        pick = i
        break
      }
    }
    out.push({ t: mark, x: x[pick], z: z[pick] })
  }
  return out
}

/**
 * Build everything the debrief screen and share card need.
 *
 * @param input.map            the map played (youAreHere = seat)
 * @param input.blockedExitId  id of the blocked usual exit
 * @param input.assembly       assembly point { x, y }
 * @param input.result         { status, endReason, exitId, timeTaken, breathLeft, secondsInSmoke }
 * @param input.runLog         createRunLog() instance (events + arrays + count)
 * @param input.bestRoute      result of findBestRoute() (or null)
 * @param input.hasBelongings  true when the furnisher placed belongings on this map
 * @param input.npcTotal       number of coworkers on the map (0 = none)
 */
export function buildDebrief({
  map,
  blockedExitId = null,
  assembly = null,
  result,
  runLog,
  bestRoute = null,
  hasBelongings = false,
  npcTotal = null,
  helper = undefined,
  rollCall = undefined,
  realism = false,
}) {
  const W = DEBRIEF.weights
  const S = DEBRIEF.strings
  const ev = runLog.events
  const seat = map.youAreHere
  const won = result.status === 'won'
  const npcCount = npcTotal ?? ev.npcTotal ?? 0

  // ---- ROUTE ---------------------------------------------------------------
  const actualLength = actualPathLength(runLog, seat)
  const bestLength = bestRoute ? bestRoute.lengthCells : null
  const routeRatio =
    bestLength !== null && actualLength > 0 ? Math.min(1, bestLength / actualLength) : 0

  // ---- EXPOSURE: dose, ASET vs RSET (mechanics 5) --------------------------
  const exposure = exposureFromRunLog(runLog)
  const margin = exposure.margin
  const exposureSentence =
    margin === null
      ? ANALYSIS.exposure.noRset
      : margin > 0
        ? ANALYSIS.exposure.marginPositive(fmt1(margin))
        : margin < 0
          ? ANALYSIS.exposure.marginNegative(fmt1(-margin))
          : ANALYSIS.exposure.marginZero
  exposure.sentence = exposureSentence

  // ---- SPEED (the margin: ASET - RSET) -------------------------------------
  const timeLeft = Math.min(ROUND.duration, Math.max(0, ROUND.duration - result.timeTaken))
  const neverMoved = ev.preMovementTime === null || ev.preMovementTime === undefined
  const preMove = neverMoved ? Math.max(0, result.timeTaken) : Math.max(0, ev.preMovementTime)
  const speedFraction = won ? marginScoreFraction(margin, exposure.aset) : 0
  const speedEarned = speedFraction * W.speed

  // ---- BREATH --------------------------------------------------------------
  const breathFraction = clamp01(result.breathLeft)
  const breathEarned = breathFraction * W.breath

  // ---- SAFETY --------------------------------------------------------------
  const checklist = buildChecklist({
    map,
    blockedExitId,
    result,
    runLog,
    hasBelongings,
    npcTotal: npcCount,
    helper,
    rollCall,
  })
  const hasHelperInfo = helper !== undefined && helper !== null
  const shelteredCount = hasHelperInfo && helper.present && helper.sheltered ? 1 : 0
  const applicable = checklist.filter((c) => c.status !== 'na')
  const doneCount = applicable.filter((c) => c.status === 'done').length
  const safetyEarned = applicable.length > 0 ? (W.safety * doneCount) / applicable.length : 0

  // ---- ESCAPED -------------------------------------------------------------
  const escapedEarned = won ? W.escaped : 0

  const speedNote = won ? exposureSentence : S.scoreNotes.speedFailed
  const showStill = preMove >= DEBRIEF.speed.showStillAbove
  const speedSubnote = showStill ? ANALYSIS.exposure.stoodStill(fmt1(preMove)) : null

  const parts = [
    {
      id: 'escaped',
      label: S.scores.escaped,
      earned: escapedEarned,
      max: W.escaped,
      note: won ? S.scoreNotes.escapedWon : S.scoreNotes.escapedLost,
      subnote: null,
    },
    {
      id: 'speed',
      label: S.scores.speed,
      earned: speedEarned,
      max: W.speed,
      note: speedNote,
      subnote: speedSubnote,
    },
    {
      id: 'route',
      label: S.scores.route,
      earned: W.route * routeRatio,
      max: W.route,
      note:
        bestLength !== null
          ? S.scoreNotes.routeNote(fmt1(bestLength), fmt1(actualLength))
          : S.scoreNotes.routeNone,
      subnote: null,
    },
    {
      id: 'breath',
      label: S.scores.breath,
      earned: breathEarned,
      max: W.breath,
      note: S.scoreNotes.breathNote(Math.round(breathFraction * 100)),
      subnote: null,
    },
    {
      id: 'safety',
      label: S.scores.safety,
      earned: safetyEarned,
      max: W.safety,
      note: S.scoreNotes.safetyNote(doneCount, applicable.length),
      subnote: null,
    },
  ]

  const totalRaw = parts.reduce((sum, p) => sum + p.earned, 0)

  // ---- REPLAY DATA ---------------------------------------------------------
  const count = runLog.count
  const a = runLog.arrays
  const path = []
  for (let i = 0; i < count; i++) {
    path.push({
      t: a.time[i],
      x: a.x[i],
      z: a.z[i],
      crouched: a.stance[i] === 1,
      exposure: a.exposure[i],
      breath: a.breath[i],
    })
  }
  const fire = []
  for (let i = 0; i < ev.fireCells; i++) {
    fire.push({ x: ev.fireCellX[i], y: ev.fireCellY[i], t: ev.fireCellTime[i] })
  }
  const smoke = []
  for (let i = 0; i < ev.smokeCells; i++) {
    smoke.push({ x: ev.smokeCellX[i], y: ev.smokeCellY[i], t: ev.smokeCellTime[i] })
  }
  let duration = Math.max(0, result.timeTaken)
  for (let i = 0; i < count; i++) duration = Math.max(duration, a.time[i])
  for (let i = 0; i < fire.length; i++) duration = Math.max(duration, fire[i].t)
  for (let i = 0; i < smoke.length; i++) duration = Math.max(duration, smoke[i].t)

  // Realism (V1): sprinkler activations for the replay timeline + two short
  // lessons shown only when relevant (and only while realism effects are on).
  const sprinklers = []
  const sprinklerTotal = Math.min(ev.sprinklersActivated ?? 0, ev.sprinklerTimes?.length ?? 0)
  for (let i = 0; i < sprinklerTotal; i++) {
    sprinklers.push({ x: ev.sprinklerX[i], y: ev.sprinklerY[i], t: ev.sprinklerTimes[i] })
    duration = Math.max(duration, ev.sprinklerTimes[i])
  }
  const tips = []
  const blockedExit = (map.exits ?? []).find((e) => e.id === blockedExitId) ?? null
  if (realism) {
    const T = REALISM.strings.debriefTips
    if ((ev.zonesDarkened ?? 0) > 0) tips.push(T.lighting)
    if (blockedExit) tips.push(T.exitSigns)
  }

  // ---- BUILDING REPORT (mechanics 5): graph analysis + heat map data --------
  const tAnalysis = performance.now()
  const analysis = analyzeBuilding(map, { blocked: map.furniture?.blocked ?? null })
  const analysisMs = performance.now() - tAnalysis

  return {
    map,
    seat: seat ? { x: seat.x, y: seat.y } : null,
    blockedExit: blockedExit ? { id: blockedExit.id, x: blockedExit.x, y: blockedExit.y } : null,
    exitUsed: ev.exitIdUsed ?? null,
    assembly: assembly ? { x: assembly.x, y: assembly.y } : null,
    // result summary
    won,
    status: result.status,
    endReason: result.endReason,
    reason: reasonText(result),
    exitId: result.exitId ?? ev.exitIdUsed ?? null,
    timeTaken: result.timeTaken,
    timeLeft,
    breathLeft: breathFraction,
    secondsInSmoke: result.secondsInSmoke,
    preMovementTime: preMove,
    neverMoved,
    // score
    total: Math.round(totalRaw),
    totalRaw,
    parts,
    checklist,
    safety: {
      done: doneCount,
      applicable: applicable.length,
      total: checklist.length,
    },
    // route comparison
    route: {
      bestPath: bestRoute ? bestRoute.path : [],
      bestLength,
      bestTime: bestRoute ? bestRoute.walkingTime : null,
      actualLength,
      ratio: routeRatio,
      exitId: bestRoute?.exit?.id ?? null,
    },
    // replay
    replay: {
      duration,
      path,
      seat: seat ? { x: seat.x, y: seat.y } : null,
      fire,
      smoke,
      sprinklers,
      timestamps: replayTimestamps(runLog, duration),
    },
    // realism (V1): short lessons shown when relevant
    tips: realism ? { title: REALISM.strings.debriefTips.title, items: tips } : null,
    // coworkers
    npc: {
      total: npcCount,
      safe: ev.npcsSafe,
      down: ev.npcsDown,
      evacuated: ev.npcsEvacuated,
      sheltered: shelteredCount,
      summary:
        npcCount > 0
          ? hasHelperInfo
            ? S.checklist.npcLineSheltered(ev.npcsSafe, npcCount, shelteredCount)
            : S.checklist.npcLine(ev.npcsSafe, npcCount)
          : null,
      downLine: npcCount > 0 && ev.npcsDown > 0 ? S.checklist.npcDown(ev.npcsDown) : null,
    },
    helper: hasHelperInfo ? { present: Boolean(helper.present), sheltered: Boolean(helper.sheltered) } : null,
    rollCall: rollCall !== undefined ? rollCall : null,
    // exposure dose: ASET vs RSET (mechanics 5)
    exposure,
    // building report: graph analysis findings + heat map data (mechanics 5)
    analysis,
    analysisMs,
    // timing for the "built in X ms" note (Game fills these in)
    buildMs: 0,
    astarMs: 0,
    walkingSpeed: PLAYER.speed,
  }
}
