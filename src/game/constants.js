// ---------------------------------------------------------------------------
// Exit B — tunables. Everything you might want to feel-test lives in this file.
// ---------------------------------------------------------------------------

import { RULES, RULES_BY_ID } from '../data/rules.js'

/**
 * TYPE — the readability scale for all game UI text (HUD, HOW TO PLAY, pause,
 * briefing, result, roll call, debrief, About, editor, picker, F3 overlay).
 * One place to tune every text size. Each value is a CSS clamp(): the minimum
 * is the size at 1280 px wide, it scales with vw up to the maximum at 1920 px,
 * and never drops below the minimum on small screens.
 *   caption — secondary captions, hints, key hints      (≥ 12 px)
 *   label   — labels, chips, buttons, status lines      (≥ 14 px)
 *   body    — body copy and paragraphs                  (≥ 15 px)
 *   heading — section headings                          (≥ 20 px)
 *   title   — panel titles                              (≥ 30 px)
 *   display — the big HOW TO PLAY title
 *   rule    — golden rule lines (Barlow Condensed)
 *   chip    — keycap letters
 *   keyHeight — keycap height
 *   hudTimer / score — the big numbers
 */
export const TYPE = {
  caption: 'clamp(12px, calc(4px + 0.625vw), 18px)',
  label: 'clamp(14px, calc(4px + 0.78vw), 21px)',
  body: 'clamp(15px, calc(4px + 0.86vw), 23px)',
  heading: 'clamp(20px, calc(4px + 1.25vw), 32px)',
  title: 'clamp(30px, calc(6px + 1.875vw), 48px)',
  display: 'clamp(34px, calc(8px + 2.03vw), 52px)',
  rule: 'clamp(22px, calc(8px + 1.1vw), 34px)',
  chip: 'clamp(14px, calc(3px + 0.86vw), 20px)',
  keyHeight: 'clamp(26px, calc(14px + 0.9vw), 36px)',
  hudTimer: 'clamp(60px, calc(22px + 2.97vw), 96px)',
  score: 'clamp(56px, calc(16px + 3.1vw), 96px)',
  headline: 'clamp(52px, calc(22px + 2.35vw), 84px)',
}

/** Player movement, look and camera feel. */
export const PLAYER = {
  eyeHeight: 1.6, // metres off the floor
  radius: 0.3, // collision circle, in grid cells

  speed: 2.6, // walk speed, cells per second
  accel: 11, // how quickly we reach full speed (1/s, higher = snappier)
  decel: 14, // how quickly we stop (1/s, higher = less slide)

  turnRate: 2.4, // radians per second on A/D or arrows
  turnSmoothing: 16, // how fast turning ramps in and out (1/s)
  dragSensitivity: 0.0042, // radians of yaw per pixel dragged
  pitchLimit: 0.34, // radians of vertical look allowed either way

  bobStrength: 0.035, // head-bob height in metres (keep it subtle)
  bobFrequency: 7.2, // bob radians per metre walked
}

/** How the world is lit. Mood comes from here, not from textures. */
export const LIGHT = {
  exposure: 1.15,
  ambientIntensity: 0.9,
  fogDensity: 0.052, // exponential fog — distant walls fade out

  playerIntensity: 34, // warm light carried by the player
  playerDistance: 12,

  coneIntensity: 120, // soft forward-facing cone down the corridor
  coneDistance: 24,
  coneAngle: 0.55,
  conePenumbra: 0.7,
  coneReach: 7, // how far ahead the cone is aimed

  exitGlow: 10, // green wash around exit signs
}

/** Landing-page attract mode: the scripted camera walk behind the hero. */
export const ATTRACT = {
  speed: 0.95, // walking speed along the BFS path, cells per second
  eyeHeight: 1.6, // metres
  bobStrength: 0.022, // gentle head-bob height in metres
  bobFrequency: 6.0, // bob radians per metre walked
  turnSmoothing: 6.0, // 1/s, how fast the camera turns to face the path
  prewarmSeconds: 12, // fire simulation seconds run before the first frame
  fov: 68, // degrees
  maxPixelRatio: 1.5, // cap devicePixelRatio for the hero canvas
  exposure: 0.86, // hero scene brightness (a little dimmed for text)
  pathStart: 0.02, // where on the path the reduced-motion still is taken
}

/** Fire simulation. Pure numbers — the sim itself lives in fire.js. */
export const FIRE = {
  spreadInterval: 3.5, // seconds between each new cell catching fire
  startDelay: 2.0, // grace period after ignition before the first spread

  lightIntensity: 42, // the one shared fire light (candela)
  lightDistance: 16, // reaches through doorways into the next room
  lightHeight: 1.0,
}

/**
 * Fire visuals: how burning cells are drawn — flames, floor glow, embers.
 * The simulation itself lives in fire.js; this only changes the look.
 * Rendering lives in fireVisuals.js.
 */
export const FIRE_VIS = {
  maxCells: 160, // flame instances reserved; past this the back layer is dropped

  // One flame per layer per cell: tall dark-red at the back, orange in the
  // middle, a small yellow-white core in front.
  // height/width are multipliers of the per-cell base height, in metres.
  // tint is how far the layer colour pulls away from the texture's own colour.
  layers: {
    back: { height: 1.0, width: 0.62, opacity: 0.32, tint: 0.55, color: 0xb3200a },
    mid: { height: 0.82, width: 0.5, opacity: 0.6, tint: 0.35, color: 0xff6a1a },
    front: { height: 0.55, width: 0.34, opacity: 0.95, tint: 0.45, color: 0xffe9b0 },
  },

  baseHeightMin: 0.6, // metres, shortest flame
  baseHeightMax: 1.2, // metres, tallest flame
  flickerMin: 0.8, // height multiplier floor
  flickerMax: 1.3, // height multiplier ceiling
  flickerSpeedMin: 4.0, // rad/s, slow rolling flicker
  flickerSpeedMax: 7.5, // rad/s, faster crackle
  sway: 0.08, // metres the tip leans side to side
  growTime: 0.8, // seconds to grow from nothing after a cell ignites

  glow: {
    size: 1.6, // cells wide, soft radial decal on the floor
    color: 0xff6a1a,
    opacityMin: 0.25, // flicker floor
    opacityMax: 0.5, // flicker ceiling
    speed: 5.0, // rad/s
  },

  embers: {
    count: 80, // one shared pool for the whole fire
    speedMin: 0.4, // m/s rising
    speedMax: 1.0, // m/s rising
    lifeMin: 1.2, // seconds
    lifeMax: 2.5, // seconds
    drift: 0.25, // m/s sideways wander
    size: 0.04, // metres
    colorHot: 0xff8a3d, // just after spawn
    colorCool: 0x8c1a06, // just before it fades out
  },
}

/**
 * Smoke: a concentration from 0 to 1 per walkable cell, driven by the fire.
 * The sim itself lives in smoke.js.
 */
export const SMOKE = {
  spreadInterval: 1.1, // seconds per ring the smoke front pushes outward
  spreadFalloff: 0.82, // share of concentration carried into the next cell
  sourceLevel: 0.6, // concentration a burning cell pushes out
  spreadThreshold: 0.12, // only cells at least this smoky push smoke onward
  thickeningRate: 0.055, // concentration a smoky cell gains per second

  fogBase: 0.052, // fog density in clean air
  fogMax: 0.3, // fog density at full smoke — view shrinks to a few cells
  fogSmoothing: 2.2, // 1/s, how fast fog eases toward its target (no snapping)
  haze: 0x1b1d21, // smoke haze tint the fog leans toward

  particles: {
    count: 240, // one reused Points system, deliberately under 300
    radius: 5.5, // metres around the player the cloud fills
    height: 2.8, // metres above the floor before a mote recycles
    riseSpeed: 0.16, // metres per second drifting upward
    driftSpeed: 0.12, // sideways wander, metres per second
    size: 0.025, // point size in metres — motes, not blobs
    maxOpacity: 0.4, // opacity at full local smoke
  },
}

/**
 * Volumetric smoke — the compartment-fire model plus how it is drawn.
 * The sim itself lives in smoke.js; rendering lives in smokeVisuals.js.
 *
 * Quick answers:
 *   How fast the layer banks down .... SMOKE_VIS.layer.descentSpeed (m/s)
 *                                      and layer.bottomStart / bottomEnd
 *   How dense the smoke looks ........ SMOKE_VIS.puffs.opacity / layerOpacity
 *                                      (Medium), SMOKE_VIS.volume.density (High)
 *   Crouched vs standing view ........ SMOKE_VIS.layer.bottomStart / bottomEnd
 *                                      + layer.interface (height of the layer edge)
 *                                      and SMOKE_VIS.fog.exposureDensity
 */
export const SMOKE_VIS = {
  // ---- the hot gas layer (smoke.js reads these) ---------------------------
  layer: {
    top: 3.0, // ceiling height, metres (== WALL_HEIGHT)
    bottomStart: 2.6, // layer bottom in a fresh fire: a thin layer at the ceiling
    bottomEnd: 0.6, // layer bottom at full concentration: banks down near the floor
    curve: 1.0, // exponent on concentration for the target bottom (1 = linear)
    descentSpeed: 0.036, // m/s the layer bottom actually banks down (2 m in ~55 s)
    interface: 0.22, // metres of soft edge between clear air and the layer
    doorwayPlumeBottom: 0.4, // metres: smoke fills door/exit cells down to here
    flowDoorBonus: 1.35, // spread multiplier into a 'D' door cell
    flowExitBonus: 1.3, // spread multiplier into an 'E' exit cell
  },

  // ---- head-height exposure -> breath, fog, feel (Game.jsx) ---------------
  fog: {
    baseDensity: 0.02, // small base fog so distant geometry still fades
    exposureDensity: 0.035, // extra fog per unit of exposure at the player's eyes
    smoothing: 2.2, // 1/s, how fast fog eases toward its target
    haze: 0x1b1d21, // smoke haze tint the fog leans toward
  },

  // ---- Medium / Low: instanced soft puffs ---------------------------------
  puffs: {
    countMedium: 460, // active puffs at full smoke (Medium; task range 400–600)
    countLow: 220, // active puffs on Low (no soft-particle depth pass)
    spawnRadius: 13, // cells around the player puffs are recycled within
    spawnAbove: 0.06, // cell concentration below this never spawns a puff
    loadForFull: 0.22, // map-average concentration that fills the puff pool
    sizeMin: 0.95, // metres, smallest puff quad
    sizeMax: 2.2, // metres, largest puff quad
    layerSizeScale: 0.55, // puff size grows with the layer thickness (metres -> factor)
    plumeSizeFactor: 0.8, // doorway plume puffs are a little smaller
    lifeMin: 3.2, // seconds
    lifeMax: 8.0, // seconds
    fadeIn: 0.7, // seconds
    fadeOut: 1.6, // seconds
    opacity: 0.36, // per-puff alpha at full cell concentration
    layerOpacity: 0.9, // alpha multiplier inside the hot layer
    plumeOpacity: 0.72, // alpha multiplier inside a doorway plume
    plumeChance: 0.55, // chance a puff in/next to a door spawns as a low plume
    driftSpeed: 0.5, // m/s puff drift along the flow field
    plumeDriftSpeed: 0.85, // m/s drift in a doorway plume (rolls out)
    turbulence: 0.22, // m/s sideways wander
    riseSpeed: 0.05, // m/s slow rise inside the layer
    rotationSpeed: 0.22, // rad/s max slow spin
    softFade: 0.75, // metres over which a puff fades out near geometry
    softDepthScale: 0.3, // depth prepass resolution vs the drawing buffer
    nearFade: [0.25, 0.9], // view-space metres: fade out before clipping the camera
    noiseSize: 256, // px, canvas noise texture side
    noiseOctaves: 4, // octaves in the multi-octave canvas noise
    noiseDrift: 0.02, // uv/s scroll of the noise inside a puff

    // CPU-computed tint per puff, refreshed at tintHz (no real light per puff)
    tintHz: 10,
    darkTint: 0x343d49, // dark blue-grey away from fire and fixtures
    fireTint: 0xff6a1a, // orange near flames / above burning cells
    fixtureTint: 0xffe2b8, // warm fluorescent white near lit fixtures
    fireTintRadius: 4.5, // cells the fire's orange tint reaches
    fireTintStrength: 0.95, // 0..1 max pull toward fireTint
    fixtureTintRadius: 6.5, // cells the fixture tint reaches
    fixtureTintStrength: 0.85, // 0..1 max pull toward fixtureTint
  },

  // ---- High: half-resolution raymarched volume pass -----------------------
  volume: {
    halfResScale: 0.5, // raymarch render target vs drawing buffer
    depthScale: 0.5, // depth prepass resolution (High)
    depthSlices: 16, // vertical slices in the Data3DTexture (3 m / 16 ≈ 0.19 m)
    marchSteps: 28, // ray steps per pixel (task range 24–32)
    maxDistance: 22, // metres; rays stop here even in open space
    density: 0.75, // extinction multiplier on the density volume
    noiseScale: 1.7, // world-space frequency of the animated 3D noise
    noiseSpeed: 0.35, // 1/s scroll of the 3D noise
    noiseFloor: 0.35, // density noise floor (0..1) so smoke never fully vanishes
    noiseGain: 1.05, // density noise gain
    gridUpdateHz: 10, // how often the density texture is rebuilt from the grid
    ambientColor: 0x303a48, // dark blue-grey ambient in-scatter
    ambientStrength: 0.22,
    fireStrength: 2.6, // fire light in-scatter gain
    fireRadius: 7.0, // metres, fire light falloff scale
    fixtureStrength: 2.2, // fluorescent fixture in-scatter gain
    fixtureRadius: 7.0, // metres, fixture light falloff scale
    fixtureCone: 2.4, // power of the downward cone (bigger = tighter beams)
    scatterG: 0.45, // Henyey-Greenstein anisotropy
    jitter: 1.0, // 0..1 ray start jitter (kills banding)
  },

  // ---- feel when the player's eyes enter the layer -------------------------
  feel: {
    irritationStart: 0.22, // exposure where the irritation tint starts
    irritationFull: 0.9, // exposure where the tint is at full strength
    irritationMax: 0.5, // max CSS opacity of the tint overlay
    irritationTint: 'rgba(150, 82, 44, 0.6)', // warm smoky edge tint
    coughExposure: 0.4, // exposure above which coughs can happen
    coughMinGap: 2.2, // seconds between cough jitters (min)
    coughMaxGap: 5.0, // seconds between cough jitters (max)
    coughDuration: 0.16, // seconds a jitter lasts
    coughYaw: 0.007, // radians, very small
    coughPitch: 0.004, // radians, very small
    muffleFull: 0.85, // 0..1 value handed to the audio hook at full exposure
  },
}

/** Crouch (hold C): lower camera, slower walk, clearer air near the floor. */
export const CROUCH = {
  height: 1.0, // eye height while crouched
  speedFactor: 0.55, // walking speed multiplier
  smoothing: 8, // 1/s, how fast the camera lowers and rises
  fogFactor: 0.55, // smoke fog multiplier while crouched
  breathDrainFactor: 0.5, // breath drains this much slower while crouched
}

/** Round: the 60-second drill timer and the breath meter. */
export const ROUND = {
  duration: 60, // seconds before the drill is lost
  smokeThreshold: 0.18, // local smoke above this starts draining breath
  breathDrain: 0.12, // breath lost per second in thick smoke
  breathRecovery: 0.06, // breath regained per second in clean air
  logInterval: 1.0, // seconds between console status lines
}

/**
 * OUTSIDE — mechanics 2: the runtime outdoor area around the building, the
 * ASSEMBLY POINT and the STAY-OUT rule. Nothing here is stored in map JSON
 * (the optional existing map.assemblyPoint.near is only read as a side hint).
 *
 * Quick answers:
 *   Margin size ................ OUTSIDE.margin (cells of outdoor area on every side)
 *   Assembly distance .......... OUTSIDE.assembly.distance (cells out from the building
 *                                edge), clamped to minDistance..maxDistance; radius wins
 *   Sign look .................. OUTSIDE.sign (sizes, text, colours, ring, halo)
 *   Stay-out warning distance .. OUTSIDE.stayOut.warnDistance (cells from an exit, from outside)
 */
export const OUTSIDE = {
  margin: 14, // cells of outdoor area on every side of the building grid

  assembly: {
    distance: 10, // cells out from the building edge (point centre lands 9.5 cells out)
    minDistance: 8, // cells: allowed range from the building edge
    maxDistance: 12,
    radius: 1.5, // cells: walking within this of the point wins the round
    edgeClearance: 3, // cells kept between the point and the fence / side corners
    blockedClearance: 6, // cells kept along the side from the blocked usual exit
    seed: 20261220, // mixed with the map so placement is deterministic per map
  },

  stayOut: {
    warnDistance: 2.5, // cells from any exit (approached from outside) that shows the warning
  },

  spill: {
    cells: 2, // outdoor cells smoke may drift onto for atmosphere (visual only)
    falloff: 0.45, // concentration multiplier per outdoor cell
    threshold: 0.02, // below this no spill is drawn
  },

  fence: {
    height: 0.85, // metres, low fence / kerb at the outer edge of the margin
    thickness: 0.94, // fraction of a cell the fence block fills
  },

  ground: {
    grassColor: 0x0e1a13, // dark night grass
    pavementColor: 0x1a1f26, // dark pavement apron around the building
    pavementWidth: 3, // cells of pavement around the building footprint
    roughness: 0.95,
    envIntensity: 0.12,
  },

  sky: {
    top: '#04060b', // night sky zenith
    horizon: '#11161f', // night sky horizon
    stars: 90, // star specks drawn into the sky gradient
    starColor: 'rgba(210, 225, 240, 0.7)',
    textureWidth: 256,
    textureHeight: 256,
  },

  fog: {
    density: 0.03, // faint outdoor night fog (indoor base fog is SMOKE_VIS.fog.baseDensity)
  },

  lamps: {
    spacing: 9, // cells between street lights along the outdoor ring
    inset: 2, // cells inside the fence ring
    height: 4.2, // metres, lamp head height
    poleWidth: 0.1,
    headSize: [0.4, 0.1, 0.4],
    color: 0xffd9a0, // warm sodium light colour
    emissive: 2.4, // HDR multiplier on the lamp head
    distanceFromBuilding: 4, // cells from the building edge
    level: 1, // fixture level handed to the existing fixed light pool
  },

  sign: {
    text: 'ASSEMBLY POINT',
    width: 2.4, // metres, sign board width
    height: 0.62, // metres, sign board height
    postHeight: 2.6, // metres from the ground to the bottom of the board
    postWidth: 0.09,
    boardColor: '#0B0D10', // sign board backing
    textColor: '#F4FFF8', // white lettering
    accentColor: '#3DFF8F', // exit-sign green band / border
    brightness: 1.9, // HDR multiplier (feeds bloom)
    ringRadius: 1.25, // metres, ground ring outer radius
    ringThickness: 0.16, // metres
    ringColor: 0x3dff8f,
    ringOpacity: 0.85,
    haloOpacity: 0.22,
    glowColor: 0x3dff8f,
    canvasWidth: 512,
    canvasHeight: 132,
  },

  glow: {
    max: 48, // pooled additive glow quads on the building exterior near fire
    radius: 9, // cells from a burning cell that get exterior glow
    size: 3.2, // metres, quad size
    color: 0xff6a1a,
    intensity: 1.6,
  },

  colors: {
    fence: 0x222932, // low fence / kerb blocks
    pole: 0x1b2027, // street-light poles
    minimapGrass: '#0A1410', // dim outdoor ground on the minimap
    minimapPavement: '#0D151E',
    minimapFence: 'rgba(143, 179, 199, 0.35)',
    minimapAssembly: '#3DFF8F',
    minimapAssemblyRing: 'rgba(61, 255, 143, 0.65)',
    stayOutWarning: '#FF3B3B', // HUD stay-out warning text
    compassFlag: '#3DFF8F', // assembly flag on the compass
    compassFlagPole: '#F4FFF8',
  },

  strings: {
    goToAssembly: 'GO TO THE ASSEMBLY POINT',
    stayOutWarning: 'STAY OUT. DO NOT GO BACK IN.',
    reasonAssembly: 'You reached the assembly point.',
    reasonReEntered: 'You went back into the building.',
  },
}

/**
 * DOORS — door mechanics tunables (feel F, open/close E, hot doors, closed
 * doors slowing smoke and fire). Door state is runtime only, created from the
 * map's D cells after a map loads; maps never store it.
 *
 * Quick answers:
 *   Door start states ............... DOORS.start (interiorClosed, seatRoomOpen)
 *   Hot / warm thresholds ........... DOORS.hot.warmThreshold, DOORS.hot.hotThreshold,
 *                                     DOORS.hot.smokeThreshold, DOORS.hot.radius
 *   Spread through closed doors ..... DOORS.spread.closedDoorSmokeFraction,
 *                                     DOORS.spread.closedDoorFireFraction
 *   Feel-door timing ................ DOORS.feel.duration
 */
