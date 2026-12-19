// Node tests for the AI map reader work (no key, no network — fake fetch only):
//   - photoToMap imageAspect + exit lettering
//   - server end date (MAPREAD.liveUntil) with an injectable clock
//   - status check never calls Fireworks
//   - upstream error mapping, timeouts, invalid JSON
//   - responses never contain the key or Fireworks' raw error text

import test from 'node:test'
import assert from 'node:assert/strict'
import { photoToMap, letterExitsByDistance } from '../src/maps/photoToMap.js'
import { sanitizeServedModel, servedModelLabel } from '../src/maps/servedModel.js'
import { MAPREAD, TRACE, ABOUT } from '../src/game/constants.js'
import { createReadMapHandler, readerStatus, DEFAULT_MODEL, MAX_TOKENS_FLOOR } from '../api/read-map.js'

// A "perfect" reading of test-photos/Exit-B-demo-plan.png: 3 rooms on top,
// corridor, 3 rooms below, 6 doors, 2 exits (top wall left, bottom wall
// middle), you-are-here dot in the top-left room. Coordinates are the photo's
// 0..1000 normalised box (photo is 3:2, imageAspect 1.5).
const DEMO_READING = {
  floorAreas: [
    { x: 64, y: 63, w: 289, h: 370, label: 'Room 1' },
    { x: 353, y: 63, w: 294, h: 370, label: 'Room 2' },
    { x: 647, y: 63, w: 289, h: 370, label: 'Room 3' },
    { x: 64, y: 433, w: 872, h: 121, label: 'Corridor' },
    { x: 64, y: 554, w: 289, h: 367, label: 'Room 4' },
    { x: 353, y: 554, w: 294, h: 367, label: 'Room 5' },
    { x: 647, y: 554, w: 289, h: 367, label: 'Room 6' },
  ],
  doors: [
    { x: 206, y: 433 },
    { x: 500, y: 433 },
    { x: 831, y: 433 },
    { x: 206, y: 554 },
    { x: 500, y: 554 },
    { x: 831, y: 554 },
  ],
  exits: [
    { id: 'B', printedId: '', x: 558, y: 921, label: 'EXIT' },
    { id: 'A', printedId: '', x: 207, y: 63, label: 'EXIT' },
  ],
  lifts: [],
  stairs: [],
  youAreHere: { x: 208, y: 279 },
  assemblyPoint: null,
  confidence: 0.9,
  warnings: [],
}

const countChar = (map, ch) => map.cells.join('').split(ch).length - 1

// ---- Part 2: imageAspect ---------------------------------------------------

test('photoToMap: demo plan reading with imageAspect 1.5 gives a 44 x 29 grid', () => {
  const { map, issues } = photoToMap(DEMO_READING, { imageAspect: 1.5 })
  assert.equal(map.width, 44)
  assert.equal(map.height, 29)
  assert.equal(issues.filter((i) => i.level === 'error').length, 0, JSON.stringify(issues))
  assert.equal(countChar(map, 'D'), 6)
  assert.equal(map.exits.length, 2)
  const top = map.exits.find((e) => e.y === 0)
  const bottom = map.exits.find((e) => e.y === map.height - 1)
  assert.ok(top && bottom, 'one exit on the top wall and one on the bottom wall')
  assert.ok(top.x < map.width / 2, `top exit on the left half (x=${top.x})`)
  assert.ok(bottom.x > map.width / 3 && bottom.x < (map.width * 2) / 3, `bottom exit in the middle (x=${bottom.x})`)
  assert.ok(map.youAreHere.x < 15 && map.youAreHere.y < 10, 'seat in the top-left room')
})

test('photoToMap: without options the result is unchanged (same as the bbox aspect)', () => {
  const plain = photoToMap(DEMO_READING)
  const explicit = photoToMap(DEMO_READING, { aspect: 872 / 858 })
  assert.equal(plain.map.width, 44)
  assert.equal(plain.map.height, 40)
  assert.deepEqual(plain.map, explicit.map)
  assert.deepEqual(plain.issues, explicit.issues)
})

