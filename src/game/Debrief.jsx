import { useCallback, useEffect, useRef, useState } from 'react'
import { ANALYSIS, DEBRIEF, HUD, REALISM } from './constants.js'
import { buildDebriefScene, drawDebriefFrame, renderShareCard } from './debriefDraw.js'
import HeatMap from './HeatMap.jsx'

// All colours, sizes and timings arrive as CSS custom properties from DEBRIEF.
const debriefVars = {
  '--db-font-mono': HUD.fonts.mono,
  '--db-font-numbers': HUD.fonts.numbers,
  '--db-backdrop': DEBRIEF.colors.backdrop,
  '--db-panel': DEBRIEF.colors.panel,
  '--db-panel-alt': DEBRIEF.colors.panelAlt,
  '--db-border': DEBRIEF.colors.border,
  '--db-hairline': DEBRIEF.colors.hairline,
  '--db-bracket': DEBRIEF.colors.bracket,
  '--db-steel': DEBRIEF.colors.steel,
  '--db-steel-dim': DEBRIEF.colors.steelDim,
  '--db-steel-faint': DEBRIEF.colors.steelFaint,
  '--db-steel-bg': DEBRIEF.colors.steelBg,
  '--db-steel-bg-hover': DEBRIEF.colors.steelBgHover,
  '--db-steel-hover': DEBRIEF.colors.steelHover,
  '--db-green': DEBRIEF.colors.green,
  '--db-green-dim': DEBRIEF.colors.greenDim,
  '--db-green-bg': DEBRIEF.colors.greenBg,
  '--db-green-bg-hover': DEBRIEF.colors.greenBgHover,
  '--db-green-hover': DEBRIEF.colors.greenHover,
  '--db-red': DEBRIEF.colors.red,
  '--db-red-dim': DEBRIEF.colors.redDim,
  '--db-amber': DEBRIEF.colors.amber,
  '--db-fire': DEBRIEF.colors.fire,
  '--db-bar-track': DEBRIEF.colors.barTrack,
  '--db-bar-fill': DEBRIEF.colors.barFill,
  '--db-bar-fill-won': DEBRIEF.colors.barFillWon,
  '--db-max-w': `${DEBRIEF.layout.maxWidth}px`,
  '--db-pad': `${DEBRIEF.layout.pad}px`,
  '--db-gap': `${DEBRIEF.layout.gap}px`,
  '--db-panel-pad': `${DEBRIEF.layout.panelPad}px`,
  '--db-bracket-len': `${DEBRIEF.layout.bracket}px`,
  '--db-bracket-inset': `${DEBRIEF.layout.bracketInset}px`,
  '--hud-notch': `${DEBRIEF.layout.notch}px`,
  '--db-kicker-size': `${DEBRIEF.layout.kickerSize}`,
  '--db-title-size': `${DEBRIEF.layout.titleSize}`,
  '--db-headline-size': `${DEBRIEF.layout.headlineSize}`,
  '--db-reason-size': `${DEBRIEF.layout.reasonSize}`,
  '--db-score-size': `${DEBRIEF.layout.scoreSize}`,
  '--db-score-suffix-size': `${DEBRIEF.layout.scoreSuffixSize}`,
  '--db-section-size': `${DEBRIEF.layout.sectionTitleSize}`,
  '--db-body-size': `${DEBRIEF.layout.bodySize}`,
  '--db-small-size': `${DEBRIEF.layout.smallSize}`,
  '--db-item-label-size': `${DEBRIEF.layout.itemLabelSize}`,
  '--db-item-why-size': `${DEBRIEF.layout.itemWhySize}`,
  '--db-button-size': `${DEBRIEF.layout.buttonSize}`,
  '--db-key-size': `${DEBRIEF.layout.keySize}`,
  '--db-fade-in': `${DEBRIEF.layout.fadeIn}s`,
}

function CornerTicks() {
  return (
    <>
      <span className="debrief-tick tl" aria-hidden="true" />
      <span className="debrief-tick tr" aria-hidden="true" />
      <span className="debrief-tick bl" aria-hidden="true" />
      <span className="debrief-tick br" aria-hidden="true" />
    </>
  )
}

