# AI map reader — report

## Ready to record with AI reading: **YES**

Nexus Auto (`auto`) accepts the demo plan image and returns correct readings: three consecutive correct readings in a row, then five playable maps through `/api/read-map` and a real browser run through to PLAY — all served by `deepseek-v4p1-flash-1214-ultrafast`. The reader is switched on (`MAPREAD.liveAI: true`), with the end date unchanged (`2026-12-23T00:00:00+05:30`).

## Branch and commit

Branch: **`ai-map-reader-2`** (not pushed, nothing merged to `main`). New commit this task:

- `87c2e17` Switch AI reader on through Nexus Auto, show served model, fix privacy wording

Earlier commits on the branch (previous task): `df653c8`, `cc313c0`, `3d2a514`, `9a23650`. Your uncommitted `.gitignore` change and this report are not committed; `.env` was never read, printed or changed.

## Step 1 — test image

`test-photos/Exit-B-demo-plan.png` is **1705 × 1136** and already shows the right plan (6 rooms, 1 corridor, 6 doors, 2 exits at top-left and bottom-middle, dot in the top-left room). `../Exit-B-demo-plan.png` does not exist, so the current image was kept (no rename). My previous report's "1800 × 1200" was wrong.

## Reads

### Step 2 — `scripts/try-reader.mjs` with `auto`

The script now prints the response `model`, the exits/seat in normalised coordinates, and the built grid (`photoToMap` with `imageAspect`).

| Call | Seconds | Served model | Counts | Exits (normalised) | Seat | Built grid | Errors | Verdict |
|---:|---:|---|---|---|---|---|---:|---|
| 1 | 2.45 | deepseek-v4p1-flash-1214-ultrafast | 7 areas, 6 doors, 2 exits, seat yes | (not printed by first script version) | – | – | – | counts matched; details not captured |
| 2 | 3.20 | deepseek-v4p1-flash-1214-ultrafast | 7, 6, 2, seat yes | A@(206,68) top-left, B@(558,928) bottom-middle | (206,283) top-left room | 44×29, A@(7,0) B@(24,28), seat (7,7) | 0 (4 warnings) | **correct** |
| 3 | 2.74 | deepseek-v4p1-flash-1214-ultrafast | 7, 6, 2, seat yes | A@(207,104), B@(560,900) | (206,279) top-left room | 44×29, A@(7,0) B@(24,28), seat (7,7) | 0 (4 warnings) | **correct** |
| 4 | 2.71 | deepseek-v4p1-flash-1214-ultrafast | 7, 6, 2, seat yes | A@(206,62), B@(559,937) | (206,279) top-left room | 44×29, A@(7,0) B@(24,28), seat (7,7) | 0 (5 warnings) | **correct** |

Calls 2–4 are three correct readings in a row, so the reader was switched on. `response_format` was accepted by `auto` (no need to remove it; the script has a fallback retry without it). `max_tokens` 4096 was enough (the script still raises it on `finish_reason=length`).

### Step 4 — five final reads through `/api/read-map` (`MAP_READER_DISABLED=0 MAP_READER_MOCK=0 npm run dev`)

Image sent with `width: 1705, height: 1136`.

| Read | HTTP | Seconds | Served model | Grid | Exits | Walk from seat (`.`/`D`) | Seat | Validation | Playable |
|---:|---:|---:|---|---|---|---|---|---|---|
| 1 | 200 | 2.89 | deepseek-v4p1-flash-1214-ultrafast | 44×29 | A@(7,0), B@(24,28) | A 7, B 38 → **A nearest** | (7,7) | 0 errors, 4 warnings | yes |
| 2 | 200 | 3.78 | deepseek-v4p1-flash-1214-ultrafast | 44×29 | A@(7,0), B@(24,28) | A 7, B 38 → **A nearest** | (7,7) | 0 errors, 5 warnings | yes |
| 3 | 200 | 2.98 | deepseek-v4p1-flash-1214-ultrafast | 44×29 | A@(7,0), B@(24,28) | A 7, B 38 → **A nearest** | (7,7) | 0 errors, 5 warnings | yes |
| 4 | 200 | 2.48 | deepseek-v4p1-flash-1214-ultrafast | 44×29 | A@(7,0), B@(24,28) | A 7, B 38 → **A nearest** | (7,7) | 0 errors, 4 warnings | yes |
| 5 | 200 | 2.83 | deepseek-v4p1-flash-1214-ultrafast | 44×29 | A@(7,0), B@(24,28) | A 7, B 38 → **A nearest** | (7,7) | 0 errors, 4 warnings | yes |

Every reading had 7 floor areas (6 rooms + corridor), 6 doors, 2 exits, a "you are here" point, and 0 blocking errors. The warnings were the model's honest notes (no text labels printed on the plan, the two green squares inferred as exits, no stairs/lifts/assembly point marked, door gaps inferred from wall openings).

### Step 4.4 — browser run with a real read, through to PLAY

Headless Chrome via CDP, no interception, dev server with the real key — 10/10 checks, 0 console errors: real `GET /api/read-map` → `{"ok":true,"available":true}`; two-choice screen shows "READ WITH AI sends this photo to Fireworks, where Nexus Auto chooses a model to read it. Tracing on your device does not."; READ WITH AI → tracing → editor shows **"READ THROUGH NEXUS AUTO · deepseek-v4p1-flash-1214-ultrafast. CHECK THE EXITS BEFORE YOU PLAY."**, grid 44 × 29, no notice, PLAY THIS MAP enabled → PLAY → game briefing appears.