test('photoToMap: explicit aspect wins over imageAspect', () => {
  const withBoth = photoToMap(DEMO_READING, { aspect: 2, imageAspect: 1.5 })
  const aspectOnly = photoToMap(DEMO_READING, { aspect: 2 })
  assert.deepEqual(withBoth.map, aspectOnly.map)
  assert.equal(withBoth.map.width, 44)
  assert.equal(withBoth.map.height, 22)
})

// ---- Part 2: exit letters --------------------------------------------------

test('exit letters: nearest exit by walking distance becomes A in either listing order', () => {
  const top = DEMO_READING.exits[1]
  const bottom = DEMO_READING.exits[0]
  const listedA = photoToMap({ ...DEMO_READING, exits: [top, bottom] }).map
  const listedB = photoToMap({ ...DEMO_READING, exits: [bottom, top] }).map
  for (const map of [listedA, listedB]) {
    const a = map.exits.find((e) => e.id === 'A')
    const b = map.exits.find((e) => e.id === 'B')
    assert.ok(a && b)
    assert.equal(a.y, 0, 'A is the top-wall exit nearest the seat')
    assert.equal(b.y, map.height - 1, 'B is the bottom-wall exit')
    assert.ok(a.x < b.x)
  }
  assert.deepEqual(listedA.exits, listedB.exits)
})

test('exit letters: printed IDs are kept', () => {
  const bottom = DEMO_READING.exits[0]
  const top = DEMO_READING.exits[1]
  // printed "2" on the bottom exit, printed "1" on the top exit — keep them as printed
  const { map } = photoToMap({
    ...DEMO_READING,
    exits: [
      { ...bottom, printedId: '2' },
      { ...top, printedId: '1' },
    ],
  })
  const bottomExit = map.exits.find((e) => e.y === map.height - 1)
  const topExit = map.exits.find((e) => e.y === 0)
  assert.equal(bottomExit.id, '2')
  assert.equal(topExit.id, '1')
})

test('exit letters: one printed ID switches the whole list to printed/current ID logic', () => {
  const bottom = DEMO_READING.exits[0]
  const top = DEMO_READING.exits[1]
  const { map } = photoToMap({
    ...DEMO_READING,
    exits: [
      { ...bottom, id: 'A', printedId: '' },
      { ...top, id: 'B', printedId: 'EXIT 3' },
    ],
  })
  const topExit = map.exits.find((e) => e.y === 0)
  const bottomExit = map.exits.find((e) => e.y === map.height - 1)
  assert.equal(topExit.id, '3', 'printed "EXIT 3" normalises to 3')
  assert.equal(bottomExit.id, 'A', 'the exit without a printed ID keeps the model id')
})

test('letterExitsByDistance: walking distance, not straight line, unreachable last', () => {
  // 5x5: seat at (1,1). Exit P at (0,1) is next to the seat (distance 1).
  // Exit Q at (2,4) needs a walk around the inner wall (distance 4).
  // Exit R at (0,4) has no floor neighbour and is unreachable.
  const cells = ['#####', 'E...#', '#.#.#', '#...#', '##E##']
  const exits = [
    { x: 0, y: 4 }, // R — unreachable
    { x: 2, y: 4 }, // Q — far
    { x: 0, y: 1 }, // P — nearest
  ]
  const ids = letterExitsByDistance(exits, cells, { x: 1, y: 1 })
  assert.deepEqual(ids, ['C', 'B', 'A'])
})

// ---- Part 3 + 6: server handler with a fake fetch --------------------------

const SECRET_KEY = 'sk-test-secret-key-do-not-echo-123'
const RAW_FIREWORKS_ERROR = 'Fireworks raw upstream error text: quota detail xyz'
const UNTIL = Date.parse(MAPREAD.liveUntil)

function makeReq({ method = 'POST', body, headers = {} } = {}) {
  const req = {
    method,
    headers: { host: 'localhost:5173', ...headers },
  }
  if (body !== undefined) req.body = typeof body === 'string' ? body : JSON.stringify(body)
  return req
}

function makeRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value
    },
    end(text) {
      this.body = text
    },
  }
}

async function call(handler, req) {
  const res = makeRes()
  await handler(req, res)
  return { status: res.statusCode, headers: res.headers, body: res.body, json: res.body ? JSON.parse(res.body) : null }
}

function fakeFetch(responder) {
  const calls = []
  const fn = async (url, init) => {
    calls.push({ url, init })
    return responder(url, init, calls.length)
  }
  fn.calls = calls
  return fn
}

const okModel = (content, model = 'accounts/fireworks/models/served-model') => ({
  ok: true,
  status: 200,
  json: async () => ({ model, choices: [{ message: { content }, finish_reason: 'stop' }] }),
})

const errorModel = (status, text = RAW_FIREWORKS_ERROR) => ({
  ok: false,
  status,
  text: async () => text,
  json: async () => ({ error: text }),
})

const liveHandler = (fetchImpl, extra = {}) =>
  createReadMapHandler({
    liveAI: true,
    env: { FIREWORKS_API_KEY: SECRET_KEY },
    fetchImpl,
    ...extra,
  })

test('readerStatus: one second before liveUntil is available; at liveUntil it is ENDED', () => {
  const opts = { liveAI: true, disabledByEnv: false, hasKey: true, liveUntil: MAPREAD.liveUntil }
  assert.deepEqual(readerStatus(UNTIL - 1000, opts), { available: true, reason: null })
  assert.deepEqual(readerStatus(UNTIL, opts), { available: false, reason: 'ENDED' })
  assert.deepEqual(readerStatus(UNTIL + 1000, opts), { available: false, reason: 'ENDED' })
  assert.deepEqual(readerStatus(UNTIL - 1000, { ...opts, liveAI: false }), { available: false, reason: 'DISABLED' })
  assert.deepEqual(readerStatus(UNTIL - 1000, { ...opts, disabledByEnv: true }), {
    available: false,
    reason: 'DISABLED',
  })
  assert.deepEqual(readerStatus(UNTIL - 1000, { ...opts, hasKey: false }), { available: false, reason: 'NO_KEY' })
})

test('end date: at liveUntil POST answers 503 ENDED and fetch is never called', async () => {
  const fetchImpl = fakeFetch(() => okModel(JSON.stringify(DEMO_READING)))
  const handler = liveHandler(fetchImpl, { now: () => UNTIL })
  const res = await call(
    handler,
    makeReq({ body: { image: 'aGVsbG8=', width: 1800, height: 1200 } }),
  )
  assert.equal(res.status, 503)
  assert.equal(res.json.ok, false)
  assert.equal(res.json.error.code, 'ENDED')
  assert.equal(fetchImpl.calls.length, 0)
  assert.ok(!res.body.includes(SECRET_KEY))
})

test('end date: one second before liveUntil a read works and passes the photo aspect on', async () => {
  const fetchImpl = fakeFetch(() => okModel(JSON.stringify(DEMO_READING)))
  const handler = liveHandler(fetchImpl, { now: () => UNTIL - 1000 })
  const res = await call(
    handler,
    makeReq({ body: { image: 'aGVsbG8=', width: 1800, height: 1200 } }),
  )
  assert.equal(res.status, 200)
  assert.equal(res.json.ok, true)
  assert.equal(res.json.map.width, 44)
  assert.equal(res.json.map.height, 29)
  assert.equal(res.json.map.exits.find((e) => e.id === 'A').y, 0)
  assert.equal(fetchImpl.calls.length, 1)
  const sent = JSON.parse(fetchImpl.calls[0].init.body)
  assert.equal(sent.model, 'auto')
  assert.equal(sent.max_tokens, Math.max(MAPREAD.model.maxTokens, MAX_TOKENS_FLOOR))
  assert.equal(res.json.servedModel, 'accounts/fireworks/models/served-model')
  assert.ok(!res.body.includes(SECRET_KEY))
})

