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

export const WALL_HEIGHT = 3
