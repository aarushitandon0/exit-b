// /api/read-map — reads a photo of an evacuation map with a Fireworks vision
// model, then turns the model's description into the game's map JSON.
//
// Vercel-style serverless handler (default export). The same handler is mounted
// at /api/read-map by the Vite dev server plugin in vite.config.js.
//
// GET  /api/read-map  -> { ok: true, available: true }
//                        or { ok: true, available: false, reason: ENDED | DISABLED | NO_KEY }
// POST /api/read-map  body: { "image": "<base64 jpeg>", "width": n, "height": n }
//                     success: { ok: true, model, data, map, issues, mock? }
//                     failure: { ok: false, error: { code, message } }  (our own short message only)
//
// Env (server only — never exposed to the client):
//   FIREWORKS_API_KEY  required for real reads (never logged, never sent to the browser)
//   MAP_MODEL          optional model id override (default below)
//   MAP_READER_DISABLED=1  server switch that turns the reader off
//   MAP_READER_MOCK=1  skip the model and return a hand-written valid reading
//
// The reader stops by itself at MAPREAD.liveUntil (src/game/constants.js):
// the server checks its own clock on every request, so no redeploy is needed.

import { MAPREAD } from '../src/game/constants.js'
import { photoToMap } from '../src/maps/photoToMap.js'
import { sanitizeServedModel } from '../src/maps/servedModel.js'
import {
  READER_SYSTEM_PROMPT,
  REPAIR_SYSTEM_PROMPT,
  buildReaderPrompt,
  buildRepairPrompt,
} from '../src/maps/readerPrompt.js'

// Vercel: allow up to 60 s so the 40 s request budget + one JSON repair can finish.
export const config = { maxDuration: 60 }

const FIREWORKS_URL = 'https://api.fireworks.ai/inference/v1/chat/completions'
// Default model: Nexus Auto (the Nexus router, model id "auto"). It picks a
// model per request and the response's `model` field names the one that served
// it. MAP_MODEL still overrides this.
export const DEFAULT_MODEL = MAPREAD.model.defaultModel
const MAX_BODY_BYTES = MAPREAD.image.maxBodyBytes
// Reasoning models behind Nexus Auto spend part of the output budget thinking
// before they write the JSON, so a small cap can cut the reply off before any
// JSON arrives. Start from the configured cap, but never below this floor, and
// allow one retry with double the cap if the reply is still cut off.
export const MAX_TOKENS_FLOOR = 16384
const MAX_TOKENS_CAP = 32768

// HTTP statuses returned to the browser for our own error codes.
const ERROR_HTTP = {
  ACCESS_ENDED: 503,
  BUSY: 429,
  MODEL_TIMEOUT: 504,
  MODEL_ERROR: 502,
  BAD_JSON: 422,
  BUILD_ERROR: 500,
}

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
    { id: 'A', printedId: 'A', x: 100, y: 530, label: 'EXIT A' },
    { id: 'B', printedId: 'B', x: 900, y: 530, label: 'EXIT B' },
  ],
  lifts: [{ x: 180, y: 200 }],
  stairs: [{ x: 820, y: 820 }],
  youAreHere: { x: 690, y: 300 },
  assemblyPoint: { label: 'Assembly point at the car park' },
  confidence: 0.92,
  warnings: [],
}

const isTruthyFlag = (value) => {
  const flag = String(value ?? '').trim().toLowerCase()
  return flag === '1' || flag === 'true' || flag === 'yes'
}

function errorMessage(code) {
  return MAPREAD.errorMessages[code] || 'The map reader could not answer. Try again.'
}

function send(res, status, payload) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(payload))
}