test('token cap: a reply cut off by the cap before any JSON is retried once with a bigger cap', async () => {
  const fetchImpl = fakeFetch((url, init, n) =>
    n === 1
      ? {
          ok: true,
          status: 200,
          json: async () => ({
            model: 'accounts/fireworks/models/reasoning-model',
            choices: [{ message: { content: '', reasoning_content: 'still thinking...' }, finish_reason: 'length' }],
          }),
        }
      : okModel(JSON.stringify(DEMO_READING), 'accounts/fireworks/models/reasoning-model'),
  )
  const handler = liveHandler(fetchImpl, { now: () => UNTIL - 1000 })
  const res = await call(handler, makeReq({ body: { image: 'aGVsbG8=', width: 1800, height: 1200 } }))
  assert.equal(res.status, 200)
  assert.equal(res.json.ok, true)
  assert.equal(fetchImpl.calls.length, 2)
  const first = JSON.parse(fetchImpl.calls[0].init.body)
  const second = JSON.parse(fetchImpl.calls[1].init.body)
  assert.equal(first.max_tokens, Math.max(MAPREAD.model.maxTokens, MAX_TOKENS_FLOOR))
  assert.equal(second.max_tokens, first.max_tokens * 2)
  assert.equal(res.json.servedModel, 'accounts/fireworks/models/reasoning-model')
  assert.ok(!res.body.includes(SECRET_KEY))
})

test('token cap: an empty reply that was NOT cut off is a model error (no retry)', async () => {
  const fetchImpl = fakeFetch(() =>
    okModel('', 'accounts/fireworks/models/served-model'),
  )
  const handler = liveHandler(fetchImpl, { now: () => UNTIL - 1000 })
  const res = await call(handler, makeReq({ body: { image: 'aGVsbG8=' } }))
  assert.equal(res.status, 502)
  assert.equal(res.json.error.code, 'MODEL_ERROR')
  assert.equal(fetchImpl.calls.length, 1)
})

test('default model is Nexus Auto (auto); MAP_MODEL still overrides it', async () => {
  assert.equal(DEFAULT_MODEL, 'auto')
  assert.equal(MAPREAD.model.defaultModel, 'auto')

  const defaultFetch = fakeFetch(() => okModel(JSON.stringify(DEMO_READING)))
  const defaultHandler = liveHandler(defaultFetch, { now: () => UNTIL - 1000 })
  const r1 = await call(defaultHandler, makeReq({ body: { image: 'aGVsbG8=' } }))
  assert.equal(r1.status, 200)
  assert.equal(JSON.parse(defaultFetch.calls[0].init.body).model, 'auto')

  const overrideFetch = fakeFetch(() => okModel(JSON.stringify(DEMO_READING)))
  const overrideHandler = createReadMapHandler({
    liveAI: true,
    env: { FIREWORKS_API_KEY: SECRET_KEY, MAP_MODEL: 'accounts/fireworks/models/custom-vision' },
    now: () => UNTIL - 1000,
    fetchImpl: overrideFetch,
  })
  const r2 = await call(overrideHandler, makeReq({ body: { image: 'aGVsbG8=' } }))
  assert.equal(r2.status, 200)
  assert.equal(JSON.parse(overrideFetch.calls[0].init.body).model, 'accounts/fireworks/models/custom-vision')
})

test('servedModel: returned to the browser, sanitised, shown as the part after the last /', async () => {
  const fetchImpl = fakeFetch(() =>
    okModel(JSON.stringify(DEMO_READING), 'accounts/fireworks/models/deepseek-v4p1-flash-1214-ultrafast'),
  )
  const handler = liveHandler(fetchImpl, { now: () => UNTIL - 1000 })
  const res = await call(handler, makeReq({ body: { image: 'aGVsbG8=' } }))
  assert.equal(res.status, 200)
  assert.equal(res.json.servedModel, 'accounts/fireworks/models/deepseek-v4p1-flash-1214-ultrafast')
  assert.equal(servedModelLabel(res.json.servedModel), 'deepseek-v4p1-flash-1214-ultrafast')

  // unsafe or missing names are left out of the response
  for (const bad of ['bad model!<script>', 'a'.repeat(81), '', null, 42]) {
    const f = fakeFetch(() => okModel(JSON.stringify(DEMO_READING), bad))
    const h = liveHandler(f, { now: () => UNTIL - 1000 })
    const r = await call(h, makeReq({ body: { image: 'aGVsbG8=' } }))
    assert.equal(r.status, 200)
    assert.equal(r.json.servedModel, undefined, `servedModel omitted for ${JSON.stringify(bad)}`)
  }
})

