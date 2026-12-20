# Real plan reading — report

Branch: **`real-plan-reading`** (created from `ai-map-reader-2` @ `87c2e17`). New commit: **`bec34b1`** — "Read L- and U-shaped plans: roomId grouping, better door snap, higher token cap". Nothing was pushed, merged, reset or deployed; `.env` was never read into output, printed or changed; nothing from `test-photos/` was committed; `.gitignore` (your uncommitted change) and `AI_READER_REPORT.md` were left alone.

## 1. image.png ready for the live demo: **YES**

The pass mark is "at least 4 of 5 reads pass". **4 of 5 final reads through `/api/read-map` passed** (reads 1, 2, 3, 5); read 4 failed. All 5 reads had 0 validation errors, exactly 2 exits (top wall + bottom wall), both exits reachable from the seat, no stairs/lifts read from the legend or outside stairs, the U-shaped corridor as one connected space, 11 rooms + corridor, and the walk to the open exit was 54–57 cells (limit 100). Three reads had all 12 floor spaces reachable; reads 4 and 5 each left one room unreachable (read 5 still has 10 of 11 rooms reached, which meets the mark; read 4 also has the bottom exit opening off STORAGE because the left-corridor rectangle stopped short, so it fails the corridor/exit-wall check).

Caveats for recording: (a) one of five reads can still miss a room or a corridor stub (read 4 here); (b) in the browser, if the STRAIGHTEN crop is placed exactly on the top wall, the top exit's red arrow and green sign are cut off and the model then reports only ONE exit (bottom), so PLAY is locked — including the exit sign above the top wall in the crop (legend still cut off) gives 2 exits, PLAY enabled and a working game (see §6).

## 2. Demo plan still 5 out of 5: **YES**

All 5 final reads of `test-photos/Exit-B-demo-plan.png` through `/api/read-map` gave 44 × 29, 0 errors, Exit A@(7,0) nearest the seat (walk 7) and Exit B@(24,28) on the bottom wall (walk 38), 6 doors, all 7 floor spaces (6 rooms + corridor) reachable.

## 3. Text grids: best and worst read of image.png

### Best read (final read 1 — 44 × 25, PASS)

```
00 ##############################E#############
01 #........#...#..............#...#..........#
02 #........#...#..............#...D..........#
03 #........#...#..............#...####.......#
04 #........#...#..............#...#...#......#
05 #........D...D..............#...#...#......#
06 #........#...#..............#...D...#......#
07 #........#...#..............#...#...#......#
08 ##########...#..............#...#...#......#
09 #........D...#..............#....###########
10 #........#...#..............#....#.........#
11 #........#...#..............#....#.........#
12 #........#...#..............#....#.........#
13 #........#...#..............#....#.........#
14 #........#...#..............#....D.........#
15 #........#...################....#.........#
16 ##########.......................###########
17 #........D.......................D.........#
18 #........#.......................#.........#
19 #........#...#D########D####D#####.........#
20 #........#...#.......#.....#.....#.........#
21 #........#...#.......#.....#.....#.........#
22 #........#...#.......#.....#.....#.........#
23 #........#...#.......#.....#.....#.........#
24 ###########E################################
```

Exits: A@(11,24) bottom wall, walk 31 (usual, blocked); B@(30,0) top wall, walk 56 (open). 11 rooms + corridor, all 12 reached. 11 doors, 0 stairs, 0 lifts.

### Worst read (final read 4 — 44 × 26, FAIL)

```
00 ##############################E#############
01 #.........##................#..#...........#
02 #.........##................#..#...........#
03 #.........##................#..D...........#
04 #........####...............#..#..###......#
05 #.......D....D..............#.#..#...#.....#
06 #.......#....#..............#.#..#...#.....#
07 #.......#....#..............#.#..D...#.....#
08 #.......#....#..............#.#..#...#.....#
09 #########....#..............#.####...#.....#
10 #.......D....#..............#.....##########
11 #.......#....#..............#.....#........#
12 #.......#....#..............#.....#........#
13 #.......#....#..............#.....D........#
14 #.......#....#..............#.....#........#
15 #.......#....################.....#........#
16 #.......#.........................#........#
17 #########.........................#........#
18 #.......D.........................##########
19 #.......#....#D########D####D..##D#........#
20 #........####........#.....#.##...#........#
21 #.........##.........#.....#......#........#
22 #.........##.........#.....#......#........#
23 #.........##.........#.....#......#........#
24 #.........##.........#.....#......#........#
25 ############E###############################
```

0 errors, both exits reachable (A@(12,25) bottom walk 35, B@(30,0) top walk 56), but the reading stopped the left corridor rectangle at the horizontal branch, so the bottom exit sits under STORAGE rather than the corridor, and the bottom-right OFFICE (48 cells, cols 35–42 rows 19–24) is walled off and unreachable. Reading fault, not builder: the model also warned "Corridor width on the right-hand vertical run is narrow".

