// Local developer script: send one evacuation-plan photo to the Fireworks
// vision model(s) with the same reader prompt the server uses, and print a
// compact result per model. No dependencies — Node built-ins only.
//
// Usage:
//   MAP_READER_DISABLED=0 node --env-file=.env scripts/try-reader.mjs <image path> [model id ...]
//
// Prints per model: HTTP status, seconds, finish_reason, whether the JSON
// parsed, floor areas / doors / exits counts, and whether a "you are here"
// point was found. Errors print the status and a short message with the key
// removed. The API key is never printed or written anywhere.

import { readFileSync } from 'node:fs'
import { extname } from 'node:path'
import { READER_SYSTEM_PROMPT, buildReaderPrompt } from '../src/maps/readerPrompt.js'
import { photoToMap } from '../src/maps/photoToMap.js'
import { extractJson } from '../api/read-map.js'

const FIREWORKS_URL = 'https://api.fireworks.ai/inference/v1/chat/completions'
const DEFAULT_MODELS = ['auto']
const MAX_TOKENS_STEPS = [4096, 8192, 16384]

function imageMime(path) {
  const ext = extname(path).toLowerCase()
  if (ext === '.png') return 'image/png'
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg'
  if (ext === '.webp') return 'image/webp'
  return 'image/jpeg'
}

function redact(text, key) {
  let out = String(text ?? '')
  if (key) out = out.split(key).join('[redacted]')
  // also scrub anything that looks like a bearer token
  out = out.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted]')
  return out
}

function shortMessage(text, key) {
  return redact(text, key).replace(/\s+/g, ' ').trim().slice(0, 240)
}

async function callModel({ key, model, dataUri, maxTokens, useResponseFormat = true }) {
  const started = Date.now()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 60000)
  try {
    const requestBody = {
      model,
      max_tokens: maxTokens,
      temperature: 0,
      messages: [
        { role: 'system', content: READER_SYSTEM_PROMPT },
        {
          role: 'user',
          content: [
            { type: 'text', text: buildReaderPrompt() },
            { type: 'image_url', image_url: { url: dataUri } },
          ],
        },
      ],
    }
    if (useResponseFormat) requestBody.response_format = { type: 'json_object' }
    const response = await fetch(FIREWORKS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
      signal: controller.signal,
    })
    const seconds = ((Date.now() - started) / 1000).toFixed(2)
    if (!response.ok) {
      let text = ''
      try {
        text = await response.text()
      } catch {
        // ignore
      }
      return {
        status: response.status,
        seconds,
        error: shortMessage(text || response.statusText, key),
        rawError: String(text || ''),
      }
    }
    let payload
    try {
      payload = await response.json()
    } catch {
      return { status: response.status, seconds, error: 'unreadable JSON response' }
    }
    const choice = payload?.choices?.[0]
    const content = choice?.message?.content
    const finish = choice?.finish_reason ?? 'unknown'
    const servedModel = typeof payload?.model === 'string' ? payload.model : ''
    const parsed = typeof content === 'string' ? extractJson(content) : null
    return { status: response.status, seconds, finish, content, parsed, servedModel }
  } catch (err) {
    const seconds = ((Date.now() - started) / 1000).toFixed(2)
    if (err?.name === 'AbortError') return { status: 0, seconds, error: 'timed out after 60 s' }
    return { status: 0, seconds, error: shortMessage(err?.message || 'network error', key) }
  } finally {
    clearTimeout(timer)
  }
}

/** Pixel dimensions from a PNG or JPEG header (no dependencies). */
function imageSize(bytes) {
  if (bytes.length > 24 && bytes[0] === 0x89 && bytes[1] === 0x50) {
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
  }
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) {
        i++
        continue
      }
      const marker = bytes[i + 1]
      const len = bytes.readUInt16BE(i + 2)
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { width: bytes.readUInt16BE(i + 7), height: bytes.readUInt16BE(i + 5) }
      }
      i += 2 + len
    }
  }
  return null
}

const WALK = new Set(['.', 'D', 'E', 'L', 'S'])
const DIRS4 = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
]

/** BFS walking distance (cells) from the seat to each exit cell, over walkable cells. */
function exitWalkDistances(map) {
  const W = map.width
  const H = map.height
  const dist = new Int32Array(W * H).fill(-1)
  const s = map.youAreHere
  const start = s.y * W + s.x
  if (WALK.has(map.cells[s.y]?.[s.x])) {
    dist[start] = 0
    const queue = [start]
    for (let head = 0; head < queue.length; head++) {
      const k = queue[head]
      const x = k % W
      const y = (k - x) / W
      for (const [dx, dy] of DIRS4) {
        const nx = x + dx
        const ny = y + dy
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue
        const nk = ny * W + nx
        if (dist[nk] !== -1 || !WALK.has(map.cells[ny][nx])) continue
        dist[nk] = dist[k] + 1
        queue.push(nk)
      }
    }
  }
  return map.exits.map((e) => ({ id: e.id, d: dist[e.y * W + e.x] }))
}

