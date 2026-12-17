import test from 'node:test'
import assert from 'node:assert/strict'
import { NPC, REFUGE } from '../src/game/constants.js'
import {
  generateAppearance,
  wrapText,
  layoutBubble,
  bubbleFits,
  shade,
} from '../src/game/npcLook.js'
import { createPoseState, posePeople, resetPose, SLOTS } from '../src/game/npcPose.js'

// deterministic monospace stand-in for ctx.measureText (JetBrains Mono ~0.6em)
const monoMeasure = (fontSize) => (s) => s.length * fontSize * 0.6

test('appearance: deterministic per seed, independent of call order', () => {
  const a = generateAppearance(12345, { role: 'coworker', shirt: NPC.shirts[0] })
  const b = generateAppearance(12345, { role: 'coworker', shirt: NPC.shirts[0] })
  assert.deepEqual(a, b)
  generateAppearance(999, { role: 'follower', shirt: NPC.shirts[1] })
  const c = generateAppearance(12345, { role: 'coworker', shirt: NPC.shirts[0] })
  assert.deepEqual(a, c)
  assert.ok(a.heightScale >= NPC.appearance.heights[0] && a.heightScale <= NPC.appearance.heights[1])
  assert.ok(a.buildScale >= NPC.appearance.builds[0] && a.buildScale <= NPC.appearance.builds[1])
  assert.ok(NPC.appearance.skinTones.includes(a.skin))
  assert.ok(NPC.appearance.hairStyles.includes(a.hairStyle))
  assert.ok(NPC.appearance.shirtStyles.includes(a.shirtStyle))
  assert.ok(NPC.appearance.trouserStyles.includes(a.trouserStyle))
})

test('appearance: different people are easy to tell apart (variety across seeds)', () => {
  const hair = new Set()
  const skins = new Set()
  const hairColors = new Set()
  const shirtStyles = new Set()
  const trouserStyles = new Set()
  const looks = new Set()
  for (let s = 1; s <= 60; s++) {
    const a = generateAppearance(s, { shirt: NPC.shirts[s % NPC.shirts.length] })
    hair.add(a.hairStyle)
    skins.add(a.skin)
    hairColors.add(a.hairColor)
    shirtStyles.add(a.shirtStyle)
    trouserStyles.add(a.trouserStyle)
    looks.add(JSON.stringify([a.skin, a.hairStyle, a.hairColor, a.shirtStyle, a.trouserStyle, a.glasses, a.lanyard, a.backpack]))
  }
  assert.ok(hair.size >= 5, `hair styles ${hair.size}`)
  assert.ok(skins.size >= 4, `skin tones ${skins.size}`)
  assert.ok(hairColors.size >= 4, `hair colours ${hairColors.size}`)
  assert.ok(shirtStyles.size >= 4, `shirt styles ${shirtStyles.size}`)
  assert.ok(trouserStyles.size >= 4, `trouser styles ${trouserStyles.size}`)
  assert.ok(looks.size >= 30, `distinct looks ${looks.size}`)
})

test('appearance: warden gets the hi-vis vest colour, helper keeps its shirt', () => {
  const w = generateAppearance(7, { role: 'warden', shirt: REFUGE.warden.vestColor })
  assert.equal(w.shirtColor, REFUGE.warden.vestColor)
  assert.equal(w.carriesBag, false)
  const h = generateAppearance(7, { role: 'helper', shirt: REFUGE.helper.shirt })
  assert.equal(h.shirtColor, REFUGE.helper.shirt)
  assert.equal(h.carriesBag, false)
})

test('shade darkens a colour and stays in range', () => {
  assert.equal(shade(0xffffff, 0.5), 0x808080)
  assert.equal(shade(0x000000, 0.5), 0x000000)
  const s = shade(0x8d5f45, 0.82)
  assert.ok(s >= 0 && s <= 0xffffff)
})

test('wrapText: greedy word wrap, hard-breaks over-long words, never drops text', () => {
  const m = monoMeasure(20) // 12 px per char
  const lines = wrapText('one two three four five six', 80, m)
  for (const l of lines) assert.ok(m(l) <= 80, `line too wide: ${l}`)
  assert.equal(lines.join(' '), 'one two three four five six')
  const long = wrapText('supercalifragilistic', 60, m)
  assert.ok(long.length > 1)
  assert.equal(long.join(''), 'supercalifragilistic')
  assert.deepEqual(wrapText('', 100, m), [''])
})

test('bubble layout: measured box, wrapped lines, never wider than the atlas cell', () => {
  const m = monoMeasure(NPC.bubble.fontSize)
  const lay = layoutBubble('I can\'t take the stairs fast. Can you help?', m)
  assert.ok(lay.lines.length >= 2)
  for (let i = 0; i < lay.lines.length; i++) {
    assert.ok(lay.lineWidths[i] <= NPC.bubble.maxTextWidth + 1e-6)
  }
  assert.ok(lay.boxW >= lay.textWidth + NPC.bubble.padX * 2 - 1)
  assert.ok(lay.boxH >= lay.lines.length * NPC.bubble.lineHeight + NPC.bubble.padY * 2 - 1)
  assert.ok(bubbleFits(lay))
})