## 4. All 10 final reads (dev server `/api/read-map`, real width/height, model `auto`)

All served by `deepseek-v4p1-flash-1214-ultrafast`.

| # | Image | Seconds | Grid | Exits (wall, walk from seat) | Floor spaces reached | Errors | Pass / fail |
|---:|---|---:|---|---|---|---:|---|
| 1 | image.png (1123×794) | 10.39 | 44×25 | A bottom 31, B top 56 | 12 / 12 (11 rooms + corridor) | 0 | **PASS** |
| 2 | image.png | 10.18 | 44×26 | A bottom 30, B top 54 | 12 / 12 | 0 | **PASS** |
| 3 | image.png | 22.45 | 44×26 | A bottom 31, B top 57 | 12 / 12 | 0 | **PASS** |
| 4 | image.png | 10.60 | 44×26 | A bottom 35, B top 56 | 11 / 12 (bottom-right office unreachable; bottom exit opens off storage) | 0 | **FAIL** |
| 5 | image.png | 8.30 | 44×26 | A bottom 32, B top 56 | 11 / 12 (one room unreachable; 10 of 11 rooms reached) | 0 | **PASS** |
| 6 | Exit-B-demo-plan.png (1705×1136) | 3.46 | 44×29 | A top 7 (nearest), B bottom 38 | 7 / 7 (6 rooms + corridor) | 0 | **PASS** |
| 7 | Exit-B-demo-plan.png | 3.86 | 44×29 | A top 7, B bottom 38 | 7 / 7 | 0 | **PASS** |
| 8 | Exit-B-demo-plan.png | 4.10 | 44×29 | A top 7, B bottom 38 | 7 / 7 | 0 | **PASS** |
| 9 | Exit-B-demo-plan.png | 3.10 | 44×29 | A top 7, B bottom 38 | 7 / 7 | 0 | **PASS** |
| 10 | Exit-B-demo-plan.png | 4.55 | 44×29 | A top 7, B bottom 38 | 7 / 7 | 0 | **PASS** |

Demo pass criteria checked on every demo read: 44 × 29 grid, 0 errors, Exit A nearest the seat, Exit B on the bottom wall. image.png criteria: no errors, exactly 2 exits on top + bottom walls, both reachable, no legend/outside-stair symbols (0 stairs), ≥ 10 of 11 rooms reached, corridor one connected space touching both exits, open-exit walk ≤ 100 cells.

## 5. What was wrong, what changed, tests

**What was wrong**

1. **Builder (confirmed bug):** a U-shaped corridor (or L-shaped room) has to come back as several rectangles; `photoToMap` built a 1-cell wall between any two touching floor areas, cutting the corridor into pieces. In the first two reads the corridor was split (read 2: both exits unreachable from the seat, PLAY locked; read 1: one floor area cut off).
2. **Builder (found while testing):** a door point lying on a wall shared by a corridor and two rooms could snap to the nearer wall between the corridor and the wrong room (a 1-cell rounding corner), leaving the intended room with no doorway. Fixed by preferring wall cells whose two floor neighbours are the spaces the door point's model rectangles touch.
3. **Builder:** with no "you are here" marker the seat went to the largest room's centre even if that room was cut off. It now stays there unless it cannot reach two exits while another cell can.
4. **Reader prompt:** the model reported the outside fire-escape stairs as inside `stairs`; it did not merge pieces of L/U spaces; it could overlap the LUNCHROOM rectangle over FAX/COPY; it left out a room's door.
5. **Server (`api/read-map.js`):** Nexus Auto served a reasoning model (`deepseek-v4p1-flash-1214-ultrafast`) that spends part of `max_tokens` on reasoning. With 4096 the reply was cut off (`finish_reason: length`, empty content) and `/api/read-map` answered `MODEL_ERROR` (502) every time for image.png — the CLI script worked only because it raised `max_tokens` itself. The server now starts at `max(4096, 16384)` and retries once with double the cap (max 32768) inside the same 40 s budget if a reply is cut off before any JSON.

**What changed (commit `bec34b1`, only map-reader files)**