export const DOORS = {
  start: {
    interiorClosed: true, // interior doors start CLOSED (false = start open)
    seatRoomOpen: true, // doors on the player's own seat room start open and are never closable
  },

  interact: {
    maxDistance: 1.6, // cells in front of the player the crosshair can reach a door
    maxAngle: 0.6, // radians off the crosshair (about 34 degrees)
  },

  feel: {
    duration: 0.8, // seconds the F "feel door" test takes
    leanRoll: 0.045, // radians camera roll at the peak of the small lean
    leanPitch: -0.045, // radians camera pitch dip at the peak of the lean
    tintSeconds: 0.7, // seconds the warm/cool screen tint lasts after the result
    tintOpacity: 0.32, // peak opacity of the warm/cool tint
  },

  hot: {
    radius: 4, // cells on the far side scanned for fire or smoke
    recheckSeconds: 1.0, // seconds between hot re-evaluations (doors can turn hot mid-round)
    smokeThreshold: 0.35, // far-side smoke concentration above which a door counts as HOT
    ambient: 22, // temperature reading of a cool door (no fire or smoke nearby)
    warmThreshold: 30, // reading at or above this is WARM (amber)
    hotThreshold: 65, // reading at or above this is HOT (red)
    burningHeat: 100, // heat of a burning cell
    distanceFalloff: 0.25, // share of heat lost across the full scan radius
  },

  open: {
    swingSeconds: 0.35, // seconds for a full open or close swing of the door leaf
    swingAngle: 1.35, // radians the leaf swings open (about 77 degrees)
  },

  spread: {
    closedDoorSmokeFraction: 0.08, // smoke passes a closed door at this share of the normal rate
    closedDoorFireFraction: 0.08, // fire spreads into/through a closed door at this share
  },

  hotOpen: {
    burstAmount: 0.55, // smoke added to the player-side cell when a hot door is opened
    burstPlayerAmount: 0.25, // extra smoke added to the player's own cell
    flashSeconds: 0.45, // seconds of orange light through the gap
    flashIntensity: 26, // candela at the flash peak
    flashDistance: 8, // metres the flash light reaches
    coughSeconds: 0.5, // cough jitter length after opening a hot door
  },

  behindSeconds: 3.0, // a close within this many seconds of passing through counts as "closed behind"

  keys: { feel: 'F', open: 'E' },

  strings: {
    testing: 'TESTING DOOR...',
    cool: 'DOOR: COOL',
    warm: 'DOOR: WARM',
    hot: 'DOOR: HOT, USE ANOTHER ROUTE',
    feelDoor: 'FEEL DOOR',
    openDoor: 'OPEN DOOR',
    closeDoor: 'CLOSE DOOR',
  },

  colors: {
    testing: '#8FB3C7', // steel while the hand is on the door
    cool: '#3DFF8F', // green: safe to open
    warm: '#FFB020', // amber: caution
    hot: '#FF3B3B', // red: use another route
    tintCool: 'rgba(90, 170, 220, 0.55)', // brief cool screen tint after feeling
    tintWarm: 'rgba(255, 150, 60, 0.5)', // brief warm tint
    tintHot: 'rgba(255, 80, 30, 0.6)', // brief hot tint
    flash: 0xff6a1a, // orange light through the gap when a hot door opens
    minimapClosedBar: '#8FB3C7', // steel bar across a closed doorway
    minimapClosedWidth: 0.16, // bar thickness as a fraction of a cell
    minimapOpenGap: '#20252C', // floor colour drawn over an open doorway
  },
}

/**
 * LIFT — mechanics 3: the lift trap. 'L' cells in a map are lifts: they stay
 * walkable, but walking into one (centre within triggerRadius) springs the
 * trap — the doors slide open, the screen fades to black, and the round ends
 * FAILED with endReason 'lift'. Stairs ('S' cells) stay plain floor with a
 * stairwell look (sign + KEEP RIGHT floor decal, visual only).
 *
 * Quick answers:
 *   Trigger radius ......... LIFT.triggerRadius (cells from the lift cell centre)
 *   Fade to black .......... LIFT.fadeSeconds
 *   Warning distance ....... LIFT.warnDistance (cells) + LIFT.warnAngle (radians
 *                            off the crosshair)
 *   Result reason text ..... LIFT.strings.reason
 *   Sign / stair strings ... LIFT.strings.sign, LIFT.strings.stairs, LIFT.strings.keepRight
 *   Look ................... LIFT.look (door sizes, steel colours, glow, sign sizes)
 *   Minimap glyphs ......... LIFT.colors.minimapLift / minimapStairs (amber L + stairs)
 */
export const LIFT = {
  triggerRadius: 0.6, // cells from the lift cell centre that springs the trap
  fadeSeconds: 1.0, // seconds the screen fades to black before FAILED
  warnDistance: 2.0, // cells from the lift cell centre that can show the HUD warning
  warnAngle: 0.7, // radians off the crosshair that counts as "looking at" a lift (~40°)
  doorOpenSeconds: 0.35, // seconds the lift doors take to slide open

  strings: {
    warning: 'LIFTS ARE NOT SAFE IN A FIRE.',
    reason:
      'You took the lift. Lifts can stop working or open onto the fire. Always use the stairs.',
    sign: 'DO NOT USE IN FIRE',
    stairs: 'STAIRS',
    keepRight: 'KEEP RIGHT',
  },

  colors: {
    warning: '#FFB020', // HUD warning line
    fade: '#000000', // fade-to-black overlay
    minimapLift: '#FFB020', // amber L glyph + outline on the minimap
    minimapLiftFill: 'rgba(255, 176, 32, 0.12)', // faint amber fill inside the lift cell
    minimapStairs: '#8FB3C7', // steel stairs glyph
  },

  look: {
    // brushed-steel double doors, flush with the wall
    doorWidth: 0.42, // metres per sliding panel (two panels span ~0.85 m)
    doorHeight: 2.15, // metres
    doorThickness: 0.05, // metres
    doorSlide: 0.5, // metres each panel slides sideways when opening
    doorColor: 0x9aa3ac, // brushed steel tint
    doorRoughness: 0.28,
    doorMetalness: 0.85,
    // frame / call panel / indicator housing (added to the shared trim mesh)
    jambWidth: 0.08,
    frameDepth: 0.14,
    panelSize: [0.16, 0.26, 0.035], // call-button panel (w, h, depth)
    panelHeight: 1.15, // centre height of the call panel
    panelSide: 0.56, // metres to the side of the door centre
    indicatorSize: [0.5, 0.16, 0.07], // floor indicator housing above the doors
    indicatorHeight: 2.36,
    // warm glow from the shaft (emissive only, no real light)
    shaftGlowColor: 0xff8a3d, // warm orange
    shaftGlowOpacity: 0.5, // base glow strength behind the doors
    shaftGlowWidth: 0.82, // metres
    shaftGlowHeight: 2.05,
    // lit arrow on the call panel + floor indicator (same emissive texture)
    indicatorColor: 0xffb020, // amber
    indicatorScale: 1.9, // HDR multiplier on the emissive texture
    indicatorSizeWorld: [0.42, 0.13], // floor indicator quad (w, h)
    callArrowSize: [0.11, 0.11], // call-button lit arrow quad (w, h)
    // wall sign beside the doors: original pictogram + DO NOT USE IN FIRE
    signWidth: 0.72, // metres
    signHeight: 0.36, // metres
    signHeightY: 1.95, // centre height on the wall
    signSide: 1.02, // metres to the side of the door centre (beside the call panel)
    signBrightness: 1.25, // HDR multiplier on the sign texture
    // stairwell look for 'S' cells
    stairSignWidth: 0.7, // metres
    stairSignHeight: 0.3,
    stairSignHeightY: 2.3,
    keepRightWidth: 0.82, // metres, floor decal
    keepRightHeight: 0.42,
    keepRightLift: 0.012, // metres above the floor (polygon offset avoids z-fight)
  },
}

/**
 * BELONGINGS — mechanics 3: the laptop and bag on a small desk beside the
 * player's seat. They glow warm white to tempt; grabbing them (E) holds the
 * player while the round timer and the fire/smoke sims fast-forward, then the
 * player carries them at a slightly slower walk speed.
 *
 * Quick answers:
 *   Grab cost .............. BELONGINGS.penaltySeconds (round seconds lost),
 *                            stepped in BELONGINGS.fastForwardChunk chunks
 *                            inside the BELONGINGS.grabHoldSeconds hold
 *   Carrying slowdown ...... BELONGINGS.carrySpeedFactor (walk speed multiplier)
 *   Grab range ............. BELONGINGS.maxDistance (cells from the items)
 *   Glow ................... BELONGINGS.glow (colour, pulseHz, min/max opacity, intensity)
 */
export const BELONGINGS = {
  maxDistance: 1.6, // cells from the items that show the GRAB prompt / accept E
  grabHoldSeconds: 1.2, // seconds the player is held while grabbing
  penaltySeconds: 5, // round-timer seconds lost to the grab (fire + smoke advance the same 5 s)
  fastForwardChunk: 0.25, // sims are stepped in chunks of this many seconds during the hold
  carrySpeedFactor: 0.92, // walk speed multiplier after grabbing

  dip: {
    pitch: -0.2, // radians the camera pitches down at the peak of the hold
    height: 0.32, // metres the eye drops at the peak of the hold
  },

  glow: {
    color: 0xfff2d8, // warm white outline
    intensity: 12.0, // HDR multiplier on the outline boxes (feeds bloom, shows through the briefing darkness)
    haloIntensity: 5.5, // HDR multiplier on the soft floor halo around the desk
    haloSize: [1.9, 1.5], // metres, floor halo quad (w, d)
    haloHeight: 0.025, // metres above the floor
    pulseHz: 1.4, // glow pulses per second
    minOpacity: 0.45,
    maxOpacity: 1.0,
    thickness: 0.07, // metres the outline box is larger than the item it frames
  },

  strings: {
    prompt: 'GRAB LAPTOP AND BAG',
    grabbing: 'GRABBING...',
    carrying: 'CARRYING: LAPTOP AND BAG',
  },

  colors: {
    grabbing: '#FFB020', // amber while the player is held
    carrying: '#FFB020', // amber carrying note
  },

  look: {
    deskWidth: 0.78, // metres
    deskDepth: 0.56,
    deskHeight: 0.72,
    deskTopColor: 0xc9b18f, // pale wood top
    legColor: 0x8f959c, // steel legs
    laptopBase: [0.36, 0.025, 0.26], // w, h, d
    laptopScreen: [0.36, 0.24, 0.022],
    laptopColor: 0x1a1d22,
    laptopScreenColor: 0x9fb8c8, // faint lit screen
    bagSize: [0.34, 0.24, 0.16], // w, h, d
    bagColor: 0x3a3f47,
    bagStrapColor: 0x23272d,
  },
}

/**
 * NPC — coworker NPCs (mechanics 4, part 1): crowd-followers, the doubter,
 * the SHOUT key (Q), speech bubbles, team status and minimap dots. NPCs are
 * created at runtime from any map; nothing about them is stored in map JSON.
 *
 * Quick answers:
 *   NPC count ................... NPC.count (base 4, max 6, +1 per roomsPerExtra rooms)
 *   Followers per map ........... NPC.followers (small 1, large 2 at largeAtCount NPCs)
 *   Reaction delays ............. NPC.reaction.base + rng() * NPC.reaction.spread
 *   Shout radius / cooldown ..... NPC.shout.radius, NPC.shout.cooldownSeconds
 *   Wall dampening on shout ..... NPC.shout.wallDampen (each wall ×(1 + dampen) distance)
 *   Bump slowdown ............... NPC.bump.slowSeconds, playerSlowFactor, npcSlowFactor
 *   Follower / doubter timeouts . NPC.follower.timeoutSeconds, NPC.doubter.timeoutSeconds
 *   Speech lines ................ NPC.strings (doubt, alert, habit[], evacuate[], shout, prompt)
 *   Exposure → NOT RESPONDING ... NPC.smoke.exposureThreshold, downSeconds, slowFactor
 */
export const NPC = {
  seed: 20261216, // mixed with the map so placement, names, colours and delays are deterministic

  count: {
    base: 4, // NPCs on small maps
    max: 6, // hard cap on large maps
    roomsPerExtra: 3, // +1 NPC for every this many rooms above `base`
  },

  followers: {
    small: 1, // crowd-followers on small maps
    large: 2, // crowd-followers on large maps
    largeAtCount: 5, // maps with at least this many NPCs get the large follower count
  },

  radius: 0.3, // collision circle (cells/metres) — the player cannot walk through an NPC
  speed: 1.65, // cells/s walking speed only (no running anywhere)

  logicDt: 0.1, // seconds between NPC logic ticks (10 Hz); movement is interpolated every frame

  reaction: {
    base: 0.8, // seconds: delay = base + seeded rng() * spread
    spread: 2.0, // seeded spread so people start moving at different times after the alarm
  },

  path: {
    replanSeconds: 1.0, // re-plan about once per second (or when the fire map changes)
    smokeAvoidThreshold: 0.25, // avoid cells with smoke above this when an alternative exists
    waypointRadius: 0.16, // cells: close enough to a waypoint to advance to the next
    millRadius: 0.3, // cells: worried shuffle radius while hesitating near a blockage
    millHz: 0.32, // shuffle cycles per second while hesitating (small, never a lap)
    millSpeedFactor: 0.55, // walking speed multiplier while hesitating
    exitSwitchMargin: 2.5, // cells: a new exit must beat the current target by this much (no flip-flop)
    maxCellEntries: 6, // test guard: nobody should re-enter the same cell more often than this in 60 s
    separationRadius: 0.62, // cells: NPCs push apart inside this distance
    separationStrength: 1.4, // cells/s of push-apart steering
  },

  smoke: {
    exposureThreshold: 0.3, // exposureAt (standing eye height) above this counts as "in smoke"
    slowFactor: 0.6, // walking speed multiplier while in smoke
    downSeconds: 6.0, // continuous seconds in high smoke before NOT RESPONDING (sits down)
    recoverRate: 1.0, // exposure timer drains at this rate (× dt) in clean air
    coughMinGap: 1.2, // seconds between coughs while in smoke
    coughMaxGap: 2.6,
    coughSeconds: 0.35, // length of one cough bob
  },

  follower: {
    timeoutSeconds: 20, // long timeout: hesitating followers redirect to another exit after this
    retrySeconds: 0.5, // how often a hesitating follower retries the blocked route
    smokeRedirectSeconds: 1.0, // seconds in thick smoke before giving up the usual exit
  },

  doubter: {
    timeoutSeconds: 30, // long delay: the doubter finally evacuates at this round time
    maxDistanceFromSeat: 6, // cells: desk-like spot within about this distance of the seat
    minDistanceFromSeat: 1.2, // cells: never spawn on top of the player
  },

  shout: {
    radius: 6, // cells: base shout radius
    cooldownSeconds: 3, // seconds before Q can shout again
    wallDampen: 0.5, // each wall crossed multiplies effective distance by (1 + 0.5) = 1.5
    lineSeconds: 1.2, // seconds the "FIRE!" HUD line stays visible
    ringSeconds: 0.6, // HUD ring expansion animation duration
  },

  bump: {
    slowSeconds: 0.5, // seconds both the player and the NPC slow down after touching
    playerSlowFactor: 0.55, // player walk speed multiplier while bumped
    npcSlowFactor: 0.55, // NPC walk speed multiplier while bumped
    cooldownSeconds: 1.2, // seconds before the same contact can bump again
    slop: 0.03, // cells of extra touch tolerance beyond the two radii
  },

  assembly: {
    standRadius: 1.25, // cells from the assembly point centre where an NPC becomes SAFE
  },

  bubble: {
    maxAlive: 6, // pooled speech-bubble slots (one per NPC at most) in one atlas
    maxDistance: 8, // cells: only shown when the NPC is within this distance of the player
    fadeSeconds: 0.25, // fade in / out time
    doubtSeconds: 3.2, // how long "Probably just a drill..." stays up
    doubtGap: 1.6, // pause before the doubter repeats the line
    habitSeconds: 2.6, // how long a habit line stays up while milling
    habitGap: 0.7, // pause before the next habit line
    alertSeconds: 1.6, // "Fire?!" line
    evacSeconds: 2.2, // evacuation line
    standingHeight: 2.02, // metres above the floor for the bubble tail tip (standing)
    seatedHeight: 1.72, // seated at a desk
    downHeight: 1.3, // collapsed
    wheelHeight: 1.62, // seated in the wheelchair
    // Bubble atlas: one row per pooled slot, drawn to a canvas sized to the
    // measured text and word-wrapped so text is never clipped.
    atlasCellW: 640, // px, one bubble cell width in the atlas
    atlasCellH: 184, // px, one bubble cell height (box + tail)
    fontSize: 38, // px, bubble text (JetBrains Mono 600)
    lineHeight: 46, // px between wrapped lines
    maxTextWidth: 560, // px, wrap width before the text box (never wider than cell - 2*edgePad - 2*padX)
    padX: 26, // px, horizontal padding inside the bubble box
    padY: 18, // px, vertical padding inside the bubble box
    radius: 20, // px, rounded corner radius
    tail: 16, // px, pointer tail height below the box
    edgePad: 10, // px, margin kept free around the bubble inside its cell
    borderWidth: 4, // px, bubble outline
    spriteHeight: 0.38, // metres, bubble height at the reference distance
    refDistance: 3.2, // cells: distance at which spriteHeight applies
    minScale: 0.8, // size multiplier at very close range
    maxScale: 1.65, // size multiplier at maxDistance (stays readable, not huge)
    forwardOffset: 0.35, // metres the bubble floats toward the player
  },

  // Seeded per-person appearance (npcLook.js generateAppearance). All muted
  // and realistic so people read naturally under the warm/dim scene lighting.
  appearance: {
    seed: 0x5eed1a, // mixed with each person's rngSeed
    heights: [0.93, 1.06], // body height scale range (nominal 1.72 m)
    builds: [0.9, 1.1], // shoulder/hip width scale range
    skinTones: [0x8d5f45, 0xb07a5c, 0xc99b7a, 0xdfb391, 0x6b4632, 0xd0a27c], // 6 muted skin tones
    hairStyles: ['short', 'long', 'tied', 'scarf', 'turban', 'bald'],
    hairColors: [0x17120f, 0x2a1d14, 0x4a3320, 0x6b5335, 0x8a8680, 0x3a3a3c],
    scarfColors: [0x7a4b4b, 0x4b6a7a, 0x6a5a7a, 0x4f6d55, 0x8a7650], // scarf / turban colours
    shirtStyles: ['short', 'long', 'kurta', 'formal'],
    trouserStyles: ['trousers', 'trousers', 'skirt', 'skirtLong', 'shorts'],
    trouserColors: [0x23272e, 0x2e3440, 0x3b3a36, 0x1f2a33, 0x40322c, 0x2b2f36],
    skirtColors: [0x3b4a5a, 0x5a4a5a, 0x4a5a4a, 0x5a5244, 0x34404a],
    shoeColors: [0x15171a, 0x2b2118, 0x3a3f46],
    bagColors: [0x3a3f46, 0x4a3b2e, 0x2c3a4a, 0x4a4a3a],
    lanyardColors: [0x3d6fa8, 0xa83d4a, 0x3d8f6a, 0x8a6a3d],
    accessoryChance: {
      glasses: 0.32, // chance of glasses
      lanyard: 0.45, // chance of a lanyard + ID card
      backpack: 0.28, // chance of a backpack
      shoulderBag: 0.22, // chance of a shoulder bag (only when no backpack)
    },
    carryChance: 0.45, // non-doubter coworkers who grab a bag on the way out (visual only)
    eyeColor: 0x15171a, // eyes / brows
    mouthColor: 0x5a2e2a, // mouth line
    idCardColor: 0xe6e8e6, // lanyard ID card
  },

  // Fixed name pool — the first `count` shuffled names are used, deterministic per map.
  names: [
    'R. IYER',
    'M. OKAFOR',
    'S. LINDQVIST',
    'A. MEHRA',
    'J. TAN',
    'K. ABARA',
    'P. NOVAK',
    'D. CASTRO',
  ],

  // Flat muted shirt colours (one per NPC, all different).
  shirts: [0x4f6d8a, 0x7a5a4a, 0x56705a, 0x6f5f7a, 0x8a7650, 0x4a6a6a, 0x8a5a5a, 0x5c6470],

  // Body proportions (friendly capsule-and-sphere figure, nominal 1.65 m,
  // ~6.5 heads tall: rounded, readable, slightly stylised, short thick neck)
  // and animation tunables for the instanced figure built in npcPose.js /
  // npcVisuals.js.
  look: {
    height: 1.65, // metres, nominal standing height before per-person heightScale
    headRadius: 0.125, // metres (head diameter 0.25 → friendly, slightly large head)
    neckLength: 0.035, // metres of visible neck between torso top and head (short)
    neckRadius: 0.078, // metres, thick neck capsule radius
    torsoHeight: 0.52, // metres, hip to shoulder
    torsoTopRadius: 0.2, // metres, shoulder width radius (rounded tapered torso)
    torsoBottomRadius: 0.165, // metres, waist radius (rounded profile ~0.86×top)
    shoulderSpread: 0.225, // metres, arm offset from centre
    hipSpread: 0.085, // metres, leg offset from centre
    upperArmLength: 0.27, // metres, shoulder to elbow
    forearmLength: 0.25, // metres, elbow to wrist
    handRadius: 0.055, // metres, small sphere hand
    armRadius: 0.06, // metres, sleeve radius (rounded, not stick-thin)
    thighLength: 0.43, // metres, hip to knee
    shinLength: 0.43, // metres, knee to ankle
    legRadius: 0.075, // metres, trouser leg radius
    shoeHeight: 0.09, // metres (rounded sphere shoe height)
    shoeWidth: 0.15, // metres (rounded sphere shoe width)
    shoeLength: 0.26, // metres (rounded sphere shoe length)
    hipHeight: 0.86, // metres, standing hip joint height (shoes sit on the floor)
    sitHipHeight: 0.48, // metres, seated hip height on a chair
    chairSeatHeight: 0.46, // metres, chair seat top
    chairWidth: 0.42, // metres, seat / backrest width
    chairBackHeight: 0.42, // metres, backrest height above the seat
    wheelRadius: 0.3, // metres, wheelchair wheel
    // seated / collapsed leg + arm poses
    sitThigh: 1.5, // radians, thighs horizontal on the chair
    sitKnee: 1.5, // radians, shins vertical, feet on the floor
    sitUpperArm: 0.68, // radians, upper arms angled down/forward to the desk
    sitElbow: 0.98, // radians, forearms horizontal, hands on the keyboard
    sitLean: 0.08, // radians forward lean while seated at a desk
    downHipHeight: 0.15, // metres, hip height collapsed on the floor
    downThigh: 1.5, // radians, legs stretched out along the floor
    downKnee: 0.25, // radians, slight knee bend
    downLean: 0.72, // radians forward slump when NOT RESPONDING
    wheelHipHeight: 0.54, // metres, seated in the wheelchair
    wheelThigh: 1.4, // radians, thighs on the wheelchair seat
    wheelKnee: 1.28, // radians, shins down to the footrest
    // animation
    legSwing: 0.55, // radians, walk-cycle leg swing
    armSwing: 0.42, // radians, walk-cycle arm swing (confident followers use ×1.25)
    confidentSwing: 1.25, // stride/arm multiplier for "heading for the usual way"
    walkPhaseRate: 5.2, // radians of walk cycle per metre walked (kept: npc.js reads it)
    bobHeight: 0.035, // metres of body bob per step
    hipTwist: 0.09, // radians of hip / shoulder counter-rotation per step
    kneeBend: 0.75, // radians, max knee flex during the swing phase
    elbowBend: 0.28, // radians, resting elbow bend while walking
    turnRate: 9, // radians/s rendered yaw follows npc.yaw (turning in place)
    headTurnRate: 6.5, // 1/s smoothing of head look-at (short smooth delay)
    headMaxYaw: 1.05, // radians, head look-at clamp either side
    slump: 0.5, // radians forward lean when NOT RESPONDING (legacy alias)
    standSeconds: 0.45, // seconds to blend from seated to standing before walking
    sitDownRate: 5, // 1/s rate to settle back onto a chair
    walkBlendRate: 7, // 1/s rate to fade the walk cycle in/out (no leg snap)
    smokeHunch: 0.24, // extra forward lean in smoke (hunched, slower gait)
    smokeStride: 0.72, // stride/arm multiplier in smoke
    coughShake: 0.02, // metres of head jitter while coughing
    stumbleSeconds: 0.45, // seconds of stumble animation after a bump
    stumbleLean: 0.38, // radians of forward lurch when bumped
    typingSpeed: 7.5, // rad/s hand typing idle
    lookAroundHz: 0.13, // slow idle head glances per second
    // materials (emissive lift is tinted by the per-instance colour in npcVisuals)
    roughness: 0.9,
    metalness: 0,
    emissiveIntensity: 0.07, // tiny tinted lift so figures read in dark rooms
    skinEmissive: 0.16, // small tinted emissive lift for skin so faces read in dark rooms
    hairEmissive: 0.06,
    faceEmissive: 0.45, // faces are unlit-ish so expressions read
    // speech bubble
    bubbleBg: 'rgba(8, 12, 18, 0.94)',
    bubbleBorder: '#9FC2D6',
    bubbleText: '#F2F8FC',
    bubbleFont: '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace',
  },

  strings: {
    prompt: 'SHOUT "FIRE!"', // interaction prompt while an unalerted NPC is in range
    shout: 'FIRE!', // HUD line + shout ring text when Q is pressed
    doubt: 'Probably just a drill...', // the doubter, still WORKING
    alert: 'Fire?!', // reaction when shouted at (ALERTED)
    habit: [
      "This way, it's closest!",
      'Everyone uses this exit!',
      'I always go out this way.',
    ],
    evacuate: ['Okay, okay, moving!', 'Use the other exit!', "Let's go!"],
  },
}