### Calls used

**10 real Fireworks calls** in this task (budget 20, 6 reserved for Step 4 and 5 used there + 1 browser read): 1 first `auto` test + 3 verification runs + 5 final reads + 1 browser read. All 10 served by `deepseek-v4p1-flash-1214-ultrafast`; no JSON repairs were needed. (The five POSTs that accidentally hit port 5173 went to an unrelated local app, not Fireworks.)

## Tests and build

- `npm test`: **219 pass / 0 fail** (192 older tests unchanged + 27 in `tests/aiReader.test.mjs`; +6 new/updated this task for the `auto` default, `MAP_MODEL` override, `servedModel` sanitising/label/repair, Nexus Auto copy and privacy wording; the two old `kimi-k3` / `liveAI: false` checks in that file were updated as allowed).
- `npm run build`: passes.
- Key value in `dist/`: **No** (scanned 37 files with the key loaded from `.env` without printing it); no `FIREWORKS_API_KEY` string in `dist`.

## Decisions I made without you

1. **Test image**: kept the current `test-photos/Exit-B-demo-plan.png` (it is 1705×1136 and matches the plan); no parent copy existed.
2. **Default model**: `MAPREAD.model.defaultModel = 'auto'` in constants, exported as `DEFAULT_MODEL` from `api/read-map.js`; `MAP_MODEL` still overrides. `scripts/try-reader.mjs` now defaults to `['auto']`.
3. **`servedModel`**: new pure `src/maps/servedModel.js` — `sanitizeServedModel` allows only letters, numbers, `.`, `-`, `_`, `/` (max 80 chars, trimmed), `servedModelLabel` returns the part after the last `/`. The server includes `servedModel` only when safe; the client sanitises again. Missing/unsafe → the editor shows the plain "READ BY AI. CHECK THE EXITS BEFORE YOU PLAY." line. Mock mode omits `servedModel`. If a JSON repair reply produces the final JSON, its model name is returned.
4. **Editor line**: exact template `READ THROUGH NEXUS AUTO · <name>. CHECK THE EXITS BEFORE YOU PLAY.` with the served name as returned (not uppercased). Choice note is exactly the new sentence.
5. **Part 5 wording (now that READ WITH AI is on)**: corrected every "never leaves this browser" claim — `TRACE.strings.intro`, `ABOUT` how/built/teachers, README (overview, diagrams, 6.1, 7.4, 8.2, 8.4, 9, 10, 11, 12, 13), `docs/reader-tuning.md`, `docs/DEPLOY.md`, `.env.example`. They now say tracing on your device keeps the photo in your browser and READ WITH AI sends the straightened photo to Fireworks, where Nexus Auto chooses a model to read it. Kept "traced by you", "Claude Code" and "Fireworks Nexus" in About so the older About tests still pass. Docs now state READ WITH AI is on and needs `FIREWORKS_API_KEY` on the server (Vercel Preview + Production).
6. **Dev port**: 5173 is occupied on this machine by an unrelated app (Dhundh), so the real reads and browser run used `vite --port 5180`; the in-memory rate-limit store was reset by restarting the dev server between the five reads and the browser read (best effort per instance).
7. **`.gitignore`** (your uncommitted `.vercel` line) left untouched; this report left untracked.

## What I could not test

- [ ] Other models Nexus Auto might choose on a different request — every one of the 10 calls served `deepseek-v4p1-flash-1214-ultrafast`.
- [ ] Real photos with glare, angles or non-English text through READ WITH AI (only the clean demo plan was read).
- [ ] The real end-date cutoff (covered by node tests with an injected clock; `liveUntil` was not edited).
- [ ] Vercel production: serverless function with the env var, `Origin`/`Host` behaviour, per-instance rate limit.
- [ ] Real phone camera / EXIF-rotated photos and touch input on the new choice/notice screens.
- [ ] Real-GPU performance of the new screens (DOM/CSS only; not measured).

## Exact steps to check, push and deploy

```bash
cd /c/Users/Aarushi/Downloads/exit-b
git branch --show-current              # ai-map-reader-2
git log --oneline main..ai-map-reader-2
npm test                               # 219 pass
npm run build
npm run dev                            # .env already has the key; open the printed URL
```

Local check: Upload your map → `test-photos/Exit-B-demo-plan.png` → SKIP → two-choice screen → READ WITH AI → editor shows "READ THROUGH NEXUS AUTO · deepseek-v4p1-flash-1214-ultrafast. CHECK THE EXITS BEFORE YOU PLAY." and PLAY works.

Push the branch (I did not push):

```bash
git push -u origin ai-map-reader-2
```

Vercel environment variables (Project **exit-b** → Settings → Environment Variables), for **Preview** and **Production**:

- `FIREWORKS_API_KEY` = your key (server-side only; never a `VITE_` name).
- `MAP_READER_DISABLED` must not be `1`; `MAP_READER_MOCK` unset or `0`.
- Optional: `MAP_MODEL` to override the default `auto`.

Redeploy after changing variables. From `2026-12-23T00:00:00+05:30` (end of 22 December 2026 IST) the server answers `ENDED` by its own clock and never calls Fireworks — no redeploy needed.

Deploy: dashboard (push/merge to `main` for Production, or preview deployment for the branch), or CLI `npx vercel` / `npx vercel --prod` (I ran no Vercel commands).

Back to `main` if you decide not to use it: `git switch main` — nothing was merged, so `main` is still at `01708c2`.
