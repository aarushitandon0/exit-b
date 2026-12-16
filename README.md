# Exit B

**Trace your building's evacuation plan, then walk through a fire drill where your usual exit is already blocked.**

Exit B turns the evacuation plan on your wall into a drill you can walk through. Trace your building from a photo, and Exit B rebuilds it in first-person 3D, sets a fire beside the exit you would normally use, and fills the corridors with smoke that behaves like a real compartment fire: a hot layer banks down from the ceiling, rolls through doorways and thickens until standing up means breathing it. Crouch and you slip beneath it. Open a hot door and it floods your escape route. Every rule from official drill guidance is something you do under pressure, not something you read on a poster.
 
**Under the hood**, it is a small physics and mathematics engine that runs entirely in your browser:
 
- **Fire:** stochastic cellular spread on the building's grid graph, throttled by doors.
- **Smoke:** a descending hot-layer model with per-cell concentration, flow through openings, and a head-height exposure function that makes crouching measurable. It is rendered as a raymarched volume with Henyey-Greenstein in-scattering.
- **Photo to map:** a homography (perspective correction from four points), integral-image adaptive thresholding and grid rasterisation, with graph-based validation that every exit is reachable from every seat.
- **Routing and scoring:** A* for coworker pathfinding and for the "best route" your run is scored against.
- **Procedural buildings:** a seeded room classifier and furnisher that re-checks reachability after every placement.

---

## Contents