test('servedModel helpers: allowed characters, 80-char cap, label after last slash', () => {
  assert.equal(sanitizeServedModel('accounts/fireworks/models/auto-1_2.3'), 'accounts/fireworks/models/auto-1_2.3')
  assert.equal(sanitizeServedModel('  plain  '), 'plain')
  assert.equal(sanitizeServedModel('has space'), '')
  assert.equal(sanitizeServedModel('bad!chars'), '')
  assert.equal(sanitizeServedModel('a'.repeat(80)).length, 80)
  assert.equal(sanitizeServedModel('a'.repeat(81)), '')
  assert.equal(sanitizeServedModel(''), '')
  assert.equal(sanitizeServedModel(null), '')
  assert.equal(servedModelLabel('accounts/fireworks/models/deepseek-v4p1-flash-1214-ultrafast'), 'deepseek-v4p1-flash-1214-ultrafast')
  assert.equal(servedModelLabel('auto'), 'auto')
  assert.equal(servedModelLabel('accounts/fireworks/models/'), '')
  assert.equal(servedModelLabel('bad!name'), '')
})

test('servedModel: the repair reply names the model when the first reply was bad JSON', async () => {
  const fetchImpl = fakeFetch((url, init, n) =>
    n === 1
      ? okModel('not json', 'accounts/fireworks/models/first')
      : okModel(JSON.stringify(DEMO_READING), 'accounts/fireworks/models/second'),
  )
  const handler = liveHandler(fetchImpl, { now: () => UNTIL - 1000 })
  const res = await call(handler, makeReq({ body: { image: 'aGVsbG8=' } }))
  assert.equal(res.status, 200)
  assert.equal(res.json.servedModel, 'accounts/fireworks/models/second')
})

test('GET status never calls Fireworks (available, disabled, ended, no key)', async () => {
  const cases = [
    { handler: liveHandler(fakeFetch(() => okModel('{}')), { now: () => UNTIL - 1000 }), expect: { available: true } },
    {
      handler: liveHandler(fakeFetch(() => okModel('{}')), { now: () => UNTIL }),
      expect: { available: false, reason: 'ENDED' },
    },
    {
      handler: createReadMapHandler({ liveAI: false, fetchImpl: fakeFetch(() => okModel('{}')) }),
      expect: { available: false, reason: 'DISABLED' },
    },
    {
      handler: createReadMapHandler({
        liveAI: true,
        env: {},
        now: () => UNTIL - 1000,
        fetchImpl: fakeFetch(() => okModel('{}')),
      }),
      expect: { available: false, reason: 'NO_KEY' },
    },
  ]
  for (const { handler, expect } of cases) {
    const res = await call(handler, makeReq({ method: 'GET' }))
    assert.equal(res.status, 200)
    assert.equal(res.json.ok, true)
    assert.equal(res.json.available, expect.available)
    if (expect.reason) assert.equal(res.json.reason, expect.reason)
    else assert.equal(res.json.reason, undefined)
  }
})

test('GET status never calls fetch and reveals nothing about the key', async () => {
  const fetchImpl = fakeFetch(() => {
    throw new Error('fetch must not be called')
  })
  const handler = liveHandler(fetchImpl, { now: () => UNTIL - 1000 })
  const res = await call(handler, makeReq({ method: 'GET' }))
  assert.equal(res.json.available, true)
  assert.equal(fetchImpl.calls.length, 0)
  assert.ok(!res.body.includes(SECRET_KEY))
  assert.ok(!/key/i.test(res.body.replace(/"ok"|"available"|"reason"/g, '')))
})