/**
 * Post-round debrief: score breakdown, safety checklist, top-down route replay
 * (player path vs best route) and the shareable card. Built from the data
 * handed in by Game; drawing happens directly on canvases, never through
 * per-frame React renders.
 */
export default function Debrief({ data, onPlayAgain, onBackToMenu, onBackToResult }) {
  const S = DEBRIEF.strings
  const canvasRef = useRef(null)
  const wrapRef = useRef(null)
  const sceneRef = useRef(null)
  const rafRef = useRef(0)
  const playingRef = useRef(false)
  const reducedRef = useRef(
    typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  const [playing, setPlaying] = useState(false)
  const [drawMs, setDrawMs] = useState(0)
  const [shareStatus, setShareStatus] = useState('')

  // Draw the final image; rebuild the offscreen scene when the canvas resizes.
  const rebuild = useCallback(
    (forceFinal = true) => {
      const wrap = wrapRef.current
      const canvas = canvasRef.current
      if (!wrap || !canvas) return
      const cssW = Math.min(
        DEBRIEF.replay.widthMax,
        Math.max(DEBRIEF.replay.widthMin, wrap.clientWidth || DEBRIEF.replay.widthMin),
      )
      const cssH = Math.round(cssW * DEBRIEF.replay.aspect)
      const dpr = Math.min(window.devicePixelRatio || 1, DEBRIEF.replay.maxDpr)
      canvas.width = Math.round(cssW * dpr)
      canvas.height = Math.round(cssH * dpr)
      canvas.style.width = `${cssW}px`
      canvas.style.height = `${cssH}px`
      const ctx = canvas.getContext('2d')
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const t0 = performance.now()
      const scene = buildDebriefScene(data, cssW, cssH, dpr)
      sceneRef.current = scene
      drawDebriefFrame(ctx, scene, forceFinal ? Infinity : 0)
      const ms = performance.now() - t0
      setDrawMs(ms)
      console.log(`[Exit B] debrief canvas drawn in ${ms.toFixed(1)} ms (${cssW}x${cssH} @${dpr}x)`)
    },
    [data],
  )

  useEffect(() => {
    window.__exitbDebrief = data
    rebuild(true)
    const wrap = wrapRef.current
    let ro = null
    if (wrap && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        if (!playingRef.current) rebuild(true)
      })
      ro.observe(wrap)
    }
    return () => {
      ro?.disconnect()
      cancelAnimationFrame(rafRef.current)
      playingRef.current = false
      window.__exitbDebrief = null
    }
  }, [data, rebuild])

  const stopReplay = useCallback(() => {
    cancelAnimationFrame(rafRef.current)
    playingRef.current = false
    setPlaying(false)
    const canvas = canvasRef.current
    const scene = sceneRef.current
    if (canvas && scene) {
      const ctx = canvas.getContext('2d')
      drawDebriefFrame(ctx, scene, Infinity)
    }
  }, [])

  const startReplay = useCallback(() => {
    if (reducedRef.current) return
    if (playingRef.current) {
      stopReplay() // skippable: a second press jumps to the final image
      return
    }
    const canvas = canvasRef.current
    const scene = sceneRef.current
    if (!canvas || !scene) return
    const ctx = canvas.getContext('2d')
    const duration = DEBRIEF.replay.seconds * 1000
    const roundLen = Math.max(0.001, data.replay.duration)
    const t0 = performance.now()
    playingRef.current = true
    setPlaying(true)
    const tick = () => {
      if (!playingRef.current) return
      // wall clock from performance.now() (same base as t0; rAF timestamps can
      // run on a different clock in headless browsers)
      const p = Math.min(1, (performance.now() - t0) / duration)
      drawDebriefFrame(ctx, scene, p * roundLen)
      if (p >= 1) {
        playingRef.current = false
        setPlaying(false)
        drawDebriefFrame(ctx, scene, Infinity)
        return
      }
      rafRef.current = requestAnimationFrame(tick)
    }
    rafRef.current = requestAnimationFrame(tick)
  }, [data, stopReplay])

  // SPACE replays / skips (R, Enter and Esc are handled by Game).
  useEffect(() => {
    const onKey = (e) => {
      if (e.code === 'Space') {
        e.preventDefault()
        if (e.repeat) return
        startReplay()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [startReplay])

  const saveShareCard = useCallback(() => {
    setShareStatus(S.share.saving)
    // let the status line paint before the synchronous canvas render
    window.setTimeout(() => {
      try {
        const card = renderShareCard(data)
        window.__exitbShareCard = card
        card.toBlob((blob) => {
          if (!blob) {
            setShareStatus(S.share.failed)
            return
          }
          const url = URL.createObjectURL(blob)
          const a = document.createElement('a')
          a.href = url
          a.download = S.share.filename
          document.body.appendChild(a)
          a.click()
          a.remove()
          window.setTimeout(() => URL.revokeObjectURL(url), 10000)
          setShareStatus(S.share.saved)
        }, 'image/png')
      } catch {
        setShareStatus(S.share.failed)
      }
    }, 30)
  }, [data, S])

  const formatPoints = (v) => (Math.round(v * 10) / 10).toFixed(1)
  const scorePct = Math.max(0, Math.min(100, data.total))
  const statusText = { done: S.checklist.done, missed: S.checklist.missed, na: S.checklist.na }

  // Exposure bar (mechanics 5): RSET against ASET, margin in seconds.
  const EX = ANALYSIS.exposure
  const ex = data.exposure ?? null
  const exScale = ex ? Math.max(ex.aset, ex.rset ?? 0, 1) : 1
  const asetPct = ex ? (ex.aset / exScale) * 100 : 0
  const rsetPct = ex && ex.rset !== null ? (ex.rset / exScale) * 100 : null
  const margin = ex ? ex.margin : null
  const heatDpr =
    typeof window !== 'undefined'
      ? Math.min(window.devicePixelRatio || 1, ANALYSIS.debrief.heatMaxDpr)
      : 1

  return (
    <div
      className="debrief-overlay"
      style={debriefVars}
      role="dialog"
      aria-modal="true"
      aria-labelledby="debrief-title"
    >
      <div className="debrief">
        {/* ---- header ---------------------------------------------------- */}
        <header className="debrief-head">
          <div className="debrief-head-left">
            <div className="debrief-kicker">{S.kicker}</div>
            <h1 className="debrief-title" id="debrief-title">
              {S.title}
            </h1>
            <div className={`debrief-headline ${data.won ? 'is-won' : 'is-lost'}`}>
              {data.won ? S.share.won : S.share.lost}
            </div>
            <p className="debrief-reason">{data.reason}</p>
          </div>
        </header>

        {/* ---- main two-column grid ---------------------------------------
            left: score + breakdown, ASET vs RSET bar, route replay map
            right: the safety checklist (the long column) */}
        <div className="debrief-grid">
          <div className="debrief-main">
            <section className="debrief-panel debrief-score-panel notched">
              <CornerTicks />
              <div
                className="debrief-scorebox"
                aria-label={`${S.scoreLabel} ${data.total} ${S.scoreSuffix}`}
              >
                <div className="debrief-scorebox-text">
                  <div className="debrief-score-label">{S.scoreLabel}</div>
                  <div className="debrief-score-bar" aria-hidden="true">
                    <span
                      className={data.won ? 'is-won' : 'is-lost'}
                      style={{ width: `${scorePct}%` }}
                    />
                  </div>
                </div>
                <div className="debrief-score-value">
                  <span className={data.won ? 'is-won' : 'is-lost'}>{data.total}</span>
                  <span className="debrief-score-suffix">{S.scoreSuffix}</span>
                </div>
              </div>
              <ul className="debrief-parts">
                {data.parts.map((part) => {
                  const pct = part.max > 0 ? (part.earned / part.max) * 100 : 0
                  return (
                    <li className="debrief-part" key={part.id}>
                      <div className="debrief-part-top">
                        <span className="debrief-part-label">{part.label}</span>
                        <span className="debrief-part-value">
                          {formatPoints(part.earned)}
                          <span className="debrief-part-max"> / {part.max}</span>
                        </span>
                      </div>
                      <div className="debrief-part-bar" aria-hidden="true">
                        <span
                          className={data.won ? 'is-won' : ''}
                          style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
                        />
                      </div>
                      <div className="debrief-part-note">{part.note}</div>
                      {part.subnote && <div className="debrief-part-subnote">{part.subnote}</div>}
                    </li>
                  )
                })}
              </ul>
            </section>

            {/* exposure: time you needed vs time you had (mechanics 5) */}
            {ex && (
              <section className="debrief-panel debrief-aset notched">
                <CornerTicks />
                <h2 className="debrief-section-title">{EX.title}</h2>
                <div className="debrief-aset-bar" aria-hidden="true">
                  <span
                    className="debrief-aset-safe"
                    style={{ width: `${rsetPct !== null ? Math.min(asetPct, rsetPct) : 0}%` }}
                  />
                  {rsetPct !== null && rsetPct > asetPct && (
                    <span
                      className="debrief-aset-over"
                      style={{ left: `${asetPct}%`, width: `${rsetPct - asetPct}%` }}
                    />
                  )}
                  {rsetPct !== null && (
                    <span className="debrief-aset-mark is-rset" style={{ left: `${rsetPct}%` }}>
                      <i>{EX.rsetShort}</i>
                    </span>
                  )}
                  <span className="debrief-aset-mark is-aset" style={{ left: `${asetPct}%` }}>
                    <i>{EX.asetShort}</i>
                  </span>
                </div>
                <div className="debrief-aset-stats">
                  <span>
                    {EX.rsetLabel}: <b>{ex.rset !== null ? EX.seconds(formatPoints(ex.rset)) : '—'}</b>
                  </span>
                  <span>
                    {EX.asetLabel}: <b>{EX.seconds(formatPoints(ex.aset))}</b>
                  </span>
                  <span className={margin === null ? '' : margin >= 0 ? 'is-good' : 'is-bad'}>
                    {EX.marginLabel}:{' '}
                    <b>
                      {margin === null
                        ? '—'
                        : `${margin >= 0 ? '+' : '−'}${formatPoints(Math.abs(margin))} s`}
                    </b>
                  </span>
                </div>
                <p className={`debrief-aset-sentence${margin !== null && margin < 0 ? ' is-bad' : ''}`}>
                  {ex.sentence}
                </p>
                {ex.failureTime !== null && (
                  <p className="debrief-aset-failure">{EX.failureNote(formatPoints(ex.failureTime))}</p>
                )}
                {!ex.asetReached && <p className="debrief-aset-failure">{EX.asetNotReached}</p>}
                <p className="debrief-note">{ANALYSIS.strings.note}</p>
              </section>
            )}

            <section className="debrief-panel debrief-route notched">
              <CornerTicks />
              <div className="debrief-panel-head">
                <h2 className="debrief-section-title">{S.replayTitle}</h2>
                <div className="debrief-legend" aria-hidden="true">
                  <span><i className="sw is-you" />{S.legend.you}</span>
                  <span><i className="sw is-best" />{S.legend.best}</span>
                  <span><i className="sw is-fire" />{S.legend.fire}</span>
                  <span><i className="sw is-smoke" />{S.legend.smoke}</span>
                  {(data.replay?.sprinklers?.length ?? 0) > 0 && (
                    <span><i className="sw is-sprinkler" />{REALISM.strings.legendSprinkler}</span>
                  )}
                </div>
              </div>
              <div className="debrief-canvas-wrap" ref={wrapRef}>
                <canvas
                  ref={canvasRef}
                  className="debrief-canvas"
                  role="img"
                  aria-label="Top-down route replay: your path and the best route"
                />
              </div>
              <div className="debrief-route-foot">
                <button
                  type="button"
                  className="debrief-btn is-small"
                  onClick={startReplay}
                  disabled={reducedRef.current}
                >
                  <span>{playing ? S.replayingButton : S.replayButton}</span>
                  {!reducedRef.current && <span className="debrief-btn-key">{S.keys.replay}</span>}
                </button>
                <span className="debrief-hint">
                  {reducedRef.current ? S.replayReduced : S.replayHint(DEBRIEF.replay.seconds)}
                </span>
                <span className="debrief-timing">
                  {S.builtIn(Math.round((data.buildMs || 0) + drawMs))}
                </span>
              </div>
            </section>
          </div>

          <div className="debrief-side">
            <section className="debrief-panel debrief-checklist notched">
              <CornerTicks />
              <h2 className="debrief-section-title">{S.checklist.title}</h2>
              {data.npc.summary && (
                <div className="debrief-npc-line">
                  {data.npc.summary}
                  {data.npc.downLine ? ` · ${data.npc.downLine}` : ''}
                </div>
              )}
              <ul className="debrief-checks">
                {data.checklist.map((item) => (
                  <li className={`debrief-check is-${item.status}`} key={item.id}>
                    <span className="debrief-check-tag">{statusText[item.status]}</span>
                    <div className="debrief-check-body">
                      <div className="debrief-check-label">{item.label}</div>
                      <div className="debrief-check-why">{item.why}</div>
                      <div className="debrief-check-detail">{item.detail}</div>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>

        {/* ---- realism (V1): short lessons shown when relevant ------------ */}
        {data.tips && data.tips.items.length > 0 && (
          <section className="debrief-panel debrief-tips notched">
            <CornerTicks />
            <h2 className="debrief-section-title">{data.tips.title}</h2>
            <ul className="debrief-tips-list">
              {data.tips.items.map((line) => (
                <li key={line.slice(0, 24)}>{line}</li>
              ))}
            </ul>
          </section>
        )}

        {/* ---- building card --------------------------------------------- */}
        <section className="debrief-panel debrief-building notched">
          <CornerTicks />
          <h2 className="debrief-section-title">{S.building.title}</h2>
          <ol className="debrief-building-list">
            {S.building.items.map((line, i) => (
              <li key={line}>
                <span className="debrief-building-num">{String(i + 1).padStart(2, '0')}</span>
                <span>{line}</span>
              </li>
            ))}
          </ol>
        </section>

        {/* ---- building report: findings + heat map (mechanics 5) -------- */}
        {data.analysis && (
          <section className="debrief-panel debrief-report notched">
            <CornerTicks />
            <h2 className="debrief-section-title">{ANALYSIS.strings.reportTitle}</h2>
            <div className="debrief-report-grid">
              <div className="debrief-report-map">
                <HeatMap
                  map={data.map}
                  analysis={data.analysis}
                  size={ANALYSIS.debrief.heatWidth}
                  dpr={heatDpr}
                  className="heatmap-canvas debrief-heatmap"
                />
                <div className="debrief-report-legend" aria-hidden="true">
                  <span className="debrief-heat-gradient">
                    <i>{ANALYSIS.strings.legendNear}</i>
                    <i>{ANALYSIS.strings.legendFar}</i>
                  </span>
                  <span className="debrief-heat-key is-critical">
                    <b />
                    {ANALYSIS.strings.legendCritical}
                  </span>
                  <span className="debrief-heat-key is-farthest">
                    <b />
                    {ANALYSIS.strings.legendFarthest}
                  </span>
                </div>
              </div>
              <div className="debrief-report-text">
                <ul className="debrief-findings">
                  {data.analysis.findings.map((line, i) => (
                    <li key={`${i}-${line}`}>{line}</li>
                  ))}
                </ul>
                <p className="debrief-note">
                  {ANALYSIS.strings.note} {ANALYSIS.strings.cellsNote}
                </p>
              </div>
            </div>
          </section>
        )}

        {/* ---- actions ---------------------------------------------------- */}
        <div className="debrief-actions">
          <button type="button" className="debrief-btn is-primary" onClick={onPlayAgain}>
            <span>{S.buttons.playAgain}</span>
            <span className="debrief-btn-key">{S.keys.playAgain}</span>
          </button>
          <button type="button" className="debrief-btn" onClick={saveShareCard}>
            <span>{S.buttons.saveShare}</span>
          </button>
          <button type="button" className="debrief-btn" onClick={onBackToMenu}>
            <span>{S.buttons.backToMenu}</span>
            <span className="debrief-btn-key">{S.keys.backToMenu}</span>
          </button>
          <button type="button" className="debrief-btn" onClick={onBackToResult}>
            <span>{S.buttons.backToResult}</span>
            <span className="debrief-btn-key">{S.keys.backToResult}</span>
          </button>
        </div>
        <div className="debrief-share-status" role="status" aria-live="polite">
          {shareStatus}
        </div>
      </div>
    </div>
  )
}