/**
 * REFUGE — mechanics 4, part 2: the coworker who needs help (wheelchair),
 * the area of refuge and the floor-warden roll call. Runtime-only and
 * deterministic per map; nothing here is stored in map JSON.
 *
 * Quick answers:
 *   Helper speed ............... REFUGE.helper.speedFactor (× NPC.speed)
 *   Guiding distance ........... REFUGE.helper.guideDistance (cells ahead before "Wait for me!")
 *   Refuge choice .............. REFUGE.choice (stairs cluster / exit lobby, away from fire)
 *   Roll call text ............. REFUGE.strings.rollCall (title, options, thank, retry)
 *   Helper smoke multiplier .... REFUGE.helper.smokeExposureMultiplier
 *   Player slow while guiding .. REFUGE.helper.playerSlowFactor
 */
export const REFUGE = {
  helper: {
    minNpcs: 4, // no helper on maps with fewer coworkers than this
    maxDistanceFromSeat: 14, // cells: prefer a start within about this distance of the seat
    minExitDistance: 3, // cells: prefer a start away from exits
    candidatePool: 4, // seeded pick from the top N scored cells (deterministic)
    shirt: 0xa66a8a, // distinct muted shirt colour for the helper (not in NPC.shirts)
    speedFactor: 0.5, // helper walk speed = NPC.speed × this (slow: wheelchair)
    canWalk: false, // the helper in this game is a wheelchair user (refuge, never stairs/lifts)
    promptDistance: 1.6, // cells: [H] HELP COWORKER shows within this distance
    followDistance: 1.8, // cells: helper stops about this far behind the player
    guideDistance: 5, // cells: player farther ahead than this -> helper stops: "Wait for me!"
    resumeDistance: 3.5, // cells: player back within this -> helper resumes following
    playerSlowFactor: 0.88, // player walk speed multiplier while guiding the helper
    playerPaceFactor: 1.08, // while guiding, player top speed = helper speed × this (walk together)
    smokeExposureMultiplier: 1.6, // helper exposure + smoke timer build this much faster
    refugeRadius: 0.9, // cells: helper within this of the refuge centre has reached it
    playerNearRefuge: 3, // cells: player must be within this of the refuge for SHELTERED
    replanSeconds: 0.35, // seconds between follow path re-plans
    bubbleSeconds: 3.2, // help line visible time
    bubbleGap: 2.0, // pause before repeating the help line
    waitBubbleSeconds: 1.6, // "Wait for me!" visible time
    waitBubbleGap: 1.2, // pause before repeating "Wait for me!"
  },

  choice: {
    stairsClusterRadius: 1, // Chebyshev radius around an S cell for the refuge cluster (1 = 8 neighbours)
    stairsFallbackRadius: 2, // expand to this radius if the first cluster has no floor cell
    exitLobbyRadius: 1, // Manhattan distance from a non-blocked exit cell for the lobby spot
    awayFromFireWeight: 1, // score weight for distance from the fire start
  },

  warden: {
    vestColor: 0xc8e63c, // hi-vis lime vest / torso colour
    sideOffset: 1.15, // cells from the assembly point centre along the building edge
    bubbleDistance: 9, // cells: warden says "Is everyone here?" within this distance
    bubbleSeconds: 3.0, // how long the line stays up
    bubbleGap: 2.2, // pause before repeating it
  },

  rollCall: {
    maxAttempts: 2, // submit once, resubmit once
    lineSeconds: 2.0, // seconds the warden's line stays up before the result screen
    blockedExitRadius: 3.5, // cells from the blocked exit -> "THE BLOCKED EXIT"
    refugeRadius: 1.5, // cells from the refuge -> "AREA OF REFUGE"
    options: ['refuge', 'desk', 'blocked-exit', 'unknown'], // order shown in WHERE?
  },

  strings: {
    promptHelp: 'HELP COWORKER', // [H] interaction prompt when near the helper
    promptRelease: 'RELEASE COWORKER', // [H] prompt while guiding
    helperHelp: "I can't take the stairs fast. Can you help?", // helper bubble, NEEDS HELP
    waitForMe: 'Wait for me!', // helper bubble when the player gets too far ahead
    sheltered: "I'll wait here. Tell them where I am.", // helper bubble, SHELTERED
    wardenAsk: 'Is everyone here?', // floor warden bubble at the assembly point
    wardenName: 'FLOOR WARDEN', // name shown in the bubble / debug
    rollCall: {
      kicker: 'EXIT B · FLOOR WARDEN',
      title: 'WHO IS MISSING?',
      subtitle: 'Tick every coworker who is not at the assembly point, then say where they were last.',
      where: 'WHERE?',
      options: {
        refuge: 'AREA OF REFUGE',
        desk: 'A DESK INSIDE',
        'blocked-exit': 'THE BLOCKED EXIT',
        unknown: "I DON'T KNOW",
      },
      submit: 'SUBMIT',
      resubmit: 'SUBMIT AGAIN',
      thank: "Thank you. I'll tell the fire service.",
      retry: 'Are you sure? Check the list again.',
      missingCount: (n) => `${n} unaccounted for`,
    },
  },

  colors: {
    sign: '#3DFF8F', // AREA OF REFUGE sign green
    signBg: '#062416', // sign backing
    signText: '#EAF3F8', // sign lettering
    decal: '#3DFF8F', // floor square decal
    rim: '#3DFF8F', // floor rim of light
    minimapRefuge: '#3DFF8F', // shield glyph on the tactical minimap
    minimapInk: '#0B0D10', // knocked-out mark inside the shield
    panel: 'rgba(8, 12, 18, 0.94)', // roll call panel backing
    backdrop: 'rgba(4, 6, 9, 0.78)', // roll call overlay dim
    border: 'rgba(143, 179, 199, 0.32)', // 1 px steel panel line
    steel: '#8FB3C7', // chrome text
    steelDim: 'rgba(170, 199, 217, 0.84)', // secondary text (raised contrast)
    steelFaint: 'rgba(143, 179, 199, 0.34)', // hairlines / option borders
    green: '#3DFF8F', // correct / primary
    greenBg: 'rgba(61, 255, 143, 0.08)',
    greenBgHover: 'rgba(61, 255, 143, 0.16)',
    amber: '#FFB020', // "Are you sure?" line
    red: '#FF3B3B', // wrong answer accent
    ink: '#0B0D10',
  },

  layout: {
    panelWidth: 680, // px, max roll call panel width
    panelPad: 28, // px
    notch: 8, // px, clipped corner
    bracket: 10, // px, corner bracket length
    bracketInset: 6, // px
    kickerSize: TYPE.caption, // ≥ 12 px
    titleSize: TYPE.title, // WHO IS MISSING? (Barlow Condensed)
    bodySize: TYPE.body, // ≥ 15 px
    smallSize: TYPE.caption, // ≥ 12 px
    rowSize: TYPE.label, // coworker names (≥ 14 px)
    optionSize: TYPE.label, // WHERE? options (≥ 14 px)
    buttonSize: TYPE.label, // ≥ 14 px
    fadeIn: 0.35, // seconds
  },

  minimap: {
    glyphSize: 1.0, // cells, shield glyph height
    pulseHz: 0.8, // shield glow pulse cycles per second
  },
}

/**
 * In-game HUD, tactical minimap, pause panel and low-breath vignette.
 * Colours are CSS strings because this layer is DOM, not Three.js. Sizes are
 * CSS pixels; `cells` means grid cells. The sims never read this block — it
 * only changes what the overlay looks like.
 */
export const HUD = {
  updateHz: 10, // Hz, how often HUD text, compass and minimap refresh

  fonts: {
    mono: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    numbers: '"Barlow Condensed", "Inter Tight", Arial, sans-serif',
  },

  layout: {
    margin: 16, // px, inset of the HUD and minimap from the screen corners
    stackGap: 7, // px between the top-left readouts
    timerSize: TYPE.hudTimer, // the big countdown (Barlow Condensed)
    statusSize: TYPE.label, // the one status line
    labelSize: TYPE.label, // BREATH, floor, stance, team title (≥ 14 px)
    chipLabelSize: TYPE.caption, // key-chip captions (secondary, ≥ 12 px)
    barHeight: 8, // px, breath bar height
    barGap: 2, // px between breath segments
    notch: 8, // px, clipped corner size on panels
    cornerTick: 8, // px, L-shaped corner bracket length
    statusFlickerSeconds: 1.6, // one cycle of the blocked-exit flicker
  },

  colors: {
    steel: '#8FB3C7', // UI chrome: labels, compass, keycaps, panel lines
    steelDim: 'rgba(170, 199, 217, 0.84)', // secondary chrome text (raised contrast)
    steelFaint: 'rgba(143, 179, 199, 0.32)', // hairlines, chip borders
    green: '#3DFF8F', // safe / open exit / normal readouts
    amber: '#FFB020', // caution
    red: '#FF3B3B', // danger / blocked exit / failure
    fire: '#FF6A1A', // burning cells on the plan
    ink: '#0B0D10', // knocked-out text on coloured chips
    panel: 'rgba(8, 12, 18, 0.82)', // dark backing for HUD panels
    panelBorder: 'rgba(143, 179, 199, 0.32)', // 1 px steel panel line
    backdrop: 'rgba(4, 6, 9, 0.72)', // pause / map overlay dim
    segmentOff: 'rgba(143, 179, 199, 0.16)', // unlit breath segments
    chipBg: 'rgba(8, 12, 18, 0.7)', // keycap and dev-toggle backing
  },

  timer: {
    amberBelow: 20, // seconds left
    redBelow: 10, // seconds left — also starts the soft pulse
    pulseHz: 1.1, // pulse cycles per second under redBelow
  },

  breath: {
    segments: 20, // bar segments
    width: 168, // px, bar width
    amberBelow: 0.6, // breath fraction
    redBelow: 0.3, // breath fraction
    flickerHz: 3, // flicker cycles per second while breath is draining
    flickerFloor: 0.4, // dimmest opacity of that flicker
  },

  smokeAlertAbove: ROUND.smokeThreshold, // same threshold the breath drain uses

  status: {
    fire: 'FIRE ON YOU',
    smoke: 'SMOKE: GET LOW',
    low: 'STAYING LOW',
    escaped: 'ESCAPED',
    failed: 'FAILED',
    blocked: (id) => `EXIT ${id} BLOCKED`,
  },

  floorFallback: 'GROUND FLOOR', // shown under the status line when the map has no floorLabel

  minimal: {
    idleSeconds: 3, // seconds without a state change before secondary chrome dims
    idleOpacity: 0.3, // opacity of the compass and key chips while idle
  },

  compass: {
    width: 400, // px, strip width (also capped to 36vw in CSS)
    height: 44, // px, strip height
    spanDeg: 150, // degrees of heading shown across the strip
    tickDeg: 15, // minor tick spacing, degrees
    majorDeg: 45, // medium tick spacing, degrees
    cardinalDeg: 90, // N E S W spacing, degrees
    labelSize: 14, // px, cardinal letters (canvas px, ≥ 14)
    exitSize: 14, // px, exit letters
    markerY: 18, // px from top for exit bearing markers
    tickLength: 4, // px, minor tick
    majorLength: 7, // px, 45° tick
    cardinalLength: 10, // px, N/E/S/W tick
    baselineY: 5, // px from bottom for the strip's baseline
    caretSize: 4, // px, centre heading caret
    edgeFade: 0.14, // fraction of strip width faded at each end
    tickColor: 'rgba(143, 179, 199, 0.75)',
    labelColor: '#8FB3C7',
    exitColor: '#3DFF8F',
    blockedColor: '#FF3B3B',
    caretColor: '#8FB3C7',
    backing: 'rgba(8, 12, 18, 0.55)',
    baseline: 'rgba(143, 179, 199, 0.35)',
    edgeFadeColor: 'rgba(8, 12, 18, 0.95)',
  },

  stance: {
    size: 38, // px, icon box height (width follows the SVG aspect)
    standing: 'STANDING',
    crouched: 'CROUCHED',
  },

  // Bottom-left key chips. Only mechanics that exist get a chip; add future
  // mechanics (door, lift, stairs...) here once they are playable.
  chips: [
    { keys: ['W', 'A', 'S', 'D'], label: 'WALK', enabled: true },
    { keys: ['C'], label: 'CROUCH', enabled: true },
    { keys: ['F'], label: 'FEEL DOOR', enabled: true },
    { keys: ['E'], label: 'OPEN / CLOSE', enabled: true },
    { keys: ['Q'], label: 'SHOUT', enabled: true },
    { keys: ['H'], label: 'HELP', enabled: true },
    { keys: ['TAB'], label: 'MAP', enabled: true },
    { keys: ['M'], label: 'MUTE', enabled: true },
    { keys: ['ESC'], label: 'PAUSE', enabled: true },
  ],
  chip: {
    height: TYPE.keyHeight, // keycap height
    minWidth: TYPE.keyHeight, // keycap minimum width
    fontSize: TYPE.chip, // keycap lettering (≥ 14 px)
    gap: 4, // px between keys in a group
    groupGap: 12, // px between chip groups
  },

  prompt: {
    defaultKey: 'F', // keycap used when a stored prompt omits `key`
    example: 'FEEL DOOR', // example label only — the store is empty for now
  },

  team: {
    title: 'TEAM',
    states: {
      working: 'WORKING',
      alerted: 'ALERTED',
      evacuating: 'EVACUATING',
      safe: 'SAFE',
      help: 'NEEDS HELP',
      following: 'FOLLOWING YOU',
      sheltered: 'SHELTERED',
      silent: 'NOT RESPONDING',
    },
    colors: {
      working: '#FFB020',
      alerted: '#FFB020',
      evacuating: '#3DFF8F',
      safe: '#3DFF8F',
      help: '#FFB020',
      following: '#3DFF8F',
      sheltered: '#3DFF8F',
      silent: '#FF3B3B',
    },
    // Dev-only fake roster (shown by the DEV toggle, never in production).
    devFake: [
      { id: 'npc-1', name: 'R. IYER', state: 'evacuating' },
      { id: 'npc-2', name: 'M. OKAFOR', state: 'help' },
      { id: 'npc-3', name: 'S. LINDQVIST', state: 'silent' },
    ],
  },

  vignette: {
    lowBreathBelow: 0.3, // breath fraction under which the vignette narrows + desaturates
    desaturate: 0.72, // CSS saturate() factor applied to the 3D stage
    fireNearCells: 3, // grid cells: fire this close (and low breath) pulses the red edge
    pulseSeconds: 1.5, // one red-edge pulse cycle
    pulseMinOpacity: 0.25,
    pulseMaxOpacity: 0.75,
    red: 'rgba(255, 59, 59, 0.5)', // red edge glow colour
  },

  pause: {
    title: 'DRILL PAUSED',
    subtitle: 'SIMULATION FROZEN',
    resume: 'RESUME',
    restart: 'RESTART ROUND',
    back: 'BACK TO MENU',
    modeLabel: 'MAP MODE',
    modes: { training: 'TRAINING', real: 'REAL' },
    modeHint: {
      training: 'Live minimap all round. Tab opens the plan.',
      real: 'Minimap off after the first 10 seconds. Tab shows nothing after that.',
    },
  },

  map: {
    size: 240, // px, minimap panel square at normal widths
    sizeSmall: 160, // px, minimap panel square under `breakpoint`
    breakpoint: 600, // px viewport width
    title: 'EVACUATION PLAN',
    legend: 'YOU ARE HERE',
    titleSize: TYPE.caption, // mono title (≥ 12 px)
    legendSize: TYPE.caption, // legend text (≥ 12 px)
    inset: 6, // px between the canvas edge and the map
    realModeSeconds: 10, // REAL mode: minimap switches off after this many elapsed seconds
    storageKey: 'exitb.mapMode', // localStorage key: 'training' | 'real' (default training)

    // blueprint static layer, drawn once to an offscreen canvas
    backing: '#070C13', // dark blue-black panel
    floorColor: '#0B1622', // walkable floor
    wallColor: '#3F6480', // steel-blue wall block
    wallEdge: '#6F97B2', // thin wall outline
    doorColor: '#173042', // door cell fill
    doorEdge: '#8FB3C7', // door outline
    gridColor: 'rgba(143, 179, 199, 0.08)', // thin cell grid
    gridMajorColor: 'rgba(143, 179, 199, 0.16)', // every Nth grid line
    gridMajorEvery: 5, // cells between major grid lines
    labelColor: 'rgba(143, 179, 199, 0.55)', // lift / stair glyphs

    // fog of war: never-seen hidden, seen dim, in view bright
    fog: {
      viewRadius: 6, // cells the player can currently see
      losStep: 0.25, // cells per line-of-sight sample
      unseen: '#070C13', // opaque cover over never-seen cells
      dim: 'rgba(4, 8, 13, 0.58)', // overlay on seen cells that are not in view
    },

    // dynamic layer, redrawn at updateHz
    smokeVisibleAbove: 0.02, // concentration below this is not drawn
    smokeColor: '150, 163, 176', // rgb triplet; alpha scales with concentration
    smokeMaxAlpha: 0.5,
    fireColor: '#FF6A1A',
    fireInset: 0.12, // cells
    fireFlicker: 0.25, // alpha wobble
    fireFlickerHz: 6,
    exitColor: '#3DFF8F',
    blockedColor: '#FF3B3B',
    exitSquare: 1.4, // square side, in cells
    exitLetterScale: 1.0, // letter size, in cells
    playerColor: '#3DFF8F',
    playerLength: 1.5, // arrow length, in cells
    playerWidth: 1.0, // arrow width, in cells
    coneHalfAngle: 0.5, // radians either side of facing
    coneLength: 4.5, // cells
    coneAlpha: 0.2,
    ringRadius: 0.9, // cells
    ringPulse: 0.3, // cells of breathing
    ringHz: 0.9, // ring pulses per second
    ringAlpha: 0.5,
    npcColor: '#8FB3C7', // steel-blue NPC dots (in view only, never state colours)
    npcDotRadius: 0.3, // cells, NPC dot radius on the minimap

    // large Tab overlay (the posted wall map)
    overlay: {
      titleSize: TYPE.heading, // large map overlay title
      legendSize: TYPE.caption, // legend text (≥ 12 px)
      calloutText: 'YOU ARE HERE',
      calloutSize: 14, // canvas px, callout label (≥ 14 px)
      calloutOffset: 28, // px from the player marker to the callout box
      closeHint: 'TAB / ESC TO CLOSE',
    },
  },

  logCostAfter: 60, // minimap redraws before logging the average cost once
}

