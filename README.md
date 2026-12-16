# Exit B

A photo of a building's evacuation map becomes a first-person fire drill where your usual exit is blocked.
Dark, tactical, lit by a single operator light. Walls are raised from a 2D grid, DOOM-style.

React + Vite + Three.js.

## Run

```bash
npm install
npm run dev
```

Then open the URL Vite prints (usually http://localhost:5173).

```bash
npm run build     # production build
npm run preview   # serve the build
```

## Controls

| Input | Action |
| --- | --- |
| `W` / `↑` | Walk forward |
| `S` / `↓` | Walk back |
| `A` / `←` | Turn left |
| `D` / `→` | Turn right |
| Click + drag | Look around (full 360° yaw, no pointer lock) |
| `C` (hold) | Crouch — slower, lower camera, clearer air |
| `R` | Restart the round (resets fire, smoke and timer) |

Movement has a little acceleration and deceleration, plus a subtle head-bob.
Walls block you and you slide along them; doors and exits are walkable for now.

## Tuning

Speed, turn rate, head-bob strength, lighting and palette all live in
[`src/game/constants.js`](src/game/constants.js).

## Layout

```
src/
  maps/office1.json    30x20 office map (see CLAUDE.md for the format)
  game/constants.js    tunables: movement, lighting, fire, smoke, crouch, round
  game/collision.js    circle-vs-grid collision with wall sliding
  game/fire.js         pure fire sim: usual-exit BFS, ignition, spread
  game/smoke.js        pure smoke sim: concentration per cell, front, thickening
  game/round.js        pure round state: 60s timer, breath, status
  game/world.js        raises the 2D map into floor, ceiling, walls, exit signs
  game/Game.jsx        renderer, input, player loop
```

## Map format

`{ width, height, cells: [strings, one per row], legend, exits, youAreHere, assemblyPoint }`
— full description in [CLAUDE.md](CLAUDE.md).
