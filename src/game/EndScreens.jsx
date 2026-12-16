import { useEffect, useRef } from 'react'
import { ANALYSIS, DEBRIEF, HUD, LIFT, OUTSIDE, RESULT } from './constants.js'

// All colours, sizes and timings arrive as CSS custom properties from RESULT.
const briefingVars = {
  '--res-font-mono': HUD.fonts.mono,
  '--res-briefing-bg': RESULT.colors.briefingBackdrop,
  '--res-briefing-line1': RESULT.colors.briefingLine1,
  '--res-briefing-line2': RESULT.colors.briefingLine2,
  '--res-briefing-floor': RESULT.colors.briefingFloor,
  '--res-briefing-hint': RESULT.colors.briefingHint,
  '--res-red': RESULT.colors.red,
  '--res-briefing-fade': `${RESULT.briefing.lineFade}s`,
  '--res-briefing-line-delay': `${RESULT.briefing.lineDelay}s`,
  '--res-briefing-floor-delay': `${RESULT.briefing.lineDelay + RESULT.briefing.floorDelay}s`,
  '--res-line1-size': `${RESULT.layout.briefingLine1Size}px`,
  '--res-line2-size': `${RESULT.layout.briefingLine2Size}px`,
  '--res-floor-size': `${RESULT.layout.briefingFloorSize}px`,
  '--res-hint-size': `${RESULT.layout.briefingHintSize}px`,
}

const resultVars = {
  '--res-font-mono': HUD.fonts.mono,
  '--res-font-numbers': HUD.fonts.numbers,
  '--res-backdrop': RESULT.colors.backdrop,
  '--res-panel': RESULT.colors.panel,
  '--res-border': RESULT.colors.border,
  '--res-bracket-color': RESULT.colors.bracket,
  '--res-steel': RESULT.colors.steel,
  '--res-steel-dim': RESULT.colors.steelDim,
  '--res-steel-faint': RESULT.colors.steelFaint,
  '--res-steel-bg': RESULT.colors.steelBg,
  '--res-steel-bg-hover': RESULT.colors.steelBgHover,
  '--res-steel-hover': RESULT.colors.steelHover,
  '--res-green': RESULT.colors.green,
  '--res-green-glow': RESULT.colors.greenGlow,
  '--res-green-dim': RESULT.colors.greenDim,
  '--res-green-bg': RESULT.colors.greenBg,
  '--res-green-bg-hover': RESULT.colors.greenBgHover,
  '--res-green-hover': RESULT.colors.greenHover,
  '--res-red': RESULT.colors.red,
  '--res-red-glow': RESULT.colors.redGlow,
  '--res-shadow': RESULT.colors.shadow,
  '--hud-notch': `${RESULT.layout.notch}px`,
  '--res-panel-w': `${RESULT.layout.panelWidth}px`,
  '--res-panel-pad': `${RESULT.layout.panelPad}px`,
  '--res-bracket': `${RESULT.layout.bracket}px`,
  '--res-bracket-inset': `${RESULT.layout.bracketInset}px`,
  '--res-headline-size': `${RESULT.layout.headlineSize}px`,
  '--res-reason-size': `${RESULT.layout.reasonSize}px`,
  '--res-stat-label-size': `${RESULT.layout.statLabelSize}px`,
  '--res-stat-value-size': `${RESULT.layout.statValueSize}px`,
  '--res-button-size': `${RESULT.layout.buttonSize}px`,
  '--res-key-size': `${RESULT.layout.keySize}px`,
  '--res-fade-in': `${RESULT.motion.fadeIn}s`,
}

/**
 * Opening overlay (~3 s): two lines fading in one by one with the floor label.
 * The game loop freezes the sims and timer until it clears or is skipped.
 */