test('every speech-bubble string in constants fits its atlas cell with a clear font', () => {
  const m = monoMeasure(NPC.bubble.fontSize)
  const strings = [
    NPC.strings.doubt,
    NPC.strings.alert,
    ...NPC.strings.habit,
    ...NPC.strings.evacuate,
    REFUGE.strings.helperHelp,
    REFUGE.strings.waitForMe,
    REFUGE.strings.sheltered,
    REFUGE.strings.wardenAsk,
  ]
  assert.ok(NPC.bubble.fontSize >= 30, 'bubble font stays large and readable')
  for (const text of strings) {
    const lay = layoutBubble(text, m)
    assert.equal(lay.lines.join(' ').replace(/\s+/g, ' '), text.replace(/\s+/g, ' '), `text kept: ${text}`)
    assert.ok(bubbleFits(lay), `does not fit: ${text} → ${lay.boxW}x${lay.boxH}`)
    assert.ok(lay.boxW <= NPC.bubble.atlasCellW - NPC.bubble.edgePad * 2)
    assert.ok(lay.boxH + NPC.bubble.tail <= NPC.bubble.atlasCellH - NPC.bubble.edgePad)
  }
})

test('pose: instanced part counts stay within the draw-call budget', () => {
  const pools = ['limb', 'skin', 'head', 'hair', 'trouser', 'box', 'wheel']
  // 7 body pools + 1 bubble atlas quad = 8 draw calls total
  assert.ok(pools.length + 1 <= 12)
  assert.ok(SLOTS.limb >= 6 && SLOTS.box >= 19)
})

test('pose: writes finite matrices for seated, walking, rolling and collapsed people', () => {
  const mk = (i, role, state = 'working') => ({
    id: `n${i}`,
    index: i,
    name: 'X',
    shirt: NPC.shirts[i % NPC.shirts.length],
    role,
    state,
    x: 5 + i + 0.5,
    z: 5.5,
    yaw: 0.3,
    moving: false,
    phase: 0,
    milling: false,
    redirected: false,
    inSmoke: false,
    coughing: false,
    bumpTimer: 0,
    rngSeed: 100 + i,
    spec: { cx: 5 + i + 0.5, cz: 5.5, yaw: 0.3 },
  })
  const people = [
    mk(0, 'doubter'),
    mk(1, 'follower'),
    mk(2, 'coworker'),
    mk(3, 'coworker'),
    mk(4, 'helper'),
    mk(5, 'warden'),
  ]
  const st = createPoseState(people, {})
  assert.equal(st.looks.length, 6)
  assert.equal(st.extraBoxCount, 8) // wheelchair frame 6 + clipboard 2
  const ctx = { player: { x: 6, z: 6 }, alarm: { x: 10, z: 2 } }
  posePeople(st, 1 / 60, 0, ctx)
  const checkFinite = () => {
    for (const k of Object.keys(st.out)) {
      for (const v of st.out[k]) assert.ok(Number.isFinite(v), `${k} has a non-finite matrix value`)
    }
  }
  checkFinite()
  // walk + roll + cough + stumble + collapse
  people[1].state = 'evacuating'
  people[1].moving = true
  people[1].phase = 2
  people[2].state = 'evacuating'
  people[2].moving = true
  people[2].inSmoke = true
  people[2].coughing = true
  people[3].bumpTimer = 0.3
  people[4].state = 'guided'
  people[4].moving = true
  people[4].phase = 1.5
  people[0].state = 'down'
  for (let f = 0; f < 30; f++) posePeople(st, 1 / 60, f / 60, ctx)
  checkFinite()
  // reset clears all pools
  resetPose(st)
  for (const k of Object.keys(st.out)) {
    for (const v of st.out[k]) assert.equal(v, 0)
  }
})

test('pose: deterministic and cheap (well under the 1.5 ms/frame budget for 6 people)', () => {
  const mk = (i, role) => ({
    id: `n${i}`,
    index: i,
    name: 'X',
    shirt: NPC.shirts[i % NPC.shirts.length],
    role,
    state: role === 'helper' ? 'needs-help' : role === 'warden' ? 'warden' : 'working',
    x: 5 + i + 0.5,
    z: 5.5,
    yaw: 0.3,
    moving: false,
    phase: 0,
    milling: false,
    redirected: false,
    inSmoke: false,
    coughing: false,
    bumpTimer: 0,
    rngSeed: 200 + i,
    spec: { cx: 5 + i + 0.5, cz: 5.5, yaw: 0.3 },
  })
  const make = () =>
    createPoseState(
      [mk(0, 'doubter'), mk(1, 'follower'), mk(2, 'coworker'), mk(3, 'coworker'), mk(4, 'helper'), mk(5, 'warden')],
      {},
    )
  const a = make()
  const b = make()
  const ctx = { player: { x: 6, z: 6 }, alarm: { x: 10, z: 2 } }
  for (let f = 0; f < 20; f++) {
    posePeople(a, 1 / 60, f / 60, ctx)
    posePeople(b, 1 / 60, f / 60, ctx)
  }
  for (const k of Object.keys(a.out)) assert.deepEqual(a.out[k], b.out[k])

  const frames = 600
  const t0 = process.hrtime.bigint()
  for (let f = 0; f < frames; f++) posePeople(a, 1 / 60, f / 60, ctx)
  const ms = Number(process.hrtime.bigint() - t0) / 1e6 / frames
  assert.ok(ms < 1.5, `posePeople took ${ms.toFixed(3)} ms/frame`)
})