test('errors: 401, 402, 403 -> ACCESS_ENDED; 429 -> BUSY; others -> MODEL_ERROR', async () => {
  const cases = [
    [401, 503, 'ACCESS_ENDED'],
    [402, 503, 'ACCESS_ENDED'],
    [403, 503, 'ACCESS_ENDED'],
    [429, 429, 'BUSY'],
    [500, 502, 'MODEL_ERROR'],
    [503, 502, 'MODEL_ERROR'],
  ]
  for (const [upstream, expectedHttp, expectedCode] of cases) {
    const fetchImpl = fakeFetch(() => errorModel(upstream))
    const handler = liveHandler(fetchImpl, { now: () => UNTIL - 1000 })
    const res = await call(handler, makeReq({ body: { image: 'aGVsbG8=' } }))
    assert.equal(res.status, expectedHttp, `HTTP for upstream ${upstream}`)
    assert.equal(res.json.ok, false)
    assert.equal(res.json.error.code, expectedCode, `code for upstream ${upstream}`)
    assert.ok(!res.body.includes(SECRET_KEY), 'key never in the body')
    assert.ok(!res.body.includes(RAW_FIREWORKS_ERROR), 'raw upstream error text never in the body')
    assert.ok(!res.body.includes('quota detail'), 'no fragment of upstream text')
    assert.equal(fetchImpl.calls.length, 1)
  }
})

test('errors: timeout -> MODEL_TIMEOUT', async () => {
  const fetchImpl = fakeFetch(
    (url, init) =>
      new Promise((resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
        })
      }),
  )
  const handler = liveHandler(fetchImpl, { now: () => UNTIL - 1000, budgetMs: 30 })
  const res = await call(handler, makeReq({ body: { image: 'aGVsbG8=' } }))
  assert.equal(res.status, 504)
  assert.equal(res.json.error.code, 'MODEL_TIMEOUT')
  assert.ok(!res.body.includes(SECRET_KEY))
})

test('errors: invalid JSON gets one repair, then BAD_JSON if still invalid', async () => {
  const bad = fakeFetch(() => okModel('this is not json at all'))
  const badHandler = liveHandler(bad, { now: () => UNTIL - 1000 })
  const badRes = await call(badHandler, makeReq({ body: { image: 'aGVsbG8=' } }))
  assert.equal(badRes.status, 422)
  assert.equal(badRes.json.error.code, 'BAD_JSON')
  assert.equal(bad.calls.length, 2, 'initial call + one repair')
  assert.ok(!badRes.body.includes(SECRET_KEY))

  // first reply bad, repair returns valid JSON -> success
  const fixed = fakeFetch((url, init, n) =>
    n === 1 ? okModel('sorry, here you go: not json') : okModel(JSON.stringify(DEMO_READING)),
  )
  const fixedHandler = liveHandler(fixed, { now: () => UNTIL - 1000 })
  const fixedRes = await call(fixedHandler, makeReq({ body: { image: 'aGVsbG8=' } }))
  assert.equal(fixedRes.status, 200)
  assert.equal(fixedRes.json.ok, true)
  assert.equal(fixed.calls.length, 2)
  assert.ok(!fixedRes.body.includes(SECRET_KEY))
})