export function Briefing({
  floorLabel,
  seatLabel = null,
  criticalLine = null,
  sameSeatNote = null,
  criticalMode = false,
  onToggleBlockMode = null,
}) {
  return (
    <div className="briefing" style={briefingVars} role="status" aria-live="polite">
      <p className="briefing-line is-first">{RESULT.briefing.lines[0]}</p>
      <p className="briefing-line is-second">{RESULT.briefing.lines[1]}</p>
      <div className="briefing-floor">{floorLabel}</div>
      {seatLabel && <div className="briefing-floor briefing-seat">{seatLabel}</div>}
      {criticalLine && <div className="briefing-critical">{criticalLine}</div>}
      {sameSeatNote && <div className="briefing-block-note">{sameSeatNote}</div>}
      {onToggleBlockMode && (
        <button
          type="button"
          className={`briefing-block-toggle${criticalMode ? ' is-on' : ''}`}
          aria-pressed={criticalMode}
          onClick={(e) => {
            e.stopPropagation()
            onToggleBlockMode()
          }}
        >
          {ANALYSIS.blockMode.toggleLabel}
        </button>
      )}
      <div className="briefing-skip" aria-hidden="true">
        {RESULT.briefing.skipHint}
      </div>
    </div>
  )
}

function reasonText(result) {
  switch (result.endReason) {
    case 'reached-exit':
      return RESULT.reasons.reachedExit(result.exitId)
    case 'reached-assembly':
      return OUTSIDE.strings.reasonAssembly
    case 're-entered':
      return OUTSIDE.strings.reasonReEntered
    case 'lift':
      return LIFT.strings.reason
    case 'burned':
      return RESULT.reasons.burned
    case 'no-breath':
      return RESULT.reasons.noBreath
    case 'time-up':
      return RESULT.reasons.timeUp
    default:
      return ''
  }
}

/**
 * End-of-round overlay over the frozen last frame: headline, one reason line,
 * three stats (time taken, breath left, seconds in smoke) and two buttons.
 */
export function ResultScreen({ result, onPlayAgain, onBackToMenu, onSeeDebrief }) {
  const playRef = useRef(null)
  useEffect(() => {
    playRef.current?.focus()
  }, [])

  const won = result.status === 'won'
  const stats = [
    { label: RESULT.stats.time, value: RESULT.stats.formatTime(result.timeTaken) },
    { label: RESULT.stats.breath, value: RESULT.stats.formatBreath(result.breathLeft) },
    { label: RESULT.stats.smoke, value: RESULT.stats.formatSeconds(result.secondsInSmoke) },
  ]

  return (
    <div
      className="result-overlay"
      style={resultVars}
      role="dialog"
      aria-modal="true"
      aria-labelledby="result-headline"
    >
      <div className="result-panel notched">
        <span className="result-tick tl" aria-hidden="true" />
        <span className="result-tick tr" aria-hidden="true" />
        <span className="result-tick bl" aria-hidden="true" />
        <span className="result-tick br" aria-hidden="true" />

        <div
          className={`result-headline ${won ? 'is-won' : 'is-lost'}`}
          id="result-headline"
        >
          {won ? RESULT.headline.won : RESULT.headline.lost}
        </div>
        <p className="result-reason">{reasonText(result)}</p>

        <dl className="result-stats">
          {stats.map((stat) => (
            <div className="result-stat" key={stat.label}>
              <dt className="result-stat-label">{stat.label}</dt>
              <dd className="result-stat-value">{stat.value}</dd>
            </div>
          ))}
        </dl>

        <div className="result-actions">
          <button
            ref={playRef}
            type="button"
            className="result-btn is-primary"
            onClick={onPlayAgain}
          >
            <span>{RESULT.buttons.playAgain}</span>
            <span className="result-btn-key">{RESULT.keys.playAgain}</span>
          </button>
          <button type="button" className="result-btn" onClick={onSeeDebrief}>
            <span>{DEBRIEF.strings.seeDebrief}</span>
            <span className="result-btn-key">{DEBRIEF.strings.keySeeDebrief}</span>
          </button>
          <button type="button" className="result-btn" onClick={onBackToMenu}>
            <span>{RESULT.buttons.backToMenu}</span>
            <span className="result-btn-key">{RESULT.keys.backToMenu}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
