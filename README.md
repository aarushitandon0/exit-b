# Exit B

**Fire drills are expensive and rare, so most people almost never practise getting out of the building they live, work or study in. Exit B turns your building's evacuation plan into a 60-second first-person fire drill that you can run in your browser as often as you like.**

Exit B turns the evacuation plan on your wall into a drill you can walk through. Trace your building from a photo, and Exit B rebuilds it in first-person 3D, sets a fire beside the exit you would normally use, and fills the corridors with smoke that behaves like a real compartment fire: a hot layer banks down from the ceiling, rolls through doorways and thickens until standing up means breathing it. Crouch and you slip beneath it. Open a hot door and it floods your escape route. Every rule from official drill guidance is something you do under pressure, not something you read on a poster.
 
**Under the hood**, it is a small physics and mathematics engine that runs entirely in your browser:
 
- **Fire:** stochastic cellular spread on the building's grid graph, throttled by doors.
- **Smoke:** a descending hot-layer model with per-cell concentration, flow through openings, and a head-height exposure function that makes crouching measurable. It is rendered as a raymarched volume with Henyey-Greenstein in-scattering.
- **Photo to map:** a homography (perspective correction from four points), integral-image adaptive thresholding and grid rasterisation, with graph-based validation that every exit is reachable from every seat. **READ WITH AI** sends the straightened photo to Fireworks, where Nexus Auto chooses a model to read it, and builds the grid from the JSON reading; tracing on your device keeps the photo in your browser. AI reading stops on 22 December 2026 — the server checks its own clock and answers `ENDED` from that moment (no redeploy needed).
- **Routing and scoring:** A* for coworker pathfinding and for the "best route" your run is scored against.
- **Building analysis:** the floor as a graph — breadth-first safety distances from the exits, exit-removal analysis to find the exit the floor depends on most, dead ends, single-exit zones and the farthest point, drawn as a heat map.
- **Exposure dose (ASET vs RSET):** a dose accumulated from head-height smoke exposure gives the time conditions stayed survivable (ASET), compared with the time you needed (RSET) to reach the assembly point.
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

Real fire drills are expensive, rare and seldom taken seriously. They disrupt a whole building, need staff to run them, and almost always leave the usual exit open, so people never rehearse the hard case in which it is not. Exit B is a free, repeatable, 60-second alternative that runs in a web browser. A user traces the evacuation plan of their own building over a photograph; the game turns the traced grid into a lit, furnished, first-person 3D building, blocks the exit nearest the player's seat with a spreading fire, and simulates smoke as a descending hot layer so that crouching measurably improves visibility and breathing. Doors can be tested for heat, opened, and closed to slow the spread. Coworker characters react differently to the alarm. At the end, a debrief scores the run, replays the player's route against the best route, compares the time the player needed with the time conditions stayed survivable, reports which exit the floor depends on most, and marks each safety rule as done or missed with a one-line reason. The game is a simplified teaching tool, not a validated fire simulation.

## 2. Motivation and problem statement

Real fire drills are expensive, disruptive and rare, so most people almost never practise getting out of the building they spend their days in, and when they do, it is a calm, planned walk with every exit open. Exit B makes that practice cheap, repeatable and personal. Four gaps motivate the project.

1. **Drills are rare and costly.** A full-building drill takes everyone away from their work: one planned drill in a 14-floor university building in Sydney took 12 minutes to empty and 23 minutes to re-occupy, which the researchers estimated at 68.5 person-days of lost productivity [Pasquel Mohottige et al., 2020].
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

