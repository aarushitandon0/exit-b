# Map reader tuning

## On-device tracing (default)

Photo to map runs entirely in the browser: upload → **STRAIGHTEN** → **TRACE ON MY DEVICE** → editor with the photo underlay → play.
The image is never uploaded, stored or logged, and no API key or network call is needed.

- `src/maps/homography.js` — pure homography solver + bilinear perspective warp (STRAIGHTEN).
- `src/maps/traceAssist.js` — pure pipeline: adaptive-threshold wall mask (integral image), HSV colour blobs (green exits, red/orange/blue seat), grid downsample + gap closing, outside flood-fill, floor regions, door-gap candidates, exits snapped to the outer wall, shared `validateMap`.
- `src/maps/examples.js` — example cards: pre-traced maps from `public/examples/*.map.json` (private example photos are not deployed), plus two synthetic plans drawn in code.
- Tunables: the `TRACE` block in `src/game/constants.js` (`TRACE.assist.darkness`, `TRACE.assist.lineThickness`, `TRACE.assist.filled`, `TRACE.assist.inkFraction`, `TRACE.assist.floorFraction`, `TRACE.assist.maxDoorGap`, …) and the grid size in `GRID` (`src/maps/photoToMap.js`: `longSide` 44, `maxWidth` 60, `maxHeight` 40).
- Tests: `tests/homography.test.mjs`, `tests/traceAssist.test.mjs`, `tests/photoToMap.test.mjs`, `tests/readerServer.test.mjs` (`npm test`).

## AI map reader (built in, switched off in this build)

The Fireworks vision reader (`api/read-map.js`, `src/maps/readerPrompt.js`, the two-choice step and `fetch('/api/read-map')` path in `src/maps/MapReader.jsx`) is in the repo, but **switched off** in this build: there was no Fireworks key available, so `MAPREAD.liveAI = false` in `src/game/constants.js`.

- `FIREWORKS_API_KEY` is read only from `process.env` on the server and is never in the client bundle. Never use a `VITE_` name for it.
- `MAPREAD.liveAI = false` keeps the client on the on-device flow only; nothing calls `/api/read-map` for a read. The upload screen still asks `GET /api/read-map` for availability, and a `DISABLED` answer shows no AI button and no notice, so the player sees exactly the on-device flow.
- `api/read-map.js` answers `503 DISABLED` when `MAPREAD.liveAI` is false or when `MAP_READER_DISABLED` is `1` / `true` / `yes`.
- `npm run dev` and `npm run build` work with no `.env` at all.

### End date

`MAPREAD.liveUntil` is `'2026-12-23T00:00:00+05:30'` (the end of 22 December 2026 in India). The server checks its own clock on every request: from that moment `POST /api/read-map` answers `503` with code `ENDED`, `GET /api/read-map` reports `{ ok: true, available: false, reason: 'ENDED' }`, and no call is made to Fireworks. No redeploy is needed for the cutoff.

### How the player's flow works when the reader is on

1. Upload → straighten (same as on-device).
2. After straightening there are two buttons: **READ WITH AI** and **TRACE ON MY DEVICE**, with the line "READ WITH AI sends this photo to a vision model hosted by Fireworks. Tracing on your device does not." Nothing is sent before READ WITH AI is clicked.
3. READ WITH AI posts the straightened JPEG with its pixel `width` and `height` (the server validates them and passes `imageAspect` to `photoToMap`, so the grid matches the photo's shape). The tracing screen has a CANCEL button; cancelling or leaving aborts the request and a late reply is ignored.
4. Success opens the editor with the straightened photo underlay, AUTO-SUGGEST still available, the line "READ BY AI. CHECK THE EXITS BEFORE YOU PLAY.", and PLAY locked if validation finds errors.
5. Any failure (timeout, busy, bad reading, no connection, `ACCESS_ENDED`) opens the editor as TRACE ON MY DEVICE does, with a notice at the top and a working AUTO-SUGGEST button. `ENDED` / `ACCESS_ENDED` show the "AI MAP READING HAS ENDED" text; other failures show "THE AI READER COULD NOT READ THIS PLAN RIGHT NOW".
6. When availability is `DISABLED` or `NO_KEY`, the two-choice step is skipped and there is no notice (exactly the on-device flow). If the status check gets no answer within 4 seconds it counts as unavailable and the editor opens with the failure notice.

### Server behaviour

- `GET /api/read-map` → `{ ok: true, available: true }` or `{ ok: true, available: false, reason }` (`ENDED` | `DISABLED` | `NO_KEY`). Never calls Fireworks and reveals nothing about the key. Other methods get `405`.
- `POST /api/read-map` body `{ image, width?, height? }`. Whole request (including the one JSON repair) has a 40 s budget; the browser gives up at 45 s. Output is capped with `max_tokens` (`MAPREAD.model.maxTokens`).
- Upstream 401, 402 and 403 map to `ACCESS_ENDED`; 429 maps to `BUSY`; everything else keeps the existing codes (`MODEL_TIMEOUT`, `MODEL_ERROR`, `BAD_JSON`, `BUILD_ERROR`, `NO_KEY`, …). Fireworks' own error text is never returned; only our own short messages from `MAPREAD.errorMessages`. The server logs the code and upstream status only.
- Requests whose `Origin` header is present and does not match the request's own host are rejected (`403 FORBIDDEN`).
- A best-effort in-memory limit of 6 reads per IP in 10 minutes (`MAPREAD.rateLimit`) slows abuse; serverless instances do not share memory, so it is not a hard global limit.
- Body limit (`MAPREAD.image.maxBodyBytes`, ~4 MB) and `MAP_READER_MOCK=1` mock mode are kept.
- Default model: `accounts/fireworks/models/kimi-k3` (the existing default; the Part 1 model bake-off could not be run without a key). `MAP_MODEL` overrides it.

### How to turn the live AI reader on

1. In `src/game/constants.js`, set `MAPREAD.liveAI: true`.
2. Create `.env` (see `.env.example`) with `FIREWORKS_API_KEY=<your key>`. Remove `MAP_READER_DISABLED` or set it to `0`.
3. Optionally set `MAP_MODEL` or `MAP_READER_MOCK=1` (mock skips the model and returns a hand-written valid reading; it needs no key but still requires `liveAI: true` to pass the server switch).
4. Restart `npm run dev` (or set the same variables in Vercel for Preview and Production and redeploy).
5. Check the key and candidate models locally before recording:
   `MAP_READER_DISABLED=0 node --env-file=.env scripts/try-reader.mjs test-photos/Exit-B-demo-plan.png`
   (no arguments after the image tests the four candidates listed in the script).
6. After 22 December 2026 the server will answer `ENDED` on its own. If you want the code path off again sooner, set `MAPREAD.liveAI: false` or `MAP_READER_DISABLED=1`.

### Privacy wording

Tracing on your device keeps the photo in the browser. READ WITH AI sends the straightened photo to a vision model hosted by Fireworks. Do not claim anything about how long Fireworks keeps images — the project does not know.
