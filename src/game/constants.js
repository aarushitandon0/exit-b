// ---------------------------------------------------------------------------
// Exit B — tunables. Everything you might want to feel-test lives in this file.
// ---------------------------------------------------------------------------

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
    millRadius: 0.38, // cells: wander radius while milling near a blockage
    millHz: 0.45, // pacing loops per second while milling
    millSpeedFactor: 0.55, // walking speed multiplier while milling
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
    timeoutSeconds: 20, // long timeout: milling followers redirect to another exit after this
    retrySeconds: 0.5, // how often a milling follower retries the blocked route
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
    maxAlive: 6, // pooled speech-bubble sprites (one per NPC at most)
    maxDistance: 8, // cells: only shown when the NPC is within this distance of the player
    fadeSeconds: 0.25, // fade in / out time
    doubtSeconds: 3.2, // how long "Probably just a drill..." stays up
    doubtGap: 1.6, // pause before the doubter repeats the line
    habitSeconds: 2.6, // how long a habit line stays up while milling
    habitGap: 0.7, // pause before the next habit line
    alertSeconds: 1.6, // "Fire?!" line
    evacSeconds: 2.2, // evacuation line
    standingHeight: 2.06, // metres above the floor for the bubble centre
    seatedHeight: 1.76,
    downHeight: 1.52,
    canvasWidth: 512,
    canvasHeight: 96,
    spriteHeight: 0.42, // metres, world height of the bubble sprite
    fontSize: 30, // px in the 512×96 canvas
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

  look: {
    torsoRadius: 0.16, // metres, capsule radius
    torsoLength: 0.36, // metres, capsule cylinder part (total height = length + 2r = 0.68)
    headRadius: 0.13, // metres
    legRadius: 0.062,
    legLength: 0.78, // metres, hip to foot
    armRadius: 0.048,
    armLength: 0.56,
    hipHeight: 0.84, // standing hip height (leg length + clearance)
    sitHipHeight: 0.5, // seated / collapsed hip height
    shoulderSpread: 0.215, // metres, arm offset from centre
    legSpread: 0.085, // metres, leg offset from centre
    legSwing: 0.55, // radians, walk-cycle leg swing
    armSwing: 0.38, // radians, walk-cycle arm swing
    walkPhaseRate: 5.2, // radians of walk cycle per metre walked
    bobHeight: 0.035, // metres of body bob per step
    slump: 0.55, // radians forward lean when NOT RESPONDING
    sitLean: 0.06, // radians forward lean while seated at a desk
    coughShake: 0.025, // metres of head jitter while coughing
    skin: 0x9c7a63, // muted skin tone
    trousers: 0x23272e, // dark trousers / shoes
    roughness: 0.9,
    metalness: 0,
    emissiveIntensity: 0.05, // tiny lift so figures read in dark rooms
    bubbleBg: 'rgba(8, 12, 18, 0.88)',
    bubbleBorder: '#8FB3C7',
    bubbleText: '#EAF3F8',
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
    timerSize: 60, // px, the big countdown (Barlow Condensed)
    statusSize: 12, // px, the one status line
    labelSize: 9, // px, BREATH, floor, chip labels
    barHeight: 8, // px, breath bar height
    barGap: 2, // px between breath segments
    notch: 8, // px, clipped corner size on panels
    cornerTick: 8, // px, L-shaped corner bracket length
    statusFlickerSeconds: 1.6, // one cycle of the blocked-exit flicker
  },

  colors: {
    steel: '#8FB3C7', // UI chrome: labels, compass, keycaps, panel lines
    steelDim: 'rgba(143, 179, 199, 0.6)', // secondary chrome text
    steelFaint: 'rgba(143, 179, 199, 0.22)', // hairlines, chip borders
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
    width: 360, // px, strip width (also capped to 36vw in CSS)
    height: 34, // px, strip height
    spanDeg: 150, // degrees of heading shown across the strip
    tickDeg: 15, // minor tick spacing, degrees
    majorDeg: 45, // medium tick spacing, degrees
    cardinalDeg: 90, // N E S W spacing, degrees
    labelSize: 11, // px, cardinal letters
    exitSize: 11, // px, exit letters
    markerY: 12, // px from top for exit bearing markers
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
    size: 30, // px, icon box height (width follows the SVG aspect)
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
    { keys: ['TAB'], label: 'MAP', enabled: true },
    { keys: ['ESC'], label: 'PAUSE', enabled: true },
  ],
  chip: {
    height: 20, // px, keycap height
    minWidth: 20, // px, keycap minimum width
    fontSize: 9, // px, keycap lettering
    gap: 3, // px between keys in a group
    groupGap: 10, // px between chip groups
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
      silent: 'NOT RESPONDING',
    },
    colors: {
      working: '#FFB020',
      alerted: '#FFB020',
      evacuating: '#3DFF8F',
      safe: '#3DFF8F',
      help: '#FFB020',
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
    titleSize: 9, // px, mono title
    legendSize: 8, // px, legend text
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
      titleSize: 14, // px
      legendSize: 10, // px
      calloutText: 'YOU ARE HERE',
      calloutSize: 11, // px
      calloutOffset: 26, // px from the player marker to the callout box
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
    briefingFloor: 'rgba(143, 179, 199, 0.6)', // steel-dim floor label
    briefingHint: 'rgba(143, 179, 199, 0.3)', // faint skip hint
    backdrop: 'rgba(4, 6, 9, 0.78)', // result dim over the frozen last frame
    panel: 'rgba(8, 12, 18, 0.94)', // result panel backing
    border: 'rgba(143, 179, 199, 0.32)', // 1 px steel panel line
    bracket: '#8FB3C7', // corner bracket colour
    steel: '#8FB3C7', // chrome text
    steelDim: 'rgba(143, 179, 199, 0.6)', // labels
    steelFaint: 'rgba(143, 179, 199, 0.22)', // hairlines, button borders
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
    panelWidth: 460, // px, max result panel width
    panelPad: 26, // px, result panel inner padding
    notch: 8, // px, clipped corner size on the panel
    bracket: 10, // px, corner bracket length
    bracketInset: 6, // px, corner bracket inset from the panel edge
    headlineSize: 68, // px, ESCAPED / FAILED (Barlow Condensed)
    reasonSize: 13, // px, one reason line (mono)
    statLabelSize: 9, // px, stat captions
    statValueSize: 26, // px, stat numbers (Barlow Condensed)
    buttonSize: 11, // px, button lettering
    keySize: 8, // px, keyboard hint on buttons
    briefingLine1Size: 15, // px, "YOU ARE AT YOUR DESK."
    briefingLine2Size: 22, // px, "THE FIRE ALARM JUST WENT OFF."
    briefingFloorSize: 10, // px, floor label
    briefingHintSize: 8, // px, skip hint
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
  // Live Fireworks vision reader (api/read-map.js + fetch('/api/read-map')).
  // OFF by default: the shipped game traces photos on-device (TRACE below).
  // Set to true (and set FIREWORKS_API_KEY in .env, MAP_READER_DISABLED unset)
  // to bring the server-side reader back. See docs/reader-tuning.md.
  liveAI: false,

  image: {
    maxSide: 1568, // px, longest side after browser-side resize
    jpegQuality: 0.8, // browser-side JPEG compression
    maxBodyBytes: 4 * 1024 * 1024, // server rejects request bodies over ~4 MB
    requestTimeoutMs: 55000, // client gives up before the 40 s model timeout + retry
    accept: 'image/*',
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
    steelDim: 'rgba(143, 179, 199, 0.6)', // secondary text
    steelFaint: 'rgba(143, 179, 199, 0.22)', // hairlines, drop-zone border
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
  },

  layout: {
    panelMax: 980, // px, max panel width
    panelPad: 28, // px
    gutter: 20, // px, page side gutter
    gap: 14, // px
    titleSize: 30, // px
    bodySize: 12, // px
    labelSize: 9, // px
    buttonSize: 11, // px
    issueSize: 11, // px
    panelRadius: 14, // px
  },
}