By default the drill blocks the exit nearest your seat (the **usual** exit). The briefing and the pause panel also have a **BLOCK THE MOST CRITICAL EXIT** toggle: it blocks the exit the floor depends on most instead (found by the building analysis in section 6.11), and the briefing says which exit that is. The choice is remembered in local storage.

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
| Know two ways out | The usual exit is always blocked (or the floor's most critical exit, via the briefing / pause toggle); the briefing shows which seat you start from and, in critical mode, which exit is blocked |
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
 photo of plan ──► straighten ──┬──► trace rooms over photo ──┐
                                │                             ├──► grid map (JSON)
                                └──► READ WITH AI ──► Fireworks (Nexus Auto picks a model)
                                                                │
                      ┌─────────────────────────────────────────┤
                      ▼                                       ▼
               validator + editor                      furnisher (rooms, props)
                      │                                       │
                      └──────────────► 3D world (Three.js) ◄──┘
                                          │
        fire sim ─ smoke layer ─ doors ─ NPCs ─ round timer ─ run recorder
                                          │
                       HUD + minimap + sound ─► result ─► debrief (score, replay, ASET, building report)
```

Everything runs in the browser except one optional network call: **READ WITH AI** sends the straightened photo to Fireworks through a serverless function (`api/read-map.js`), where Nexus Auto chooses a vision model to read it. Tracing on your device never sends the photo anywhere, and nothing is sent until the player clicks READ WITH AI. AI reading stops on **22 December 2026**; from then on the server answers `ENDED` by itself using its own clock (`MAPREAD.liveUntil`). See [section 9](#9-limitations-and-threats-to-validity).

### 5.1 Layered architecture

```mermaid
flowchart TB
  subgraph Client["Browser (no backend required)"]
    subgraph Shell["Application shell"]
      L["Landing page + live 3D attract scene"]
      R["MapReader: straighten → READ WITH AI (Nexus Auto) / trace → editor"]
      G["Game screen (Game.jsx)"]
      AB["About page"]
    end
    subgraph Pure["Pure logic modules — no DOM, no Three.js, Node-testable"]
      MAP["maps/*: photoToMap · homography · traceAssist · editorOps · seats"]
      FIRE["fire.js"]
      SMOKE["smoke.js"]
      DOORS["doors.js"]
      NPCS["npc.js (coworkers · helper · refuge · warden · roll call)"]
      COLL["collision.js"]
      OUT["outside.js"]
      ROUTE["bestRoute.js (A*)"]
      RND["round.js"]
      LOG["runLog.js"]
      AN["buildingAnalysis.js · exposure.js"]
      DEB["debrief.js"]
      K["constants.js (all tunables)"]
    end
    subgraph Render["Three.js rendering layer"]
      WORLD["world.js · textures.js · furnish.js"]
      FVIS["fireVisuals.js · smokeVisuals.js"]
      NVIS["npcVisuals.js · refugeVisuals.js · outsideVisuals.js"]
      POST["postfx.js (bloom · SMAA · N8AO · grade)"]
    end
    subgraph UI["DOM HUD, overlays and audio"]
      HUD["Hud.jsx · minimap.js · compass.js · hudStore.js"]
      OVER["EndScreens.jsx · RollCall.jsx · Debrief.jsx · debriefDraw.js · heatmapDraw.js · HeatMap.jsx · HowToPlay.jsx"]
      AUDIO["audio.js (synthesised Web Audio)"]
    end
  end
  subgraph Optional["Optional server-side only (READ WITH AI; ends 22 Dec 2026)"]
    API["api/read-map.js → Fireworks API (Nexus Auto router, model id auto)"]
  end

  L --> G
  L --> R
  R --> MAP --> G
  G --> Pure
  G --> Render
  G --> UI
  G --> AUDIO
  R -. "READ WITH AI button, before liveUntil" .-> API
  API --> MAP
```

**Dependency rule:** arrows only point downward. `constants.js` has no imports; the pure modules import only each other and constants; `Game.jsx` is the single orchestrator that owns the runtime objects and wires sims → renderers → HUD; React components never import simulation state directly except through `hudStateRef` and the tiny external stores in `hudStore.js`. This is what makes the fire, smoke, door, round, NPC, route and scoring logic testable in plain Node without a browser or WebGL.

### 5.2 Module map

| Layer | Files | Responsibility |
|---|---|---|
| Entry / shell | `main.jsx`, `App.jsx` | Screen state machine (`landing` / `game` / `upload` / `about`), lazy-loaded chunks, seat rotation, map hand-off |
| Landing | `landing/*` | GSAP ScrollTrigger + Lenis cinematic story, live Three.js attract scene, original SVG plan art |
| Photo → map | `maps/MapReader.jsx`, `StraightenView.jsx`, `MapEditor.jsx`, `EditorCanvas.jsx`, `homography.js`, `traceAssist.js`, `editorOps.js`, `photoToMap.js`, `examples.js`, `SamplePicker.jsx`, `seats.js` | Upload/downscale/EXIF, 4-corner perspective warp, optional adaptive-threshold assist, hand tracing, validation, undo/redo, import/export, sample picker |
| World building | `world.js`, `textures.js`, `furnish.js`, `outsideVisuals.js`, `refugeVisuals.js` | Grid → 3D walls/doors/windows/ceiling, procedural + CC0 textures, seeded furniture, outdoor margin, assembly point, refuge sign/decal |
| Simulation | `fire.js`, `smoke.js`, `doors.js`, `round.js`, `collision.js`, `outside.js`, `liftBelongings.js`, `npc.js`, `bestRoute.js` | Fire cellular spread, hot-layer smoke, door state/heat, 60 s round + breath, circle-vs-grid collision, outdoor rules, lift trap, belongings, coworkers/helper/warden/refuge/roll call, A* best route |
| Analysis | `buildingAnalysis.js`, `exposure.js` | Building graph analysis (safety distances, critical exit, dead ends, single-exit zones, farthest point, findings), exposure dose accumulator + ASET/RSET margin |
| Visual effects | `fireVisuals.js`, `smokeVisuals.js`, `npcVisuals.js`, `postfx.js`, `audio.js` | Instanced flames/puffs/capsules, raymarched volume, post-processing, synthesised sound graph |
| Records & scoring | `runLog.js`, `debrief.js`, `debriefDraw.js`, `heatmapDraw.js`, `HeatMap.jsx`, `Debrief.jsx` | Allocation-free run recorder (incl. dose timeline), score + checklist + ASET/RSET + building report, blueprint replay canvas, safety-distance heat map, share card |
| HUD & overlays | `Hud.jsx`, `minimap.js`, `compass.js`, `hudStore.js`, `EndScreens.jsx`, `RollCall.jsx`, `HowToPlay.jsx`, `ErrorBoundary.jsx` | Timer/breath/status/team/key chips/prompt/minimap/compass, briefing (incl. block-mode toggle), roll call, result, debrief, help, error boundary |
| Tunables | `constants.js` | Every gameplay, look, sound, layout and copy value in commented blocks (`PLAYER`, `FIRE`, `SMOKE_VIS`, `DOORS`, `OUTSIDE`, `LIFT`, `BELONGINGS`, `NPC`, `REFUGE`, `HUD`, `RESULT`, `LOOK`, `DEBRIEF`, `ANALYSIS`, `SOUND`, `HOWTO`, `ABOUT`, `PERF`, `EDITOR`, `MAPREAD`, `TRACE`, `GRID`) |

### 5.3 Data flow: from a photo on the wall to a scored drill

```mermaid
flowchart LR
  P["Photo of evacuation plan"] --> S["Straighten: 4-point homography"]
  S --> T["Trace: hand-drawn rooms / doors / exits / seats\n(optional trace assist)"]
  T --> MJ["Map JSON\n(width, height, cells, exits, seats, youAreHere)"]
  MJ --> V{"validateMap\n(closed border, ≥2 exits, all exits reachable)"}
  V -- errors --> E["Editor issues list — PLAY disabled"]
  V -- ok --> FZ["furnishMap (seeded, runtime-only)\nrooms · furniture · belongings · blocked mask"]
  FZ --> W3D["Three.js building + outdoor margin"]
  MJ --> SIM["Runtime sims\nfire · smoke · doors · round · NPCs · helper · warden"]
  W3D --> LOOP["Frame loop (Game.jsx)"]
  SIM --> LOOP
  LOOP --> HUD["HUD · minimap · compass · audio"]
  SIM --> RL["runLog (0.25 s samples + dose + events)"]
  RL --> DB["Debrief: score, checklist, ASET vs RSET, replay, share card"]
  MJ --> BA["buildingAnalysis.js\n(safety distance · critical exit · findings)"]
  BA --> DB
  BA --> HUD
  BA --> ED["Editor REPORT tab + sample picker REPORT preview"]
```

### 5.4 Runtime state ownership

| State | Owner | Update cadence | Read by |
|---|---|---|---|
| Player pose, speed, camera | `Game.jsx` local `player` object | every frame | renderer, HUD, audio, NPCs, runLog |
| Fire / smoke / doors / round / NPCs | pure module instances created in `Game.jsx` effect | per frame / fixed sim timers | renderers, HUD, runLog, debrief |
| HUD text, bars, minimap | `hudStateRef` (mutable ref) + DOM/canvas | written every frame, read at 10 Hz by `Hud.jsx` | `Hud.jsx`, `minimap.js`, `compass.js` |
| Interaction prompt / team list | `hudStore.js` external stores | only on change / 10 Hz | `InteractionPrompt`, `TeamStatus` |
| Overlays (briefing, roll call, result, debrief) | React state in `Game.jsx` | rare transitions only | overlay components |
| Preferences (mute, quality, map mode, how-to-seen, block mode) | `localStorage` with try/catch | on change | `audio.js`, `Game.jsx`, `App.jsx`, `Hud.jsx` |
| Exposure dose | `exposure.js` dose tracker created in `Game.jsx` effect | every playing frame | `runLog.js` (sampled at 0.25 s) → `debrief.js` |
| Building analysis | `buildingAnalysis.js` (pure, no stored state) | once per Game mount; debounced after editor edits | `Game.jsx` (block mode), `debrief.js`, `MapEditor.jsx`, `SamplePicker.jsx` |
| Run record | `runLog.js` preallocated typed arrays | 0.25 s samples + event writes | `debrief.js` on demand |

## 6. Methods and models

All models are deliberately simplified. They are tuned for clarity and feel, not for engineering accuracy.

### 6.1 Map format and tracing

A building is a rectangular grid of cells (walls, floor, doors, exits, lifts, stairs) plus the player's seat(s), stored as JSON. A map is validated before play: the outer wall must be closed, there must be at least two exits, and every exit must be reachable from every seat.

Tracing a photo has three steps:

1. **Perspective correction.** The user drags four corner handles; a homography is solved from the four point correspondences (direct linear transform) and the image is inverse-mapped with bilinear sampling into a flat rectangle [Hartley and Zisserman, 2003].
2. **Optional trace assist.** An adaptive threshold using an integral image [Bradley and Roth, 2007] separates dark linework from the background despite uneven lighting; colour finders in HSV propose exit symbols and the "you are here" marker; the mask is downsampled to the grid by majority vote and gaps are closed. Because real plans are illustrated and inconsistent, **this assist is optional and only reliable on clean, high-contrast plans**; on three real photographs tested during development it produced maps that needed heavy correction.
3. **Hand tracing (the default).** The straightened photo is an underlay in the editor. The user drags rectangles for rooms and corridors (walls are generated automatically and shared walls stay single), clicks doors and exits, and places a seat. Live validation keeps PLAY disabled until the map is valid.

**READ WITH AI** (offered after straightening) sends the straightened photo to Fireworks, where Nexus Auto (model id `auto`) chooses a vision model to read it. The model gets a strict JSON schema (floor areas, doors, exits with their printed IDs, lifts, stairs, "you are here"), and `photoToMap()` builds the grid from its reading. The photo's pixel width and height are sent with it so the grid matches the photo's real shape, and exit letters come from the plan's printed IDs when present, otherwise nearest-walk order from the seat. The response names the model that served the request (`servedModel`), and the editor shows "READ THROUGH NEXUS AUTO · <name>. CHECK THE EXITS BEFORE YOU PLAY." Any failure keeps the player's photo and opens the editor with a notice and the AUTO-SUGGEST button. Tracing on your device does not send the photo anywhere.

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

**The helper and the area of refuge (mechanics 4, part 2).** One coworker per map (none on maps with fewer than 4 coworkers) is placed deterministically in a room away from the exits, within about 14 cells of the seat where possible. They start in state **NEEDS HELP**, never evacuate alone, and ask for help in a speech bubble. Pressing **H** within about 1.6 cells starts **GUIDING**: the helper follows at half normal walking speed (the player is slowed a little while guiding), stops and calls "Wait for me!" if the player gets more than 5 cells ahead, resumes when the player comes back within 3.5 cells, and **H** again releases them. The helper's smoke exposure and exposure timer build 1.6× faster than other NPCs, so the route to the refuge matters.

The refuge is chosen deterministically from the map: if the map has stairs (`S`), the floor cluster next to the stairs cell farthest from the fire start; otherwise a floor spot just inside a non-blocked exit lobby, away from the fire. It is never in the seat room when another choice exists, and it is always reachable from the helper's start. When the guided helper reaches it and the player is within a few cells, the helper becomes **SHELTERED** (green in the team list, "I'll wait here. Tell them where I am.") and is no longer the player's responsibility to move — only to report.

**Floor warden and roll call.** A floor warden in a hi-vis vest with a clipboard stands at the assembly point ("Is everyone here?"). On a win where at least one coworker is not SAFE, a **roll call panel** opens before the result screen: tick every missing coworker and choose where each was last (AREA OF REFUGE / A DESK INSIDE / THE BLOCKED EXIT / I DON'T KNOW). A sheltered helper is *not* SAFE until responders arrive, so they must be ticked and placed at AREA OF REFUGE; a coworker who went NOT RESPONDING is mapped from their last location. The warden answers "Thank you. I'll tell the fire service." only when the selected set and every location are right; one resubmit is allowed, partial credit is shown in the debrief, and only a fully correct answer counts as DONE.

### 6.6 Auto-furnisher

A deterministic function (seeded by the map) flood-fills rooms separated by doors, classifies them by size and shape (open office, meeting room, classroom, storage, corridor), applies a building type (office, school, hostel) and places instanced furniture. After placing, it re-checks that every exit remains reachable from every seat, that rooms stay connected, and that aisles remain; it removes items until all hold. Furniture is computed at runtime and never stored in the map file.

### 6.7 Scoring and the debrief

| Component | Points | Measured from |
|---|---|---|
| Escaped | 40 | Reached the assembly point |
| Speed | 20 | The margin between the time conditions stayed survivable (ASET) and the time you needed (RSET): full points at a margin of at least half of ASET, scaled down to 0 at margin 0 or less (section 6.11) |
| Route | 15 | Best-route length divided by your route length (A*) |
| Breath | 10 | Breath left at the end |
| Safety behaviour | 15 | Share of applicable checklist items done |

Seconds spent standing still after the alarm are still shown on the SPEED row as `STOOD STILL FOR X s`, as information only — since mechanics 5 the speed points come from the ASET/RSET margin, which already includes any time lost standing still.

The checklist has about a dozen items (moved promptly, avoided smoke, crouched, felt doors, did not open a hot door, closed doors behind you, did not use the lift, did not grab belongings, warned others, went to the assembly point and stayed out, did not follow the crowd, helped and reported). Items that do not apply to a map (for example no lift) are excluded from the score. The debrief also shows a **TIME YOU NEEDED VS TIME YOU HAD** bar (RSET against ASET, with the margin and a plain sentence such as "You escaped 12 s before conditions became dangerous." or "Conditions became dangerous 8 s before you reached safety."), renders a top-down replay of your path against the best path, includes a **BUILDING REPORT** section (the building-analysis findings plus the safety-distance heat map), and a 1080 x 1350 shareable card. Everything analytical in the debrief is labelled "Simplified teaching model, not a validated simulation." and distances are shown in cells only.

### 6.8 Game loop and scheduling

The whole game is one `requestAnimationFrame` loop in `Game.jsx`. The frame delta is clamped to 0.05 s so a slow tab never teleports the player through a wall or lets fire jump several cells at once. Simulation modules run on their own internal clocks, so frame rate changes timing smoothness but not simulation rates.

```mermaid
sequenceDiagram
  autonumber
  participant RAF as requestAnimationFrame
  participant G as Game.update(dt)
  participant SIM as fire · smoke · doors · round · NPCs
  participant LOG as runLog (incl. dose)
  participant UI as hudStateRef / stores
  participant R as Renderer (postfx / direct)

  RAF->>G: rawDt → dt = min(rawDt, 0.05)
  G->>G: input · crouch easing · turn smoothing · walk accel
  G->>G: moveWithCollision (walls · furniture · doors · outdoor · NPC circles)
  G->>G: bump check · grab hold fast-forward · lift trigger
  G->>SIM: fire.step(dt) · smoke.step(dt) · doors.update(dt) · round.update(dt) · npcs.update(dt)
  G->>G: dose += k · exposure · dt (exposure.js tracker)
  G->>LOG: runLog.update(dt, x, z, stance, breath, exposure, fireDist, moving, dose)
  G->>UI: write hud state (10 Hz team sync, prompt on change)
  G->>G: camera · env · fire/smoke/NPC/outside/refuge visuals · audio.update
  G->>R: smoke depth prepass → post.render() or renderer.render()
```

```text
frame():
  rawDt = clock.getDelta(); dt = min(rawDt, 0.05)
  audio.update(dt, phase === 'playing' ? state : null)
  pulse belongings glow
  if paused: return
  if briefing: render frozen scene; when timer ends/skip → start round clock
  if !resultActive: update(dt)          // freezes sims behind roll call/result
  render()
  update perf stats, quality probe / auto-drop, F3 overlay
```

| System | Rate / period | Notes |
|---|---|---|
| Player movement, camera, head-bob | every frame | acceleration 11 / deceleration 14, drag-to-look, crouch smoothing |
| Fire spread | every 3.5 s (2 s start delay) | one weighted ignition per interval |
| Smoke spread | every 1.1 s + continuous thickening | 0.055 concentration/s, hot layer descends 0.036 m/s |
| Door heat re-check | about 1 s | far-side fire/smoke scan per door |
| NPC logic | 10 Hz (`logicDt` 0.1 s) | movement interpolated every frame; ≤ 1 BFS re-plan per tick |
| Round timer / breath | every frame | 60 s, breath drain 0.12/s in smoke (×0.5 crouched), recover 0.06/s |
| Exposure dose | every playing frame | `dose += k · exposure · dt` from the same head-height exposure (also stepped during the belongings fast-forward); does not change breath or the round |
| Run recorder | 0.25 s samples | position, stance, breath, exposure, dose, fire distance; events written on occurrence, allocation-free |
| Building analysis | once per Game mount (and debounced after editor edits) | not in the frame loop; ~2.5 ms for a 60×40 grid with 5 exits in Node |
| HUD DOM + minimap | 10 Hz (`setInterval`) | React does not re-render during play |
| Audio | every frame | one AudioContext, persistent loops + pooled one-shots |
| Performance overlay | 4 Hz | F3, off by default |

### 6.9 State machines

**Round and phases**

```mermaid
stateDiagram-v2
  [*] --> Briefing
  Briefing --> Inside: briefing ends or any key
  Inside --> Outside: player steps into an exit cell
  Outside --> Inside: re-enters the building → FAILED (re-entered)
  Outside --> Won: reaches assembly point → ESCAPED (reached-assembly)
  Inside --> Lost: burned · no-breath · time-up · lift
  Outside --> Lost: time-up
  Won --> [*]
  Lost --> [*]
```

**Door**

```mermaid
stateDiagram-v2
  [*] --> Closed: map 'D' cell (interior doors start closed; seat-room doors start open)
  Closed --> Open: E opens
  Open --> Closed: E closes if the player circle is clear
  Closed --> Hot: fire or dense smoke on the far side (~1 s recheck)
  Hot --> Closed: far side clears
  note right of Hot
    Opening a hot door anyway bursts smoke
    into the player's side, flashes orange,
    causes cough jitter and is recorded.
  end note
```

**Coworker NPC**

```mermaid
stateDiagram-v2
  [*] --> Working: seeded placement + reaction delay
  Working --> Alerted: shout in range
  Alerted --> Evacuating: reaction delay expires
  Working --> Evacuating: reaction delay expires (doubter: 30 s timeout)
  Evacuating --> Milling: crowd-follower reaches the blocked usual exit
  Milling --> Alerted: shout in range
  Milling --> Evacuating: 20 s timeout redirects to a safe exit
  Evacuating --> Safe: exit cell → assembly stand radius
  Evacuating --> Down: 6 s continuous smoke or standing in fire
  Milling --> Down: smoke or fire
```

**Helper**

```mermaid
stateDiagram-v2
  [*] --> NeedsHelp: deterministic placement
  NeedsHelp --> Guided: H within 1.6 cells
  Guided --> NeedsHelp: H again (release)
  Guided --> Waiting: player more than 5 cells ahead
  Waiting --> Guided: player within 3.5 cells
  Guided --> Sheltered: helper at refuge and player within 3 cells
  NeedsHelp --> Down: fire or smoke (×1.6 exposure)
  Guided --> Down
  Waiting --> Down
  Sheltered --> [*]
```

**Roll call**

```mermaid
stateDiagram-v2
  [*] --> Skipped: everyone SAFE · round lost · no coworkers
  [*] --> Open: won and at least one coworker not SAFE
  Open --> Open: wrong submit (attempt 1) → "Are you sure? Check the list again."
  Open --> Closed: correct submit OR attempt 2 exhausted
  Closed --> ResultScreen: warden line stays 2 s
  Skipped --> ResultScreen
```

### 6.10 Algorithms, formulas and complexity

| Model | Rule / formula | Complexity |
|---|---|---|
| Perspective warp | Homography `x' = (h11 x + h12 y + h13) / (h31 x + h32 y + 1)`, `y' = (h21 x + h22 y + h23) / (h31 x + h32 y + 1)`; 4 point pairs give 8 linear equations solved for the 8 unknowns (DLT), inverse-mapped with bilinear sampling | O(W·H) per warp |
| Trace assist | Integral image `I`; adaptive threshold `T(x,y) = mean_window(x,y) · (1 − t)` (Bradley–Roth); dark pixel if `v < T`; majority vote per grid cell; HSV blob detection for green exit symbols and the red/blue seat dot; shape heuristics reject arrows and bands | O(W·H) threshold, O(cells) vote |
| Fire | Weighted cellular automaton on the 4-neighbour walkable graph; `P(candidate) ∝ w`, `w = 0.08` if source or destination is a closed door, else `1`; one ignition per 3.5 s; walls never ignite | O(burning × 4) per spread |
| Smoke | Per-cell concentration `c ∈ [0,1]`; spread every 1.1 s with falloff 0.82, ×1.35 into doors, ×1.3 into exits, ×0.08 through closed doors; continuous thickening 0.055/s; target layer bottom `b*(c) = 2.6 + (0.6 − 2.6)·c`; actual bottom banks toward target at 0.036 m/s; exposure `E = clamp(c · smoothstep(b − 0.22, b + 0.22, eye), 0, 1)` | O(cells) per spread |
| Breath | `dBreath/dt = −0.12·(0.5 if crouched else 1)` when `E > 0.18`, else `+0.06`; loss at `breath ≤ 0` | O(1) per frame |
| NPC pathing | BFS on the grid (two tiers: avoid smoke > 0.25, else allow it); hot closed doors blocked; cool closed doors opened on passage; 10 Hz logic with one re-plan per tick budget | O(cells) per BFS, ≤ 10/s |
| Best route | A* on building + outdoor margin cells, unit step cost, Manhattan heuristic to the assembly cell; blocked usual exit and furniture excluded | O(V log V) |
| Refuge choice | Stairs: for each `S` cell, floor cluster at Chebyshev radius 1 (fallback 2); pick the cluster whose `S` cell maximises distance to the fire-start cells; otherwise floor cells at Manhattan radius 1 (fallback 2–3) from each non-blocked exit, farthest from fire; seat-room candidates filtered out if any other exists; reachability BFS from the helper start | O(cells) |
| Roll call | Missing set `M = {p : state(p) ≠ SAFE}` (sheltered helper included); WHERE(p): `sheltered → refuge`, within 1.5 of refuge → `refuge`, within 3.5 of blocked exit → `blocked-exit`, inside building → `desk`, else `unknown`; `partial = (Σ selection-flag correctness + Σ correct WHERE for p∈M) / (|people| + |M|)`; `correct` iff selection set equals `M` and all WHEREs match | O(people) |
| Safety distance | Multi-source BFS from every exit over the 4-neighbour walkable graph (floor, door, lift, stairs, exits; furniture and walls blocked); `d(v) = min_e dist_e(v)`; the nearest exit is the first exit in map order on ties | O(E · cells) for all exits, O(cells) per BFS |
| Exit removal | For each exit `e`: BFS from all exits except `e` (its cell becomes a wall); `load(e) = served(e) / reachable floor cells`; mean / max increase of `d` over reachable floor cells (∞ if any cell is cut off); `critical = argmax meanIncrease`, tie-break max increase, cells cut off, exit order | O(E · cells) |
| Dead ends / zones | Dead-end chain: start at a floor cell of degree ≤ 1, follow degree-2 cells until a junction or an exit; reported if it never reaches an exit and the tip is more than 8 cells from the nearest exit. Single-exit zone: connected floor cells with the same nearest exit whose second-nearest exit is at least 6 cells farther; reported if ≥ 4 cells | O(cells) |
| Exposure dose | `dose += k · E · dt` with `k = 0.05`; `ASET` = first sample time where `dose ≥ 0.3`, else the 60 s round limit; `failureTime` = first time `dose ≥ 1.0`; `RSET` = round elapsed time at the assembly point; `margin = ASET − RSET` | O(1) per frame, O(samples) on demand |
| Speed score | `20 · clamp(margin / (0.5 · ASET), 0, 1)` on a win with positive margin, else 0 | O(1) |
| Score | `40·[won] + speedScore + 15·min(1, bestLen/actualLen) + 10·breath + 15·(done/applicable)` | O(1) |

### 6.11 Building analysis, exposure dose and block mode (mechanics 5)

This layer adds the maths: what the floor's exits are worth as a graph, and how long conditions stay survivable compared with how long the player needed. It is a simplified teaching model, not a validated simulation, and every distance is in **cells** — no building-code numbers or real-world limits are used anywhere.

**Building analysis (`src/game/buildingAnalysis.js`).** Walkable cells (floor, door, lift, stairs and exits; furniture and walls blocked) form a graph with 4-neighbour edges. A multi-source breadth-first search from all exits gives the **safety distance** of every cell: how many steps it takes to reach the nearest exit. Then each exit is removed in turn and the search repeated, which reports for every exit its **load** (share of floor cells whose nearest exit it is), the mean and maximum increase in safety distance, and how many cells are cut off from every exit. The **critical exit** is the one whose loss raises the mean safety distance most. The analysis also finds:

- **dead-end corridors** — a chain of cells with one walkable neighbour that never reaches an exit and whose tip is more than 8 cells from the nearest exit;
- **single-exit zones** — connected floor regions whose cells all share one nearest exit and where the second-nearest exit is at least 6 cells farther (at least 4 cells);
- the **farthest point** and the **average safety distance**.

It returns plain-language findings, for example: *"Exit A carries 53% of this floor. If it is blocked the average walk to safety grows by 59%."*, *"The farthest point is 27 cells from an exit."*, *"2 single-exit zones (301 cells in total) rely on Exit A alone."* The function is deterministic, pure and fast (about 2.5 ms on a 60×40 grid with 5 exits in Node). On the bundled maps:

| Map | Critical exit | Load | Mean walk growth if blocked | Farthest point | Dead ends | Single-exit zones |
|---|---|---:|---:|---:|---:|---:|
| office1 | A | 53% | +59% | 27 cells | 7 | 2 (301 cells) |
| school1 | B | 49% | +56% | 30 cells | 5 | 3 (399 cells) |
| hostel1 | B | 50% | +59% | 28 cells | 0 | 2 (433 cells) |
| example1 (`1.map.json`) | F | 24% | +21% | 37 cells | 27 | 7 (856 cells) |
| example2 (`2.map.json`) | A | 46% | +62% | 32 cells | 21 | 1 (248 cells) |
| example3 (`3.map.json`) | A | 27% | +29% | 27 cells | 13 | 5 (483 cells) |

**Block mode.** The default drill blocks the **usual** exit (the one nearest the seat), as before. A **BLOCK THE MOST CRITICAL EXIT** toggle on the briefing and in the pause panel switches to **CRITICAL** mode, where the critical exit from the analysis is the blocked one instead — it replaces the usual exit everywhere (fire start, red X sign, assembly point, crowd-follower target, HUD status, debrief). The briefing then adds `EXIT A SERVES MOST OF THIS FLOOR.` and, on multi-seat maps, `IN CRITICAL MODE BOTH SEATS BLOCK THE SAME EXIT.` The choice is remembered in local storage (`exitb.blockMode`, wrapped in try/catch); changing it restarts the round with the new blocked exit.

**Exposure dose, ASET and RSET (`src/game/exposure.js`).** The dose accumulates from the same head-height smoke exposure the breath bar already uses (`smoke.exposureAt`): `dose += k · exposure · dt` with `k = 0.05`. The breath bar and round logic are unchanged — the dose is an extra recorded quantity, sampled into the run recorder every 0.25 s (allocation-free) and also stepped during the belongings fast-forward. **ASET** (available safe egress time) is the first time the dose reaches the ASET threshold (0.3), or the 60 s round limit if it never does; a separate failure threshold (1.0) marks when conditions are treated as unsurvivable. **RSET** (required safe egress time) is the round elapsed time when the player reached the assembly point, so standing still after the alarm, grabbing belongings and helping the coworker are all included. **Margin = ASET − RSET.** The debrief shows this as the **TIME YOU NEEDED VS TIME YOU HAD** bar with the margin in seconds and a plain sentence ("You escaped 12 s before conditions became dangerous." / "Conditions became dangerous 8 s before you reached safety."), and the SPEED score (20 points) is the margin: full points at margin ≥ 0.5 × ASET, scaled down to 0 at margin 0 or less.

**Heat map and editor REPORT tab (`src/game/heatmapDraw.js`, `HeatMap.jsx`).** The safety-distance heat map is drawn once offscreen as a blueprint-style canvas: cool steel near an exit to amber far away, the critical exit outlined red, the farthest point marked with a target ring, walls, doors, exits and the seat. It appears in the debrief's BUILDING REPORT section, in a **REPORT** tab next to the editor canvas (findings and heat map recompute on a 150 ms debounce after each edit, so a user tracing their plan immediately sees which exit carries most of their floor), and in a REPORT preview on each card of the sample picker. Each of these carries the note "Simplified teaching model, not a validated simulation."

## 7. Implementation

- **Front end:** React and Vite; Three.js for rendering; the `postprocessing` library for bloom, SMAA, grain, vignette and ambient occlusion; GSAP ScrollTrigger and Lenis for the scroll-driven landing page.
- **Simulation modules are pure JavaScript** with no rendering dependency (fire, smoke, doors, round, NPC logic, collision, A*, scoring), which is what makes them unit-testable in Node.
- **Audio** is synthesised with the Web Audio API (no audio files): alarm, footsteps, crackle that follows the nearest fire, smoke muffling, door and lift sounds, heartbeat at low breath.
- **Performance design:** instanced meshes for walls, doors, props, flames, smoke and people; a fixed pool of six real lights reassigned to the nearest fixtures so shaders never recompile; one soft shadow; lazy-loaded game chunk so the landing page loads without Three.js game code; error boundary and a clear message if WebGL is unavailable.
- **Accessibility:** reduced-motion mode is respected on the landing page, briefing and replay; the status line is announced with `aria-live="polite"`; the interface has a minimal mode and a clean mode. Touch controls are out of scope; the game is intended for a laptop with a keyboard.

### 7.1 Rendering pipeline and draw-call budget

```mermaid
flowchart LR
  subgraph Scene["Scene graph (built once per map)"]
    GEO["Walls · floor · ceiling · doors · windows\n(instanced / merged geometry)"]
    PROP["Furniture · belongings · lift · stairs\n(9 instanced prop meshes)"]
    EXTRA["Outdoor margin · fence · poles · assembly sign"]
    REF["Refuge sign · decal · rim"]
    DYN["Fire billboards · ember points · smoke puffs\nNPC capsules · wheelchair/clipboard props · bubbles"]
  end
  subgraph Frame["Each frame"]
    PRE["Smoke depth prepass (soft particles / High volume)"]
    POST["EffectPass (High/Medium):\nSMAA · bloom · CA · grade · vignette · grain · N8AO (High)"]
    DIRECT["Direct render + ACES (Low)"]
  end
  Scene --> PRE --> POST
  PRE --> DIRECT
  LIGHTS["Fixed pool of 6 real lights\n(5 point + 1 shadowed spot) reassigned to nearest fixtures"] -.-> Frame
```

| Budget item | Design |
|---|---|
| People | 4 instanced meshes shared by all coworkers, the helper and the warden; 2 extra instanced meshes for the wheelchair parts + warden clipboard; bubbles are pooled sprites (≤ 6) |
| Lights | fixed pool of 6 real lights; street lights and fixture reassignment never grow the pool, so shaders never recompile |
| Shadows | one 1024 shadow map on the single downward spot light (PCF + radius) |
| Fire | 3 instanced billboard layers per burning cell + instanced floor glow + 80 shared ember points + one shared fire light |
| Smoke | Medium: 460 instanced puffs + depth prepass; Low: 220 puffs, no prepass; High: half-res 28-step raymarched volume (16-slice Data3DTexture) composited first in the EffectPass |
| Quality | High → Medium → Low cycle with **G**; auto-drop one level when rolling average frame time stays above 22 ms for 3 s; starting preset probed from the first 3 s and stored in `localStorage` |
| HUD | DOM + 2D canvas only, above the WebGL canvas; 10 Hz refresh, no React re-render during play |

### 7.2 Performance engineering

- **Allocation-free hot paths.** `runLog.update()` writes into preallocated `Float32Array` / `Uint8Array` columns and event slots; NPC pathfinding reuses scratch typed arrays (`bfsDist`, `bfsPrev`, `bfsQueue`); the minimap static layer is drawn once offscreen.
- **Decoupled rates.** Rendering is per frame; simulation logic is per frame or 10 Hz depending on the model; HUD text/minimap and audio/puff tints run at 10 Hz. Heavy work (debrief A*, canvas replay, share card) is built only when the player opens it.
- **Bounded search.** NPC re-plans share a one-BFS-per-10-Hz-tick budget; the best route is computed on demand from a single source to one goal.
- **Lazy loading.** `App.jsx` lazy-loads `Game`, `MapReader` and `About`; the landing page preloads the game chunk after the hero or on hover. `ErrorBoundary` and a WebGL check catch startup failures.
- **Measured costs (development laptop, headless Chromium + SwiftShader where noted):** debrief build 4–21 ms (now including the building analysis); building analysis 2.4–2.7 ms for a 60×40 grid with 5 exits in Node (12.3 ms on the first browser run of a 44×40 example, including JIT); NPC logic 0.02–0.05 ms/frame average in Node; audio update ~0.1 ms/frame; minimap redraw ~1.5 ms. The building analysis never runs in the frame loop — it runs once when a round's map is loaded and on a debounce in the editor — and the exposure dose adds one multiply-add per frame.

### 7.3 Audio graph (all synthesised)

```mermaid
flowchart LR
  G["Game audioState\n(phase · position · speed · smoke · fire distance)"] --> AUD["audio.js"]
  AUD --> LOOP["Persistent loops:\nalarm two-tone · fire crackle/pops · outdoor wind + siren · briefing drone"]
  AUD --> ONE["One-shot voice pool (≤ 16):\nfootsteps · cough · door tap/creak/slam · lift · grab · shout · heartbeat · UI · outcome"]
  LOOP --> FILTER["Smoke low-pass filter\n(audioHook.muffle)"]
  ONE --> FILTER
  FILTER --> MASTER["Master gain + compressor limiter"]
  MASTER --> OUT["AudioContext destination"]
```

Sound is silent on the landing page, during pause and during the roll call; the `AudioContext` is created on the first user gesture inside the game. Mute is persisted in `localStorage` and reflected on the HUD speaker button.

### 7.4 Robustness, privacy and failure handling

- **Never trust a traced map:** `validateMap` runs after every editor edit and on every generated map; PLAY is disabled while errors exist.
- **Runtime-only generation:** furniture, belongings, NPCs, the helper, the refuge, the warden, the outdoor margin and the assembly point are all created from the map at runtime and never written into map JSON.
- **Storage is optional:** all `localStorage` access is wrapped in try/catch (private mode still plays).
- **Photos stay local unless you choose READ WITH AI:** straightening, tracing and playing run on your device. Only READ WITH AI sends the straightened photo to Fireworks (through the serverless function, where Nexus Auto picks a model); nothing is sent before that click, and the reader stops itself at `MAPREAD.liveUntil`. No API key ships in the client bundle.
- **Error paths:** WebGL missing → clear card instead of a crash; runtime errors → error boundary with reload / sample buttons; bad imported JSON → plain editor error message; slow/failed upload → retry / try another photo / sample building.

## 8. Verification and evaluation

### 8.1 Automated tests

Run `npm test`. At the time of writing the suite had **225 passing node tests** in 21 files (commit 00fab80) covering the AI reader's pure pieces and server handler (photo aspect, exit lettering, end date, status check, error mapping, no key or raw upstream text in responses, Nexus Auto default, `servedModel` sanitising, Nexus Auto copy — all with a fake fetch and no network), the simulation (fire never on walls; smoke never on walls, furniture does not block it, doors are preferred, the layer descends over a round; exposure differs standing and crouched), door logic and spread rates, collision, NPC placement and behaviour, the helper / area of refuge / floor-warden roll call, building graph analysis (safety distances, exit removal, critical exit, dead ends, single-exit zones, farthest point, determinism, timing), the exposure dose and ASET/RSET margins, map validation and solvability from every seat with the usual exit blocked, the editor's pure operations, the homography and trace-assist functions on synthetic images, the best-route search, and the score and checklist logic.

| Test file | Tests | Focus |
|---|---:|---|
| `photoToMap.test.mjs` | 10 | reading → grid builder, validation, edge cases |
| `editorOps.test.mjs` | 20 | paint/fill/exit/seat/undo/redo/validation, scripted trace speed |
| `samples.test.mjs` | 6 | sample shapes, solvability per seat, furnishing all building types |
| `homography.test.mjs` | 8 | identity, affine, perspective, inverse, bilinear, warp |
| `traceAssist.test.mjs` | 7 | adaptive threshold, blobs, options, corridor handling |
| `doors.test.mjs` | 11 | door state, hot logic, spread rates, collision, look-at, runLog |
| `outside.test.mjs` | 13 | round phases, assembly placement, stay-out, outdoor sims |
| `liftBelongings.test.mjs` | 10 | lift trigger, fast-forward, belongings placement, samples |
| `npc.test.mjs` | 16 | placement, pathing, follower/doubter, shout, smoke, bump, runLog |
| `debrief.test.mjs` | 12 | best route A*, scoring (margin-based speed score), checklist, replay timeline |
| `analysis.test.mjs` | 14 | BFS safety distances, exit loads and removal (critical exit, cells cut off), dead ends, single-exit zones, farthest point, determinism, all 3 samples + 3 traced examples, 60×40 timing, dose + ASET/RSET timelines, margin speed score |
| `audio.test.mjs` | 8 | audio helpers and `SOUND` sanity |
| `about.test.mjs` | 3 | About copy and sources |
| `perf.test.mjs` | 3 | performance tunables |
| `refuge.test.mjs` | 13 | helper placement + refuge choice on all 6 maps × seats, follow/wait/release, exposure multiplier, sheltering, roll call correctness, recorder events, checklist items, warden |
| `aiReader.test.mjs` | 29 | demo plan reading with `imageAspect` 1.5 → 44×29, exit lettering by walk distance + printed IDs, `readerStatus` end date, `ENDED` with no fetch, GET status never calls Fireworks, 401/402/403 → `ACCESS_ENDED`, 429 → `BUSY`, timeout, invalid JSON + one repair, no key or raw Fireworks text in any response, origin check, rate limit, width/height validation, mock mode, disabled switches, `auto` default + `MAP_MODEL` override, `servedModel` sanitising/label/repair, Nexus Auto copy and privacy wording |
| `npcFixes.test.mjs` | 8 | no cycling or circling on all six maps, follower habit and hesitation, exit hysteresis, guided helper and refuge |
| `npcLook.test.mjs` | 10 | deterministic appearance, warden and helper colours, speech-bubble wrapping and layout, pose budget |
| `realism.test.mjs` | 16 | zones, sounder-strobes, emergency lighting, sprinklers and suppression, smoke while sprinklers run, realism tips |
| `roomId.test.mjs` | 4 | L- and U-shaped rooms and corridors from the AI reading, seat placement without a you-are-here marker |
| `rules.test.mjs` | 4 | one rules source for the landing page, About page and debrief checklist, plain https sources |

### 8.2 Browser checks

Flows were exercised end to end in headless Chromium (software rendering) on three hand-made samples (office, school, hostel) and three pre-traced real plans: upload, straighten, trace, validate, play, all four endings, debrief, share-card download, About and How-to-play, error boundary and WebGL-missing paths, with no console errors.

The helper / refuge / roll call flow (mechanics 4, part 2) was verified in headless Chromium (Playwright + SwiftShader, dev server with a test hook injected by request interception, fire and smoke frozen for determinism) on all three samples and two pre-traced examples (`1.map.json`, `2.map.json`):

| Map | Mode | Result |
|---|---|---|
| office1 | guided to refuge, wrong roll call first, correct resubmit | `[H] HELP COWORKER` → guided → SHELTERED → roll call before result → retry line → thank line → debrief: helped DONE, roll call DONE, "2 of 6 coworkers reached safety, 1 sheltered" |
| school1 | left without helping, wrong roll call twice | helper stays NEEDS HELP → roll call retry line twice → debrief: helped MISSED, roll call MISSED (9% partial), "1 of 6 coworkers reached safety, 0 sheltered" |
| hostel1 | guided to refuge, correct roll call first try | helped DONE, roll call DONE, "1 of 7 coworkers reached safety, 1 sheltered" |
| example1 | guided to refuge, wrong then correct resubmit | helped DONE, roll call DONE, "2 of 7 coworkers reached safety, 1 sheltered" |
| example2 | left without helping, correct roll call | helped MISSED, roll call DONE, "3 of 7 coworkers reached safety, 0 sheltered" |

In every run the roll call panel opened before the result screen, the result screen stayed hidden behind it, the warden's line matched the attempt, the recorder events (`helperStartedAt`, `helperGuidedSeconds`, `helperShelteredAt`, `rollCallSubmitted`, `rollCallCorrect`, `rollCallAttempts`) matched the final answer, and the debrief checklist contained 13 items. Zero console errors.

The building analysis / ASET / block-mode layer (mechanics 5) was verified in headless Chromium (Playwright + SwiftShader, dev server, `runLog` exposed by in-flight request interception only) with 26 checks and zero console errors:

| Check | Observed |
|---|---|
| Sample picker REPORT preview | Heat map canvas drawn (360×360), 5 findings ("Exit A carries 53% of this floor…"), BACK returns to the cards |
| Briefing, USUAL mode | No critical line; BLOCK THE MOST CRITICAL EXIT toggle present |
| Briefing, CRITICAL mode | `EXIT A SERVES MOST OF THIS FLOOR.`, `IN CRITICAL MODE BOTH SEATS BLOCK THE SAME EXIT.`, toggle on, `exitb.blockMode = critical` in local storage, HUD `EXIT A BLOCKED` |
| Pause panel | BLOCKED EXIT toggle present; switching back to USUAL restores `EXIT B BLOCKED` and persists the choice |
| Good win debrief (office1) | RSET 0.7 s, ASET 60 s, margin +59.3 s, "You escaped 59.3 s before conditions became dangerous.", SPEED 20.0 / 20, heat map drawn (steel and amber cells), 5 findings |
| Late win debrief (seat 2, dose inflated in the recorded timeline) | RSET 0.8 s, ASET 0.3 s, margin −0.5 s, "Conditions became dangerous 0.5 s before you reached safety.", SPEED 0.0 / 20 |
| Editor REPORT tab (pre-traced example 1) | Heat map 560×560, 5 findings, `ANALYSED IN 12.3 ms`; after drawing a room in TRACE the report updated (mean-walk growth 20% → 24%) |

The AI reader flow was checked in headless Chromium via CDP with `/api/read-map` responses intercepted (dev server, 36 checks, 0 console errors): READ WITH AI success → editor with the AI line, photo underlay, AUTO-SUGGEST and PLAY enabled (44×29 grid, POST carries the 1400×933 straightened image); CANCEL returns to the two choices and a late reply is ignored; TRACE ON MY DEVICE opens the device editor; failure (502) shows the "THE AI READER COULD NOT READ THIS PLAN RIGHT NOW" notice with role="status", a working AUTO-SUGGEST button and a close button; `ACCESS_ENDED` and status `ENDED` show the "AI MAP READING HAS ENDED" notice; status `DISABLED` skips the choice with no notice; a held status request does not block the upload screen and after 4 s the editor opens with the failure notice. The production build contains no key value and no `FIREWORKS_API_KEY`. Nexus Auto (`auto`) was then exercised for real on `test-photos/Exit-B-demo-plan.png` (1705×1136): three consecutive readings via `deepseek-v4p1-flash-1214-ultrafast` all matched the plan (7 areas, 6 doors, 2 exits on the right walls, seat in the top-left room; 44×29 grid, 0 errors), and the five final reads through `/api/read-map` and one browser run to PLAY all passed (see the report). The older direct model IDs (`kimi-k3`, `kimi-k3p1-pro`, `minimax-m4`, `glm-5p3-flash`) return 403 on a Nexus-plan key and are not used.

### 8.3 Measurements

| Item | Result |
|---|---|
| Debrief build (A*, scoring, checklist, building analysis) | about 4 to 21 ms |
| Building analysis (Node) | 2.4 to 2.7 ms for a 60×40 grid with 5 exits; 12.3 ms for the first browser run on a 44×40 example with 7 exits (incl. JIT) |
| Exposure dose (per frame) | one multiply-add (`dose += k · exposure · dt`), allocation-free |
| NPC logic (5 to 6 NPCs + helper, Node, 30 s at 60 fps) | avg 0.017 to 0.051 ms/frame; p99 0.26 to 0.92 ms; rare single-frame spikes up to 6.1 ms (idle helper) / 2.4 ms (guided helper) |
| Draw calls at Low under SwiftShader at spawn | office1 55, school1 55, hostel1 54, example1 67, example2 46 (+2 NPC prop/wheelchair meshes, up to +3 refuge meshes when in view) |
| Audio update | about 0.1 ms per frame |
| Landing page JavaScript | about 306 kB transferred; game chunk loaded separately |
| Bundle after mechanics 5 | landing index 1,084 kB (gzip 315 kB); Game chunk 588 kB (gzip 249 kB); MapReader 77 kB; About 3.7 kB |
| Frame rate on a real GPU | `<FILL IN from the F3 overlay: laptop model, quality preset, fps>` |

### 8.4 What was not verified

Other Nexus Auto models (the router served `deepseek-v4p1-flash-1214-ultrafast` in every run; the router can pick a different model per request, so other models' accuracy on plans is untested), the real end-date cutoff (covered by node tests with an injected clock, not by changing the real clock), real phone photos with glare/angles through READ WITH AI, frame rate on real graphics hardware at the highest quality preset (development used software rendering), audio by ear, touch input, and browsers other than Chromium. These are tracked in section 9. For mechanics 4 part 2, the in-browser helper walk to the refuge was shortened by placing the helper one cell from the refuge (full follow-path behaviour is covered by the node tests), the in-browser runs froze fire and smoke for determinism, and the refuge sign/decal were checked for rendering without console errors rather than reviewed by eye. For mechanics 5, the negative-margin debrief was produced by inflating the recorded dose timeline in the browser test (a real negative margin needs a long exposure to smoke, which is slow under software rendering; the dose/ASET/RSET arithmetic is covered by the node tests), the real-GPU frame time was not measured (the analysis does not run in the frame loop), and touch input on the new tabs/preview was not exercised.

## 9. Limitations and threats to validity

- **Not a validated fire model.** The fire, smoke and exposure models are teaching simplifications. Numbers such as spread rates, layer descent and the breath drain are tuned for play, not derived from engineering data. Do not use Exit B to assess a building's safety.
- **The building analysis and ASET/RSET are teaching models too.** The graph analysis treats the floor as a 4-neighbour grid with unit-cost steps (no travel speeds, congestion or stair widths), dead ends are found by a simple degree heuristic, and the exposure dose is a single constant `k` times head-height smoke exposure — not an engineering calculation. No building-code distance limits or real-world numbers are used; distances are in cells only. The debrief, the editor REPORT tab and the sample picker preview all label this "Simplified teaching model, not a validated simulation."
- **Tracing is manual by default.** Automatic extraction was evaluated on three real illustrated plans and was not reliable enough to ship as the main path. **READ WITH AI** is offered as a second choice after straightening: it sends the straightened photo to Fireworks, where Nexus Auto chooses a model to read it (on the clean demo plan three consecutive readings were correct). Its Fireworks access ends on **22 December 2026**: `MAPREAD.liveUntil` is enforced by the server's own clock, and when it passes the endpoint answers `ENDED` without calling the model. The reader needs `FIREWORKS_API_KEY` on the server; without it the AI option simply is not offered.
- **Geometry is approximate.** Rooms are axis-aligned rectangles at the grid scale of the photo; diagonal walls are approximated. Furniture is invented: only walls, doors, exits and the seat come from the plan.
- **One floor per map.** Stairs and lifts are present as cells but there are no multi-floor drills.
- **Scripted NPCs.** Coworkers follow simple rules; there is no crowd-flow or panic model and no multiplayer.
- **Evaluation of learning effect is absent.** The project has not been tested with users, so it makes no claim that it improves real-world evacuation behaviour.

## 10. Safety, ethics and privacy

- Exit B is an awareness tool. It does not replace official drills, local regulations or guidance from your fire authority. Always follow your building's real evacuation plan.
- The game is deliberately non-graphic: no injuries are depicted, and characters collapse into a seated pose rather than being harmed.
- **Photos stay in your browser when you trace on your device.** Straightening, tracing and playing run on your device. **READ WITH AI** is the one step that sends the straightened photo away: it goes to Fireworks, where Nexus Auto chooses a model to read it, and nothing is sent before you click that button. The project stores only your sound, quality and "seen the instructions" preferences in local storage.
- No accounts, analytics or tracking.

## 11. Getting started

Requirements: Node.js 20 or newer and npm. On-device tracing needs no API key; **READ WITH AI** needs `FIREWORKS_API_KEY` on the server (without it, the AI option is simply not offered and the on-device flow works unchanged).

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

AI map reader (READ WITH AI): it reads `FIREWORKS_API_KEY` and `MAP_MODEL` from a server-side `.env`, and is on when `MAPREAD.liveAI = true` in `src/game/constants.js` (the default); `MAP_READER_DISABLED=1` turns it off and `MAP_READER_MOCK=1` returns a hand-written reading without calling Fireworks. The default model is `auto` — Nexus Auto on the Fireworks API chooses a model per request and the response names the model that served it (`servedModel`), which the editor shows. `MAP_MODEL` overrides the model id. It stops by itself at `MAPREAD.liveUntil` (`2026-12-23T00:00:00+05:30`, the end of 22 December 2026 in India) using the server's own clock. `GET /api/read-map` reports availability without calling Fireworks. `scripts/try-reader.mjs` tests a photo locally and prints the served model, counts and the built grid. Never use a `VITE_` name for the key. See `docs/reader-tuning.md`.

### Tuning

All gameplay and look values live in commented blocks in `src/game/constants.js` (for example `SMOKE_VIS`, `DOORS`, `NPC`, `REFUGE`, `OUTSIDE`, `DEBRIEF`, `ANALYSIS`, `SOUND`, `PERF`, `EDITOR`). The sample buildings are in `src/maps/` and the pre-traced real plans are in `public/examples/`.

Quick answers for the building analysis, ASET/RSET and block mode (mechanics 5):

| What to change | Constant |
|---|---|
| Dose rate `k` in `dose += k · exposure · dt` | `ANALYSIS.dose.k` (default 0.05) |
| ASET threshold (dose units) | `ANALYSIS.dose.asetThreshold` (default 0.3) |
| Failure threshold (dose units) | `ANALYSIS.dose.failureThreshold` (default 1.0) |
| Speed-score margin share (full points at margin ≥ share × ASET) | `ANALYSIS.score.marginShare` (default 0.5) |
| Dead-end threshold (cells from the nearest exit) and chain cap | `ANALYSIS.findings.deadEnd.minDistanceToExit` (8), `maxChainCells` (80) |
| Single-exit zone threshold (gap to the second exit, minimum cells) | `ANALYSIS.findings.singleExitZone.minGapCells` (6), `minCells` (4) |
| Block mode storage key, labels, briefing lines | `ANALYSIS.blockMode` (`storageKey` `exitb.blockMode`, `modes`, `toggleLabel`, `criticalLine`, `sameSeatNote`) |
| Exposure bar and margin sentences | `ANALYSIS.exposure` (`marginPositive`, `marginNegative`, `marginZero`, `noRset`, `failureNote`, `title`, …) |
| Heat map colours, size and legend labels | `ANALYSIS.heat` (near / mid / far / critical / farthest colours, `width`, `pad`) and `ANALYSIS.strings` |
| Editor REPORT recompute debounce | `ANALYSIS.editor.debounceMs` (150 ms) |
| Finding sentences | `ANALYSIS.strings.findings` |

Quick answers for the helper / refuge / roll call feature:

| What to change | Constant |
|---|---|
| Helper walking speed (fraction of `NPC.speed`) | `REFUGE.helper.speedFactor` |
| Guiding distance before "Wait for me!" (and follow / resume / prompt distances) | `REFUGE.helper.guideDistance` (also `followDistance`, `resumeDistance`, `promptDistance`) |
| Player slowdown while guiding | `REFUGE.helper.playerSlowFactor` |
| Helper smoke exposure multiplier | `REFUGE.helper.smokeExposureMultiplier` |
| Refuge choice (stairs cluster / exit lobby radius, fallback) | `REFUGE.choice` (`stairsClusterRadius`, `stairsFallbackRadius`, `exitLobbyRadius`, `awayFromFireWeight`) |
| Roll call text (title, WHERE options, warden lines, submit) | `REFUGE.strings.rollCall` |
| Helper / warden speech lines and prompts | `REFUGE.strings` (`helperHelp`, `waitForMe`, `sheltered`, `wardenAsk`, `promptHelp`, `promptRelease`) |
| Roll call attempts / line time / blocked-exit radius | `REFUGE.rollCall` (`maxAttempts`, `lineSeconds`, `blockedExitRadius`, `refugeRadius`) |
| Warden look / bubble distance | `REFUGE.warden` (`vestColor`, `sideOffset`, `bubbleDistance`) |
| Refuge sign / decal / minimap colours | `REFUGE.colors`, `REFUGE.minimap` |

## 12. Project structure

```
exit-b/
  api/
    read-map.js         serverless AI map reader (Fireworks API via Nexus Auto; ends 22 Dec 2026)
  scripts/
    try-reader.mjs      local model check script (no dependencies, needs FIREWORKS_API_KEY)
  docs/                 reader tuning notes
  prompts/              the prompts used to build the project with Claude Code
  public/
    examples/           example plan photos (1–3.png) + pre-traced maps (1–3.map.json)
    textures/           CC0 textures and CREDITS.md
  src/
    main.jsx            React entry
    App.jsx             screen flow: landing → game / upload (editor) / about
    About.jsx           About page (sources, limits, credits)
    index.css           HUD, result, roll call, debrief, editor, picker styles
    landing/
      Landing.jsx       scroll-driven chapters (GSAP ScrollTrigger + Lenis)
      StoryArt.jsx      original SVG plan art, corridor card, rule pictograms
      storyConfig.js    copy + motion config
      landing.css       landing tokens and layout
    maps/
      office1.json / school1.json / hostel1.json   hand-made sample buildings
      photoToMap.js     pure reading → grid builder + validateMap (+ imageAspect, exit lettering)
      readerPrompt.js   prompt + JSON schema for the optional Fireworks vision reader
      homography.js     pure 4-point perspective warp
      traceAssist.js    pure adaptive threshold + blob finder
      editorOps.js      pure editor operations, history, validation
      seats.js          multi-seat helpers
      examples.js       example photo + pre-traced map loader
      MapReader.jsx / StraightenView.jsx / MapEditor.jsx / EditorCanvas.jsx
      SamplePicker.jsx
    game/
      constants.js      all tunables, strings and colours (incl. NPC, REFUGE, DEBRIEF)
      Game.jsx          orchestrator: frame loop, sims, renderers, HUD state, overlays
      world.js / textures.js / furnish.js          3D building + furniture
      fire.js / smoke.js / doors.js / round.js      pure sims
      collision.js / outside.js / liftBelongings.js pure movement + rules
      npc.js            coworkers, helper, refuge choice, warden, roll call scoring
      buildingAnalysis.js / exposure.js             pure graph analysis + dose/ASET/RSET
      bestRoute.js / runLog.js / debrief.js         pure A*, recorder, score/checklist
      fireVisuals.js / smokeVisuals.js / npcVisuals.js
      outsideVisuals.js / refugeVisuals.js / postfx.js
      heatmapDraw.js / HeatMap.jsx                  safety-distance heat map canvas
      audio.js          synthesised Web Audio graph
      Hud.jsx / minimap.js / compass.js / hudStore.js
      EndScreens.jsx / RollCall.jsx / Debrief.jsx / debriefDraw.js
      HowToPlay.jsx / ErrorBoundary.jsx
  tests/                node --test suite (21 files, 225 tests)
  CLAUDE.md             living "Current state" notes kept by Claude Code
```

## 13. How it was built with Nexus

The whole project was built in VS Code with **Claude Code routed through Fireworks Nexus (Nexus Auto, open and closed weights)** on a Claude Pro login, over seven days. Claude Code ran through Nexus to build the project, and READ WITH AI also runs through Nexus Auto: it sends the straightened photo to Fireworks, where Nexus Auto chooses a model to read it. The method was deliberately simple and repeatable:

1. A written build plan with one focus per day.
2. **One task per prompt**, each saved as a file in `prompts/` and started with a single line ("read this prompt and do exactly that task, nothing else").
3. After every task Claude Code updates the "Current state" section of `CLAUDE.md`, so a fresh session can resume with no extra context.
4. Each task states hard limits (which files must not change), a checklist of tests to run, and asks Claude Code to say plainly what it could not test.

### Daily log

The days below follow the public commit history on GitHub.

| Day | Focus |
|---|---|
| 14 Dec | Concept, plan, Nexus setup |
| 15 Dec | First-person walkable building |
| 16 Dec | Doors and assembly point, lift trap, coworkers and the Q shout, minimap, building maths, block mode, ASET/RSET dose and heat map |
| 17 Dec | Friendlier coworkers, helper follow, realism systems (zones, alarms, emergency lighting, sprinklers), safety rules and awareness |
| 18 to 19 Dec | AI map reader: READ WITH AI or trace on device, reader server with end date and safe errors, Nexus Auto with the served model shown, L- and U-shaped plans |
| 20 Dec | Final reader fix, playtest, video, submit |

Nexus routed routine edits to fast open-weight models (the Claude Code footer showed a Deepseek Ultrafast model during development) while the session ran on Nexus Auto.

The commit history is the public build record.

## 14. Future work

- Automatic plan reading that is robust on illustrated plans (for example a vision model with the trace editor as a safety net), evaluated on a larger set of real plans.
- Multi-floor buildings with stairwell drills.
- A calibrated smoke and evacuation model: replacing the simplified ASET/RSET dose model and the cell-distance building analysis with a validated model (for example compared against a reference evacuation tool or engineering guidance), while keeping the teaching-friendly debrief.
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

- Pasquel Mohottige, I., Habibi Gharakheili, H., Vishwanath, A., Kanhere, S. S., and Sivaraman, V. (2020). Evaluating emergency evacuation events. *IoTDI 2020*, UNSW Sydney.
- Bradley, D., and Roth, G. (2007). Adaptive thresholding using the integral image. *Journal of Graphics Tools*, 12(2), 13 to 21.
- Hart, P. E., Nilsson, N. J., and Raphael, B. (1968). A formal basis for the heuristic determination of minimum cost paths. *IEEE Transactions on Systems Science and Cybernetics*, 4(2), 100 to 107.
- Hartley, R., and Zisserman, A. (2003). *Multiple View Geometry in Computer Vision* (2nd ed.). Cambridge University Press.
- Henyey, L. G., and Greenstein, J. L. (1941). Diffuse radiation in the galaxy. *Astrophysical Journal*, 93, 70 to 83.