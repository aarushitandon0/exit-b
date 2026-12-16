import { useEffect } from 'react'
import { HUD, HOWTO } from './constants.js'

const vars = {
  '--ht-font-mono': HUD.fonts.mono,
  '--ht-font-numbers': HUD.fonts.numbers,
  '--ht-backdrop': HOWTO.colors.backdrop,
  '--ht-panel': HOWTO.colors.panel,
  '--ht-border': HOWTO.colors.border,
  '--ht-hairline': HOWTO.colors.hairline,
  '--ht-bracket': HOWTO.colors.bracket,
  '--ht-steel': HOWTO.colors.steel,
  '--ht-steel-dim': HOWTO.colors.steelDim,
  '--ht-steel-faint': HOWTO.colors.steelFaint,
  '--ht-key-text': HOWTO.colors.keyText,
  '--ht-key-bg': HOWTO.colors.keyBg,
  '--ht-key-border': HOWTO.colors.keyBorder,
  '--ht-green': HOWTO.colors.green,
  '--ht-amber': HOWTO.colors.amber,
  '--ht-max-w': `${HOWTO.layout.maxWidth}px`,
  '--ht-pad': `${HOWTO.layout.pad}px`,
  '--ht-gap': `${HOWTO.layout.gap}px`,
  '--ht-bracket-len': `${HOWTO.layout.bracket}px`,
  '--ht-bracket-inset': `${HOWTO.layout.bracketInset}px`,
  '--ht-title-size': `${HOWTO.layout.titleSize}px`,
  '--ht-kicker-size': `${HOWTO.layout.kickerSize}px`,
  '--ht-section-size': `${HOWTO.layout.sectionSize}px`,
  '--ht-body-size': `${HOWTO.layout.bodySize}px`,
  '--ht-small-size': `${HOWTO.layout.smallSize}px`,
  '--ht-rule-size': `${HOWTO.layout.ruleSize}px`,
  '--ht-key-size': `${HOWTO.layout.keySize}px`,
  '--ht-key-h': `${HOWTO.layout.keyHeight}px`,
}

function isTouchOnly() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  try {
    return (
      window.matchMedia('(hover: none) and (pointer: coarse)').matches &&
      !window.matchMedia('(any-pointer: fine)').matches
    )
  } catch {
    return false
  }
}

/**
 * HOW TO PLAY card: controls, the three golden rules and a touch-only note.
 * Shown once before the first round, from the pause panel, and with ? while
 * paused / in the briefing. Any key or click closes it; never shown mid-round.
 */
export default function HowToPlay({ onClose, firstTime = false }) {
  const S = HOWTO.strings
  const touchOnly = isTouchOnly()

  useEffect(() => {
    const onKey = (e) => {
      if (e.repeat) return
      e.preventDefault()
      e.stopPropagation()
      onClose?.()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
    // (capture + stopPropagation: the closing key never reaches the game)
  }, [onClose])

  return (
    <div
      className="howto-overlay"
      style={vars}
      role="dialog"
      aria-modal="true"
      aria-labelledby="howto-title"
      onClick={(e) => {
        e.preventDefault()
        onClose?.()
      }}
    >
      <div className="howto-card notched">
        <span className="howto-tick tl" aria-hidden="true" />
        <span className="howto-tick tr" aria-hidden="true" />
        <span className="howto-tick bl" aria-hidden="true" />
        <span className="howto-tick br" aria-hidden="true" />

        <div className="howto-kicker">{S.kicker}</div>
        <h2 className="howto-title" id="howto-title">
          {S.title}
        </h2>
        <p className="howto-goal">{S.goal}</p>

        <div className="howto-cols">
          <section className="howto-controls">
            <h3 className="howto-section-title">{S.controlsTitle}</h3>
            <ul className="howto-list">
              {S.controls.map((c) => (
                <li className="howto-row" key={c.label}>
                  <span className="howto-keys">
                    {c.keys.map((k) => (
                      <kbd className="howto-key" key={k}>
                        {k}
                      </kbd>
                    ))}
                  </span>
                  <span className="howto-label">{c.label}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="howto-rules">
            <h3 className="howto-section-title">{S.rulesTitle}</h3>
            <ol className="howto-rule-list">
              {S.rules.map((rule, i) => (
                <li className="howto-rule" key={rule}>
                  <span className="howto-rule-num">{String(i + 1).padStart(2, '0')}</span>
                  <span>{rule}</span>
                </li>
              ))}
            </ol>
            {touchOnly && <p className="howto-touch">{S.touchNote}</p>}
          </section>
        </div>

        <div className="howto-foot">
          <span className="howto-hint">{firstTime ? S.skipHint : S.closeHint}</span>
          <button type="button" className="howto-close">
            {firstTime ? S.skipHint : S.closeHint}
          </button>
        </div>
      </div>
    </div>
  )
}