test('no response body ever contains the key or raw Fireworks error text', async () => {
  const bodies = []
  // NO_KEY
  const noKey = createReadMapHandler({ liveAI: true, env: {}, now: () => UNTIL - 1000 })
  bodies.push((await call(noKey, makeReq({ body: { image: 'aGVsbG8=' } }))).body)
  // DISABLED
  const disabled = createReadMapHandler({ liveAI: false })
  bodies.push((await call(disabled, makeReq({ body: { image: 'aGVsbG8=' } }))).body)
  // upstream error whose body echoes the key and raw text
  const echoing = liveHandler(
    fakeFetch(() => errorModel(401, `Invalid key ${SECRET_KEY}: ${RAW_FIREWORKS_ERROR}`)),
    { now: () => UNTIL - 1000 },
  )
  bodies.push((await call(echoing, makeReq({ body: { image: 'aGVsbG8=' } }))).body)
  // malformed request
  bodies.push((await call(echoing, makeReq({ body: '{not json' }))).body)
  for (const body of bodies) {
    assert.ok(body && typeof body === 'string')
    assert.ok(!body.includes(SECRET_KEY), 'key never in a response')
    assert.ok(!body.includes(RAW_FIREWORKS_ERROR), 'raw Fireworks text never in a response')
  }
})

test('origin check: cross-origin requests are rejected without calling Fireworks', async () => {
  const fetchImpl = fakeFetch(() => okModel(JSON.stringify(DEMO_READING)))
  const handler = liveHandler(fetchImpl, { now: () => UNTIL - 1000 })
  const evil = await call(
    handler,
    makeReq({
      body: { image: 'aGVsbG8=' },
      headers: { host: 'exit-b.vercel.app', origin: 'https://evil.example' },
    }),
  )
  assert.equal(evil.status, 403)
  assert.equal(evil.json.error.code, 'FORBIDDEN')
  assert.equal(fetchImpl.calls.length, 0)
  // same origin is fine
  const same = await call(
    handler,
    makeReq({
      body: { image: 'aGVsbG8=' },
      headers: { host: 'exit-b.vercel.app', origin: 'https://exit-b.vercel.app' },
    }),
  )
  assert.equal(same.status, 200)
  assert.equal(fetchImpl.calls.length, 1)
})

test('rate limit: best-effort 6 reads per IP in the window', async () => {
  const fetchImpl = fakeFetch(() => okModel(JSON.stringify(DEMO_READING)))
  const handler = liveHandler(fetchImpl, { now: () => UNTIL - 1000 })
  for (let i = 0; i < MAPREAD.rateLimit.maxReads; i++) {
    const res = await call(handler, makeReq({ body: { image: 'aGVsbG8=' } }))
    assert.equal(res.status, 200, `read ${i + 1}`)
  }
  const blocked = await call(handler, makeReq({ body: { image: 'aGVsbG8=' } }))
  assert.equal(blocked.status, 429)
  assert.equal(blocked.json.error.code, 'BUSY')
  assert.equal(fetchImpl.calls.length, MAPREAD.rateLimit.maxReads)
  // a different IP still gets through
  const other = await call(handler, makeReq({ body: { image: 'aGVsbG8=' }, headers: { 'x-forwarded-for': '10.0.0.9' } }))
  assert.equal(other.status, 200)
})

test('width / height: validated, passed as imageAspect, mock mode still works', async () => {
  const mockHandler = (body) =>
    createReadMapHandler({
      liveAI: true,
      env: { MAP_READER_MOCK: '1' },
      now: () => UNTIL - 1000,
    })
  // mock reading bbox is 800 x 770; with 1800 x 1200 (aspect 1.5) -> 44 x 28
  const withSize = await call(mockHandler(), makeReq({ body: { image: 'aGVsbG8=', width: 1800, height: 1200 } }))
  assert.equal(withSize.status, 200)
  assert.equal(withSize.json.mock, true)
  assert.equal(withSize.json.map.width, 44)
  assert.equal(withSize.json.map.height, 28)
  // no width / height: unchanged behaviour (44 x 40)
  const noSize = await call(mockHandler(), makeReq({ body: { image: 'aGVsbG8=' } }))
  assert.equal(noSize.status, 200)
  assert.equal(noSize.json.map.width, 44)
  assert.equal(noSize.json.map.height, 40)
  // bad dimensions are rejected
  for (const bad of [{ width: -1, height: 100 }, { width: 100, height: 0 }, { width: 'abc', height: 100 }, { width: 1e9, height: 100 }]) {
    const res = await call(mockHandler(), makeReq({ body: { image: 'aGVsbG8=', ...bad } }))
    assert.equal(res.status, 400, JSON.stringify(bad))
    assert.equal(res.json.error.code, 'BAD_REQUEST')
  }
})