/**
 * Briefing overlay, end-of-round result screen and the run recorder.
 * All new colours, sizes, timings and strings for those three live here.
 *
 * Quick answers:
 *   Briefing timing .... RESULT.briefing.duration / lineDelay / lineFade / floorDelay
 *   Result fade-in ..... RESULT.motion.fadeIn
 *   Strings ............ RESULT.briefing.lines / skipHint, RESULT.headline,
 *                        RESULT.reasons, RESULT.stats, RESULT.buttons, RESULT.keys
 *   Colours ............ RESULT.colors
 *   Sizes .............. RESULT.layout
 *   Recorder rate ...... RESULT.recorder.sampleInterval
 */
export const RESULT = {
  briefing: {
    duration: 3.0, // seconds the briefing overlay stays up before the round starts
    lineDelay: 0.55, // seconds between the first line and the second starting to fade in
    lineFade: 0.5, // seconds each line takes to fade in
    floorDelay: 0.35, // extra seconds after the second line before the floor label fades in
    lines: ['YOU ARE AT YOUR DESK.', 'THE FIRE ALARM JUST WENT OFF.'],
    skipHint: 'ANY KEY OR CLICK TO SKIP',
  },

  recorder: {
    sampleInterval: 0.25, // seconds between run-log samples
    maxSamples: 512, // preallocated sample slots (60 s at 0.25 s = 240, room to spare)
    smokeThreshold: ROUND.smokeThreshold, // exposure above this counts as "in smoke"
    moveSpeed: 0.05, // cells/s: first frame above this marks the first movement
    noFireDistance: 99, // metres stored when no cell is burning
    noLiftDistance: 999, // cells stored when the map has no lift cells
    maxDoorEvents: 64, // preallocated slots per door-event time list
  },

  headline: { won: 'ESCAPED', lost: 'FAILED' },

  reasons: {
    reachedExit: (id) => (id ? `You reached Exit ${id}.` : 'You reached the exit.'),
    burned: 'Fire reached you.',
    noBreath: 'You ran out of breath in the smoke.',
    timeUp: 'Time ran out.',
  },

  stats: {
    time: 'TIME TAKEN',
    breath: 'BREATH LEFT',
    smoke: 'IN SMOKE',
    formatTime: (seconds) => {
      const t = Math.max(0, seconds)
      const m = Math.floor(t / 60)
      const s = t - m * 60
      return `${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`
    },
    formatBreath: (fraction) => `${Math.round(Math.max(0, Math.min(1, fraction)) * 100)}%`,
    formatSeconds: (seconds) => `${Math.max(0, seconds).toFixed(1)}s`,
  },

  buttons: { playAgain: 'PLAY AGAIN', backToMenu: 'BACK TO MENU' },
  keys: { playAgain: 'R / ENTER', backToMenu: 'ESC' },

  motion: {
    fadeIn: 0.5, // seconds the result overlay takes to fade in over the last frame
  },

  colors: {
    briefingBackdrop: 'rgba(4, 6, 9, 0.94)', // dark briefing overlay
    briefingLine1: '#8FB3C7', // steel: where you are
    briefingLine2: '#FF3B3B', // alarm red: what just happened
    briefingFloor: 'rgba(170, 199, 217, 0.84)', // floor label (raised contrast)
    briefingHint: 'rgba(170, 199, 217, 0.62)', // skip hint (raised contrast)
    backdrop: 'rgba(4, 6, 9, 0.78)', // result dim over the frozen last frame
    panel: 'rgba(8, 12, 18, 0.94)', // result panel backing
    border: 'rgba(143, 179, 199, 0.32)', // 1 px steel panel line
    bracket: '#8FB3C7', // corner bracket colour
    steel: '#8FB3C7', // chrome text
    steelDim: 'rgba(170, 199, 217, 0.84)', // labels (raised contrast)
    steelFaint: 'rgba(143, 179, 199, 0.32)', // hairlines, button borders
    steelBg: 'rgba(143, 179, 199, 0.05)', // secondary button fill
    steelBgHover: 'rgba(143, 179, 199, 0.12)', // secondary button hover fill
    steelHover: '#e6f1f7', // secondary button hover text
    green: '#3DFF8F', // ESCAPED headline, primary button
    greenGlow: 'rgba(61, 255, 143, 0.18)', // soft glow behind ESCAPED
    greenDim: 'rgba(61, 255, 143, 0.6)', // key hint on the primary button
    greenBg: 'rgba(61, 255, 143, 0.08)', // primary button fill
    greenBgHover: 'rgba(61, 255, 143, 0.16)', // primary button hover fill
    greenHover: '#d8ffe9', // primary button hover text
    red: '#FF3B3B', // FAILED headline
    redGlow: 'rgba(255, 59, 59, 0.18)', // soft glow behind FAILED
    shadow: 'rgba(0, 0, 0, 0.55)', // panel drop shadow
  },

  layout: {
    panelWidth: 680, // px, max result panel width (three equal one-line buttons fit)
    panelPad: 30, // px, result panel inner padding
    notch: 8, // px, clipped corner size on the panel
    bracket: 10, // px, corner bracket length
    bracketInset: 6, // px, corner bracket inset from the panel edge
    headlineSize: TYPE.headline, // ESCAPED / FAILED (Barlow Condensed)
    reasonSize: TYPE.body, // one reason line (mono)
    statLabelSize: TYPE.caption, // stat captions (≥ 12 px)
    statValueSize: TYPE.heading, // stat numbers (Barlow Condensed)
    buttonSize: TYPE.label, // button lettering (≥ 14 px)
    keySize: TYPE.caption, // keyboard hint on buttons (≥ 12 px)
    briefingLine1Size: TYPE.body, // "YOU ARE AT YOUR DESK."
    briefingLine2Size: TYPE.heading, // "THE FIRE ALARM JUST WENT OFF."
    briefingFloorSize: TYPE.label, // floor label (≥ 14 px)
    briefingHintSize: TYPE.caption, // skip hint (≥ 12 px)
  },
}

/**
 * LOOK — the 3D interior upgrade tunables (surfaces, lighting, furnisher,
 * post-processing). Everything that changes how the world reads lives here.
 *
 * Quick answers:
 *   Brightness .......... LOOK.light.exposure, LOOK.light.ambientIntensity,
 *                         LOOK.light.fixtureIntensity, LOOK.light.playerIntensity,
 *                         LOOK.light.coneIntensity
 *   Shadow strength ..... LOOK.shadow.intensity, LOOK.shadow.bias, LOOK.shadow.radius
 *   Bloom ............... LOOK.post.bloom.intensity / threshold / radius
 *   Furniture density ... LOOK.furnish.density, LOOK.furnish.clutterDensity
 */
export const LOOK = {
  textures: {
    path: '/textures/', // public/textures/ (CC0, see CREDITS.md)
    floor: 'linoleum_brown.jpg',
    plaster: 'painted_plaster_wall.jpg',
    ceiling: 'ceiling_interior.jpg',
    door: 'rough_pine_door.jpg',
  },

  surfaces: {
    // walls: warm brown paint on the bottom, pale plaster above, dark baseboard
    bandHeight: 1.0, // metres of lower warm brown paint
    baseboardHeight: 0.12, // metres
    bandColor: 0x8a6a4c, // warm brown paint tint (multiplies the plaster map)
    plasterColor: 0xcfc9bd, // upper plaster tone
    baseboardColor: 0x2a2622,
    dirtBottom: 0.42, // vertex-colour darkening right at the floor (0..1)
    dirtTop: 0.95, // vertex-colour brightness at the top of the paint band
    wallRoughness: 0.86,
    // floor: glossy linoleum, roughness varies across the sheet
    floorColor: 0xa69c8e,
    floorRoughness: 0.34, // base roughness (gloss)
    floorRoughVariation: 0.18, // +- roughness variation from the variation map
    floorEnvIntensity: 0.85, // reflection strength from the env map
    floorMetalness: 0.06,
    // ceiling tiles
    ceilingColor: 0xb8b4aa,
    ceilingRoughness: 0.92,
    ceilingEnvIntensity: 0.15,
  },

  doors: {
    frameColor: 0x2f2a25,
    leafColor: 0xb59a78,
    leafRoughness: 0.72,
    openAngle: 0.58, // radians ajar (about 33 degrees)
    leafThickness: 0.05,
    leafHeight: 2.15,
    frameWidth: 0.1,
  },

  windows: {
    every: 2, // outer wall cells between windows
    width: 1.1,
    height: 1.3,
    sillHeight: 1.05,
    daylight: 0xeaf4ff, // emissive daylight pane colour
    brightness: 2.6, // HDR multiplier on the pane (feeds bloom)
  },

  fixtures: {
    spacing: 3, // roughly one ceiling panel every N cells along a row
    width: 1.15,
    length: 0.34,
    drop: 0.02, // metres below the ceiling
    color: 0xf2f7ff, // cool fluorescent white
    alarmColor: 0xffb060, // amber emergency tone
    emissiveBase: 3.2, // HDR brightness of a healthy panel
    flickerDepth: 0.55, // how far alarm flicker dips
    flickerHz: 9,
    cutoutCells: 3.5, // panels within this many cells of fire cut out
    cutoutFade: 1.2, // seconds to die once the fire gets close
  },

  light: {
    exposure: 1.05, // renderer tone-mapping exposure (main brightness dial)
    ambientIntensity: 0.22, // hemisphere-ish fill — lower = moodier, deeper shadows
    ambientColor: 0x4a5460, // cool fill
    groundColor: 0x2a2118, // warm floor bounce
    fixtureIntensity: 16, // candela per pooled ceiling light
    fixtureDistance: 9.5, // metres each pooled light reaches
    fixtureDecay: 2,
    playerIntensity: 6, // subtle warm fill carried by the player (was 34)
    playerDistance: 8,
    coneIntensity: 26, // soft forward cone (was 120)
    coneDistance: 16,
    alarmAmbientScale: 0.62, // ambient dims a little during the alarm
    alarmFixtureScale: 0.72, // emergency lights are dimmer + redder
    strobeHz: 1.4, // red/amber strobe pulse rate during the alarm
    strobeDepth: 0.45, // how deep the strobe dips
    alarmDelay: 6, // seconds into the round before the emergency arc begins
    alarmRamp: 2.5, // seconds to ease from calm to full alarm
    lightPool: 6, // fixed pool of real lights (never grows → no shader recompiles)
  },

  shadow: {
    enabled: true,
    mapSize: 1024, // shadow map resolution
    intensity: 0.72, // strength of the shadow-casting fixture's light
    angle: 1.05, // radians, wide downward cone
    penumbra: 0.7,
    distance: 9.5,
    near: 0.1,
    far: 10,
    bias: -0.0025,
    normalBias: 0.02,
    radius: 3, // PCF soft blur radius
  },

  soot: {
    max: 72, // pooled soot decal instances
    growSeconds: 7, // seconds for a soot patch to reach full size
    maxSize: 1.35, // metres wide
    opacity: 0.82,
    color: 0x0a0908,
  },

  props: {
    extinguisherSize: [0.3, 0.62, 0.16],
    extinguisherHeight: 1.25, // centre height on the wall
    alarmStationSize: [0.18, 0.26, 0.06],
    alarmStationHeight: 1.42,
    planSize: [0.72, 0.92],
    planHeight: 1.62,
  },

  furnish: {
    seed: 1337, // fixed seed — same map always furnishes the same way
    density: 0.85, // 0..1 overall share of candidate spots that get furniture
    clutterDensity: 0.6, // 0..1 floor papers / bags / decals
    corridorItemChance: 0.55, // chance a corridor slot gets an item
    maxItemsPerRoom: 40,
    openOfficeMinArea: 36, // cells — above this a room is an open office
    meetingMinArea: 16, // cells — above this (below openOffice) it's meeting/classroom
    classroomEvery: 2, // every Nth medium room becomes a classroom instead of meeting
    aisleWidth: 1, // cells of guaranteed clear aisle
    lowPartitionHeight: 0.95,
    deskHeight: 0.74,
    tableHeight: 0.74,
    chairSeatHeight: 0.45,
    shelfHeight: 1.85,
    lockerHeight: 1.8,
    // building-type bias (map.buildingType; absent or 'auto' = original guessing)
    school: {
      classroomMinArea: 60, // cells — rooms this big become classrooms (desks + board + teacher desk)
      staffRoomMinArea: 12, // cells — rooms this big (below classroom) become staff rooms
    },
    hostel: {
      commonRoomMinArea: 60, // cells — rooms this big become the common room (sofas + table)
      roomMinArea: 8, // cells — rooms this big (below common) become small rooms (bed/wardrobe/desk)
    },
  },

  post: {
    // quality presets cycled with G; Low renders straight to the canvas
    order: ['high', 'medium', 'low'],
    default: 'medium',
    autoDrop: {
      enabled: true,
      frameMs: 22, // rolling average above this ...
      seconds: 3, // ... for this long drops one quality level
    },
    smaa: true,
    bloom: {
      intensity: 0.55, // subtle glow on signs, screens, daylight and lights
      luminanceThreshold: 0.82,
      luminanceSmoothing: 0.25,
      radius: 0.55, // mipmap blur radius (0..1)
    },
    vignette: {
      darkness: 0.42,
      offset: 0.32,
    },
    grain: {
      opacity: 0.035, // film grain strength
    },
    chroma: {
      offset: 0.0005, // very slight chromatic aberration (uv units)
      radialModulation: true,
      modulationOffset: 0.35,
    },
    grade: {
      warmHighlights: [1.06, 1.0, 0.9], // tint applied to bright areas (warm)
      coolShadows: [0.9, 0.98, 1.1], // tint applied to dark areas (cool)
      contrast: 1.06,
      saturation: 1.04,
      lift: 0.0,
    },
    toneMapping: 'ACES_FILMIC',
    ao: {
      quality: 'high', // N8AO only on High
      radius: 0.45,
      distanceFalloff: 1.0,
      intensity: 1.6,
      color: '#0a0c10',
      halfRes: true,
      aoSamples: 16,
      denoiseSamples: 8,
      denoiseRadius: 12,
    },
    presets: {
      high: { dprCap: 2, smaa: true, bloom: true, vignette: true, grain: true, chroma: true, ao: true },
      medium: { dprCap: 1.5, smaa: true, bloom: true, vignette: true, grain: true, chroma: true, ao: false },
      low: { dprCap: 1, post: false }, // no post-processing at all
    },
  },
}

export const COLORS = {
  background: 0x0b0d10,
  floor: 0x20252c,
  wall: 0x3b434e,
  ceiling: 0x1b1d21,
  smoke: 0x0b0d10,
  warm: 0xffb37a,
  exit: 0x3dff8f,
  alarm: 0xff3b3b,
  fire: 0xff6a1a,
  ambient: 0x11161d,
}

/**
 * MAPREAD — photo-to-map upload flow (upload → tracing → result preview).
 * All colours, strings, timings and preview geometry live here.
 * Grid size tunables live in src/maps/photoToMap.js (export GRID).
 */
