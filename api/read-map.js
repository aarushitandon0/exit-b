// POST /api/read-map — reads a photo of an evacuation map with a Fireworks
// vision model, then turns the model's description into the game's map JSON.
//
// Vercel-style serverless handler (default export). The same handler is mounted
// at /api/read-map by the Vite dev server plugin in vite.config.js.
//
// Body:    { "image": "<base64 jpeg>" }
// Success: { ok: true, model, data, map, issues, mock? }
// Failure: { ok: false, error: { code, message } }
//
// Env (server only — never exposed to the client):
//   FIREWORKS_API_KEY  required for real reads (never logged, never sent to the browser)
//   MAP_MODEL          optional model id override (default below)
//   MAP_READER_MOCK=1  skip the model and return a hand-written valid reading

import { MAPREAD } from '../src/game/constants.js'
import { photoToMap } from '../src/maps/photoToMap.js'
import {
  READER_SYSTEM_PROMPT,
  REPAIR_SYSTEM_PROMPT,
  buildReaderPrompt,
  buildRepairPrompt,
} from '../src/maps/readerPrompt.js'

// Vercel: allow up to 60 s so the 40 s model timeout + one JSON repair can finish.
export const config = { maxDuration: 60 }

const FIREWORKS_URL = 'https://api.fireworks.ai/inference/v1/chat/completions'
// Chosen from the Fireworks model library (Dec 2026): Kimi K3 is a serverless
// vision-language model with a 1M context, the model used in Fireworks' own
// vision docs examples, and supports JSON mode via response_format.
const DEFAULT_MODEL = 'accounts/fireworks/models/kimi-k3'
const MODEL_TIMEOUT_MS = 40000
const MAX_BODY_BYTES = MAPREAD.image.maxBodyBytes

// Hand-written model output used when MAP_READER_MOCK=1. It goes through the
// exact same photoToMap() builder as a real reading, so the whole UI works
// without a Fireworks key.
const MOCK_MODEL_OUTPUT = {
  floorAreas: [
    { x: 100, y: 470, w: 800, h: 120, label: 'Corridor' },
    { x: 100, y: 120, w: 380, h: 350, label: 'Open Office' },
    { x: 480, y: 120, w: 420, h: 350, label: 'Meeting Room' },
    { x: 100, y: 590, w: 380, h: 300, label: 'Open Office' },
    { x: 480, y: 590, w: 420, h: 300, label: 'Storage' },
  ],
  doors: [
    { x: 290, y: 470 },
    { x: 690, y: 470 },
    { x: 290, y: 590 },
    { x: 690, y: 590 },
  ],
  exits: [
    { id: 'A', x: 100, y: 530, label: 'EXIT A' },
    { id: 'B', x: 900, y: 530, label: 'EXIT B' },
  ],
  lifts: [{ x: 180, y: 200 }],
  stairs: [{ x: 820, y: 820 }],
  youAreHere: { x: 690, y: 300 },
  assemblyPoint: { label: 'Assembly point at the car park' },
  confidence: 0.92,
  warnings: [],
}

function send(res, status, payload) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(payload))
}

function sendError(res, status, code, message) {
  send(res, status, { ok: false, error: { code, message } })
}

async function readRawBody(req) {
  if (typeof req.body === 'string') return req.body
  if (Buffer.isBuffer(req.body)) return req.body.toString('utf8')
  if (req.body && typeof req.body === 'object') return JSON.stringify(req.body)

  const declared = Number(req.headers?.['content-length'] ?? 0)
  if (declared > MAX_BODY_BYTES) {
    const err = new Error('too large')
    err.code = 'TOO_LARGE'
    throw err
  }
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buf.length
    if (size > MAX_BODY_BYTES) {
      const err = new Error('too large')
      err.code = 'TOO_LARGE'
      throw err
    }
    chunks.push(buf)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/** Pulls the JSON object out of a model reply (tolerates fences / stray prose). */
function extractJson(text) {
  if (typeof text !== 'string') return null
  let s = text.trim()
  if (!s) return null
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fence) s = fence[1].trim()
  const accept = (value) =>
    value && typeof value === 'object' && !Array.isArray(value) ? value : null
  try {
    const direct = accept(JSON.parse(s))
    if (direct) return direct
  } catch {
    // fall through to brace slicing
  }
  const start = s.indexOf('{')
  const end = s.lastIndexOf('}')
  if (start >= 0 && end > start) {
    try {
      return accept(JSON.parse(s.slice(start, end + 1)))
    } catch {
      return null
    }
  }
  return null
}

