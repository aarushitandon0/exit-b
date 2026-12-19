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
import { extractJson } from '../api/read-map.js'

const FIREWORKS_URL = 'https://api.fireworks.ai/inference/v1/chat/completions'
const DEFAULT_MODELS = [
  'accounts/fireworks/models/kimi-k3',
  'accounts/fireworks/models/kimi-k3p1-pro',
  'accounts/fireworks/models/minimax-m4',
  'accounts/fireworks/models/glm-5p3-flash',
]
const INITIAL_MAX_TOKENS = 4096
const RAISED_MAX_TOKENS = 8192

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

async function callModel({ key, model, dataUri, maxTokens }) {
  const started = Date.now()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 60000)
  try {
    const response = await fetch(FIREWORKS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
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
        response_format: { type: 'json_object' },
      }),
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
      return { status: response.status, seconds, error: shortMessage(text || response.statusText, key) }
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
    const parsed = typeof content === 'string' ? extractJson(content) : null
    return { status: response.status, seconds, finish, content, parsed }
  } catch (err) {
    const seconds = ((Date.now() - started) / 1000).toFixed(2)
    if (err?.name === 'AbortError') return { status: 0, seconds, error: 'timed out after 60 s' }
    return { status: 0, seconds, error: shortMessage(err?.message || 'network error', key) }
  } finally {
    clearTimeout(timer)
  }
}

function describe(parsed) {
  const list = (v) => (Array.isArray(v) ? v.length : 0)
  const here = parsed?.youAreHere
  const hasHere = Boolean(here && typeof here === 'object' && Number.isFinite(here.x) && Number.isFinite(here.y))
  return {
    areas: list(parsed?.floorAreas),
    doors: list(parsed?.doors),
    exits: list(parsed?.exits),
    here: hasHere,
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
  const models = modelArgs.length ? modelArgs : DEFAULT_MODELS

  for (const model of models) {
    let maxTokens = INITIAL_MAX_TOKENS
    let result = await callModel({ key, model, dataUri, maxTokens })
    // If the reply was cut off by the token limit, raise max_tokens and try once more.
    if (!result.error && result.finish === 'length' && !result.parsed) {
      maxTokens = RAISED_MAX_TOKENS
      result = await callModel({ key, model, dataUri, maxTokens })
      if (!result.error) result.note = `raised max_tokens to ${maxTokens}`
    }
    if (result.error) {
      console.log(`${model}: HTTP ${result.status || '-'} · ${result.seconds}s · ERROR: ${result.error}`)
      continue
    }
    const d = describe(result.parsed)
    const parts = [
      `${model}: HTTP ${result.status} · ${result.seconds}s · finish_reason=${result.finish}`,
      `json=${result.parsed ? 'yes' : 'no'}`,
      `floorAreas=${d.areas}`,
      `doors=${d.doors}`,
      `exits=${d.exits}`,
      `youAreHere=${d.here ? 'yes' : 'no'}`,
    ]
    if (result.note) parts.push(result.note)
    console.log(parts.join(' · '))
  }
}

main()