export const MAPREAD = {
  // Fireworks vision reader (api/read-map.js + fetch('/api/read-map')).
  // ON: READ WITH AI sends the straightened photo to Fireworks, where Nexus
  // Auto (model id "auto") chooses a model to read it. The server needs
  // FIREWORKS_API_KEY (never a VITE_ name) and MAP_READER_DISABLED unset/0.
  // Without a key, or after liveUntil, the player gets the on-device flow only.
  // See docs/reader-tuning.md.
  liveAI: true,

  // End of AI reading (end of 22 December 2026 in India, UTC+05:30). The
  // server checks its own clock: from this moment /api/read-map answers
  // 503 ENDED and never calls Fireworks, with no redeploy needed.
  liveUntil: '2026-12-23T00:00:00+05:30',

  image: {
    maxSide: 1568, // px, longest side after browser-side resize
    jpegQuality: 0.8, // browser-side JPEG compression
    maxBodyBytes: 4 * 1024 * 1024, // server rejects request bodies over ~4 MB
    maxDimension: 10000, // px, sensible upper bound for client-sent width / height
    requestTimeoutMs: 45000, // browser gives up at 45 s (server budget is 40 s)
    accept: 'image/*',
  },

  server: {
    requestBudgetMs: 40000, // whole request incl. one JSON repair must finish within this
  },

  model: {
    defaultModel: 'auto', // Nexus Auto router id (the model that served the request is returned as servedModel)
    maxTokens: 4096, // explicit output cap so the JSON is not cut off
  },

  status: {
    timeoutMs: 4000, // availability check: give up after this and treat as unavailable
  },

  // Best-effort in-memory limit per IP address on the public endpoint. Serverless
  // instances do not share memory, so this only slows a single warm instance.
  rateLimit: {
    maxReads: 6, // POST read requests per IP ...
    windowMs: 10 * 60 * 1000, // ... in 10 minutes
  },

  // Own short error messages only — Fireworks' raw error text is never returned.
  errorMessages: {
    DISABLED: 'The live map reader is off. Photos are traced on your device.',
    ENDED: 'AI map reading has ended. Trace the plan on your device instead.',
    NO_KEY: 'The map reader is not set up on this server.',
    ACCESS_ENDED: 'AI map reading has ended.',
    BUSY: 'The map reader is busy right now. Try again in a few minutes.',
    MODEL_TIMEOUT: 'The map reader took too long to answer. Try again.',
    MODEL_ERROR: 'The map reader could not read this photo. Try again.',
    BAD_JSON: 'The model did not return a valid reading. Try a clearer photo.',
    BUILD_ERROR: 'The reading could not be turned into a map.',
    BAD_REQUEST: 'Body must be JSON: { "image": "<base64 jpeg>", "width": n, "height": n }.',
    TOO_LARGE: 'The photo is too large. Keep the request under about 4 MB.',
    FORBIDDEN: 'This request did not come from this site.',
  },

  tracing: {
    stages: ['READING MAP', 'FINDING EXITS', 'BUILDING GRID'], // cycled while waiting
    stageMs: 1600, // ms each stage stays up before the next one
    scanSeconds: 2.6, // one sweep of the scan line across the photo
    photoOpacity: 0.42, // photo dimming behind the scan line
  },

  preview: {
    size: 480, // px, square canvas edge on desktop
    maxVw: 92, // canvas never wider than this vw
    pad: 16, // px padding inside the canvas
    wallWidth: 1, // px, grid line stroke
    exitFontPx: 9, // px, exit letter on the grid
    labelPx: 8, // px, YOU ARE HERE label
    seatRadius: 3, // px, seat dot
    seatRing: 7, // px, seat ring radius
    bracket: 10, // px, corner bracket length
    bracketInset: 6, // px, corner bracket inset
    notch: 8, // px, clipped corner size on panels
  },

  colors: {
    bg: '#0B0D10', // page background
    glow: '#14171B', // soft radial centre behind the panel
    panel: 'rgba(8, 12, 18, 0.86)', // panel backing
    panelBorder: 'rgba(143, 179, 199, 0.32)', // 1 px steel panel line
    steel: '#8FB3C7', // chrome: labels, brackets, buttons
    steelDim: 'rgba(170, 199, 217, 0.84)', // secondary text (raised contrast)
    steelFaint: 'rgba(143, 179, 199, 0.34)', // hairlines, drop-zone border
    green: '#3DFF8F', // ready / exits / seat / primary action
    amber: '#FFB020', // warnings, doors
    red: '#FF3B3B', // errors
    ink: '#0B0D10', // knocked-out text on signal chips
    floor: '#20252C', // preview floor cells
    wall: '#3B434E', // preview wall cells
    gridLine: 'rgba(143, 179, 199, 0.12)', // preview grid
    scanLine: '#3DFF8F', // tracing scan line
    scanTrail: 'rgba(61, 255, 143, 0.16)', // glow under the scan line
    photoBorder: 'rgba(143, 179, 199, 0.32)',
    buttonPrimaryBg: 'rgba(61, 255, 143, 0.12)',
    buttonPrimaryBorder: 'rgba(61, 255, 143, 0.65)',
    buttonBg: 'rgba(8, 12, 18, 0.7)',
    buttonBorder: 'rgba(143, 179, 199, 0.4)',
    buttonDisabled: 'rgba(143, 179, 199, 0.28)',
    backdrop: 'rgba(4, 6, 9, 0.72)',
  },

  strings: {
    kicker: 'UPLOAD YOUR MAP',
    title: 'Turn your evacuation map into a drill.',
    intro:
      'Photograph the evacuation plan on your wall. A vision model reads it, plain code builds the grid, and you get a read-only preview before you play.',
    dropTitle: 'DROP A PHOTO OF YOUR EVACUATION MAP',
    dropHint: 'or click to choose a JPG or PNG · resized to 1568 px in your browser',
    dropBusy: 'PREPARING PHOTO…',
    back: 'BACK',
    sample: 'USE A SAMPLE BUILDING',
    tracingTitle: 'TRACING MAP',
    tracingNote: 'Usually 5–20 seconds. The photo is sent only to the map reader.',
    errorTitle: 'COULD NOT READ THIS MAP',
    errorGeneric: 'The map reader did not answer. Check your connection and try again.',
    errorTooLarge: 'That photo is too large even after resizing. Try a tighter crop.',
    errorUnreadable: 'That file could not be opened as an image.',
    retry: 'RETRY',
    tryAnother: 'TRY ANOTHER PHOTO',
    previewKicker: 'MAP PREVIEW · READ ONLY',
    previewTitle: 'Here is what the reader saw.',
    confidence: 'MODEL CONFIDENCE',
    issuesTitle: 'ISSUES',
    noIssues: 'No issues found.',
    play: 'PLAY THIS MAP',
    playHint: 'Starts the normal briefing and drill on this map.',
    blockedHint: 'This map has blocking errors, so it cannot be played yet. The fix-the-map editor arrives next.',
    mockBadge: 'MOCK READER · MAP_READER_MOCK=1',
    errorPrefix: 'ERROR',
    warningPrefix: 'WARN',
    seatLabel: 'YOU ARE HERE',
    // two-choice step after straightening (one flow: AI or on-device tracing)
    choiceKicker: 'STEP 3 · CHOOSE HOW TO READ',
    choiceTitle: 'Read this plan with AI, or trace it yourself.',
    choiceAi: 'READ WITH AI',
    choiceDevice: 'TRACE ON MY DEVICE',
    choiceNote: 'READ WITH AI sends this photo to Fireworks, where Nexus Auto chooses a model to read it. Tracing on your device does not.',
    choicePreviewAlt: 'Straightened evacuation plan',
    cancel: 'CANCEL',
    aiNote: 'READ BY AI. CHECK THE EXITS BEFORE YOU PLAY.',
    aiNoteNexus: (name) => `READ THROUGH NEXUS AUTO · ${name}. CHECK THE EXITS BEFORE YOU PLAY.`,
    noticeEndedTitle: 'AI MAP READING HAS ENDED',
    noticeEndedBody:
      'The AI reader ran on Fireworks during the Ultra-fast Buildathon in December 2026, and that access is now over. You can still build your map: press AUTO-SUGGEST for a quick start, or trace the rooms, doors and exits yourself.',
    noticeFailedTitle: 'THE AI READER COULD NOT READ THIS PLAN RIGHT NOW',
    noticeFailedBody:
      'Your photo is still here. Press AUTO-SUGGEST for a quick start, or trace the rooms, doors and exits yourself.',
  },

  layout: {
    panelMax: 1120, // px, max panel width
    panelPad: 28, // px
    gutter: 20, // px, page side gutter
    gap: 14, // px
    titleSize: TYPE.title, // TRACE YOUR PLAN / result title
    bodySize: TYPE.body, // body copy (≥ 15 px)
    labelSize: TYPE.caption, // small labels (≥ 12 px)
    buttonSize: TYPE.label, // buttons (≥ 14 px)
    issueSize: TYPE.caption, // issues list (≥ 12 px)
    panelRadius: 14, // px
  },
}

/**
 * TRACE — on-device photo tracing flow: upload → straighten → TRACE ON MY
 * DEVICE (or READ WITH AI) → editor with the photo underlay. Tracing on the
 * device runs in the browser; the image is never uploaded, stored or logged.
 * Only the READ WITH AI button sends the straightened photo to Fireworks
 * (MAPREAD above). All new strings, colours, timings and thresholds live here.
 *
 * Quick answers:
 *   Default wall threshold .... TRACE.assist.darkness (lower = more lines found)
 *   Default line thickness .... TRACE.assist.lineThickness (1..5 px dilation)
 *   Filled-wall mode .......... TRACE.assist.filled (default false = outline)
 *   Adaptive-threshold window . TRACE.assist.windowDiv / filledWindowDiv
 *   Ink fraction per cell ..... TRACE.assist.inkFraction (grid majority vote)
 *   Floor vs speckle .......... TRACE.assist.floorFraction / minRegionCells
 *   Door gap width ............ TRACE.assist.maxDoorGap (cells)
 *   Grid size ................. GRID in src/maps/photoToMap.js (longSide 44,
 *                               maxWidth 60, maxHeight 40, minSide 6)
 *   Straighten output size .... TRACE.straighten.outLongSide (1000 px)
 *   Upload downscale .......... TRACE.image.maxSide (1400 px)
 *   Underlay opacity .......... TRACE.underlay.opacity
 */
export const TRACE = {
  image: {
    maxSide: 1400, // px, longest side after browser-side resize
    jpegQuality: 0.9, // preview JPEG quality (memory only)
    accept: 'image/*', // file picker
    captureAccept: 'image/*', // camera input (capture="environment" opens the rear camera)
  },

  straighten: {
    inset: 0.06, // initial corner handles sit this fraction inside the photo edge
    outLongSide: 1000, // px, straightened output longest side
    previewLongSide: 520, // px, live straightened preview while dragging
    handleSize: 30, // px, touch target size for a corner handle
    handleRadius: 7, // px, visible handle circle radius
    previewDebounceMs: 60, // ms, coalesce drag moves before re-warping the preview
  },

  assist: {
    darkness: 0.14, // default adaptive threshold (pixel is ink below mean * (1 - darkness))
    lineThickness: 2, // default dilation of the ink mask, 1..5 px
    filled: false, // default wall style: false = dark outlines, true = filled dark walls
    windowDiv: 8, // adaptive window = image long side / this (outline mode)
    filledWindowDiv: 4, // larger window for filled dark walls
    minContrast: 12, // gray levels a pixel must be darker than the local mean to count as ink
    inkFraction: 0.16, // a grid cell is wall when this fraction of its pixels are ink
    floorFraction: 0.08, // enclosed regions smaller than this share of the largest become wall
    minRegionCells: 6, // enclosed regions smaller than this many cells become wall
    maxDoorGap: 2, // widest gap in a wall (cells) suggested as a door
    closeRadius: 1, // dilate/erode passes used to close small gaps in the grid wall mask
    blobStep: 2, // px, colour finder samples every Nth pixel
    greenHue: [85, 170], // HSV hue range for exit symbols
    greenMinSat: 0.35, // HSV saturation floor for exit symbols
    greenMinVal: 0.22, // HSV value floor for exit symbols
    greenMinArea: 24, // full-res px, smallest green blob kept
    seatMinSat: 0.45, // HSV saturation floor for the YOU ARE HERE dot
    seatMinVal: 0.25, // HSV value floor for the YOU ARE HERE dot
    seatMinArea: 24, // full-res px, smallest seat blob kept
    seatHueMaxRed: 20, // red/orange/blue hue ranges for the seat marker
    seatHueMaxOrange: 42,
    seatHueMinBlue: 185,
    seatHueMaxBlue: 255,
    seatHueMinRedWrap: 340,
  },

  sliders: {
    darkness: { min: 0.04, max: 0.4, step: 0.01 }, // DARKNESS slider range
    thickness: { min: 1, max: 5, step: 1 }, // LINE THICKNESS slider range
  },

  underlay: {
    opacity: 0.55, // default photo underlay opacity in the editor
    minOpacity: 0.1,
    maxOpacity: 1,
    step: 0.05,
  },

  // START FROM A BLANK GRID sizes (outer wall drawn, interior floor).
  blank: [
    { id: 'blank30x20', width: 30, height: 20, label: '30 × 20' },
    { id: 'blank40x24', width: 40, height: 24, label: '40 × 24' },
  ],

  strings: {
    kicker: 'TRACE YOUR PLAN',
    title: 'Turn your evacuation map into a drill.',
    intro:
      'Photograph the evacuation plan on your wall. Straighten it, then trace the rooms, doors and exits over the photo on your device — the photo stays in your browser. Or press READ WITH AI to send the straightened photo to Fireworks, where Nexus Auto chooses a model to read it.',
    dropTitle: 'DROP A PHOTO OF YOUR EVACUATION MAP',
    dropHint: 'or click to choose a JPG or PNG · resized to 1400 px in your browser',
    camera: 'USE CAMERA',
    example: 'TRY AN EXAMPLE PHOTO',
    examplesTitle: 'CHOOSE AN EXAMPLE PHOTO',
    exampleRealBadge: 'EXAMPLE PHOTO',
    syntheticBadge: 'SYNTHETIC EXAMPLE',
    close: 'CLOSE',
    straightenKicker: 'STEP 2 · STRAIGHTEN',
    straightenTitle: 'Line up the corners of the plan.',
    straightenHint: 'Drag the four corners onto the corners of the plan. Use SKIP if the photo is already flat.',
    straightenApply: 'STRAIGHTEN & CONTINUE',
    straightenSkip: 'SKIP · PHOTO IS FLAT',
    straightenPreview: 'STRAIGHTENED PREVIEW',
    back: 'BACK',
    assistKicker: 'OPTIONAL · AUTO-SUGGEST',
    assistTitle: 'Auto-suggest a starting grid.',
    assistHint: 'Optional. Works best on clean, high-contrast plans. Everything it suggests is a starting point you fix by hand in the editor.',
    darkness: 'DARKNESS',
    thickness: 'LINE THICKNESS',
    filled: 'WALLS ARE FILLED DARK',
    maskLabel: 'WALL MASK',
    blobsTitle: 'FOUND SYMBOLS',
    blobsEmpty: 'No coloured symbols found. Add exits and a seat in the editor.',
    exitBlob: 'EXIT SYMBOL',
    seatBlob: 'YOU ARE HERE DOT',
    accept: 'ACCEPT',
    ignore: 'IGNORE',
    accepted: 'ACCEPTED',
    ignored: 'IGNORED',
    useTrace: 'USE THIS TRACE',
    tryAnother: 'TRY ANOTHER PHOTO',
    tracing: 'TRACING ON THIS DEVICE…',
    deviceNote: 'TRACED ON YOUR DEVICE. CHECK THE EXITS BEFORE YOU PLAY.',
    suggestAgain: 'AUTO-SUGGEST',
    traceSettings: 'AUTO-SUGGEST (OPTIONAL)',
    autoSuggestNote: 'WORKS BEST ON CLEAN, HIGH-CONTRAST PLANS',
    preTracedBadge: 'PRE-TRACED EXAMPLE',
    underlayLabel: 'PHOTO UNDERLAY',
    underlayOpacity: 'OPACITY',
    underlayToggle: 'SHOW / HIDE (P)',
    underlayHidden: 'UNDERLAY HIDDEN (P)',
    blankTitle: 'START FROM A BLANK GRID',
    blankHint: 'Draw a map by hand with no photo.',
    gridSummary: (w, h) => `GRID ${w} × ${h}`,
    roomsSummary: (n) => `${n} ${n === 1 ? 'ROOM' : 'ROOMS'}`,
    doorsSummary: (n) => `${n} DOOR ${n === 1 ? 'CANDIDATE' : 'CANDIDATES'}`,
    exitsSummary: (n) => `${n} ${n === 1 ? 'EXIT' : 'EXITS'}`,
    seatFound: 'SEAT FOUND',
    seatMissing: 'NO SEAT FOUND',
    errorUnreadable: 'That file could not be opened as an image.',
    errorGeneric: 'Tracing failed on this image. Try another photo.',
  },

  colors: {
    maskInk: 'rgba(11, 13, 16, 0.92)', // wall mask ink over the photo
    maskPaper: 'rgba(255, 255, 255, 0.58)', // wall mask paper over the photo
    quadLine: 'rgba(61, 255, 143, 0.8)', // corner quad outline
    handle: '#3DFF8F', // corner handle ring
    handleFill: 'rgba(8, 12, 18, 0.88)', // corner handle fill
    handleActive: '#FFB020', // corner handle being dragged
    blobExit: '#3DFF8F', // exit blob marker
    blobSeat: '#FF6A1A', // seat blob marker
    blobIgnored: 'rgba(143, 179, 199, 0.35)', // ignored blob marker
    panelBorder: 'rgba(143, 179, 199, 0.22)', // inner panel hairline
    sliderTrack: 'rgba(143, 179, 199, 0.22)', // slider rail
    sliderFill: 'rgba(143, 179, 199, 0.55)', // slider filled part
    sliderThumb: '#8FB3C7', // slider thumb
    summaryText: '#8FB3C7', // summary line
  },

  layout: {
    previewMax: 560, // px, max edge of the straighten / mask preview canvases
    panelPad: 14, // px, inner panel padding
    gap: 14, // px
    labelSize: TYPE.caption, // ≥ 12 px
    bodySize: TYPE.body, // ≥ 15 px
    sliderHeight: 22, // px
  },
}

/**
 * EDITOR — fix-the-map editor, building-type picker, seat labels and the
 * sample-building chooser (all shown on the upload screen / landing).
 *
 * Quick answers:
 *   Editor colours ........ EDITOR.colors (mapped to --ed-* CSS variables)
 *   Tool layout / order ... EDITOR.tools (id, label, shortcut key) + EDITOR.layout
 *   Building type chips ... EDITOR.buildingTypes
 *   Strings ............... EDITOR.strings
 *   Seat label ............ EDITOR.seats.label(index, total)
 *   Sample cards .......... EDITOR.samples.cards (name + type per sample id)
 *
 * To add a fourth building type: add a chip to EDITOR.buildingTypes here, add
 * its thresholds under LOOK.furnish, and add a branch in furnish.js
 * (classifyRoom + placement + item meshes) — see the comment at the top of
 * furnish.js.
 */
export const EDITOR = {
  // Toolbar order and shortcut keys (pressing the key selects the tool).
  // ROOM / CORRIDOR are the default hand-tracing tools (drag a rectangle).
  tools: [
    { id: 'room', label: 'ROOM', key: 'R' },
    { id: 'corridor', label: 'CORRIDOR', key: 'C' },
    { id: 'wall', label: 'WALL', key: 'W' },
    { id: 'floor', label: 'FLOOR', key: 'F' },
    { id: 'door', label: 'DOOR', key: 'D' },
    { id: 'exit', label: 'EXIT', key: 'E' },
    { id: 'lift', label: 'LIFT', key: 'L' },
    { id: 'seat', label: 'SEAT', key: 'S' },
    { id: 'erase', label: 'ERASE', key: 'X' },
  ],

  // GRID SIZE control in the editor (cells across). Height follows the photo
  // aspect ratio and is clamped to minHeight..maxHeight.
  grid: {
    min: 10, // cells across, smallest width
    max: 60, // cells across, largest width
    minHeight: 6, // cells, smallest derived height
    maxHeight: 60, // cells, largest derived height
    step: 1, // cells per slider step
  },

  // Building-type chip row above the editor. 'auto' = original room guessing.
  buildingTypes: [
    { id: 'office', label: 'OFFICE' },
    { id: 'school', label: 'SCHOOL' },
    { id: 'hostel', label: 'HOSTEL' },
    { id: 'auto', label: 'AUTO' },
  ],

  strings: {
    kicker: 'MAP EDITOR',
    title: 'TRACE YOUR PLAN',
    steps: ['1 DRAW ROOMS', '2 CLICK DOORS AND EXITS', '3 PLACE YOUR SEAT'],
    toolsLabel: 'TOOL',
    buildingTypeLabel: 'BUILDING TYPE',
    undo: 'UNDO',
    redo: 'REDO',
    reset: 'RESET TO START',
    toolsHint:
      'ROOM / CORRIDOR: drag a rectangle · DOOR: click a wall (click a door again to remove it) · EXIT: click the outer wall · SHIFT+DRAG fills a rectangle with WALL/FLOOR/LIFT/ERASE · CTRL+Z / CTRL+SHIFT+Z undo / redo',
    rectSize: (w, h) => `${w} × ${h} CELLS`,
    corridorHint: 'A CORRIDOR NEEDS AT LEAST 2 CELLS WIDE.',
    exitInnerHint: 'EXITS GO ON THE OUTER WALL. CLICK A CELL ON THE OUTSIDE EDGE.',
    gridLabel: 'GRID SIZE (CELLS ACROSS)',
    gridLines: 'GRID LINES (G)',
    gridHint: 'The photo stretches to fit the grid.',
    mapFileLabel: 'SAVE / LOAD',
    exportMap: 'EXPORT MAP',
    importMap: 'IMPORT MAP',
    copyJson: 'COPY MAP JSON',
    exportFilename: 'exit-b-map.json',
    exportOk: 'MAP EXPORTED AS exit-b-map.json.',
    exportError: 'EXPORT FAILED.',
    copied: 'MAP JSON COPIED TO THE CLIPBOARD.',
    copyFailed: 'COPY FAILED. USE EXPORT MAP INSTEAD.',
    importError: 'THAT FILE IS NOT A MAP JSON.',
    importOk: 'MAP LOADED.',
    preTracedLabel: 'PRE-TRACED EXAMPLE',
    autoSuggestNote: 'WORKS BEST ON CLEAN, HIGH-CONTRAST PLANS',
    autoSuggestDone: 'SUGGESTION LOADED. CHECK IT AND FIX ANYTHING IT GOT WRONG.',
    exitsTitle: 'EXITS',
    blockedTag: 'BLOCKED · USUAL EXIT',
    openTag: 'OPEN',
    noBlocked: 'No reachable exit from this seat.',
    issuesTitle: 'ISSUES',
    noIssues: 'No issues found.',
    play: 'PLAY THIS MAP',
    playHint: 'Starts the normal briefing and drill on this map. PLAY AGAIN rotates to the next seat.',
    blockedHint: 'This map has errors, so it cannot be played yet. Fix the errors listed above.',
    seatMarker: (n) => `SEAT ${n}`,
    seatCount: (n, max) => `${n} / ${max} SEATS`,
    buildingTypeAutoHint: 'AUTO lets the furnisher guess each room from its size and shape.',
  },

  colors: {
    toolBg: 'rgba(8, 12, 18, 0.7)', // inactive tool button fill
    toolBorder: 'rgba(143, 179, 199, 0.4)', // inactive tool button border
    toolText: '#8FB3C7', // inactive tool label
    toolActiveBg: 'rgba(61, 255, 143, 0.12)', // selected tool fill
    toolActiveBorder: '#3DFF8F', // selected tool border
    toolActiveText: '#3DFF8F', // selected tool label
    toolKey: 'rgba(170, 199, 217, 0.82)', // shortcut key letter on tools (raised contrast)
    chipBg: 'rgba(8, 12, 18, 0.7)', // inactive building-type chip fill
    chipBorder: 'rgba(143, 179, 199, 0.4)', // inactive chip border
    chipText: '#8FB3C7', // inactive chip label
    chipActiveBg: 'rgba(143, 179, 199, 0.16)', // selected building-type chip fill
    chipActiveBorder: '#8FB3C7', // selected chip border
    chipActiveText: '#ffffff', // selected chip label
    hover: 'rgba(143, 179, 199, 0.85)', // hovered cell outline on the canvas
    rectFill: 'rgba(61, 255, 143, 0.16)', // rectangle-fill preview wash
    corridorFill: 'rgba(143, 179, 199, 0.18)', // corridor rectangle preview wash
    snapGuide: 'rgba(143, 179, 199, 0.45)', // faint dashed snap guide at rectangle edges
    snapCorner: '#8FB3C7', // snap corner tick
    doorValid: 'rgba(255, 176, 32, 0.85)', // faint dot on wall cells where a door can be cut
    doorHover: 'rgba(255, 176, 32, 0.45)', // hovered valid wall cell (door tool)
    doorRemove: 'rgba(255, 59, 59, 0.45)', // hovered existing door (click removes it)
    exitHover: 'rgba(61, 255, 143, 0.45)', // hovered outer-wall cell (exit tool)
    exitInvalid: 'rgba(255, 59, 59, 0.35)', // hovered inner cell (exit tool: not allowed)
    statusOk: '#3DFF8F', // status line success
    statusWarn: '#FFB020', // status line hint / warning
    statusError: '#FF3B3B', // status line error
    preTracedBadge: '#3DFF8F', // PRE-TRACED EXAMPLE label
    seatSelected: '#3DFF8F', // selected seat marker (the one the drill uses)
    seatOther: 'rgba(143, 179, 199, 0.7)', // other seat markers
    blockedExit: '#FF3B3B', // blocked usual exit on the canvas + exit list
    blockedExitInk: '#0B0D10', // letter / X knocked out of the red exit
    openExit: '#3DFF8F', // open exit in the list
    exitId: '#8FB3C7', // exit letter in the list
    listBorder: 'rgba(143, 179, 199, 0.22)', // exit list row hairline
  },

  layout: {
    toolbarGap: 6, // px between tool buttons
    toolPadX: 12, // px tool button horizontal padding
    toolPadY: 9, // px tool button vertical padding
    toolFont: TYPE.label, // tool label size (≥ 14 px)
    toolKeyFont: TYPE.caption, // shortcut key size (≥ 12 px)
    toolRadius: 4, // px tool button corner radius
    chipFont: TYPE.label, // building-type chip label (≥ 14 px)
    chipPadX: 14, // px chip horizontal padding
    chipPadY: 9, // px chip vertical padding
    stackGap: 12, // px between editor sections (chips, toolbar, canvas)
    canvasMax: 560, // px editor canvas max edge
    seatRing: 8, // px ring radius around a seat marker
    seatRadius: 3, // px seat dot
    exitListGap: 6, // px between exit list rows
    exitListFont: TYPE.label, // exit list text (≥ 14 px)
    sampleThumb: 148, // px sample card thumbnail square
    sampleThumbPad: 6, // px padding inside the thumbnail
  },

  seats: {
    max: 3, // seats allowed per map
    label: (index, total) => `SEAT ${index + 1} OF ${total}`, // briefing label (1-based)
  },

  samples: {
    title: 'CHOOSE A SAMPLE BUILDING',
    subtitle: 'Hand-built maps. No photo, no network needed.',
    close: 'CLOSE',
    cards: {
      office1: { name: 'OFFICE FLOOR', typeLabel: 'OFFICE', type: 'office' },
      school1: { name: 'SCHOOL WING', typeLabel: 'SCHOOL', type: 'school' },
      hostel1: { name: 'HOSTEL FLOOR', typeLabel: 'HOSTEL', type: 'hostel' },
    },
  },
}