1. [Abstract](#1-abstract)
2. [Motivation and problem statement](#2-motivation-and-problem-statement)
3. [Objectives](#3-objectives)
4. [How to play](#4-how-to-play)
5. [System overview](#5-system-overview)
6. [Methods and models](#6-methods-and-models)
7. [Implementation](#7-implementation)
8. [Verification and evaluation](#8-verification-and-evaluation)
9. [Limitations and threats to validity](#9-limitations-and-threats-to-validity)
10. [Safety, ethics and privacy](#10-safety-ethics-and-privacy)
11. [Getting started](#11-getting-started)
12. [Project structure](#12-project-structure)
13. [How it was built with Nexus](#13-how-it-was-built-with-nexus)
14. [Future work](#14-future-work)
15. [Credits and licences](#15-credits-and-licences)
16. [References](#16-references)

---

## 1. Abstract

Real fire drills are expensive, rare and seldom taken seriously. They disrupt a whole building, need staff to run them, and almost always leave the usual exit open, so people never rehearse the hard case in which it is not. Exit B is a free, repeatable, 60-second alternative that runs in a web browser. A user traces the evacuation plan of their own building over a photograph; the game turns the traced grid into a lit, furnished, first-person 3D building, blocks the exit nearest the player's seat with a spreading fire, and simulates smoke as a descending hot layer so that crouching measurably improves visibility and breathing. Doors can be tested for heat, opened, and closed to slow the spread. Coworker characters react differently to the alarm. At the end, a debrief scores the run, replays the player's route against the best route, and marks each safety rule as done or missed with a one-line reason. The game is a simplified teaching tool, not a validated fire simulation.

## 2. Motivation and problem statement

People rarely practise evacuating their own building, so in a real fire they follow habit to the usual exit even when it is blocked. Four gaps motivate the project.

1. **Drills are rare and costly.** A full-building drill happens perhaps once a year.
2. **Drills are not taken seriously.** Everyone knows it is a drill, so people walk out chatting and learn little.
3. **Drills avoid the hard case.** The usual exit is open in a drill, but in a real fire it may be the one that is blocked.
4. **Rules are read, not practised.** Crouching under smoke, testing doors and avoiding lifts appear on posters but are rarely rehearsed under pressure.

Fire departments already recommend making drills realistic by having a monitor call out smoke or a blocked exit so that people must use their second way out. Exit B automates that idea, in the player's own building.

## 3. Objectives

| # | Objective | Status |
|---|---|---|
| O1 | Turn any traced evacuation plan into a playable first-person building | Implemented |
| O2 | Always block the usual exit so the second way out is rehearsed | Implemented |
| O3 | Make each safety rule a mechanic, not a text popup | Implemented (see table in section 4) |
| O4 | Run in a browser with no account, install or server dependency | Implemented |
| O5 | Explain every outcome (a score, a route comparison, a checklist with reasons) | Implemented |
| O6 | Remain honest about simplifications | Implemented (in-game About page and section 9) |

## 4. How to play

A round lasts 60 seconds. The fire starts near the exit closest to your seat and spreads; smoke thickens; your breath bar drains in smoke. Reach the **assembly point outside** before the timer or your breath runs out, and stay out.

### Controls

| Action | Key |
|---|---|
| Walk | W A S D |
| Look | Mouse or arrow keys |
| Crouch (hold) | C |
| Feel a door (heat test) | F |
| Open or close a door, grab belongings | E |
| Shout "Fire!" to nearby coworkers | Q |
| Guide the coworker who needs help | H |
| Map overlay | Tab |
| Clean HUD / quality preset / mute | H or G or M, see in-game card |
| Pause | Esc |
| Performance overlay | F3 |

The in-game **How to play** card (press `?` while paused) is the authoritative list of keys.

### Safety rules and the mechanics that teach them

| Rule from drill guidance | Mechanic in Exit B |
|---|---|
| Know two ways out | The usual exit is always blocked; the briefing shows which seat you start from |
| Smoke and toxic gases rise; stay low | Crouch lowers your head under the smoke layer: clearer view, slower breath drain, slower walking |
| Test doors with the back of your hand | **F** takes about 0.8 s and reports COOL, WARM or HOT |
| If a door is hot, use another route | Opening a hot door bursts smoke into your side and costs breath |
| Close doors behind you | Closed doors pass smoke and fire at a small fraction of the open rate |
| Never use a lift | Walking into a lift ends the round with the reason |
| Do not stop for belongings | The glowing laptop and bag cost about 5 seconds while the fire keeps spreading |
| Alert others as you leave | **Q** wakes the coworker who believes it is "probably just a drill" and redirects the crowd |
| Walk, do not run | There is no sprint key; bumping into people slows both of you |
| Go to the assembly point; do not re-enter | Winning requires reaching the assembly point; going back inside fails the round |

## 5. System overview

```
 photo of plan ──► straighten ──► trace rooms over photo ──► grid map (JSON)
                                                              │
                      ┌───────────────────────────────────────┤
                      ▼                                       ▼
               validator + editor                      furnisher (rooms, props)
                      │                                       │
                      └──────────────► 3D world (Three.js) ◄──┘
                                          │
        fire sim ─ smoke layer ─ doors ─ NPCs ─ round timer ─ run recorder
                                          │
                       HUD + minimap + sound ─► result ─► debrief (score, replay)
```

Everything runs in the browser. The only optional network call (a vision-model map reader) is **off by default**, so the shipped game needs no API key and no server. See [section 9](#9-limitations-and-threats-to-validity).

## 6. Methods and models

All models are deliberately simplified. They are tuned for clarity and feel, not for engineering accuracy.

### 6.1 Map format and tracing

A building is a rectangular grid of cells (walls, floor, doors, exits, lifts, stairs) plus the player's seat(s), stored as JSON. A map is validated before play: the outer wall must be closed, there must be at least two exits, and every exit must be reachable from every seat.

Tracing a photo has three steps:

1. **Perspective correction.** The user drags four corner handles; a homography is solved from the four point correspondences (direct linear transform) and the image is inverse-mapped with bilinear sampling into a flat rectangle [Hartley and Zisserman, 2003].
2. **Optional trace assist.** An adaptive threshold using an integral image [Bradley and Roth, 2007] separates dark linework from the background despite uneven lighting; colour finders in HSV propose exit symbols and the "you are here" marker; the mask is downsampled to the grid by majority vote and gaps are closed. Because real plans are illustrated and inconsistent, **this assist is optional and only reliable on clean, high-contrast plans**; on three real photographs tested during development it produced maps that needed heavy correction.
3. **Hand tracing (the default).** The straightened photo is an underlay in the editor. The user drags rectangles for rooms and corridors (walls are generated automatically and shared walls stay single), clicks doors and exits, and places a seat. Live validation keeps PLAY disabled until the map is valid.

### 6.2 Fire

A cellular, grid-based spread on walkable cells. Fire ignites next to the player's usual exit and spreads to neighbouring cells at stochastic intervals; walls never burn; closed doors pass fire at a small fraction (default 0.08) of the open rate. Touching a burning cell fails the round. Fire is rendered as instanced soft flame billboards with one shared point light.

### 6.3 Smoke and exposure

Each cell stores a smoke concentration fed by fire and a **hot-layer bottom height** that descends from about 2.6 m to 0.6 m over a round. Smoke flows to neighbouring cells with a preference for door and exit openings, so it rolls out of the fire room into corridors. The function `exposureAt(x, y, eyeHeight)` returns how deep the player's head is in the layer: high when standing in it, near zero when crouching under it. Breath drain and visibility both use it, so crouching is a real mechanic. This follows the qualitative idea of two-zone compartment models (a hot upper layer over a cleaner lower layer) without implementing their equations.

Rendering offers three quality levels: **Low** (about 220 instanced puffs), **Medium** (about 460 soft camera-facing puffs with depth-faded edges and CPU-computed tints) and **High** (a half-resolution raymarched volume with Henyey–Greenstein in-scattering from the fire and nearby fixtures [Henyey and Greenstein, 1941]). A rolling frame-time monitor drops the quality automatically if frames exceed 22 ms for 3 seconds.

### 6.4 Doors

Each door cell has a runtime state (open or closed, swing amount, temperature). A closed door is **hot** when fire or dense smoke is within a few cells on its far side; the heat test (F) reports it. Opening a hot door bursts smoke onto the player's side. Doors are not stored in the map.

### 6.5 Coworkers (NPCs)

Four to six deterministic, seeded coworkers per map, with different reaction delays so people start moving at different times after the alarm. Pathfinding is A* over walkable cells that avoids fire, hot doors, furniture and dense smoke when an alternative exists. Behaviour types:

- the **crowd-follower** heads for the player's usual (blocked) exit out of habit and mills about until shouted at;
- the **doubter** keeps working ("probably just a drill") until the player shouts or a long timer expires;
- the **coworker who needs help** (wheelchair or crutches) moves slowly, can be guided to an **area of refuge**, and must be reported to the floor warden at the roll call.

### 6.6 Auto-furnisher

A deterministic function (seeded by the map) flood-fills rooms separated by doors, classifies them by size and shape (open office, meeting room, classroom, storage, corridor), applies a building type (office, school, hostel) and places instanced furniture. After placing, it re-checks that every exit remains reachable from every seat, that rooms stay connected, and that aisles remain; it removes items until all hold. Furniture is computed at runtime and never stored in the map file.

### 6.7 Scoring and the debrief

| Component | Points | Measured from |
|---|---|---|
| Escaped | 40 | Reached the assembly point |
| Speed | 20 | Time left, minus a penalty for standing still after the alarm |
| Route | 15 | Best-route length divided by your route length (A*) |
| Breath | 10 | Breath left at the end |
| Safety behaviour | 15 | Share of applicable checklist items done |

The checklist has about a dozen items (moved promptly, avoided smoke, crouched, felt doors, did not open a hot door, closed doors behind you, did not use the lift, did not grab belongings, warned others, went to the assembly point and stayed out, did not follow the crowd, helped and reported). Items that do not apply to a map (for example no lift) are excluded from the score. The debrief also renders a top-down replay of your path against the best path and a 1080 x 1350 shareable card.

## 7. Implementation

- **Front end:** React and Vite; Three.js for rendering; the `postprocessing` library for bloom, SMAA, grain, vignette and ambient occlusion; GSAP ScrollTrigger and Lenis for the scroll-driven landing page.
- **Simulation modules are pure JavaScript** with no rendering dependency (fire, smoke, doors, round, NPC logic, collision, A*, scoring), which is what makes them unit-testable in Node.
- **Audio** is synthesised with the Web Audio API (no audio files): alarm, footsteps, crackle that follows the nearest fire, smoke muffling, door and lift sounds, heartbeat at low breath.
- **Performance design:** instanced meshes for walls, doors, props, flames, smoke and people; a fixed pool of six real lights reassigned to the nearest fixtures so shaders never recompile; one soft shadow; lazy-loaded game chunk so the landing page loads without Three.js game code; error boundary and a clear message if WebGL is unavailable.
- **Accessibility:** reduced-motion mode is respected on the landing page, briefing and replay; the status line is announced with `aria-live="polite"`; the interface has a minimal mode and a clean mode. Touch controls are out of scope; the game is intended for a laptop with a keyboard.

## 8. Verification and evaluation

### 8.1 Automated tests

Run `npm test`. At the time of writing the suite had **127 passing node tests** covering the simulation (fire never on walls; smoke never on walls, furniture does not block it, doors are preferred, the layer descends over a round; exposure differs standing and crouched), door logic and spread rates, collision, NPC placement and behaviour, map validation and solvability from every seat with the usual exit blocked, the editor's pure operations, the homography and trace-assist functions on synthetic images, the best-route search, and the score and checklist logic.

### 8.2 Browser checks

Flows were exercised end to end in headless Chromium (software rendering) on three hand-made samples (office, school, hostel) and three pre-traced real plans: upload, straighten, trace, validate, play, all four endings, debrief, share-card download, About and How-to-play, error boundary and WebGL-missing paths, with no console errors.

### 8.3 Measurements

| Item | Result |
|---|---|
| Debrief build (A* and scoring) | about 4 to 21 ms |
| NPC logic (5 to 6 NPCs, Node) | about 0.02 to 0.04 ms per frame on average |
| Audio update | about 0.1 ms per frame |
| Landing page JavaScript | about 306 kB transferred; game chunk loaded separately |
| Frame rate on a real GPU | `<FILL IN from the F3 overlay: laptop model, quality preset, fps>` |

### 8.4 What was not verified

Frame rate on real graphics hardware at the highest quality preset (development used software rendering), audio by ear, touch input, and browsers other than Chromium. These are tracked in section 9.

## 9. Limitations and threats to validity

- **Not a validated fire model.** The fire, smoke and exposure models are teaching simplifications. Numbers such as spread rates, layer descent and the breath drain are tuned for play, not derived from engineering data. Do not use Exit B to assess a building's safety.
- **Tracing is manual by default.** Automatic extraction was evaluated on three real illustrated plans and was not reliable enough to ship as the main path. The optional live vision-model reader is kept in the repository behind a switch (`MAPREAD.liveAI`, off) and the project does not depend on any API key.
- **Geometry is approximate.** Rooms are axis-aligned rectangles at the grid scale of the photo; diagonal walls are approximated. Furniture is invented: only walls, doors, exits and the seat come from the plan.
- **One floor per map.** Stairs and lifts are present as cells but there are no multi-floor drills.
- **Scripted NPCs.** Coworkers follow simple rules; there is no crowd-flow or panic model and no multiplayer.
- **Evaluation of learning effect is absent.** The project has not been tested with users, so it makes no claim that it improves real-world evacuation behaviour.

## 10. Safety, ethics and privacy

- Exit B is an awareness tool. It does not replace official drills, local regulations or guidance from your fire authority. Always follow your building's real evacuation plan.
- The game is deliberately non-graphic: no injuries are depicted, and characters collapse into a seated pose rather than being harmed.
- **Photos never leave your browser.** Straightening, tracing and playing run on your device. The project stores only your sound, quality and "seen the instructions" preferences in local storage.
- No accounts, analytics or tracking.

## 11. Getting started

Requirements: Node.js 20 or newer and npm. No API key or `.env` file is needed.

```bash
git clone <REPO_URL>
cd exit-b
npm install
npm run dev        # development server
npm test           # run the node tests
npm run build      # production build into dist/
npm run preview    # serve the production build locally
```

Open the printed local address, press **Play**, and choose a sample building or upload a photo of an evacuation plan.

Optional (off by default): the live vision-model map reader reads `FIREWORKS_API_KEY` and `MAP_MODEL` from a server-side `.env` and is enabled with `MAPREAD.liveAI = true` in `src/game/constants.js`. See `docs/reader-tuning.md`.

### Tuning

All gameplay and look values live in commented blocks in `src/game/constants.js` (for example `SMOKE_VIS`, `DOORS`, `NPC`, `OUTSIDE`, `DEBRIEF`, `SOUND`, `PERF`, `EDITOR`). The sample buildings are in `src/maps/` and the pre-traced real plans are in `public/examples/`.

## 12. Project structure

```
exit-b/
  api/                  optional serverless map reader (off by default)
  docs/                 session log, reader tuning notes
  prompts/              the prompts used to build the project with Claude Code
  public/
    examples/           example plan photos and their pre-traced map JSON
    textures/           CC0 textures and CREDITS.md
  src/
    landing/            scroll-driven landing page
    maps/               map format, validator, photo tracing, editor, samples
    game/               simulation, rendering, HUD, audio, debrief
  tests/                node tests for the pure modules
  CLAUDE.md             living "Current state" notes kept by Claude Code
```

## 13. How it was built with Nexus

The whole project was built in VS Code with **Claude Code routed through Fireworks Nexus (Nexus Auto, open and closed weights)** on a Claude Pro login, over seven days. The method was deliberately simple and repeatable:

1. A written build plan with one focus per day.
2. **One task per prompt**, each saved as a file in `prompts/` and started with a single line ("read this prompt and do exactly that task, nothing else").
3. After every task Claude Code updates the "Current state" section of `CLAUDE.md`, so a fresh session can resume with no extra context.
4. Each task states hard limits (which files must not change), a checklist of tests to run, and asks Claude Code to say plainly what it could not test.

### Daily log

| Day | Focus | Evidence |
|---|---|---|
| 14 Dec | Concept, plan, Nexus setup | `<screenshot of /status and the model footer>` |
| 15 Dec | First-person walking, fire, smoke, round, landing page | `<screenshots>` |
| 16 Dec | Environment, smoke, HUD, results, tracing, doors, assembly point, lift, NPCs, debrief, sound, About | `<screenshots>` |
| 17 Dec | `<fill in>` | `<screenshots>` |
| 18 Dec | `<fill in>` | `<screenshots>` |
| 19 Dec | `<fill in>` | `<screenshots>` |
| 20 Dec | Playtest, video, deploy, submit | `<screenshots>` |

Nexus routed routine edits to fast open-weight models (the Claude Code footer showed a Deepseek Ultrafast model during development) while the session ran on Nexus Auto. `<ADD: one or two lines on cost or speed observations from the Nexus dashboard>`

The prompts, `CLAUDE.md` and `docs/SESSION_LOG*.md` are kept in the repository as the build record.

## 14. Future work

- Automatic plan reading that is robust on illustrated plans (for example a vision model with the trace editor as a safety net), evaluated on a larger set of real plans.
- Multi-floor buildings with stairwell drills.
- A calibrated smoke and evacuation model (for example comparing required and available safe egress time) with the current model replaced or validated against a reference tool.
- Crowd queuing at doors, and a "discover the fire" mode (raise the alarm first).
- Touch controls, additional languages, and a user study of drill awareness.
- A mode for safety officers: run a drill, then export the debrief for discussion.

## 15. Credits and licences

- Textures: Poly Haven, CC0 (see `public/textures/CREDITS.md`).
- Libraries: React, Vite, Three.js, `postprocessing`, GSAP, Lenis.
- Fire-safety guidance used for the rules and the About page: see the sources listed in the in-game About page.
- Code licence: `<LICENCE>`.

## 16. References

**Fire-safety guidance** (the exact pages are linked in the in-game About page): Ready.gov (FEMA) on smoke and toxic gases; Georgia Emergency Management and Homeland Security Agency on flashover; New Rochelle Fire Department on drills with a monitor calling out smoke or a blocked exit; UConn University Safety on testing doors, avoiding lifts and not re-entering; Nemours KidsHealth on home fire drills.

**Methods:**

- Bradley, D., and Roth, G. (2007). Adaptive thresholding using the integral image. *Journal of Graphics Tools*, 12(2), 13 to 21.
- Hart, P. E., Nilsson, N. J., and Raphael, B. (1968). A formal basis for the heuristic determination of minimum cost paths. *IEEE Transactions on Systems Science and Cybernetics*, 4(2), 100 to 107.
- Hartley, R., and Zisserman, A. (2003). *Multiple View Geometry in Computer Vision* (2nd ed.). Cambridge University Press.
- Henyey, L. G., and Greenstein, J. L. (1941). Diffuse radiation in the galaxy. *Astrophysical Journal*, 93, 70 to 83.