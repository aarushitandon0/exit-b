import { useEffect, useRef, useState } from 'react'
import { HUD, REFUGE } from './constants.js'

// All colours, sizes and strings arrive from REFUGE (constants.js).
const vars = {
  '--rc-font-mono': HUD.fonts.mono,
  '--rc-font-numbers': HUD.fonts.numbers,
  '--rc-backdrop': REFUGE.colors.backdrop,
  '--rc-panel': REFUGE.colors.panel,
  '--rc-border': REFUGE.colors.border,
  '--rc-steel': REFUGE.colors.steel,
  '--rc-steel-dim': REFUGE.colors.steelDim,
  '--rc-steel-faint': REFUGE.colors.steelFaint,
  '--rc-green': REFUGE.colors.green,
  '--rc-green-bg': REFUGE.colors.greenBg,
  '--rc-green-bg-hover': REFUGE.colors.greenBgHover,
  '--rc-amber': REFUGE.colors.amber,
  '--rc-red': REFUGE.colors.red,
  '--rc-ink': REFUGE.colors.ink,
  '--hud-notch': `${REFUGE.layout.notch}px`,
  '--rc-panel-w': `${REFUGE.layout.panelWidth}px`,
  '--rc-panel-pad': `${REFUGE.layout.panelPad}px`,
  '--rc-bracket': `${REFUGE.layout.bracket}px`,
  '--rc-bracket-inset': `${REFUGE.layout.bracketInset}px`,
  '--rc-kicker-size': `${REFUGE.layout.kickerSize}px`,
  '--rc-title-size': `${REFUGE.layout.titleSize}px`,
  '--rc-body-size': `${REFUGE.layout.bodySize}px`,
  '--rc-small-size': `${REFUGE.layout.smallSize}px`,
  '--rc-row-size': `${REFUGE.layout.rowSize}px`,
  '--rc-option-size': `${REFUGE.layout.optionSize}px`,
  '--rc-button-size': `${REFUGE.layout.buttonSize}px`,
  '--rc-fade-in': `${REFUGE.layout.fadeIn}s`,
}

/**
 * Floor-warden roll call shown before the result screen on a win when at
 * least one coworker is not SAFE. Lists every coworker with a checkbox; each
 * checked name gets a WHERE? choice (AREA OF REFUGE / A DESK INSIDE / THE
 * BLOCKED EXIT / I DON'T KNOW). The player may submit, see the warden's line
 * and resubmit once if wrong. onSubmit({ selected, where }) returns
 * { correct, partial, attempt, final }; onDone fires after the final line.
 */
export default function RollCall({ people, onSubmit, onDone }) {
  const RC = REFUGE.strings.rollCall
  const [checked, setChecked] = useState({})
  const [where, setWhere] = useState({})
  const [attempt, setAttempt] = useState(0)
  const [feedback, setFeedback] = useState(null)
  const [locked, setLocked] = useState(false)
  const timerRef = useRef(0)

  useEffect(() => {
    return () => window.clearTimeout(timerRef.current)
  }, [])

  const toggle = (id) => {
    if (locked) return
    setChecked((prev) => ({ ...prev, [id]: !prev[id] }))
  }
  const chooseWhere = (id, option) => {
    if (locked) return
    setWhere((prev) => ({ ...prev, [id]: option }))
  }

  const submit = (e) => {
    e.preventDefault()
    if (locked) return
    const selected = people.filter((p) => checked[p.id]).map((p) => p.id)
    const whereSel = {}
    for (const id of selected) {
      if (where[id]) whereSel[id] = where[id]
    }
    const res = onSubmit?.({ selected, where: whereSel })
    if (!res) return
    setAttempt(res.attempt)
    setFeedback({ correct: res.correct, line: res.correct ? RC.thank : RC.retry })
    if (res.final) {
      setLocked(true)
      window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => {
        onDone?.()
      }, REFUGE.rollCall.lineSeconds * 1000)
    }
  }

  const checkedCount = people.filter((p) => checked[p.id]).length

  return (
    <div
      className="rollcall-overlay"
      style={vars}
      role="dialog"
      aria-modal="true"
      aria-labelledby="rollcall-title"
    >
      <form className="rollcall-panel notched" onSubmit={submit}>
        <span className="rollcall-tick tl" aria-hidden="true" />
        <span className="rollcall-tick tr" aria-hidden="true" />
        <span className="rollcall-tick bl" aria-hidden="true" />
        <span className="rollcall-tick br" aria-hidden="true" />

        <div className="rollcall-kicker">{RC.kicker}</div>
        <h2 className="rollcall-title" id="rollcall-title">
          {RC.title}
        </h2>
        <p className="rollcall-subtitle">{RC.subtitle}</p>
        <div className="rollcall-count">{RC.missingCount(checkedCount)}</div>

        <ul className="rollcall-list">
          {people.map((p) => {
            const isChecked = Boolean(checked[p.id])
            return (
              <li className={`rollcall-row${isChecked ? ' is-checked' : ''}`} key={p.id}>
                <label className="rollcall-check">
                  <input
                    type="checkbox"
                    checked={isChecked}
                    disabled={locked}
                    onChange={() => toggle(p.id)}
                  />
                  <span className="rollcall-box" aria-hidden="true" />
                  <span className="rollcall-name">{p.name}</span>
                </label>
                {isChecked && (
                  <fieldset className="rollcall-where" disabled={locked}>
                    <legend className="rollcall-where-label">{RC.where}</legend>
                    <div className="rollcall-options">
                      {REFUGE.rollCall.options.map((option) => (
                        <label className="rollcall-option" key={option}>
                          <input
                            type="radio"
                            name={`where-${p.id}`}
                            checked={where[p.id] === option}
                            onChange={() => chooseWhere(p.id, option)}
                          />
                          <span>{RC.options[option]}</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                )}
              </li>
            )
          })}
        </ul>

        <div className="rollcall-foot">
          <button type="submit" className="rollcall-btn is-primary" disabled={locked}>
            {attempt > 0 && !feedback?.correct ? RC.resubmit : RC.submit}
          </button>
          <div
            className={`rollcall-line${feedback ? (feedback.correct ? ' is-correct' : ' is-retry') : ''}`}
            role="status"
            aria-live="polite"
          >
            {feedback ? `“${feedback.line}” — ${REFUGE.strings.wardenName}` : ''}
          </div>
        </div>
      </form>
    </div>
  )
}