/**
 * DEBRIEF — post-round debrief screen: score breakdown, safety checklist,
 * route replay (player path vs best route) and the shareable card.
 * Pure logic lives in debrief.js + bestRoute.js; drawing in debriefDraw.js;
 * the screen itself in Debrief.jsx.
 *
 * Quick answers:
 *   Score weights ............... DEBRIEF.weights (must sum to 100)
 *   Speed score (margin) ........ ANALYSIS.score.marginShare (mechanics 5: margin / ASET)
 *   Stood-still info line ....... DEBRIEF.speed.showStillAbove (no points penalty)
 *   Checklist thresholds ........ DEBRIEF.thresholds (quick move, smoke share,
 *                                 crouch share, blocked-exit near/crowd window)
 *   Recorder timeline slots ..... DEBRIEF.recorder.maxTimelineCells (fire/smoke growth)
 *   Replay timing / density ..... DEBRIEF.replay (seconds, timestampEvery, arrowEvery)
 *   Strings ..................... DEBRIEF.strings (score labels, checklist labels + why lines,
 *                                 building card items, button labels, share card copy)
 *   Colours ..................... DEBRIEF.colors (+ DEBRIEF.colors.map for the blueprint)
 *   Screen sizes ................ DEBRIEF.layout
 *   Share card layout ........... DEBRIEF.share (1080 x 1350 px, every box/edge/size)
 */
export const DEBRIEF = {
  // Points out of 100. Change these to rebalance the score (keep the sum at 100).
  weights: {
    escaped: 40, // reached the assembly point (full weight only on a win, no partial)
    speed: 20, // margin (ASET - RSET) as a share of ASET; see ANALYSIS.score.marginShare
    route: 15, // best route length / actual path length, capped at 1
    breath: 10, // breath left at the end
    safety: 15, // equal share per applicable checklist item done
  },

  // SPEED component info line: seconds standing still after the alarm before
  // the first movement are shown as "STOOD STILL FOR X s" (information only —
  // the speed points themselves come from the ASET/RSET margin, mechanics 5).
  speed: {
    showStillAbove: 0.2, // seconds: below this the STOOD STILL line is hidden
  },

  // Checklist pass/fail thresholds. Change these to make the safety checks
  // stricter or looser.
  thresholds: {
    quickMoveSeconds: 2.0, // pre-movement at or under this = moved right after the alarm
    maxSmokeShare: 0.15, // share of samples with exposure above the smoke threshold
    minSmokeSeconds: 0.5, // less time than this in smoke -> crouch item NOT APPLICABLE
    crouchShare: 0.5, // share of in-smoke seconds crouched needed to pass
    blockedExitNearCells: 14, // blocked exit within this many cells of the seat -> crowd item applies
    crowdWindowSeconds: 15, // seconds after the alarm checked for walking to the blocked exit
    crowdVisitCells: 3.5, // within this many cells of the blocked exit = walked toward it
  },

  recorder: {
    maxTimelineCells: 1024, // preallocated slots each for fire and smoke growth in runLog.js
  },

  replay: {
    seconds: 5, // REPLAY animation length in seconds
    timestampEvery: 10, // seconds between timestamp marks on the player's path
    arrowEvery: 2.5, // cells between arrowheads on the player's path
    padCells: 2.5, // extra cells shown around the building + assembly point
    padPx: 12, // px padding inside the replay canvas
    maxDpr: 2, // cap devicePixelRatio for the replay canvas
    aspect: 0.72, // canvas height / width
    widthMin: 320, // px, smallest canvas CSS width
    widthMax: 640, // px, largest canvas CSS width
    pathWidth: 2.4, // px, player path line
    bestDash: [6, 5], // px, dashed best-route line
    bestWidth: 1.6, // px
    arrowSize: 5, // px
    labelSize: 10, // px, timestamp + marker labels
    exitFont: 0.56, // exit letter size as a fraction of a cell
    markerRadius: 0.32, // cells, seat / exit-used / assembly markers
    smokeDotRadius: 0.22, // cells, amber in-smoke dots
    fireInset: 0.12, // cells
    smokeCellAlpha: 0.26, // alpha of recorded smoke cells in the replay
    playerDotRadius: 0.3, // cells, moving player marker during replay
  },

  strings: {
    // Entry point on the existing result screen
    seeDebrief: 'SEE DEBRIEF',
    keySeeDebrief: 'D',
    kicker: 'EXIT B · DRILL DEBRIEF',
    title: 'DEBRIEF',
    scoreSuffix: '/ 100',
    scoreLabel: 'SCORE',

    // Score breakdown row labels
    scores: {
      escaped: 'ESCAPED',
      speed: 'SPEED',
      route: 'ROUTE',
      breath: 'BREATH',
      safety: 'SAFETY BEHAVIOUR',
    },
    scoreNotes: {
      escapedWon: 'Reached the assembly point.',
      escapedLost: 'Did not reach the assembly point.',
      speedFailed: 'Not scored on a failed round.',
      speedLeft: (s) => `${s} left on the timer.`,
      stoodStill: (s, pts) =>
        pts > 0 ? `STOOD STILL FOR ${s} s (−${pts} pts)` : `STOOD STILL FOR ${s} s`,
      routeNote: (best, actual) => `Best route ${best} cells · you walked ${actual} cells.`,
      routeNone: 'No best route available.',
      breathNote: (pct) => `${pct}% breath left.`,
      safetyNote: (done, applicable) => `${done} of ${applicable} safety checks done.`,
    },

    // Checklist items: label (the rule), why (one line, real-world reason),
    // detail formatters for what happened this round.
    checklist: {
      title: 'SAFETY CHECKLIST',
      done: 'DONE',
      missed: 'MISSED',
      na: 'NOT APPLICABLE',
      // Every item names the rule it checks (`ruleId`, see src/data/rules.js)
      // and copies that rule's `why` so the debrief and landing never drift.
      items: {
        move: {
          ruleId: 'move',
          label: 'MOVED RIGHT AFTER THE ALARM',
          why: RULES_BY_ID.move.why,
          movedAfter: (s) => `You moved after ${s} s.`,
          stoodStill: (s) => `You stood still for ${s} s after the alarm.`,
          neverMoved: 'You never moved after the alarm.',
        },
        smokeRoute: {
          ruleId: 'avoidSmoke',
          label: 'TOOK A ROUTE THAT AVOIDED SMOKE WHERE ONE EXISTED',
          why: RULES_BY_ID.avoidSmoke.why,
          share: (pct) => `${pct}% of the way you were in smoke.`,
        },
        crouch: {
          ruleId: 'crouch',
          label: 'CROUCHED WHEN IN SMOKE',
          why: RULES_BY_ID.crouch.why,
          detail: (c, s) => `Crouched ${c} s, stood ${s} s in smoke.`,
          na: 'You were never in smoke.',
        },
        felt: {
          ruleId: 'door',
          label: 'FELT DOORS BEFORE OPENING THEM',
          why: RULES_BY_ID.door.why,
          detail: (f, o) => `Felt ${f} ${f === 1 ? 'door' : 'doors'}, opened ${o}.`,
          na: 'You did not open any doors.',
        },
        hotDoor: {
          ruleId: 'door',
          label: 'DID NOT OPEN A HOT DOOR',
          why: RULES_BY_ID.door.why,
          detail: (n) => `Opened ${n} hot ${n === 1 ? 'door' : 'doors'}.`,
          done: 'No hot doors opened.',
          na: 'No doors on this map.',
        },
        closedBehind: {
          ruleId: 'closeDoors',
          label: 'CLOSED DOORS BEHIND YOU',
          why: RULES_BY_ID.closeDoors.why,
          detail: (n) => `Closed ${n} ${n === 1 ? 'door' : 'doors'} behind you.`,
          none: 'You did not close a door behind you.',
          na: 'You did not open any doors.',
        },
        lift: {
          ruleId: 'lift',
          label: 'DID NOT USE THE LIFT',
          why: RULES_BY_ID.lift.why,
          used: 'You took the lift.',
          done: 'You stayed out of the lift.',
          na: 'No lift on this map.',
        },
        belongings: {
          ruleId: 'belongings',
          label: 'DID NOT STOP FOR BELONGINGS',
          why: RULES_BY_ID.belongings.why,
          grabbed: 'You stopped for your laptop and bag.',
          done: 'You left your belongings behind.',
          na: 'Nothing to grab on this map.',
        },
        warned: {
          ruleId: 'warn',
          label: 'WARNED OTHERS',
          why: RULES_BY_ID.warn.why,
          detail: (shouts, alerted) =>
            `Shouted ${shouts} ${shouts === 1 ? 'time' : 'times'}, alerted ${alerted} ${alerted === 1 ? 'coworker' : 'coworkers'}.`,
          none: 'You did not warn anyone.',
          unheard: 'Nobody heard your shout.',
          na: 'No coworkers on this map.',
        },
        assembly: {
          ruleId: 'assembly',
          label: 'WENT TO THE ASSEMBLY POINT AND STAYED OUT',
          why: RULES_BY_ID.assembly.why,
          done: 'You reached the assembly point and stayed out.',
          reentered: 'You went back into the building.',
          failed: 'You did not reach the assembly point.',
        },
        crowd: {
          ruleId: 'twoWays',
          label: 'DID NOT FOLLOW THE CROWD TO THE BLOCKED EXIT',
          why: RULES_BY_ID.twoWays.why,
          walked: 'You walked toward your blocked usual exit.',
          otherWay: 'You went the other way.',
          na: 'Your usual exit was not close to your desk.',
        },
        helped: {
          ruleId: 'help',
          label: 'Helped the coworker who needed help and took them to the area of refuge',
          why: RULES_BY_ID.help.why,
          done: 'You guided them to the area of refuge.',
          doneSafe: 'You guided them out to the assembly point.',
          missed: 'You did not get them to the area of refuge.',
          na: 'No coworker needed help on this map.',
        },
        rollCall: {
          ruleId: 'assembly',
          label: 'Reported who was missing and where',
          why: RULES_BY_ID.assembly.why,
          done: 'You reported who was missing and where (100% correct).',
          partial: (pct, earned, total) =>
            `Roll call: ${pct}% correct (${earned} of ${total} answers).`,
          missed: 'You did not report who was missing and where.',
          na: 'No roll call was needed.',
        },
      },
      npcLine: (safe, total) => `${safe} of ${total} coworkers reached safety`,
      npcLineSheltered: (safe, total, sheltered) =>
        `${safe} of ${total} coworkers reached safety, ${sheltered} sheltered`,
      npcDown: (n) => `${n} not responding`,
    },

    // "CHECK YOUR REAL BUILDING THIS WEEK" card
    building: {
      title: 'CHECK YOUR REAL BUILDING THIS WEEK',
      items: [
        'Find both exits on your floor.',
        'Find the assembly point.',
        'Check that neither exit is blocked or locked.',
        'Walk the second way out once.',
      ],
    },

    // Route replay panel
    replayTitle: 'ROUTE REPLAY',
    legend: {
      you: 'YOU',
      best: 'BEST ROUTE',
      fire: 'FIRE',
      smoke: 'IN SMOKE',
    },
    replayButton: 'REPLAY',
    replayingButton: 'SKIP REPLAY',
    replayHint: (s) => `${s} s replay · skippable`,
    replayReduced: 'Replay is off with reduced motion on.',
    builtIn: (ms) => `BUILT IN ${ms} ms`,

    // Buttons + keys
    buttons: {
      playAgain: 'PLAY AGAIN',
      backToMenu: 'BACK TO MENU',
      saveShare: 'SAVE SHARE CARD',
      backToResult: 'BACK TO RESULT',
    },
    keys: {
      playAgain: 'R / ENTER',
      backToMenu: 'ESC',
      backToResult: 'ESC',
      replay: 'SPACE',
    },
    share: {
      saving: 'RENDERING CARD…',
      saved: 'SHARE CARD SAVED',
      failed: 'COULD NOT SAVE THE CARD',
      title: 'EXIT B',
      subtitle: 'FIRE DRILL DEBRIEF',
      checklistTitle: 'SAFETY CHECKLIST',
      scoreLabel: 'SCORE',
      tagline: 'Know your second way out.',
      won: 'ESCAPED',
      lost: 'FAILED',
      filename: 'exit-b-debrief.png',
      // short checklist labels drawn on the share card (keyed by item id)
      shortChecklist: {
        move: 'MOVED RIGHT AFTER THE ALARM',
        smokeRoute: 'AVOIDED SMOKE',
        crouch: 'CROUCHED IN SMOKE',
        felt: 'FELT DOORS FIRST',
        hotDoor: 'NO HOT DOORS OPENED',
        closedBehind: 'CLOSED DOORS BEHIND YOU',
        lift: 'STAYED OUT OF THE LIFT',
        belongings: 'LEFT BELONGINGS',
        warned: 'WARNED OTHERS',
        assembly: 'REACHED ASSEMBLY, STAYED OUT',
        crowd: 'AVOIDED THE BLOCKED EXIT',
        helped: 'HELPED THE COWORKER WHO NEEDED HELP',
        rollCall: 'REPORTED WHO WAS MISSING AND WHERE',
      },
    },
  },

  colors: {
    backdrop: 'rgba(5, 7, 10, 0.985)', // debrief overlay: the 3D view behind is effectively hidden
    panel: 'rgba(8, 12, 18, 0.94)', // panel backing
    panelAlt: 'rgba(8, 12, 18, 0.7)', // inner panel / card backing
    border: 'rgba(143, 179, 199, 0.32)', // 1 px steel panel line
    hairline: 'rgba(143, 179, 199, 0.16)', // row separators
    bracket: '#8FB3C7', // corner brackets
    steel: '#8FB3C7', // chrome text
    steelDim: 'rgba(170, 199, 217, 0.84)', // secondary text (raised contrast)
    steelFaint: 'rgba(170, 199, 217, 0.66)', // small labels (raised contrast)
    steelBg: 'rgba(143, 179, 199, 0.05)', // secondary button fill
    steelBgHover: 'rgba(143, 179, 199, 0.12)', // secondary button hover
    steelHover: '#e6f1f7', // secondary button hover text
    green: '#3DFF8F', // ESCAPED, done, primary button
    greenDim: 'rgba(61, 255, 143, 0.6)',
    greenBg: 'rgba(61, 255, 143, 0.08)',
    greenBgHover: 'rgba(61, 255, 143, 0.16)',
    greenHover: '#d8ffe9',
    red: '#FF3B3B', // FAILED, missed
    redDim: 'rgba(255, 59, 59, 0.75)',
    amber: '#FFB020', // in-smoke dots, stood-still note
    fire: '#FF6A1A', // fire cells
    ink: '#0B0D10', // knocked-out text on coloured chips
    barTrack: 'rgba(143, 179, 199, 0.14)', // score bar track
    barFill: '#8FB3C7', // score bar fill
    barFillWon: '#3DFF8F', // score bar fill on a win
    // blueprint palette for the replay canvas (matches the minimap)
    map: {
      backing: '#070C13',
      floor: '#0B1622',
      wall: '#3F6480',
      wallEdge: '#6F97B2',
      door: '#173042',
      doorEdge: '#8FB3C7',
      grid: 'rgba(143, 179, 199, 0.08)',
      gridMajor: 'rgba(143, 179, 199, 0.16)',
      gridMajorEvery: 5,
      grass: '#0A1410',
      pavement: '#0D151E',
      fence: 'rgba(143, 179, 199, 0.35)',
      lift: '#FFB020',
      liftFill: 'rgba(255, 176, 32, 0.12)',
      stairs: '#8FB3C7',
      furniture: 'rgba(143, 179, 199, 0.3)',
      exit: '#3DFF8F',
      exitInk: '#0B0D10',
      blocked: '#FF3B3B',
      seat: '#3DFF8F',
      seatRing: 'rgba(61, 255, 143, 0.45)',
      assembly: '#3DFF8F',
      assemblyFill: 'rgba(61, 255, 143, 0.14)',
      playerPath: '#8FB3C7',
      playerArrow: '#8FB3C7',
      bestRoute: '#3DFF8F',
      fire: '#FF6A1A',
      fireGlow: 'rgba(255, 106, 26, 0.35)',
      smoke: '#96A3B0',
      smokeDot: '#FFB020',
      sprinkler: '#5FC8FF', // realism (V1): opened sprinkler head in the replay
      exitUsed: '#3DFF8F',
      playerDot: '#E6F1F7',
      label: '#8FB3C7',
      labelInk: '#0B0D10',
    },
  },

  layout: {
    maxWidth: 1320, // px, debrief content max width
    pad: 24, // px, outer padding
    gap: 16, // px, grid gap
    panelPad: 22, // px, panel inner padding
    bracket: 10, // px, corner bracket length
    bracketInset: 6, // px, corner bracket inset
    notch: 8, // px, clipped corner size on panels
    kickerSize: TYPE.caption, // ≥ 12 px
    titleSize: TYPE.title, // DEBRIEF (Barlow Condensed)
    headlineSize: TYPE.heading, // ESCAPED / FAILED (Barlow Condensed)
    reasonSize: TYPE.body, // ≥ 15 px
    scoreSize: TYPE.score, // big score number (Barlow Condensed)
    scoreSuffixSize: TYPE.body, // ≥ 15 px
    sectionTitleSize: TYPE.label, // ≥ 14 px
    bodySize: TYPE.body, // ≥ 15 px
    smallSize: TYPE.caption, // ≥ 12 px
    itemLabelSize: TYPE.body, // ≥ 15 px (larger, readable checklist text)
    itemWhySize: TYPE.label, // ≥ 14 px
    buttonSize: TYPE.label, // ≥ 14 px
    keySize: TYPE.caption, // ≥ 12 px
    fadeIn: 0.35, // seconds
  },

  // Share card: 1080 x 1350 px PNG rendered on a canvas (no network).
  share: {
    width: 1080,
    height: 1350,
    pad: 64, // px, outer margin
    bg: '#0B0D10', // card background
    panel: '#0E141B', // route image backing / inner panel
    border: 'rgba(143, 179, 199, 0.32)', // 1 px card border
    bracket: '#8FB3C7',
    bracketLength: 26, // px
    bracketInset: 26, // px
    steel: '#8FB3C7',
    steelDim: 'rgba(143, 179, 199, 0.6)',
    green: '#3DFF8F',
    red: '#FF3B3B',
    amber: '#FFB020',
    title: { x: 64, y: 128, size: 112, font: '"Barlow Condensed", "Inter Tight", Arial, sans-serif' },
    subtitle: { x: 68, y: 170, size: 24 },
    result: { right: 1016, y: 116, size: 54 }, // ESCAPED / FAILED top-right
    score: { right: 1016, y: 288, size: 176 }, // big score number
    scoreLabel: { right: 1016, y: 322, size: 22 },
    reason: { x: 64, y: 228, size: 26 }, // one-line reason
    route: { x: 64, y: 356, width: 952, height: 468 }, // route image box
    checklist: {
      x: 64,
      y: 876,
      columns: 2,
      colGap: 40,
      rowHeight: 44, // px per checklist row
      markSize: 26, // px tick/cross glyph
      labelSize: 21, // px label text
      titleSize: 20, // px "SAFETY CHECKLIST"
      titleGap: 40, // px from title baseline to first row
    },
    npc: { x: 64, y: 1222, size: 22 }, // NPC summary line
    tagline: { x: 64, y: 1292, size: 44 }, // "Know your second way out."
    fontMono: '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace',
    fontNumbers: '"Barlow Condensed", "Inter Tight", Arial, sans-serif',
  },
}