- `src/maps/photoToMap.js` — optional `floorAreas[].roomId` kept by `normRect()`; touching areas are unioned when both are corridors or both share a non-empty `roomId` (chains followed, re-checked after widening); no boundary wall between pieces of one group; same-group pairs skipped in the overlap warning; door snapping prefers walls between the groups the door point touches; no-marker seat fallback to a cell reaching two exits. No picture-specific rules.
- `src/maps/readerPrompt.js` — schema gains `roomId`; general rules added: ignore legends/keys/title blocks and anything outside the building outline (never report a legend symbol); an exit is where a route leaves through the outer wall, and exit sign + arrow + outside stairs at one opening are one exit; outside stairs are not a room and not inside stairs; describe L/U spaces as several touching rectangles with the same `roomId` (edge-touching, no gaps, covering corners); fit rectangles to the room's own walls; every room has its door in `doors`; doors are gaps in inner walls, windows are not doors, route lines are not walls; coordinates on the whole image. The repair prompt shares `READER_SCHEMA`.
- `api/read-map.js` — `MAX_TOKENS_FLOOR = 16384`, `MAX_TOKENS_CAP = 32768`; `callFireworks` takes `maxTokens` and returns `finishReason`; one length-cut retry with double cap before the existing JSON repair; empty reply that was not cut off is still `MODEL_ERROR`.
- `scripts/try-reader.mjs` — prints the built grid as text, the BFS walking distance from the seat to each exit (or UNREACHABLE), every issue line, and (with `TRY_READER_RAW=1`) the raw model JSON.
- `tests/roomId.test.mjs` (new) — U-shaped corridor of three rectangles connected + both exits reachable; L-shaped room with shared `roomId` has no wall inside; two touching rooms with the same label but no shared `roomId` still have a wall (and shared `roomId` removes it); no-marker seat fallback.
- `tests/aiReader.test.mjs` — one assertion updated for the new `max_tokens` floor; two new tests for the length-cut retry and the non-cut empty-reply error.

**Tests:** `npm test` → **225 pass, 0 fail** (192 older tests untouched + 27 AI-reader tests incl. 2 new + 4 new in `tests/roomId.test.mjs`). `npm run build` passes.

## 6. Browser flow, what could not be tested, real calls used

**Browser flow (headless Chrome via CDP + SwiftShader, dev server on port 5190, real AI read):**

- Attempt 1, corners exactly on the building corners (275,158)–(1077,630), legend cut off: upload → STRAIGHTEN & CONTINUE → READ WITH AI → editor **44 × 25**, **only 1 exit found** (the top exit's arrow and green sign are outside the building wall and were cropped out), PLAY THIS MAP **disabled** (editor requires 2 exits). Screenshot `flow-3-editor.png` (scratchpad).
- Attempt 2, top corners raised to y = 55 so the top exit sign/arrow above the wall are inside the crop (legend still cut off, x ≥ 275): upload → STRAIGHTEN & CONTINUE → READ WITH AI → editor **44 × 26**, 2 exits, **PLAY THIS MAP enabled** → briefing → game, HUD shows `EXIT A BLOCKED`, team, prompt `E GRAB LAPTOP AND BAG`, minimap shows the U-shaped corridor, 11 rooms, exit B green at top and blocked exit A red at bottom. Walked W for 2.5 s and D for 1.2 s, no console errors or exceptions. Screenshots `flow2-4-game.png`, `flow2-5-game-walk.png` (scratchpad, not in git).

So the flow works end-to-end when the crop keeps the exit sign; cropping exactly on the top wall hides the only symbol for the top exit. A possible later prompt line ("a route line leaving through an opening in the outer wall is an exit even if its sign is cropped out") was NOT added, because the final 10 reads had already been run with the finished code.

**Could not test**

- Real phone camera capture, glare, skew or EXIF-rotated photos; only clean PNG plans.
- Real-GPU performance (headless SwiftShader only) and touch input.
- Vercel production (function env, `Origin`, per-instance rate limit).
- Why Nexus Auto picked `deepseek-v4p1-flash-1214-ultrafast` every time; other served models are untested.
- Read 3's 22.45 s is consistent with one length-cut retry; the exact upstream call count is inferred from timings (server logs only failures).

**Real Fireworks calls used: 28 counted (≤ 30)** — Step 1 two runs: 4 (each run escalated 4096 → 8192); prompt rounds: 8 (3 + 2 + 3 escalation calls); two failed server attempts before the token-cap fix: 2; one diagnostic call: 1; 5 final image.png reads: 6 (read 3 retried at the higher cap); 5 demo reads: 5; two browser reads: 2. (29 if the second browser read also needed a cap retry.)

## 7. Bring this branch into ai-map-reader-2, and go back

`ai-map-reader-2` is still at `87c2e17`; `real-plan-reading` is one commit ahead, so this is a fast-forward. Nothing has been pushed or merged.

```bash
cd /c/Users/Aarushi/Downloads/exit-b
git branch --show-current                      # real-plan-reading
git log --oneline ai-map-reader-2..real-plan-reading   # bec34b1
npm test                                       # 225 pass
npm run build
```

Merge into the safe branch:

```bash
git switch ai-map-reader-2
git merge --ff-only real-plan-reading
```

Go back to the old safe state (before pushing, or on a local branch):

```bash
git switch ai-map-reader-2
git reset --hard 87c2e17
```

Or just stay on the new branch: `git switch real-plan-reading` (delete with `git branch -d real-plan-reading` once merged). `main` was never touched.
