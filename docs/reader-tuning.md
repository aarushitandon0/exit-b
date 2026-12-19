# Map reader tuning

## On-device tracing (always available)

Photo to map can run entirely in the browser: upload → **STRAIGHTEN** → **TRACE ON MY DEVICE** → editor with the photo underlay → play.
Tracing on your device keeps the photo in your browser — it is never uploaded, stored or logged, and needs no API key.

- `src/maps/homography.js` — pure homography solver + bilinear perspective warp (STRAIGHTEN).
- `src/maps/traceAssist.js` — pure pipeline: adaptive-threshold wall mask (integral image), HSV colour blobs (green exits, red/orange/blue seat), grid downsample + gap closing, outside flood-fill, floor regions, door-gap candidates, exits snapped to the outer wall, shared `validateMap`.
- `src/maps/examples.js` — example cards: pre-traced maps from `public/examples/*.map.json` (private example photos are not deployed), plus two synthetic plans drawn in code.
- Tunables: the `TRACE` block in `src/game/constants.js` (`TRACE.assist.darkness`, `TRACE.assist.lineThickness`, `TRACE.assist.filled`, `TRACE.assist.inkFraction`, `TRACE.assist.floorFraction`, `TRACE.assist.maxDoorGap`, …) and the grid size in `GRID` (`src/maps/photoToMap.js`: `longSide` 44, `maxWidth` 60, `maxHeight` 40).
- Tests: `tests/homography.test.mjs`, `tests/traceAssist.test.mjs`, `tests/photoToMap.test.mjs`, `tests/aiReader.test.mjs` (`npm test`).

## AI map reader — READ WITH AI (on by default)

The reader (`api/read-map.js`, `src/maps/readerPrompt.js`, the two-choice step and `fetch('/api/read-map')` path in `src/maps/MapReader.jsx`) is ON: `MAPREAD.liveAI = true` in `src/game/constants.js`. READ WITH AI sends the straightened photo to the Fireworks API (`https://api.fireworks.ai/inference/v1/chat/completions`), where **Nexus Auto** (model id `auto`) chooses a model to read it. The response's `model` field names the model that served the request; the server returns it to the browser as `servedModel` (sanitised: letters, numbers, `.`, `-`, `_`, `/`, at most 80 characters) and the editor shows only the part after the last `/`:

> READ THROUGH NEXUS AUTO · \<NAME\>. CHECK THE EXITS BEFORE YOU PLAY.

Without a name the editor falls back to "READ BY AI. CHECK THE EXITS BEFORE YOU PLAY."

- `FIREWORKS_API_KEY` is read only from `process.env` on the server and is never in the client bundle. Never use a `VITE_` name for it.
- `MAP_MODEL` overrides the model id (default `auto`).
- `MAP_READER_DISABLED=1` (or `true` / `yes`) turns the server reader off; `MAPREAD.liveAI = false` turns the client flow off too.
- With no key the status check answers `NO_KEY` and the two-choice step is skipped with no notice (on-device flow only).
- `npm run dev` and `npm run build` work without `.env`; the reader is simply not offered.
- Why `auto`: the direct model IDs (`kimi-k3`, `kimi-k3p1-pro`, `minimax-m4`, `glm-5p3-flash`) return `403` on a Nexus-plan key ("not included"); `auto` is the router that plan includes. On `test-photos/Exit-B-demo-plan.png` (1705×1136) `auto` served `deepseek-v4p1-flash-1214-ultrafast` and returned three consecutive correct readings (7 floor areas = 6 rooms + corridor, 6 doors, 2 exits on the right walls, seat in the top-left room; built grid 44×29, 0 errors).

### End date

`MAPREAD.liveUntil` is `'2026-12-23T00:00:00+05:30'` (the end of 22 December 2026 in India). The server checks its own clock on every request: from that moment `POST /api/read-map` answers `503` with code `ENDED`, `GET /api/read-map` reports `{ ok: true, available: false, reason: 'ENDED' }`, and no call is made to Fireworks. No redeploy is needed for the cutoff.