/**
 * ANALYSIS — mechanics 5: building graph analysis (critical exit, dead ends,
 * farthest point), exposure dose (ASET vs RSET), block mode, the heat map and
 * the editor REPORT tab. Pure logic lives in src/game/buildingAnalysis.js and
 * src/game/exposure.js; drawing in src/game/heatmapDraw.js + HeatMap.jsx.
 * Everything here is a simplified teaching model, NOT a validated fire
 * simulation, and every distance is in CELLS only.
 *
 * Quick answers:
 *   Dose rate k ................ ANALYSIS.dose.k (dose += k * exposure * dt)
 *   ASET threshold ............. ANALYSIS.dose.asetThreshold (dose units)
 *   Failure threshold .......... ANALYSIS.dose.failureThreshold (dose units)
 *   Speed-score margin share ... ANALYSIS.score.marginShare (full points at margin >= share * ASET)
 *   Finding thresholds ......... ANALYSIS.findings.deadEnd / .singleExitZone
 *   Block mode key + strings ... ANALYSIS.blockMode
 *   Exposure bar strings ....... ANALYSIS.exposure
 *   Heat map colours / size .... ANALYSIS.heat
 *   Editor REPORT debounce ..... ANALYSIS.editor.debounceMs
 */
export const ANALYSIS = {
  // Exposure dose model: dose = k * exposure * dt, summed from the same
  // head-height exposure (smoke.exposureAt) the breath bar already uses.
  dose: {
    k: 0.05, // dose per second at full exposure (0..1): 0.5 exposure for 12 s -> 0.3
    asetThreshold: 0.3, // dose at which conditions are treated as dangerous (ASET)
    failureThreshold: 1.0, // dose at which conditions are treated as unsurvivable
  },

  // SPEED score (20 pts) is the margin: full points at margin >= marginShare *
  // ASET, scaled down linearly to 0 at margin 0 or less.
  score: {
    marginShare: 0.5, // share of ASET the margin must cover for full speed points
  },

  // Finding thresholds for the graph analysis (all distances in cells).
  findings: {
    deadEnd: {
      minDistanceToExit: 8, // a dead-end chain farther than this from any exit is reported
      maxChainCells: 80, // safety cap on how far a degree-2 chain is followed
    },
    singleExitZone: {
      minGapCells: 6, // second-nearest exit at least this much farther than the nearest
      minCells: 4, // connected zone of at least this many cells is reported
    },
  },

  // Block mode: USUAL (exit nearest the seat, the default) or CRITICAL (the
  // exit whose loss raises the average safety distance most).
  blockMode: {
    storageKey: 'exitb.blockMode', // localStorage key ('critical' = CRITICAL mode)
    usual: 'usual',
    critical: 'critical',
    modes: { usual: 'USUAL EXIT', critical: 'MOST CRITICAL' },
    pauseLabel: 'BLOCKED EXIT',
    pauseHint: {
      usual: 'The drill blocks the exit nearest your desk, as usual.',
      critical: 'The drill blocks the exit this floor depends on most.',
    },
    toggleLabel: 'BLOCK THE MOST CRITICAL EXIT',
    criticalLine: (id) => `EXIT ${id} SERVES MOST OF THIS FLOOR.`,
    sameSeatNote: 'IN CRITICAL MODE BOTH SEATS BLOCK THE SAME EXIT.',
  },

  strings: {
    note: 'Simplified teaching model, not a validated simulation.',
    cellsNote: 'Distances in cells.',
    reportTitle: 'BUILDING REPORT',
    editorReportEmpty: 'Add at least one exit to see the building report.',
    updating: 'UPDATING…',
    analysedIn: (ms) => `ANALYSED IN ${ms.toFixed(1)} ms`,
    legendNear: 'NEAR AN EXIT',
    legendFar: 'FAR FROM AN EXIT',
    legendCritical: 'CRITICAL EXIT',
    legendFarthest: 'FARTHEST POINT',
    criticalExit: (id) => `CRITICAL EXIT: ${id}`,
    noExits: 'No exits yet.',
    findings: {
      critical: (id, loadPct, growthPct) =>
        `Exit ${id} carries ${loadPct}% of this floor. If it is blocked the average walk to safety grows by ${growthPct}%.`,
      criticalCutOff: (id, loadPct, n) =>
        `Exit ${id} carries ${loadPct}% of this floor. If it is blocked, ${n} ${n === 1 ? 'cell is' : 'cells are'} cut off from every exit.`,
      average: (d) => `The average walk to an exit is ${d} cells.`,
      farthest: (d) => `The farthest point is ${d} cells from an exit.`,
      deadEndsNone: 'No dead-end corridors.',
      deadEndsOne: (len) => `1 dead-end corridor, ${len} cells long.`,
      deadEndsMany: (count, len) => `${count} dead-end corridors; the longest is ${len} cells long.`,
      singleExitNone: 'No single-exit zones.',
      singleExitOne: (id, cells) => `1 single-exit zone (${cells} cells) relies on Exit ${id} alone.`,
      singleExitMany: (count, cells, id) =>
        `${count} single-exit zones (${cells} cells in total) rely on Exit ${id} alone.`,
    },
  },

  // Exposure bar (debrief): RSET against ASET.
  exposure: {
    title: 'TIME YOU NEEDED VS TIME YOU HAD',
    rsetLabel: 'TIME YOU NEEDED (RSET)',
    asetLabel: 'TIME YOU HAD (ASET)',
    marginLabel: 'MARGIN',
    marginPositive: (s) => `You escaped ${s} s before conditions became dangerous.`,
    marginNegative: (s) => `Conditions became dangerous ${s} s before you reached safety.`,
    marginZero: 'You reached safety just as conditions became dangerous.',
    noRset: 'You did not reach the assembly point.',
    failureNote: (t) => `Dose passed the failure threshold at ${t} s.`,
    asetNotReached: 'Conditions stayed survivable for the whole round.',
    stoodStill: (s) => `STOOD STILL FOR ${s} s`,
    rsetShort: 'RSET',
    asetShort: 'ASET',
    marginShort: 'MARGIN',
    seconds: (s) => `${s} s`,
  },

  // Editor REPORT tab + sample picker preview.
  editor: {
    traceTab: 'TRACE',
    reportTab: 'REPORT',
    debounceMs: 150, // ms after the last edit before the report recomputes
    back: 'BACK',
    reportButton: 'REPORT',
  },

  // Heat map drawing: safety distance, cool steel near exits to amber far away.
  heat: {
    width: 360, // logical canvas size (square), scaled by CSS to fit
    pad: 12, // px padding inside the canvas
    near: '#8FB3C7', // steel blue: next to an exit
    mid: '#C9A85A', // blend midpoint
    far: '#FFB020', // amber: far from any exit
    unreachable: '#5A1E22', // floor that cannot reach an exit at all
    wall: '#3F6480',
    wallEdge: '#6F97B2',
    backing: '#070C13',
    grid: 'rgba(143, 179, 199, 0.08)',
    exit: '#3DFF8F',
    exitInk: '#0B0D10',
    door: '#FFB020',
    critical: '#FF3B3B', // outline around the critical exit
    farthest: '#FF6A1A', // target ring on the farthest point
    seat: '#E6F1F7',
    label: '#8FB3C7',
    legendSize: 9, // px font for exit letters
  },

  debrief: {
    heatWidth: 340, // px CSS width of the heat map in the debrief
    heatMaxDpr: 2,
  },
}

/**
 * SOUND — all audio tunables (stage 1 of the polish pack). Everything is
 * synthesised with the Web Audio API in src/game/audio.js; no audio files.
 *
 * Quick answers:
 *   Overall volume .............. SOUND.masterVolume (0..1), then per-sound gains below
 *   Mute toggle ................. key M, saved in SOUND.storageKey (localStorage)
 *   Voice cap ................... SOUND.maxVoices simultaneous one-shot voices
 *   Smoke low-pass .............. SOUND.muffle.cutoffNormal → cutoffSmoke
 *   Alarm two-tone .............. SOUND.alarm.toneA / toneB / toneSeconds / gain
 *   Footsteps ................... SOUND.footstep.strideCells / gain / filters
 *   Fire crackle ................ SOUND.crackle.radius / gainMax / popGain
 *   Breath < 30% ................ SOUND.breath.threshold / heartbeatGain / breatheGain
 */
export const SOUND = {
  masterVolume: 0.55, // master gain (0..1) — keep the whole mix quiet and headroom-safe
  maxVoices: 16, // cap on simultaneous one-shot voices (footsteps, pops, taps, ...)
  storageKey: 'exitb.muted', // localStorage key for the mute choice ('1' = muted)
  noiseSeconds: 2, // length of the shared white-noise buffer (seconds)
  smoothing: 0.08, // seconds time constant for gain/filter smoothing (setTargetAtTime)
  compressor: { threshold: -14, knee: 18, ratio: 4, attack: 0.004, release: 0.18 }, // limiter — no clipping

  // Smoke / outdoor low-pass across the whole mix (uses smoke.js audioHook muffle 0..1)
  muffle: {
    cutoffNormal: 16000, // Hz, clean air
    cutoffSmoke: 700, // Hz, eyes fully in the smoke layer
  },

  // Two-tone fire alarm loop (starts when the briefing ends)
  alarm: {
    toneA: 880, // Hz, low tone
    toneB: 1100, // Hz, high tone
    toneSeconds: 0.42, // seconds each tone holds before switching
    gain: 0.055, // indoor level (pre-master)
    type: 'triangle',
    indoorCutoff: 3800, // Hz low-pass indoors
    outdoorCutoff: 850, // Hz low-pass outdoors (heard through the walls, muffled)
    outdoorGain: 0.45, // gain multiplier once outside
  },

  // Footsteps: soft noise bursts on a distance-based cadence tied to walk speed
  footstep: {
    strideCells: 0.78, // cells walked per step at normal walk
    crouchStrideCells: 1.05, // longer stride cadence while crouching (slower, fewer steps)
    gain: 0.075, // normal step level
    crouchGain: 0.45, // softer while crouching
    outdoorGain: 1.25, // slightly louder on hard outdoor ground
    duration: 0.09, // seconds per step burst
    freqIndoor: 320, // Hz low-pass indoors (soft, carpeted feel)
    freqOutdoor: 900, // Hz low-pass outdoors (harder ground)
    q: 0.7,
  },

  // Fire crackle: looping filtered noise + random pops, driven by the nearest burning cell
  crackle: {
    radius: 7, // cells: beyond this the crackle is silent
    gainMax: 0.09, // looping hiss level at the fire
    cutoffFar: 450, // Hz low-pass when far
    cutoffNear: 2600, // Hz low-pass when close (brighter)
    popMinGap: 0.18, // seconds between pops (closest)
    popMaxGap: 1.4, // seconds between pops (farthest)
    popGain: 0.11, // peak gain of one pop
    popDuration: 0.035, // seconds
    popFreqMin: 900, // Hz band-pass centre for pops
    popFreqMax: 2600,
    popQ: 1.4,
    panScale: 0.8, // how far the fire pans left/right (0..1)
  },

  // Cough when the eyes are in the smoke layer (paired with the camera cough jitter)
  cough: {
    gain: 0.09, // burst level
    duration: 0.22, // seconds
    freq: 480, // Hz band-pass centre
    q: 0.8,
    pan: 0, // centred
  },

  // Door sounds (direction-aware pan from the door position)
  door: {
    panScale: 0.8,
    tapGain: 0.07, // F feel-door tap
    tapFreq: 340, // Hz triangle blip
    tapFreqEnd: 190,
    tapSeconds: 0.07,
    creakGain: 0.045, // E open creak (sawtooth sweep)
    creakFreq: 170, // Hz
    creakFreqEnd: 95,
    creakSeconds: 0.38,
    creakCutoff: 700, // Hz low-pass
    slamGain: 0.085, // E close slam (low thump + noise)
    slamFreq: 95, // Hz
    slamFreqEnd: 48,
    slamSeconds: 0.2,
    slamNoiseGain: 0.06,
    slamNoiseFreq: 240,
  },

  // Lift trap: ding + sliding doors
  lift: {
    panScale: 0.7,
    dingFreqA: 880, // Hz first ding note
    dingFreqB: 1175, // Hz second ding note
    dingGain: 0.06,
    dingSeconds: 0.45,
    dingGap: 0.16, // seconds between the two notes
    slideGain: 0.055, // sliding doors noise sweep
    slideFreq: 280, // Hz band-pass start
    slideFreqEnd: 850,
    slideSeconds: 0.55,
    slideQ: 1.1,
  },

  // Belongings grab rustle + shout ring
  grab: {
    gain: 0.06,
    duration: 0.24,
    freq: 2400, // Hz band-pass
    q: 0.9,
  },
  shout: {
    gain: 0.08, // sharp ring burst
    freq: 1150, // Hz triangle
    freqEnd: 820,
    seconds: 0.28,
    noiseGain: 0.05,
    noiseFreq: 1800,
    pan: 0,
  },

  // Outdoor night ambience: wind + distant siren (fades in with outdoorAmount)
  ambience: {
    windGain: 0.045, // looping low-passed noise
    windCutoff: 360, // Hz
    windQ: 0.5,
    sirenGain: 0.016, // very quiet distant siren
    sirenMinHz: 560, // Hz sweep low
    sirenMaxHz: 780, // Hz sweep high
    sirenPeriod: 4.6, // seconds per sweep cycle
    sirenCutoff: 1100, // Hz low-pass
    sirenType: 'triangle',
  },

  // Heartbeat + fast breathing when breath is below the threshold
  breath: {
    threshold: 0.3, // breath fraction below which the body reactions start
    heartbeatGain: 0.11, // low thump level
    heartbeatHz: 54, // Hz
    heartbeatSeconds: 0.13, // each thump
    heartbeatGap: 0.2, // seconds between lub and dub
    heartbeatMinRate: 1.1, // beats per second at the threshold
    heartbeatMaxRate: 2.0, // beats per second near zero breath
    breatheGain: 0.04, // fast breathing noise burst
    breatheDuration: 0.22,
    breatheFreq: 900, // Hz band-pass
    breatheQ: 0.7,
    breatheMinRate: 0.9, // breaths per second at the threshold
    breatheMaxRate: 1.9, // near zero breath
  },

  // Soft UI tick on button presses (only while in the game, never on the landing page)
  ui: {
    gain: 0.03,
    freq: 1050, // Hz sine
    seconds: 0.035,
  },

  // Briefing low drone (before the alarm starts)
  briefing: {
    droneGain: 0.055,
    droneHzA: 55, // Hz sine
    droneHzB: 82.5, // Hz sine (fifth)
    droneCutoff: 260, // Hz low-pass
    fadeSeconds: 0.6, // fade in/out
  },

  // Outcome stingers on the result screen
  strings: {
    key: 'M', // mute key label on the HUD sound button + pause panel + key chip
    mute: 'MUTE SOUND', // aria-label when sound is on
    unmute: 'UNMUTE SOUND', // aria-label when sound is off
    on: 'SOUND ON', // visible label on the HUD button (green)
    off: 'SOUND OFF', // visible label on the HUD button (red)
    pauseLabel: 'SOUND',
    modes: { on: 'ON', off: 'OFF' },
    pauseHintOn: 'Sound is on. Press M any time to mute.',
    pauseHintOff: 'Sound is off. Press M any time to turn it back on.',
  },

  outcome: {
    chordNotes: [392, 493.9, 587.3, 784], // G major-ish calm chord (Hz)
    chordGain: 0.045, // per note
    chordAttack: 0.25, // seconds
    chordRelease: 1.6, // seconds
    chordStagger: 0.09, // seconds between notes
    failFrom: 330, // Hz descending tone start
    failTo: 110, // Hz descending tone end
    failSeconds: 1.3,
    failGain: 0.06,
    failType: 'triangle',
  },
}

/**
 * REALISM — V1: the safety systems real buildings have. Every number, string
 * and colour for alarm sounder-strobes, the PA caption, emergency lighting,
 * exit signs and escape-path marking, sprinklers and the pause-panel
 * "Realism effects" toggle lives here.
 *
 * Quick answers:
 *   Toggle on/off ............ REALISM.defaultOn (true), pause panel, saved in
 *                              localStorage REALISM.storageKey ('0' = off)
 *   Sounder spacing .......... REALISM.alarm.corridorSpacing / roomMinArea / roomSpacing
 *   Strobe rate .............. REALISM.alarm.strobeHz (1 Hz, never above 2 Hz;
 *                              disabled when prefers-reduced-motion is set)
 *   PA caption ............... REALISM.strings.paCaption, timings in REALISM.pa
 *   Zone power cut ........... REALISM.emergency (seeded delay, flicker, off)
 *   Floor strips + markers ... REALISM.marking
 *   Sprinklers ............... REALISM.sprinkler (table of building types,
 *                              activation thresholds, growth factor, cooling)
 *   New sound numbers ........ REALISM.audio (T3 alarm pulse, power cut, hiss)
 *   Debrief lessons .......... REALISM.strings.debriefTips
 *
 * GAME ASSUMPTION: which building types have sprinklers in this game is a
 * simple table (REALISM.sprinkler.byBuildingType). It is a game assumption,
 * not a building-code claim; no code numbers are cited or implied.
 */