function describe(parsed, size) {
  const list = (v) => (Array.isArray(v) ? v.length : 0)
  const here = parsed?.youAreHere
  const hasHere = Boolean(here && typeof here === 'object' && Number.isFinite(here.x) && Number.isFinite(here.y))
  const exitsNorm = (Array.isArray(parsed?.exits) ? parsed.exits : [])
    .map((e) => {
      const id = e?.printedId || e?.id || '?'
      return `${id}@(${Math.round(e?.x)},${Math.round(e?.y)})`
    })
    .join(' ')
  const seatNorm = hasHere ? `(${Math.round(here.x)},${Math.round(here.y)})` : '-'
  let built = ''
  let grid = ''
  let walk = ''
  let issueLines = []
  if (parsed && size) {
    try {
      const { map, issues } = photoToMap(parsed, { imageAspect: size.width / size.height })
      const errs = issues.filter((i) => i.level === 'error').length
      const warns = issues.length - errs
      const exits = map.exits.map((e) => `${e.id}@(${e.x},${e.y})`).join(' ')
      built = `grid=${map.width}x${map.height} exits=[${exits}] seat=(${map.youAreHere.x},${map.youAreHere.y}) errors=${errs} warnings=${warns}`
      const dists = exitWalkDistances(map)
      walk = dists.map((e) => `${e.id}=${e.d < 0 ? 'UNREACHABLE' : `${e.d} cells`}`).join(' · ')
      grid = map.cells.map((row, i) => `${String(i).padStart(2, '0')} ${row}`).join('\n')
      issueLines = issues.map((i) => `${i.level.toUpperCase()}: ${i.message}`)
    } catch {
      built = 'grid=BUILD_FAILED'
    }
  }
  return {
    areas: list(parsed?.floorAreas),
    doors: list(parsed?.doors),
    exits: list(parsed?.exits),
    here: hasHere,
    exitsNorm,
    seatNorm,
    built,
    walk,
    grid,
    issueLines,
  }
}

async function main() {
  const [, , imagePath, ...modelArgs] = process.argv
  if (!imagePath) {
    console.error('Usage: MAP_READER_DISABLED=0 node --env-file=.env scripts/try-reader.mjs <image path> [model id ...]')
    process.exitCode = 2
    return
  }
  const flag = String(process.env.MAP_READER_DISABLED ?? '').trim().toLowerCase()
  if (flag === '1' || flag === 'true' || flag === 'yes') {
    console.error('MAP_READER_DISABLED is set. Run with MAP_READER_DISABLED=0 for this script.')
    process.exitCode = 2
    return
  }
  const key = (process.env.FIREWORKS_API_KEY || '').trim()
  if (!key) {
    console.error('FIREWORKS_API_KEY is not set (no .env or empty value). Nothing was sent.')
    process.exitCode = 1
    return
  }

  let bytes
  try {
    bytes = readFileSync(imagePath)
  } catch {
    console.error(`Could not read image: ${imagePath}`)
    process.exitCode = 1
    return
  }
  const mime = imageMime(imagePath)
  const dataUri = `data:${mime};base64,${bytes.toString('base64')}`
  const size = imageSize(bytes)
  const models = modelArgs.length ? modelArgs : DEFAULT_MODELS
  if (size) console.log(`image: ${size.width}x${size.height} (aspect ${(size.width / size.height).toFixed(4)})`)

  for (const model of models) {
    let maxTokens = MAX_TOKENS_STEPS[0]
    let useResponseFormat = true
    const notes = []
    let result = await callModel({ key, model, dataUri, maxTokens, useResponseFormat })
    // Nexus `auto`: if the endpoint rejects response_format, retry without it
    // (the prompt still asks for strict JSON only).
    if (result.error && model === 'auto' && /response_format/i.test(result.rawError || result.error)) {
      useResponseFormat = false
      notes.push('retried without response_format')
      result = await callModel({ key, model, dataUri, maxTokens, useResponseFormat })
    }
    // If the reply was cut off by the token limit, raise max_tokens and try again.
    let step = 0
    while (!result.error && result.finish === 'length' && !result.parsed && step < MAX_TOKENS_STEPS.length - 1) {
      step++
      maxTokens = MAX_TOKENS_STEPS[step]
      notes.push(`raised max_tokens to ${maxTokens}`)
      result = await callModel({ key, model, dataUri, maxTokens, useResponseFormat })
    }
    if (result.error) {
      console.log(`${model}: HTTP ${result.status || '-'} · ${result.seconds}s · ERROR: ${result.error}`)
      continue
    }
    const d = describe(result.parsed, size)
    const parts = [
      `${model}: HTTP ${result.status} · ${result.seconds}s · model=${result.servedModel || '-'} · finish_reason=${result.finish}`,
      `json=${result.parsed ? 'yes' : 'no'}`,
      `floorAreas=${d.areas}`,
      `doors=${d.doors}`,
      `exits=${d.exits}`,
      `youAreHere=${d.here ? 'yes' : 'no'}`,
    ]
    if (notes.length) parts.push(notes.join('; '))
    console.log(parts.join(' · '))
    if (result.parsed) {
      if (process.env.TRY_READER_RAW) console.log(`  raw: ${JSON.stringify(result.parsed)}`)
      console.log(`  reading: exits ${d.exitsNorm || '-'} · seat ${d.seatNorm}`)
      if (d.built) console.log(`  built: ${d.built}`)
      if (d.walk) console.log(`  walk from seat: ${d.walk}`)
      const areas = (result.parsed.floorAreas || []).map((a) => a?.label || '?').join(', ')
      if (areas) console.log(`  areas: ${areas}`)
      for (const line of d.issueLines) console.log(`  ${line}`)
      if (d.grid) console.log(`  grid:\n${d.grid}`)
    }
  }
}

main()
