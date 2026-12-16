// Node tests for the PERF tunables (polish stage 4): quality probe thresholds,
// overlay settings and error/WebGL card strings.

import test from 'node:test'
import assert from 'node:assert/strict'
import { PERF, LOOK } from '../src/game/constants.js'

test('perf: quality probe settings are sane', () => {
  assert.ok(PERF.qualityStorageKey.length > 0)
  assert.equal(PERF.probe.seconds, 3)
  assert.ok(PERF.probe.highMaxMs < PERF.probe.mediumMaxMs)
  assert.ok(PERF.probe.highMaxMs >= 14 && PERF.probe.mediumMaxMs <= 40)
  assert.ok(PERF.preloadDelayMs > 0 && PERF.preloadDelayMs < 5000)
})

test('perf: F3 overlay + error card strings exist', () => {
  assert.equal(PERF.overlay.key, 'F3')
  assert.ok(PERF.overlay.updateHz > 0 && PERF.overlay.updateHz <= 10)
  assert.equal(PERF.strings.errorTitle, 'SOMETHING WENT WRONG.')
  assert.equal(PERF.strings.errorBody, 'RELOAD OR TRY A SAMPLE BUILDING.')
  assert.ok(PERF.strings.webglTitle && PERF.strings.webglBody)
  assert.ok(PERF.strings.fps && PERF.strings.frame && PERF.strings.calls && PERF.strings.quality && PERF.strings.npcs)
})

test('perf: remembered quality levels are valid presets', () => {
  assert.ok(LOOK.post.order.includes('high'))
  assert.ok(LOOK.post.order.includes('medium'))
  assert.ok(LOOK.post.order.includes('low'))
  assert.equal(LOOK.post.autoDrop.enabled, true, 'existing auto-drop kept')
})