export const REALISM = {
  defaultOn: true, // "Realism effects" toggle default in the pause panel
  storageKey: 'exitb.realism', // localStorage: '0' = off, anything else = on

  strings: {
    pauseLabel: 'REALISM EFFECTS',
    pauseHint: {
      on: 'Alarm strobes, emergency lighting, floor strips, sprinklers and the PA caption are on.',
      off: 'Off: plays exactly as before — no extra effects, sounds or lessons.',
    },
    modes: { on: 'ON', off: 'OFF' },
    paCaption:
      'Attention please. A fire has been reported. Please leave by the nearest safe exit.',
    debriefTips: {
      title: 'WHAT TO REMEMBER',
      lighting:
        'Emergency lighting and floor strips are there to show the way when the lights fail: stay low and follow them.',
      exitSigns:
        'Exit signs show the planned route, not the safe one: if the way is blocked, use another exit.',
    },
    legendSprinkler: 'SPRINKLER',
  },

  // ---- 1. alarm sounder-strobes --------------------------------------------
  alarm: {
    corridorSpacing: 11, // cells: about one sounder-strobe per 10–12 cells of corridor
    roomMinArea: 24, // cells: rooms at least this big get sounder-strobes
    roomSpacing: 12, // cells between sounders in very large rooms
    mountDrop: 0.06, // metres below the ceiling (ceiling-mounted)
    housing: { w: 0.22, h: 0.07, d: 0.22 }, // red housing box, metres
    lensRadius: 0.075, // white lens disc radius, metres
    strobeHz: 1.0, // pulses per second while the alarm is on (max 2 Hz by rule)
    strobeMin: 0.15, // lens brightness between pulses
    strobeMax: 2.8, // lens HDR brightness at the pulse peak
    haloSize: 0.62, // metres, soft local glow quad under the sounder
    haloMax: 0.85, // additive halo strength at the pulse peak
    colors: { housing: 0xb3201c, lens: 0xffffff, halo: 0xff5a4a },
  },

  // PA announcement caption (caption only — no speech synthesis)
  pa: {
    fadeIn: 0.35, // seconds
    hold: 4.5, // seconds fully visible
    fadeOut: 0.9, // seconds
  },

  // ---- 2. emergency lighting ------------------------------------------------
  emergency: {
    smokeThreshold: 0.35, // cell smoke concentration that counts as heavy smoke
    delayMin: 0.7, // seconds: seeded delay before a zone's normal lights flicker
    delayMax: 2.1,
    flickerSeconds: 0.7, // seconds of flicker before the zone goes dark
    flickerHz: 6, // flicker steps per second (visual only, not the beacon strobe)
    lightSpacing: 12, // cells between emergency wall lights along a zone
    lightHeight: 2.35, // metres above the floor, high on the wall
    fixtureLevel: 0.1, // dim multiplier on the existing light pool (very weak fill)
    lightColor: 0xd6e8ff, // cool white
    lightSize: [0.26, 0.1, 0.06], // small wall fixture box, metres
    lightBrightness: 1.7, // HDR multiplier on the glowing fixture (power lost)
    housingColor: 0x343a42, // dull grey housing while the zone still has mains power
    fixtureEmissiveLift: 0.35, // tinted self-glow factor: dark while powered, bright when glowing
    checkInterval: 0.2, // seconds between zone trigger scans
  },

  // ---- 3. exit signs + escape-path marking ----------------------------------
  exitSign: {
    brightness: 1.45, // HDR multiplier on the sign texture (brighter in the dark)
    width: 0.9, // metres (matches the existing sign plane)
    height: 0.3,
    colors: {
      field: '#0c8a48', // green field
      fieldBlocked: '#b01f1f', // blocked exit: red field
      ink: '#f4fff8', // white running man + lettering + arrow
    },
  },

  marking: {
    strip: {
      width: 0.17, // metres: glowing strip along the corridor floor edge
      length: 1.0, // metres: fills each corridor cell edge to edge (two even chevrons)
      height: 0.022, // metres above the floor (under the smoke layer)
      edgeOffset: 0.34, // cells from the cell centre toward the nearest wall edge
    },
    doorMarker: {
      width: 0.15, // metres, small low marker on the door frame
      height: 0.15,
      heightY: 0.38, // metres above the floor (visible when crouching)
      sideOffset: 0.44, // cells toward the door jamb
    },
    color: '#3dff8f',
    glow: '#1f9c5c',
    brightness: 1.25, // HDR multiplier on the unlit additive material
  },

  // ---- 4. sprinklers ---------------------------------------------------------
  sprinkler: {
    // GAME ASSUMPTION, not a code claim: building types that get sprinklers in
    // this game. No building-code numbers are used or implied.
    byBuildingType: { office: true, school: true, hostel: false, auto: true },
    spacing: 4, // cells between ceiling heads on the grid
    radius: 2.6, // cells a head covers (same zone only)
    activateSmoke: 0.35, // cell smoke concentration that counts as hot layer
    activateLayerBottom: 1.9, // metres: hot layer bottom at/below this counts
    activateSeconds: 2.5, // seconds a head must see fire / hot layer before it opens
    fireGrowthFactor: 0.45, // covered cells: fire spread weight + clock × this (never 0)
    coolRate: 0.055, // m/s the hot-layer bottom rises in covered cells while spraying
    maxActiveHeads: 12, // cap on active heads per round
    headRadius: 0.011, // metres, slim ceiling head stem (2.2 cm across)
    headHeight: 0.075, // metres, short drop from the ceiling to the deflector
    deflectorRadius: 0.023, // metres, small deflector disc (4.6 cm wide)
    headColor: 0x8f8156, // dull brass head (subtle against the ceiling)
    headRoughness: 0.5,
    headMetalness: 0.55,
    spray: {
      maxParticles: 180, // pooled droplet quads (one instanced draw call)
      perHead: 14, // droplets per active head
      speed: 1.6, // fall cycles per second
      coneRadius: 0.62, // metres at the floor
      dropWidth: 0.04, // metres
      dropHeight: 0.16,
      color: 0xcfe8ff,
      opacity: 0.7,
    },
    wet: {
      maxCells: 520, // pooled wet-floor patch instances
      opacity: 0.5, // darker + glossier overlay alpha
      color: 0x0d1319,
      roughness: 0.06, // glossy
      metalness: 0.35,
      envIntensity: 1.5,
      size: 1.04, // metres per covered cell
      height: 0.012, // metres above the floor
    },
  },

  // ---- new sound numbers (synthesised in audio.js) ---------------------------
  audio: {
    alarm: {
      freq: 960, // Hz tone of the three-burst pulse
      type: 'triangle',
      bursts: 3, // short bursts per cycle
      burstSeconds: 0.32, // seconds each burst sounds
      gapSeconds: 0.16, // seconds between bursts
      pauseSeconds: 0.9, // seconds of silence after the third burst
      gain: 0.06, // indoor level (pre-master)
      audibleDistance: 18, // cells at which the alarm reaches its far cutoff
      farCutoffRatio: 0.22, // filter cutoff multiplier at audibleDistance
      doorCutoffRatio: 0.45, // extra cutoff multiplier per closed door
      doorGainFactor: 0.55, // gain multiplier per closed door
      farGainFactor: 0.4, // gain multiplier at audibleDistance
      maxDoors: 3, // closed doors counted for muffling
    },
    powerCut: {
      clickGain: 0.07, // soft click when a zone's power drops
      clickSeconds: 0.025,
      clickFreq: 1400, // Hz band-pass for the click
      humFrom: 120, // Hz hum drop start
      humTo: 46, // Hz hum drop end
      humSeconds: 0.55,
      humGain: 0.045,
      panScale: 0.7,
    },
    sprinkler: {
      hissFreq: 3600, // Hz band-pass centre of the spray hiss
      hissQ: 0.8,
      hissGain: 0.05, // looping hiss level at the active head
      hissRadius: 7, // cells: beyond this the hiss is silent
      startGain: 0.06, // short burst when a head opens
      startSeconds: 0.35,
      panScale: 0.7,
    },
  },
}

/**
 * HOWTO — the HOW TO PLAY card (polish stage 2). Shown once before the first
 * round (remembered in localStorage), reopenable from the pause panel and
 * with the ? key (only while paused / in the briefing — never mid-round).
 *
 * Quick answers:
 *   Seen flag ............ HOWTO.storageKey (localStorage)
 *   Controls list ........ HOWTO.strings.controls (keys + label)
 *   Golden rules ......... HOWTO.strings.rules
 *   Touch-only note ...... HOWTO.strings.touchNote
 */
export const HOWTO = {
  storageKey: 'exitb.howtoSeen', // localStorage flag: '1' once the card has been seen
  key: '?', // reopen key (paused / briefing only)
  strings: {
    kicker: 'EXIT B · HOW TO PLAY',
    title: 'HOW TO PLAY',
    goal: 'Get from your desk to the assembly point outside. Your usual exit is blocked, the building is filling with smoke, and the drill lasts 60 seconds.',
    controlsTitle: 'CONTROLS',
    controls: [
      { keys: ['W', 'A', 'S', 'D'], label: 'MOVE' },
      { keys: ['MOUSE', '← →'], label: 'LOOK' },
      { keys: ['C'], label: 'CROUCH' },
      { keys: ['F'], label: 'FEEL A DOOR' },
      { keys: ['E'], label: 'OPEN / CLOSE A DOOR · GRAB' },
      { keys: ['Q'], label: 'SHOUT "FIRE!"' },
      { keys: ['H'], label: 'HELP COWORKER · CLEAN HUD' },
      { keys: ['TAB'], label: 'MAP' },
      { keys: ['G'], label: 'QUALITY' },
      { keys: ['M'], label: 'MUTE' },
      { keys: ['ESC'], label: 'PAUSE' },
    ],
    rulesTitle: 'THREE GOLDEN RULES',
    rules: ['Crouch under smoke.', 'Feel doors before opening.', 'Never use lifts.'],
    touchNote: 'Exit B is best on a laptop with a keyboard.',
    skipHint: 'ANY KEY OR CLICK TO START',
    closeHint: 'ANY KEY OR CLICK TO CLOSE',
    pauseButton: 'HOW TO PLAY',
    keyHint: '?',
  },
  layout: {
    maxWidth: 840, // px, card max width (wider for the larger type)
    pad: 30, // px, card inner padding
    gap: 20, // px, section gap
    bracket: 10, // px, corner bracket length
    bracketInset: 6, // px, corner bracket inset
    titleSize: TYPE.display, // HOW TO PLAY (Barlow Condensed)
    kickerSize: TYPE.caption, // ≥ 12 px
    sectionSize: TYPE.label, // ≥ 14 px
    bodySize: TYPE.body, // ≥ 15 px (about 1.5× the old 11 px at 1920)
    smallSize: TYPE.label, // control labels ≥ 14 px
    ruleSize: TYPE.rule, // golden rule lines (Barlow Condensed)
    keySize: TYPE.chip, // keycap letters ≥ 14 px
    keyHeight: TYPE.keyHeight, // keycap height
  },
  colors: {
    backdrop: 'rgba(4, 6, 9, 0.86)', // overlay dim
    panel: 'rgba(8, 12, 18, 0.96)', // card backing
    border: 'rgba(143, 179, 199, 0.32)', // 1 px steel line
    hairline: 'rgba(143, 179, 199, 0.16)', // row separators
    bracket: '#8FB3C7', // corner brackets
    steel: '#8FB3C7', // chrome text
    steelDim: 'rgba(170, 199, 217, 0.84)', // labels (raised contrast)
    steelFaint: 'rgba(170, 199, 217, 0.66)', // hint text (raised contrast)
    keyText: '#8FB3C7', // keycap lettering
    keyBg: 'rgba(8, 12, 18, 0.7)', // keycap backing
    keyBorder: 'rgba(143, 179, 199, 0.42)', // keycap border
    green: '#3DFF8F', // golden rule numbers / primary accents
    amber: '#FFB020', // touch-only note
  },
}

/**
 * ABOUT — the About page (polish stage 3): why drills matter, the rules Exit B
 * teaches with their sources, how it works and its limits, how it was built,
 * a note for safety officers and teachers, and credits.
 * Every fact below was checked on its cited page (plain links, no tracking).
 *
 * Quick answers:
 *   Page copy + sources ..... ABOUT.strings (sections, rules[].source, credits)
 *   Layout / colours ........ ABOUT.layout, ABOUT.colors
 */
export const ABOUT = {
  strings: {
    kicker: 'EXIT B · ABOUT',
    title: 'ABOUT EXIT B',
    back: 'BACK',
    pauseButton: 'ABOUT', // button label in the pause panel
    footerLink: 'About', // link label in the landing footer
    whyTitle: 'WHY DRILLS MATTER',
    why: [
      'Most people have never practised leaving the building they spend their days in. Under stress we fall back on habit — and habit is usually the exit we use every morning. Exit B makes you walk the second way out once, before you ever need it.',
      'A drill is not a fire plan. It is a rehearsal: a short, slightly uncomfortable reminder that the usual way out can be taken away, and that the decisions you make in the first seconds matter.',
    ],
    rulesTitle: 'THE RULES EXIT B TEACHES',
    rulesIntro: 'Each rule in the game comes from public fire-safety guidance. The source is shown with every rule.',
    // Derived from src/data/rules.js — the same array the landing deck and the
    // debrief checklist read, so the three can never drift apart.
    rules: RULES.map((r) => ({
      rule: r.title,
      text: r.about,
      source: r.source,
    })),
    factsTitle: 'FIRE GETS DEADLY FAST',
    factsIntro: 'Two facts worth knowing before you need them.',
    facts: [
      {
        rule: 'Fire gets deadly fast.',
        text: 'In five minutes a room can get so hot that everything in it ignites at once — that is called flashover. In less than 30 seconds a small flame can get out of control and turn into a major fire.',
        source: {
          name: 'Georgia Emergency Management and Homeland Security Agency — House Fires',
          url: 'https://gema.georgia.gov/house-fires',
        },
      },
      {
        rule: 'A good drill target: everyone out in three minutes.',
        text: 'Home fire-safety guidance suggests testing your escape plan to see if everyone can be out of the house and at the safe meeting place within three minutes, and planning two escape routes from each room in case one is blocked.',
        source: {
          name: 'Nemours KidsHealth — Fire Safety: What to Know',
          url: 'https://www.nemours.org/kidshealth/parents/articles/fire-safety.html',
        },
      },
    ],
    howTitle: 'HOW IT WORKS — AND ITS LIMITS',
    how: [
      'Exit B is a simplified teaching model, NOT a validated fire simulation. It is built to make a few safety habits feel real, not to predict how a real fire will spread.',
      'The map is traced by you, on your device, from a photo of an evacuation plan on your wall; tracing on your device keeps the photo in your browser. A hand-traced plan is only as accurate as the tracing. You can also press READ WITH AI, which sends the straightened photo to Fireworks, where Nexus Auto chooses a model to read it — the photo leaves your browser only when you choose that button. AI reading stops on 22 December 2026.',
      'Your usual exit — the shortest way out from your seat — is always the one blocked. That is the whole point: the drill is about the second way out.',
      'Fire spreads cell to cell, smoke fills rooms and banks down from the ceiling, closed doors slow it, and the lift is a trap. It is a game model with simple rules, not computational fire dynamics.',
      'The score, safety checklist and debrief are a teaching tool for discussion, not a compliance assessment or a substitute for your building’s official evacuation plan, wardens or local fire code.',
      'It models a single floor, runs on a 60-second drill timer, and has no touch controls.',
    ],
    builtTitle: 'HOW IT WAS BUILT',
    built:
      'Exit B was built with Claude Code through Fireworks Nexus for the Fireworks Ultra-fast Buildathon. It runs in the browser with React, Vite and Three.js; every sound is synthesised live with the Web Audio API (there are no audio files), and the map editor, tracing and debrief all run locally with no backend. READ WITH AI sends the straightened photo to Fireworks, where Nexus Auto chooses a vision model to read it; AI reading stops on 22 December 2026.',
    teachersTitle: 'FOR SAFETY OFFICERS AND TEACHERS',
    teachers:
      'Use it as a conversation starter in a drill or a lesson. Trace your own floor plan from the evacuation map on the wall — or start from a sample building — play one round as a group, then open the debrief together. The route replay, the best route and the safety checklist give you concrete things to discuss: where the usual exit was blocked, where smoke gathered, which doors were felt before opening, and whether everyone reached the assembly point. Everything runs in the browser; tracing keeps the photo on your device (READ WITH AI is the only step that sends the photo to Fireworks), and there is nothing to install.',
    creditsTitle: 'CREDITS',
    credits: [
      'Textures: Poly Haven CC0 assets (see public/textures/CREDITS.md).',
      'Fonts: Inter Tight, Instrument Serif, JetBrains Mono and Barlow Condensed via Fontsource (SIL Open Font License).',
      'Sound: synthesised in the browser with the Web Audio API — no recorded audio.',
      'Map tracing, editor, 3D world and debrief: original code for this project.',
    ],
  },
  layout: {
    maxWidth: 980, // px, content column width
    pad: 24, // px, page padding
    titleSize: TYPE.title, // ABOUT EXIT B (Barlow Condensed)
    sectionSize: TYPE.label, // section titles (≥ 14 px)
    bodySize: TYPE.body, // body text (≥ 15 px)
    ruleTitleSize: TYPE.heading, // rule lines (Barlow Condensed)
    smallSize: TYPE.caption, // source lines / labels (≥ 12 px)
    gap: 16, // px, section gap
  },
  colors: {
    bg: '#0B0D10', // page background
    panel: 'rgba(8, 12, 18, 0.86)', // section panel backing
    border: 'rgba(143, 179, 199, 0.28)', // 1 px steel line
    hairline: 'rgba(143, 179, 199, 0.14)', // row separators
    bracket: '#8FB3C7', // corner brackets
    steel: '#8FB3C7', // headings / chrome
    body: 'rgba(216, 229, 238, 0.92)', // body text (raised contrast)
    steelDim: 'rgba(170, 199, 217, 0.84)', // secondary text (raised contrast)
    steelFaint: 'rgba(170, 199, 217, 0.66)', // small labels (raised contrast)
    green: '#3DFF8F', // rule accents / links
    link: '#3DFF8F', // source links
    amber: '#FFB020', // limits heading accent
  },
}

/**
 * PERF — polish stage 4: load speed and safety net.
 *   - lazy loading / preload timings for the game and editor chunks (App.jsx)
 *   - F3 performance overlay (fps, frame ms, draw calls, quality, NPC count)
 *   - auto-pick of the starting quality preset from the first probeSeconds
 *     of frame times (saved in localStorage so it does not flicker per round)
 *   - error boundary / WebGL-missing card strings and layout
 *
 * Quick answers:
 *   Quality storage ............ PERF.qualityStorageKey (localStorage)
 *   Auto-pick thresholds ....... PERF.probe.highMaxMs / mediumMaxMs, probeSeconds
 *   Preload delay .............. PERF.preloadDelayMs (unused since D2: the landing no longer auto-preloads; hover only)
 *   F3 overlay ................. PERF.overlay.key / updateHz / layout / colors
 *   Error card copy ............ PERF.strings
 */
export const PERF = {
  qualityStorageKey: 'exitb.quality', // localStorage key for the remembered preset
  preloadDelayMs: 1400, // ms after the landing hero mounts before preloading the game chunk
  probe: {
    seconds: 3, // seconds of frame times measured before auto-picking a starting preset
    highMaxMs: 17, // avg frame ms at or under this → HIGH
    mediumMaxMs: 26, // avg frame ms at or under this → MEDIUM (else LOW)
  },
  overlay: {
    key: 'F3', // key that toggles the dev performance overlay
    updateHz: 4, // overlay refresh rate (no per-frame React renders)
    layout: {
      top: 322, // px from the top-right (below the minimap and the sound button)
      right: 16,
      padX: 10,
      padY: 8,
      fontSize: TYPE.caption, // mono labels (≥ 12 px)
      valueSize: TYPE.heading, // numbers (Barlow Condensed)
      gap: 4,
      minWidth: 176, // px
    },
    colors: {
      panel: 'rgba(8, 12, 18, 0.9)',
      border: 'rgba(143, 179, 199, 0.32)',
      label: 'rgba(170, 199, 217, 0.84)',
      value: '#8FB3C7',
      good: '#3DFF8F',
      warn: '#FFB020',
      bad: '#FF3B3B',
    },
  },
  strings: {
    loading: 'LOADING…',
    overlayTitle: 'PERF',
    fps: 'FPS',
    frame: 'FRAME',
    calls: 'CALLS',
    quality: 'QUALITY',
    npcs: 'NPCS',
    errorTitle: 'SOMETHING WENT WRONG.',
    errorBody: 'RELOAD OR TRY A SAMPLE BUILDING.',
    errorReload: 'RELOAD',
    errorSample: 'TRY A SAMPLE BUILDING',
    errorDetails: 'ERROR DETAILS',
    webglTitle: 'WEBGL IS NOT AVAILABLE.',
    webglBody:
      'Exit B needs WebGL to draw the 3D building. Try a recent browser with hardware acceleration turned on, or open it on another device.',
    webglSample: 'TRY A SAMPLE BUILDING',
    webglReload: 'RELOAD',
  },
  errorCard: {
    maxWidth: 600, // px
    pad: 28, // px
    titleSize: TYPE.title, // (Barlow Condensed)
    bodySize: TYPE.body, // ≥ 15 px
    smallSize: TYPE.caption, // ≥ 12 px
    notch: 8, // px
  },
}

export const WALL_HEIGHT = 3