test('server switches: DISABLED, 405 for other methods, body size limit kept', async () => {
  const disabled = createReadMapHandler({ liveAI: false })
  const status = await call(disabled, makeReq({ method: 'GET' }))
  assert.equal(status.json.available, false)
  assert.equal(status.json.reason, 'DISABLED')
  const post = await call(disabled, makeReq({ body: { image: 'aGVsbG8=' } }))
  assert.equal(post.status, 503)
  assert.equal(post.json.error.code, 'DISABLED')

  const put = await call(disabled, makeReq({ method: 'PUT' }))
  assert.equal(put.status, 405)
  assert.equal(put.headers.allow, 'GET, POST')

  const liveMock = createReadMapHandler({
    liveAI: true,
    env: { MAP_READER_MOCK: '1' },
    now: () => UNTIL - 1000,
  })
  const big = await call(liveMock, makeReq({ body: 'x'.repeat(MAPREAD.image.maxBodyBytes + 10) }))
  assert.equal(big.status, 413)
  assert.equal(big.json.error.code, 'TOO_LARGE')
})

test('liveAI is on: default status is available with a key, NO_KEY without one', async () => {
  assert.equal(MAPREAD.liveAI, true)
  const withKey = await call(
    createReadMapHandler({ env: { FIREWORKS_API_KEY: SECRET_KEY }, now: () => UNTIL - 1000 }),
    makeReq({ method: 'GET' }),
  )
  assert.equal(withKey.json.available, true)
  const noKey = await call(
    createReadMapHandler({ env: {}, now: () => UNTIL - 1000 }),
    makeReq({ method: 'GET' }),
  )
  assert.equal(noKey.json.available, false)
  assert.equal(noKey.json.reason, 'NO_KEY')
  const afterEnd = await call(
    createReadMapHandler({ env: { FIREWORKS_API_KEY: SECRET_KEY }, now: () => UNTIL }),
    makeReq({ method: 'GET' }),
  )
  assert.equal(afterEnd.json.available, false)
  assert.equal(afterEnd.json.reason, 'ENDED')
})

test('reader copy: Nexus Auto wording for the two-choice note and the editor line', () => {
  const S = MAPREAD.strings
  assert.equal(
    S.choiceNote,
    'READ WITH AI sends this photo to Fireworks, where Nexus Auto chooses a model to read it. Tracing on your device does not.',
  )
  assert.equal(S.aiNote, 'READ BY AI. CHECK THE EXITS BEFORE YOU PLAY.')
  assert.equal(
    S.aiNoteNexus('deepseek-v4p1-flash-1214-ultrafast'),
    'READ THROUGH NEXUS AUTO · deepseek-v4p1-flash-1214-ultrafast. CHECK THE EXITS BEFORE YOU PLAY.',
  )
})

test('reader copy: privacy wording now says tracing stays local and READ WITH AI sends to Fireworks', () => {
  assert.ok(!/never leaves this browser/i.test(TRACE.strings.intro))
  assert.ok(/stays in your browser/i.test(TRACE.strings.intro))
  assert.ok(/READ WITH AI/.test(TRACE.strings.intro) && /Fireworks/.test(TRACE.strings.intro) && /Nexus Auto/.test(TRACE.strings.intro))
  const how = ABOUT.strings.how.join(' ')
  assert.ok(!/photo never leaves the browser/i.test(how))
  assert.ok(/keeps the photo in your browser/i.test(how))
  assert.ok(/READ WITH AI/.test(how) && /Fireworks/.test(how) && /Nexus Auto/.test(how))
  assert.ok(!/switched off in this build/i.test(JSON.stringify(ABOUT.strings)))
  assert.ok(/Fireworks/.test(ABOUT.strings.built) && /Nexus Auto/.test(ABOUT.strings.built))
})