async function callFireworks(key, model, messages, timeoutMs) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    let response
    try {
      response = await fetch(FIREWORKS_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages,
          response_format: { type: 'json_object' },
        }),
        signal: controller.signal,
      })
    } catch (err) {
      if (err?.name === 'AbortError') {
        const e = new Error('The map reader timed out.')
        e.code = 'MODEL_TIMEOUT'
        throw e
      }
      const e = new Error('Could not reach the map reader.')
      e.code = 'MODEL_ERROR'
      throw e
    }
    if (!response.ok) {
      let detail = ''
      try {
        detail = (await response.text()).slice(0, 240)
      } catch {
        // ignore
      }
      const e = new Error(
        `The map reader returned an error (HTTP ${response.status}).${detail ? ` ${detail}` : ''}`,
      )
      e.code = 'MODEL_ERROR'
      throw e
    }
    let payload
    try {
      payload = await response.json()
    } catch (err) {
      if (err?.name === 'AbortError') {
        const e = new Error('The map reader timed out.')
        e.code = 'MODEL_TIMEOUT'
        throw e
      }
      const e = new Error('The map reader returned an unreadable response.')
      e.code = 'MODEL_ERROR'
      throw e
    }
    const content = payload?.choices?.[0]?.message?.content
    if (typeof content !== 'string' || !content.trim()) {
      const e = new Error('The map reader returned an empty reply.')
      e.code = 'MODEL_ERROR'
      throw e
    }
    return content
  } finally {
    clearTimeout(timer)
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    sendError(res, 405, 'METHOD_NOT_ALLOWED', 'Use POST with { "image": "<base64 jpeg>" }.')
    return
  }

  // Server switch: the live reader is optional and OFF by default. It answers
  // only when MAPREAD.liveAI is true (src/game/constants.js) and the server
  // switch MAP_READER_DISABLED is not set to 1/true/yes.
  const disabledFlag = String(process.env.MAP_READER_DISABLED ?? '').trim().toLowerCase()
  const disabledByEnv = disabledFlag === '1' || disabledFlag === 'true' || disabledFlag === 'yes'
  if (!MAPREAD.liveAI || disabledByEnv) {
    sendError(
      res,
      503,
      'DISABLED',
      'The live map reader is off. Photos are traced on your device. See docs/reader-tuning.md.',
    )
    return
  }

  // ---- body + image --------------------------------------------------------
  let raw
  try {
    raw = await readRawBody(req)
  } catch (err) {
    if (err?.code === 'TOO_LARGE') {
      sendError(res, 413, 'TOO_LARGE', 'The photo is too large. Keep the request under about 4 MB.')
      return
    }
    sendError(res, 400, 'BAD_REQUEST', 'Could not read the request body.')
    return
  }
  if (raw.length > MAX_BODY_BYTES) {
    sendError(res, 413, 'TOO_LARGE', 'The photo is too large. Keep the request under about 4 MB.')
    return
  }
  let body
  try {
    body = typeof raw === 'string' && raw.trim() ? JSON.parse(raw) : null
  } catch {
    body = null
  }
  if (!body || typeof body !== 'object') {
    sendError(res, 400, 'BAD_REQUEST', 'Body must be JSON: { "image": "<base64 jpeg>" }.')
    return
  }
  const image =
    typeof body.image === 'string'
      ? body.image.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '').trim()
      : ''
  if (!image) {
    sendError(res, 400, 'BAD_REQUEST', 'Missing "image" (base64 JPEG) in the request body.')
    return
  }

  // ---- mock mode: no key, no network --------------------------------------
  const mockFlag = String(process.env.MAP_READER_MOCK ?? '').toLowerCase()
  if (mockFlag === '1' || mockFlag === 'true') {
    const { map, issues } = photoToMap(MOCK_MODEL_OUTPUT)
    send(res, 200, { ok: true, mock: true, model: 'mock', data: MOCK_MODEL_OUTPUT, map, issues })
    return
  }

  // ---- real mode: Fireworks vision model ----------------------------------
  const key = (process.env.FIREWORKS_API_KEY || '').trim()
  if (!key) {
    sendError(
      res,
      500,
      'NO_KEY',
      'FIREWORKS_API_KEY is not set on the server. Add it to .env and restart the dev server.',
    )
    return
  }
  const model = (process.env.MAP_MODEL || '').trim() || DEFAULT_MODEL
  const started = Date.now()

  const messages = [
    { role: 'system', content: READER_SYSTEM_PROMPT },
    {
      role: 'user',
      content: [
        { type: 'text', text: buildReaderPrompt() },
        { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${image}` } },
      ],
    },
  ]

  let text
  try {
    text = await callFireworks(key, model, messages, MODEL_TIMEOUT_MS)
  } catch (err) {
    if (err?.code === 'MODEL_TIMEOUT') {
      sendError(res, 504, 'MODEL_TIMEOUT', 'The map reader took too long to answer. Try again.')
    } else {
      sendError(res, 502, 'MODEL_ERROR', err?.message || 'The map reader failed.')
    }
    return
  }

  let data = extractJson(text)
  if (!data) {
    // one repair attempt: send the bad output back and ask for valid JSON only
    const remaining = Math.max(10000, 55000 - (Date.now() - started))
    const repairTimeout = Math.min(MODEL_TIMEOUT_MS, remaining)
    try {
      const repaired = await callFireworks(
        key,
        model,
        [
          { role: 'system', content: REPAIR_SYSTEM_PROMPT },
          { role: 'user', content: buildRepairPrompt(text) },
        ],
        repairTimeout,
      )
      data = extractJson(repaired)
    } catch (err) {
      if (err?.code === 'MODEL_TIMEOUT') {
        sendError(res, 504, 'MODEL_TIMEOUT', 'The map reader took too long to answer. Try again.')
      } else {
        sendError(res, 502, 'MODEL_ERROR', err?.message || 'The map reader failed.')
      }
      return
    }
    if (!data) {
      sendError(
        res,
        422,
        'BAD_JSON',
        'The model did not return valid JSON, even after one repair attempt. Try a clearer photo.',
      )
      return
    }
  }

  try {
    const { map, issues } = photoToMap(data)
    send(res, 200, { ok: true, model, data, map, issues })
  } catch {
    sendError(res, 500, 'BUILD_ERROR', 'The reading could not be turned into a map.')
  }
}
