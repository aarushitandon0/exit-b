// Node tests for the single source of truth for safety rules (src/data/rules.js)
// and the awareness content (src/data/awareness.js).

import test from 'node:test'
import assert from 'node:assert/strict'
import { RULES, RULES_BY_ID } from '../src/data/rules.js'
import { AWARENESS } from '../src/data/awareness.js'
import { ABOUT, DEBRIEF } from '../src/game/constants.js'

const REQUIRED_RULE_IDS = [
  'crouch',
  'door',
  'closeDoors',
  'lift',
  'warn',
  'belongings',
  'twoWays',
  'signs',
  'help',
  'assembly',
  'lights', // realism V1: floor strips + emergency lights
]

test('rules: every rule has all fields, unique ids, plain https source', () => {
  assert.ok(Array.isArray(RULES) && RULES.length >= REQUIRED_RULE_IDS.length)
  const ids = new Set()
  for (const rule of RULES) {
    assert.ok(rule.id && typeof rule.id === 'string', 'id')
    assert.ok(!ids.has(rule.id), `duplicate rule id "${rule.id}"`)
    ids.add(rule.id)
    assert.ok(rule.title && rule.title.length <= 30, `short title for ${rule.id}`)
    assert.ok(rule.short && rule.short.length <= 14, `short chip for ${rule.id}`)
    assert.ok(rule.why && rule.why.length <= 90, `one-line why for ${rule.id}`)
    assert.ok(rule.icon && typeof rule.icon === 'string', `icon key for ${rule.id}`)
    assert.ok(rule.practisedIn && typeof rule.practisedIn === 'string', `practisedIn for ${rule.id}`)
    assert.ok(rule.about && rule.about.length > rule.why.length, `about text for ${rule.id}`)
    assert.ok(rule.source?.name && rule.source?.url, `source for ${rule.id}`)
    const url = new URL(rule.source.url)
    assert.equal(url.protocol, 'https:')
    assert.equal(url.search, '', 'no query / tracking parameters')
    assert.ok(!/utm_|redirect|click|track/i.test(rule.source.url), 'plain link')
  }
  for (const id of REQUIRED_RULE_IDS) {
    assert.ok(RULES_BY_ID[id], `required rule "${id}" exists`)
  }
  // dropped: no reliable source clearly supports "cover your nose and mouth"
  assert.ok(!RULES.some((r) => /nose and mouth|cover your (nose|mouth)/i.test(r.title + ' ' + r.why)))
})

test('rules: every rule id referenced by the debrief checklist exists and supplies its why', () => {
  const items = Object.entries(DEBRIEF.strings.checklist.items)
  assert.ok(items.length >= 13)
  for (const [key, item] of items) {
    assert.ok(item.ruleId, `checklist item "${key}" has a ruleId`)
    const rule = RULES_BY_ID[item.ruleId]
    assert.ok(rule, `checklist item "${key}" references existing rule "${item.ruleId}"`)
    assert.equal(item.why, rule.why, `checklist item "${key}" why comes from rule "${item.ruleId}"`)
  }
})

test('rules: About page rule list is derived from the same array', () => {
  assert.equal(ABOUT.strings.rules.length, RULES.length)
  ABOUT.strings.rules.forEach((entry, i) => {
    assert.equal(entry.rule, RULES[i].title)
    assert.equal(entry.text, RULES[i].about)
    assert.equal(entry.source.url, RULES[i].source.url)
  })
})

test('awareness: four places with 5-6 do/don\'t items and plain https sources', () => {
  assert.deepEqual(
    AWARENESS.tabs.map((t) => t.label),
    ['Home', 'School', 'Hostel', 'Mall'],
  )
  for (const tab of AWARENESS.tabs) {
    assert.ok(tab.items.length >= 5 && tab.items.length <= 6, `${tab.label} has 5-6 items`)
    for (const item of tab.items) {
      assert.ok(item.kind === 'do' || item.kind === 'dont', 'kind is do/dont')
      assert.ok(item.text && item.text.length <= 120, 'short item text')
    }
  }
  assert.ok(AWARENESS.sources.length >= 4)
  for (const src of AWARENESS.sources) {
    assert.ok(src.name && src.url)
    const url = new URL(src.url)
    assert.equal(url.protocol, 'https:')
    assert.equal(url.search, '', 'no query / tracking parameters')
    assert.ok(!/utm_|redirect|click|track/i.test(src.url), 'plain link')
  }
})