/**
 * TRACE — on-device photo tracing flow: upload → straighten → TRACE ASSIST →
 * editor with the photo underlay. Everything runs in the browser; the image
 * is never uploaded, stored or logged. All new strings, colours, timings and
 * thresholds live here.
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
      'Photograph the evacuation plan on your wall. Straighten it, then trace the rooms, doors and exits over the photo on your device. The photo never leaves this browser.',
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
    labelSize: 9, // px
    bodySize: 11, // px
    sliderHeight: 18, // px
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
    toolKey: 'rgba(143, 179, 199, 0.55)', // shortcut key letter on tools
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
    toolPadX: 10, // px tool button horizontal padding
    toolPadY: 7, // px tool button vertical padding
    toolFont: 10, // px tool label size
    toolKeyFont: 8, // px shortcut key size
    toolRadius: 4, // px tool button corner radius
    chipFont: 9, // px building-type chip label
    chipPadX: 12, // px chip horizontal padding
    chipPadY: 7, // px chip vertical padding
    stackGap: 10, // px between editor sections (chips, toolbar, canvas)
    canvasMax: 560, // px editor canvas max edge
    seatRing: 8, // px ring radius around a seat marker
    seatRadius: 3, // px seat dot
    exitListGap: 4, // px between exit list rows
    exitListFont: 10, // px exit list text
    sampleThumb: 132, // px sample card thumbnail square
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

export const WALL_HEIGHT = 3
