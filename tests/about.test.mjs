// Node tests for the About page content (polish stage 3): every rule carries
// a plain, non-tracking source link and the required sections exist.

import test from 'node:test'
import assert from 'node:assert/strict'
import { ABOUT } from '../src/game/constants.js'

test('about: required sections and copy exist', () => {
  const S = ABOUT.strings
  assert.ok(S.title && S.kicker)
  assert.ok(S.whyTitle && S.why.length >= 1)
  assert.ok(S.rulesTitle && S.rules.length >= 5)
  assert.ok(S.howTitle && S.how.some((h) => /NOT a validated fire simulation/i.test(h)))
  assert.ok(S.how.some((h) => /traced by you/i.test(h)))
  assert.ok(S.how.some((h) => /usual exit/i.test(h)))
  assert.ok(/Claude Code/.test(S.built) && /Fireworks Nexus/.test(S.built))
  assert.ok(S.teachersTitle && /safety officers and teachers/i.test(S.teachersTitle))
  assert.ok(S.credits.some((c) => /Poly Haven/.test(c)) && S.credits.some((c) => /Font/.test(c)))
})

test('about: every rule cites a plain https source (no tracking parameters)', () => {
  for (const r of ABOUT.strings.rules) {
    assert.ok(r.rule && r.text, 'rule has text')
    assert.ok(r.source?.name && r.source?.url, `rule "${r.rule}" has a source`)
    const url = new URL(r.source.url)
    assert.equal(url.protocol, 'https:')
    assert.equal(url.search, '', 'no query / tracking parameters')
    assert.ok(!/utm_|redirect|click|track/i.test(r.source.url), 'plain link')
    assert.ok(!/^https?:\/\//.test(r.source.name), 'link text is plain, not a URL')
  }
})

test('about: verified facts are present and no unverified India NBC numbers', () => {
  const all = JSON.stringify(ABOUT.strings)
  assert.ok(/Smoke and toxic gases kill more people than flames/i.test(all))
  assert.ok(/five minutes/i.test(all) && /flashover/i.test(all))
  assert.ok(/three minutes/i.test(all))
  assert.ok(/back of your hand/i.test(all))
  assert.ok(/Never use elevators/i.test(all))
  assert.ok(/assembly area/i.test(all))
  assert.ok(!/National Building Code|NBC 2016|\d+\s?metres?\s+travel distance/i.test(all))
  // dropped candidate: KidsHealth front-door pretend-blocked was not on the page
  assert.ok(!/front door/i.test(all))
})