function sendError(res, status, code) {
  send(res, status, { ok: false, error: { code, message: errorMessage(code) } })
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
export function extractJson(text) {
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

/**
 * Availability at a given moment. Pure: the clock, config and env are inputs,
 * so tests can set the time. Order: DISABLED, ENDED, NO_KEY.
 *
 * @param {number} nowMs current time in ms since the epoch
 * @param {{ liveAI?: boolean, liveUntil?: string, disabledByEnv?: boolean, hasKey?: boolean, env?: object }} [opts]
 * @returns {{ available: boolean, reason: 'DISABLED'|'ENDED'|'NO_KEY'|null }}
 */
export function readerStatus(nowMs, opts = {}) {
  const env = opts.env ?? process.env
  const liveAI = opts.liveAI ?? MAPREAD.liveAI
  const liveUntil = opts.liveUntil ?? MAPREAD.liveUntil
  const disabledByEnv = opts.disabledByEnv ?? isTruthyFlag(env.MAP_READER_DISABLED)
  const hasKey = opts.hasKey ?? Boolean((env.FIREWORKS_API_KEY || '').trim())
  if (!liveAI || disabledByEnv) return { available: false, reason: 'DISABLED' }
  const until = Date.parse(liveUntil)
  if (Number.isFinite(until) && nowMs >= until) return { available: false, reason: 'ENDED' }
  if (!hasKey) return { available: false, reason: 'NO_KEY' }
  return { available: true, reason: null }
}

/** A request whose Origin header is present must come from this same host. */
function originAllowed(req) {
  const origin = req.headers?.origin
  if (origin === undefined || origin === '') return true
  const forwarded = String(req.headers?.['x-forwarded-host'] ?? '').split(',')[0].trim()
  const host = String(forwarded || req.headers?.host || '')
    .trim()
    .toLowerCase()
  if (!host) return false
  try {
    return new URL(String(origin)).host.toLowerCase() === host
  } catch {
    return false
  }
}

function clientIp(req) {
  const forwarded = String(req.headers?.['x-forwarded-for'] ?? '').split(',')[0].trim()
  return forwarded || req.socket?.remoteAddress || 'unknown'
}

/** "Sensible positive number" pixel dimension from the browser, or null. */
function parseDimension(value) {
  const n = typeof value === 'string' && value.trim() ? Number(value) : value
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return null
  if (n > MAPREAD.image.maxDimension) return null
  return n
}

class ReaderError extends Error {
  constructor(code, status = 0) {
    super(code)
    this.code = code
    this.status = status
  }
}

async function callFireworks({ fetchImpl, key, model, messages, timeoutMs, maxTokens }) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), Math.max(1, timeoutMs))
  try {
    let response
    try {
      response = await fetchImpl(FIREWORKS_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages,
          max_tokens: maxTokens ?? Math.max(MAPREAD.model.maxTokens, MAX_TOKENS_FLOOR),
          temperature: 0,
          response_format: { type: 'json_object' },
        }),
        signal: controller.signal,
      })
    } catch (err) {
      if (err?.name === 'AbortError') throw new ReaderError('MODEL_TIMEOUT')
      throw new ReaderError('MODEL_ERROR')
    }
    if (!response.ok) {
      // Never read or forward Fireworks' own error text.
      const status = response.status
      if (status === 401 || status === 402 || status === 403) throw new ReaderError('ACCESS_ENDED', status)
      if (status === 429) throw new ReaderError('BUSY', status)
      throw new ReaderError('MODEL_ERROR', status)
    }
    let payload
    try {
      payload = await response.json()
    } catch (err) {
      if (err?.name === 'AbortError') throw new ReaderError('MODEL_TIMEOUT')
      throw new ReaderError('MODEL_ERROR')
    }
    const choice = payload?.choices?.[0]
    const content = choice?.message?.content
    const finishReason = typeof choice?.finish_reason === 'string' ? choice.finish_reason : ''
    // An empty reply is only acceptable when the token cap cut it off (the
    // caller retries with a larger cap); otherwise treat it as a model error.
    if ((typeof content !== 'string' || !content.trim()) && finishReason !== 'length') {
      throw new ReaderError('MODEL_ERROR')
    }
    // Name of the model that actually served the request (sanitised; '' if absent/unsafe).
    return {
      content: typeof content === 'string' ? content : '',
      servedModel: sanitizeServedModel(payload?.model),
      finishReason,
    }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Creates a handler with injectable clock / env / fetch, so Node tests can use
 * a fake fetch and no key. The default export below is the production handler.
 */
