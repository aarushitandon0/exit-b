// ---------------------------------------------------------------------------
// Landing story: motion tunables, copy and chapter ids.
//
// Scroll lengths are multiples of the viewport height (1.5 = 150% viewport of
// pinned scroll). Easing names are GSAP eases. Colours are NOT here — they are
// CSS variables in landing.css and are read by the word reveal at runtime.
// ---------------------------------------------------------------------------

import { RULES } from '../data/rules.js'

export const MOTION = {
  /** Pinned scroll length per chapter, in viewport heights. */
  scroll: {
    hero: 1.5,
    problem: 1.9,
    idea: 1.5,
    build: 2.0,
    // ~0.65 viewport heights per rule card so the deck keeps the same pace
    // as the old 5-card / 3.0vh version whatever the rule count is.
    rules: RULES.length * 0.65,
    habit: 2.2,
  },

  /** GSAP scrub lag (seconds) for pinned timelines. The hero camera smooths
   *  separately inside AttractScene so the push feels weighty. */
  scrub: 0.55,

  /** Share of each deck step spent dwelling on a card (0–0.45). */
  deckDwell: 0.22,

  /** Lenis smooth-scroll settings. */
  lenis: {
    lerp: 0.085,
    wheelMultiplier: 0.9,
  },

  /** Eases used across the page. */
  ease: {
    move: 'power3.inOut',
    out: 'power2.out',
    soft: 'power1.inOut',
    none: 'none',
    lenis: (t) => 1 - Math.pow(1 - t, 4),
  },

  /** Scroll-driven camera push in chapter 0 (hero). */
  camera: {
    smoothing: 3.4, // 1/s — higher snaps faster, lower feels heavier
    fovEnd: 42, // degrees at the blocked sign (starts at ATTRACT.fov)
    signFill: 0.94, // share of the viewport width the sign should span
    minStop: 0.45, // metres before the sign at the closest
    maxStop: 3.0, // metres before the sign at the farthest (portrait)
    lookStart: 0.38, // camera progress where it starts tilting up to the sign
    lookEnd: 0.98, // camera progress where it is looking straight at the sign
  },
}

export const CHAPTERS = [
  { id: 'top', nav: 'Intro', label: '00 · START' },
  { id: 'problem', nav: 'The problem', label: '01 · THE PROBLEM' },
  { id: 'idea', nav: 'The idea', label: '02 · THE IDEA' },
  { id: 'build', nav: 'The build', label: '03 · THE BUILD' },
  { id: 'rules', nav: 'The rules', label: '04 · THE RULES' },
  { id: 'habit', nav: 'The habit', label: '05 · THE HABIT' },
]

// ---------------------------------------------------------------------------
// Copy. Segments are split into words for the scrubbed reveal; joining the
// segments (and their words with single spaces) reproduces the copy exactly.
// ---------------------------------------------------------------------------

export const P1_SEGMENTS = [
  { text: 'Real fire drills are ' },
  { text: 'expensive, rare, and rarely taken seriously,', tone: 'amber' },
  {
    text: " yet they're the one thing that decides whether people get out safely when it matters. In a real fire, there's no time to learn: ",
  },
  { text: 'smoke hides the exits,', tone: 'red' },
  { text: ' ' },
  { text: 'your usual way out may be blocked,', tone: 'red' },
  { text: ' and ' },
  { text: 'panic takes over.', tone: 'red' },
  { text: ' The only thing that helps is ' },
  { text: 'having practised before.', tone: 'green' },
]

export const P2A = 'Exit B makes that practice free, repeatable, and personal.'
export const P2B =
  "Snap a photo of your building's evacuation map, and Exit B turns it into a first-person fire drill of your building."
export const P2C =
  'Your usual exit is blocked, smoke is rising, and coworkers are heading the wrong way.'
export const P2D =
  "Every move teaches a real safety rule: crouch under smoke, feel doors before opening them, never take the lift, warn others, and don't go back for your things."

export const P3_SEGMENTS = [
  {
    text: "One drill a year isn't enough. Exit B lets anyone run one in two minutes, anywhere, as often as they need, so knowing your ",
  },
  { text: 'second way out', tone: 'warm' },
  { text: ' becomes ' },
  { text: 'a habit, not a guess.', tone: 'green' },
]

export const FINAL_CTA = 'Practise your second way out before you need it.'
export const BUILT_LINE =
  'Built for the Fireworks Ultra-fast Buildathon with Claude Code on Fireworks Nexus'

// The safety rules live in ONE place: src/data/rules.js. Re-exported here so
// existing landing imports keep working.
export { RULES }
