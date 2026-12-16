# Map reader tuning

## On-device tracing (default)

Photo to map runs entirely in the browser: upload → **STRAIGHTEN** → **TRACE ASSIST** → editor with the photo underlay → play.
The image is never uploaded, stored or logged, and no API key or network call is needed.

- `src/maps/homography.js` — pure homography solver + bilinear perspective warp (STRAIGHTEN).
- `src/maps/traceAssist.js` — pure pipeline: adaptive-threshold wall mask (integral image), HSV colour blobs (green exits, red/orange/blue seat), grid downsample + gap closing, outside flood-fill, floor regions, door-gap candidates, exits snapped to the outer wall, shared `validateMap`.
- `src/maps/examples.js` — real example photos from `test-photos/examples/` (copy them to `public/examples/`), or two synthetic plans when that folder is empty.
- Tunables: the `TRACE` block in `src/game/constants.js` (`TRACE.assist.darkness`, `TRACE.assist.lineThickness`, `TRACE.assist.filled`, `TRACE.assist.inkFraction`, `TRACE.assist.floorFraction`, `TRACE.assist.maxDoorGap`, …) and the grid size in `GRID` (`src/maps/photoToMap.js`: `longSide` 44, `maxWidth` 60, `maxHeight` 40).
- Tests: `tests/homography.test.mjs`, `tests/traceAssist.test.mjs` (`npm test`).

## Live AI reader (optional, OFF by default)

The Fireworks vision reader (`api/read-map.js`, `src/maps/readerPrompt.js`, the `fetch('/api/read-map')` path in `src/maps/MapReader.jsx`) is still in the repo, but it is switched off by default:

- The Fireworks API key expires around **Dec 22**, and the shipped game must not depend on it. `FIREWORKS_API_KEY` is read only from `process.env` on the server and is never in the client bundle.
- `MAPREAD.liveAI = false` in `src/game/constants.js` keeps the client on the on-device flow; nothing calls `/api/read-map`.
- `api/read-map.js` also answers `503 DISABLED` when `MAPREAD.liveAI` is false or when the server switch `MAP_READER_DISABLED` is `1` / `true` / `yes`.
- `npm run dev` and `npm run build` work with no `.env` at all.

### How to turn the live AI reader back on

1. In `src/game/constants.js`, set `MAPREAD.liveAI: true`.
2. Create `.env` (see `.env.example`) with `FIREWORKS_API_KEY=<your key>`. Remove `MAP_READER_DISABLED` or set it to `0`.
3. Optionally set `MAP_MODEL` (default `accounts/fireworks/models/kimi-k3`) or `MAP_READER_MOCK=1` to skip the model and return the hand-written reading.
4. Restart `npm run dev` (or redeploy to Vercel with the same env vars).

With the flag on, the upload screen calls the server reader and shows the old `MODEL CONFIDENCE` + tracing screens; STRAIGHTEN and TRACE ASSIST are bypassed.