### How the player's flow works

1. Upload → straighten (same as on-device).
2. After straightening there are two buttons: **READ WITH AI** and **TRACE ON MY DEVICE**, with the line "READ WITH AI sends this photo to Fireworks, where Nexus Auto chooses a model to read it. Tracing on your device does not." Nothing is sent before READ WITH AI is clicked.
3. READ WITH AI posts the straightened JPEG with its pixel `width` and `height` (the server validates them and passes `imageAspect` to `photoToMap`, so the grid matches the photo's shape). The tracing screen has a CANCEL button; cancelling or leaving aborts the request and a late reply is ignored.
4. Success opens the editor with the straightened photo underlay, AUTO-SUGGEST still available, the "READ THROUGH NEXUS AUTO · \<NAME\>" (or "READ BY AI") line, and PLAY locked if validation finds errors.
5. Any failure (timeout, busy, bad reading, no connection, `ACCESS_ENDED`) opens the editor as TRACE ON MY DEVICE does, with a notice at the top and a working AUTO-SUGGEST button. `ENDED` / `ACCESS_ENDED` show the "AI MAP READING HAS ENDED" text; other failures show "THE AI READER COULD NOT READ THIS PLAN RIGHT NOW".
6. When availability is `DISABLED` or `NO_KEY`, the two-choice step is skipped and there is no notice (exactly the on-device flow). If the status check gets no answer within 4 seconds it counts as unavailable and the editor opens with the failure notice.

### Server behaviour

- `GET /api/read-map` → `{ ok: true, available: true }` or `{ ok: true, available: false, reason }` (`ENDED` | `DISABLED` | `NO_KEY`). Never calls Fireworks and reveals nothing about the key. Other methods get `405`.
- `POST /api/read-map` body `{ image, width?, height? }`. Whole request (including the one JSON repair) has a 40 s budget; the browser gives up at 45 s. Output is capped with `max_tokens` (`MAPREAD.model.maxTokens`).
- Success body: `{ ok: true, model, servedModel?, data, map, issues, mock? }`. `servedModel` is omitted when missing or unsafe.
- Upstream 401, 402 and 403 map to `ACCESS_ENDED`; 429 maps to `BUSY`; everything else keeps the existing codes (`MODEL_TIMEOUT`, `MODEL_ERROR`, `BAD_JSON`, `BUILD_ERROR`, `NO_KEY`, …). Fireworks' own error text is never returned; only our own short messages from `MAPREAD.errorMessages`. The server logs the code and upstream status only.
- Requests whose `Origin` header is present and does not match the request's own host are rejected (`403 FORBIDDEN`).
- A best-effort in-memory limit of 6 reads per IP in 10 minutes (`MAPREAD.rateLimit`) slows abuse; serverless instances do not share memory, so it is not a hard global limit.
- Body limit (`MAPREAD.image.maxBodyBytes`, ~4 MB) and `MAP_READER_MOCK=1` mock mode are kept.

### Checking the reader locally

```bash
# one photo, Nexus Auto, prints served model, counts and the built grid
MAP_READER_DISABLED=0 node --env-file=.env scripts/try-reader.mjs test-photos/Exit-B-demo-plan.png
```

The script uses the same reader prompt and `photoToMap()` as the server; it prints HTTP status, seconds, the served `model`, `finish_reason`, whether the JSON parsed, counts, exit/seat coordinates and the built grid (`errors=` must be 0). It raises `max_tokens` on `finish_reason=length` and retries without `response_format` if the endpoint asks for that.

### How to turn the live AI reader off

Set `MAPREAD.liveAI: false` in `src/game/constants.js`, or set `MAP_READER_DISABLED=1` on the server. After 22 December 2026 the server will answer `ENDED` on its own.

### Privacy wording

Tracing on your device keeps the photo in your browser. READ WITH AI sends the straightened photo to Fireworks, where Nexus Auto chooses a model to read it. Do not claim anything about how long Fireworks keeps images — the project does not know.