export function createReadMapHandler(options = {}) {
  const env = options.env ?? process.env
  const liveAI = options.liveAI ?? MAPREAD.liveAI
  const liveUntil = options.liveUntil ?? MAPREAD.liveUntil
  const now = options.now ?? (() => Date.now())
  const fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args))
  const budgetMs = options.budgetMs ?? MAPREAD.server.requestBudgetMs
  const rateMax = options.rateLimit?.maxReads ?? MAPREAD.rateLimit.maxReads
  const rateWindowMs = options.rateLimit?.windowMs ?? MAPREAD.rateLimit.windowMs

  // Best effort only: serverless instances do not share memory, so this limit
  // is per warm instance and resets on a cold start.
  const hits = new Map()
  const takeRateSlot = (ip) => {
    const t = now()
    const recent = (hits.get(ip) || []).filter((ts) => t - ts < rateWindowMs)
    if (recent.length >= rateMax) {
      hits.set(ip, recent)
      return false
    }
    recent.push(t)
    hits.set(ip, recent)
    return true
  }

  return async function handleReadMap(req, res) {
    const method = req.method

    // ---- status check (GET): no Fireworks call, reveals nothing about the key)
    if (method === 'GET') {
      if (!originAllowed(req)) {
        sendError(res, 403, 'FORBIDDEN')
        return
      }
      const status = readerStatus(now(), { liveAI, liveUntil, env })
      if (status.available) send(res, 200, { ok: true, available: true })
      else send(res, 200, { ok: true, available: false, reason: status.reason })
      return
    }

    if (method !== 'POST') {
      res.setHeader('Allow', 'GET, POST')
      sendError(res, 405, 'METHOD_NOT_ALLOWED')
      return
    }

    // ---- same-origin check (public endpoint, protects the credits) ---------
    if (!originAllowed(req)) {
      sendError(res, 403, 'FORBIDDEN')
      return
    }

    // ---- server switch + end date + key presence ---------------------------
    const status = readerStatus(now(), { liveAI, liveUntil, env })
    if (!status.available && status.reason === 'DISABLED') {
      sendError(res, 503, 'DISABLED')
      return
    }
    if (!status.available && status.reason === 'ENDED') {
      sendError(res, 503, 'ENDED')
      return
    }

    // ---- light per-IP limit (best effort) ----------------------------------
    if (!takeRateSlot(clientIp(req))) {
      sendError(res, 429, 'BUSY')
      return
    }

    // ---- body + image ------------------------------------------------------
    let raw
    try {
      raw = await readRawBody(req)
    } catch (err) {
      if (err?.code === 'TOO_LARGE') {
        sendError(res, 413, 'TOO_LARGE')
        return
      }
      sendError(res, 400, 'BAD_REQUEST')
      return
    }
    if (raw.length > MAX_BODY_BYTES) {
      sendError(res, 413, 'TOO_LARGE')
      return
    }
    let body
    try {
      body = typeof raw === 'string' && raw.trim() ? JSON.parse(raw) : null
    } catch {
      body = null
    }
    if (!body || typeof body !== 'object') {
      sendError(res, 400, 'BAD_REQUEST')
      return
    }
    const image =
      typeof body.image === 'string'
        ? body.image.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '').trim()
        : ''
    if (!image) {
      sendError(res, 400, 'BAD_REQUEST')
      return
    }
    // Optional width / height from the browser: when present they must be
    // sensible positive numbers; the ratio becomes the grid's imageAspect.
    let imageAspect
    if (body.width !== undefined || body.height !== undefined) {
      const width = parseDimension(body.width)
      const height = parseDimension(body.height)
      if (width === null || height === null) {
        sendError(res, 400, 'BAD_REQUEST')
        return
      }
      imageAspect = width / height
    }
    const buildOpts = imageAspect > 0 ? { imageAspect } : {}

    // ---- mock mode: no key, no network --------------------------------------
    if (isTruthyFlag(env.MAP_READER_MOCK)) {
      const { map, issues } = photoToMap(MOCK_MODEL_OUTPUT, buildOpts)
      send(res, 200, { ok: true, mock: true, model: 'mock', data: MOCK_MODEL_OUTPUT, map, issues })
      return
    }

    // ---- real mode: Fireworks vision model ----------------------------------
    const key = (env.FIREWORKS_API_KEY || '').trim()
    if (!key) {
      sendError(res, 500, 'NO_KEY')
      return
    }
    const model = (env.MAP_MODEL || '').trim() || DEFAULT_MODEL
    const started = now()
    const deadline = started + budgetMs
    const remaining = () => deadline - now()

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
    let servedModel = ''
    let maxTokens = Math.max(MAPREAD.model.maxTokens, MAX_TOKENS_FLOOR)
    try {
      const first = await callFireworks({
        fetchImpl,
        key,
        model,
        messages,
        timeoutMs: Math.min(budgetMs, remaining()),
        maxTokens,
      })
      text = first.content
      servedModel = first.servedModel
      // Cut off by the token cap before any usable JSON: retry once with a
      // bigger cap (still inside the same request budget).
      if (first.finishReason === 'length' && !extractJson(text)) {
        const bigger = Math.min(MAX_TOKENS_CAP, maxTokens * 2)
        const left = remaining()
        if (bigger > maxTokens && left > 0) {
          const retry = await callFireworks({
            fetchImpl,
            key,
            model,
            messages,
            timeoutMs: Math.min(budgetMs, left),
            maxTokens: bigger,
          })
          text = retry.content
          if (retry.servedModel) servedModel = retry.servedModel
        }
      }
    } catch (err) {
      const code = err?.code || 'MODEL_ERROR'
      console.warn('[read-map]', code, err?.status || 0)
      sendError(res, ERROR_HTTP[code] || 502, code)
      return
    }
    if (typeof text !== 'string' || !text.trim()) {
      console.warn('[read-map]', 'MODEL_ERROR', 0)
      sendError(res, 502, 'MODEL_ERROR')
      return
    }

    let data = extractJson(text)
    if (!data) {
      // one repair attempt, inside the same total 40 s budget
      const left = remaining()
      if (left <= 0) {
        console.warn('[read-map]', 'MODEL_TIMEOUT', 0)
        sendError(res, 504, 'MODEL_TIMEOUT')
        return
      }
      try {
        const repaired = await callFireworks({
          fetchImpl,
          key,
          model,
          messages: [
            { role: 'system', content: REPAIR_SYSTEM_PROMPT },
            { role: 'user', content: buildRepairPrompt(text) },
          ],
          timeoutMs: Math.min(budgetMs, left),
          maxTokens,
        })
        data = extractJson(repaired.content)
        if (repaired.servedModel) servedModel = repaired.servedModel
      } catch (err) {
        const code = err?.code || 'MODEL_ERROR'
        console.warn('[read-map]', code, err?.status || 0)
        sendError(res, ERROR_HTTP[code] || 502, code)
        return
      }
      if (!data) {
        sendError(res, 422, 'BAD_JSON')
        return
      }
    }

    try {
      const { map, issues } = photoToMap(data, buildOpts)
      const payload = { ok: true, model, data, map, issues }
      if (servedModel) payload.servedModel = servedModel
      send(res, 200, payload)
    } catch {
      sendError(res, 500, 'BUILD_ERROR')
    }
  }
}

export default createReadMapHandler()
