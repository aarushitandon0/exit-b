// Read-only run recorder for the later debrief.
// Samples the player every RESULT.recorder.sampleInterval seconds and keeps
// event timings (alarm start, first movement, time spent crouched/standing in
// smoke, doors touched). No DOM, no Three.js, no UI.
//
// Preallocates every array up front; update() takes positional numbers and
// allocates nothing, so it is safe to call every frame from the game loop.

import { DEBRIEF, NPC, REALISM, RESULT } from './constants.js'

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
  const dose = new Float32Array(cap) // accumulated exposure dose (mechanics 5)

  const maxDoorEvents = RESULT.recorder.maxDoorEvents
  const maxSprinklerEvents = REALISM.sprinkler.maxActiveHeads
  // Fire / smoke growth timeline for the debrief replay (one record per cell,
  // written the first time the cell ignites / crosses the smoke threshold).
  const maxTimelineCells = DEBRIEF.recorder.maxTimelineCells
  const fireCellX = new Int16Array(maxTimelineCells)
  const fireCellY = new Int16Array(maxTimelineCells)
  const fireCellTime = new Float32Array(maxTimelineCells)
  const smokeCellX = new Int16Array(maxTimelineCells)
  const smokeCellY = new Int16Array(maxTimelineCells)
  const smokeCellTime = new Float32Array(maxTimelineCells)
  const events = {
    alarmStartTime: 0, // round elapsed seconds when the alarm starts (briefing end)
    firstMovementTime: null, // round elapsed seconds of first movement
    preMovementTime: null, // firstMovementTime - alarmStartTime
    secondsCrouchedInSmoke: 0, // seconds crouched with exposure above the smoke threshold
    secondsStandingInSmoke: 0, // seconds standing with exposure above the smoke threshold
    doorsTouched: [], // door ids / cells touched this round (legacy, unused)
    // door mechanics (mechanics 1): counts + round-elapsed time of each event
    doorsFelt: 0, // doors felt with F
    doorsOpened: 0, // doors opened with E (includes hot ones)
    hotDoorsOpened: 0, // hot doors opened anyway
    doorsClosedBehind: 0, // doors closed within DOORS.behindSeconds of passing through
    doorFeltTimes: new Float32Array(maxDoorEvents),
    doorOpenedTimes: new Float32Array(maxDoorEvents),
    hotDoorOpenedTimes: new Float32Array(maxDoorEvents),
    doorClosedBehindTimes: new Float32Array(maxDoorEvents),
    // outdoor / assembly (mechanics 2)
    timeOfExit: null, // round elapsed seconds when the player reached an exit
    exitIdUsed: null, // id of the exit the player left by (string) or null
    timeToAssembly: null, // seconds from the exit to the assembly point
    timeOfAssemblyClock: null, // mechanics 5: round elapsed seconds when the assembly point was reached (RSET)
    reEntered: false, // true if the player went back into the building after exiting
    // lift trap + belongings (mechanics 3)
    belongingsGrabbed: false, // true once the laptop and bag were grabbed
    timeOfGrab: null, // round elapsed seconds when the grab started
    liftEntered: false, // true if the player walked into a lift cell
    closestLiftDistance: RESULT.recorder.noLiftDistance, // cells: closest the player came to a lift
    // coworker NPCs (mechanics 4, part 1)
    shoutsCount: 0, // Q shouts this round
    timeOfFirstShout: null, // round elapsed seconds of the first shout
    npcsAlertedByShout: 0, // NPCs woken by a shout (working or milling in range)
    npcsEvacuated: 0, // NPCs that started evacuating
    npcsSafe: 0, // NPCs that reached the assembly point
    npcsDown: 0, // NPCs that became NOT RESPONDING
    bumps: 0, // player–NPC touches that caused a bump slowdown
    npcStartMoveTimes: new Float32Array(NPC.count.max).fill(-1), // per NPC: round time they started moving (-1 = never)
    npcTotal: 0, // number of coworkers on the map this round (0 = none)
    // helper + area of refuge + roll call (mechanics 4, part 2)
    helperStartedAt: null, // round elapsed seconds when guiding the helper first started
    helperGuidedSeconds: 0, // total seconds spent guiding the helper
    helperShelteredAt: null, // round elapsed seconds when the helper became SHELTERED
    rollCallSubmitted: false, // true once the roll call panel was submitted
    rollCallCorrect: false, // final roll call submission was fully correct
    rollCallAttempts: 0, // number of roll call submissions (1 or 2)
    // debrief replay timelines (mechanics 5): growth of fire and smoke
    fireCells: 0, // filled slots in fireCellX/Y/Time
    smokeCells: 0, // filled slots in smokeCellX/Y/Time
    fireCellX, // grid x of each burning cell
    fireCellY, // grid y of each burning cell
    fireCellTime, // round elapsed seconds when that cell ignited
    smokeCellX, // grid x of each cell that crossed the smoke threshold
    smokeCellY, // grid y of each cell that crossed the smoke threshold
    smokeCellTime, // round elapsed seconds when that cell first got smoky
    // realism (V1): emergency lighting power cuts + sprinkler activations
    zonesDarkened: 0, // zones whose normal lights cut out this round
    sprinklersActivated: 0, // sprinkler heads that opened this round
    sprinklerX: new Int16Array(maxSprinklerEvents), // grid x of each opened head
    sprinklerY: new Int16Array(maxSprinklerEvents), // grid y of each opened head
    sprinklerTimes: new Float32Array(maxSprinklerEvents), // round time each head opened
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
    events.doorsFelt = 0
    events.doorsOpened = 0
    events.hotDoorsOpened = 0
    events.doorsClosedBehind = 0
    events.doorFeltTimes.fill(0)
    events.doorOpenedTimes.fill(0)
    events.hotDoorOpenedTimes.fill(0)
    events.doorClosedBehindTimes.fill(0)
    events.timeOfExit = null
    events.exitIdUsed = null
    events.timeToAssembly = null
    events.timeOfAssemblyClock = null
    events.reEntered = false
    events.belongingsGrabbed = false
    events.timeOfGrab = null
    events.liftEntered = false
    events.closestLiftDistance = RESULT.recorder.noLiftDistance
    events.shoutsCount = 0
    events.timeOfFirstShout = null
    events.npcsAlertedByShout = 0
    events.npcsEvacuated = 0
    events.npcsSafe = 0
    events.npcsDown = 0
    events.bumps = 0
    events.npcStartMoveTimes.fill(-1)
    events.npcTotal = 0
    events.helperStartedAt = null
    events.helperGuidedSeconds = 0
    events.helperShelteredAt = null
    events.rollCallSubmitted = false
    events.rollCallCorrect = false
    events.rollCallAttempts = 0
    events.fireCells = 0
    events.smokeCells = 0
    events.zonesDarkened = 0
    events.sprinklersActivated = 0
    events.sprinklerTimes.fill(0)
  }

  /** Called when the briefing clears and the round clock starts. */
  const startAlarm = (timeSeconds = 0) => {
    events.alarmStartTime = timeSeconds
  }

  // Door events are rare, so they write into preallocated arrays (no allocs).
  const recordDoorTime = (arr, count, time) => {
    if (count < maxDoorEvents) arr[count] = time
  }
  const doorFelt = (time) => {
    recordDoorTime(events.doorFeltTimes, events.doorsFelt, time)
    events.doorsFelt += 1
  }
  const doorOpened = (time, hot = false) => {
    recordDoorTime(events.doorOpenedTimes, events.doorsOpened, time)
    events.doorsOpened += 1
    if (hot) {
      recordDoorTime(events.hotDoorOpenedTimes, events.hotDoorsOpened, time)
      events.hotDoorsOpened += 1
    }
  }
  const doorClosedBehind = (time) => {
    recordDoorTime(events.doorClosedBehindTimes, events.doorsClosedBehind, time)
    events.doorsClosedBehind += 1
  }

  // Outdoor events are rare one-shot writes: no allocation, no arrays.
  const exitReached = (time, exitId = null) => {
    if (events.timeOfExit === null) {
      events.timeOfExit = time
      events.exitIdUsed = exitId
    }
  }
  const assemblyReached = (time) => {
    events.timeToAssembly = events.timeOfExit === null ? time : time - events.timeOfExit
    if (events.timeOfAssemblyClock === null) events.timeOfAssemblyClock = time
  }
  const markReEntered = () => {
    events.reEntered = true
  }

  // Mechanics 3 events: one-shot writes, no allocation.
  const belongingsGrabbed = (time) => {
    if (!events.belongingsGrabbed) {
      events.belongingsGrabbed = true
      events.timeOfGrab = time
    }
  }
  const liftEntered = (time) => {
    events.liftEntered = true
  }
  /** Call every frame with the current distance (cells) to the closest lift. */
  const noteLiftDistance = (distance) => {
    if (distance < events.closestLiftDistance) events.closestLiftDistance = distance
  }

  // Coworker NPC events (mechanics 4, part 1): counters + one-shot writes, no allocation.
  const shout = (time) => {
    events.shoutsCount += 1
    if (events.timeOfFirstShout === null) events.timeOfFirstShout = time
  }
  const npcAlertedByShout = () => {
    events.npcsAlertedByShout += 1
  }
  const npcEvacuated = () => {
    events.npcsEvacuated += 1
  }
  const npcSafe = () => {
    events.npcsSafe += 1
  }
  const npcDown = () => {
    events.npcsDown += 1
  }
  const bump = () => {
    events.bumps += 1
  }
  /** Record when NPC `index` first started moving (one-shot per NPC). */
  const npcStartedMoving = (index, time) => {
    if (index < 0 || index >= NPC.count.max) return
    if (events.npcStartMoveTimes[index] < 0) events.npcStartMoveTimes[index] = time
  }
  /** Number of coworkers created on this map (call once per round). */
  const setNpcCount = (n) => {
    events.npcTotal = Math.max(0, n | 0)
  }

  // Helper / refuge / roll call events (mechanics 4, part 2): one-shot writes
  // and counters only, no allocation in the hot path.
  const helperStarted = (time) => {
    if (events.helperStartedAt === null) events.helperStartedAt = time
  }
  const helperGuided = (dt) => {
    events.helperGuidedSeconds += dt
  }
  const helperSheltered = (time) => {
    if (events.helperShelteredAt === null) events.helperShelteredAt = time
  }
  const rollCallSubmit = (correct) => {
    events.rollCallSubmitted = true
    events.rollCallCorrect = Boolean(correct)
    events.rollCallAttempts += 1
  }

  // Debrief replay timelines: rare one-shot writes into preallocated arrays,
  // no allocation in the hot path.
  const fireIgnited = (x, y, time) => {
    const i = events.fireCells
    if (i >= maxTimelineCells) return
    fireCellX[i] = x
    fireCellY[i] = y
    fireCellTime[i] = time
    events.fireCells = i + 1
  }
  const smokeReached = (x, y, time) => {
    const i = events.smokeCells
    if (i >= maxTimelineCells) return
    smokeCellX[i] = x
    smokeCellY[i] = y
    smokeCellTime[i] = time
    events.smokeCells = i + 1
  }

  // Realism (V1) events: one-shot writes into preallocated arrays, no allocs.
  const zoneDarkened = () => {
    events.zonesDarkened += 1
  }
  const sprinklerActivated = (x, y, time) => {
    const i = events.sprinklersActivated
    if (i < maxSprinklerEvents) {
      events.sprinklerX[i] = x
      events.sprinklerY[i] = y
      events.sprinklerTimes[i] = time
    }
    events.sprinklersActivated += 1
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
    doseValue = 0,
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
        dose[count] = doseValue
        count += 1
      }
    }
  }

  return {
    reset,
    startAlarm,
    update,
    doorFelt,
    doorOpened,
    doorClosedBehind,
    exitReached,
    assemblyReached,
    markReEntered,
    belongingsGrabbed,
    liftEntered,
    noteLiftDistance,
    shout,
    npcAlertedByShout,
    npcEvacuated,
    npcSafe,
    npcDown,
    bump,
    npcStartedMoving,
    setNpcCount,
    helperStarted,
    helperGuided,
    helperSheltered,
    rollCallSubmit,
    fireIgnited,
    smokeReached,
    zoneDarkened,
    sprinklerActivated,
    events,
    arrays: { time, x, z, stance, breath, exposure, fireDist, dose },
    get count() {
      return count
    },
  }
}
