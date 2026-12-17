import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import '@fontsource/barlow-condensed/latin-500.css'
import '@fontsource/barlow-condensed/latin-600.css'
import '@fontsource/jetbrains-mono/latin-400.css'
import '@fontsource/jetbrains-mono/latin-500.css'
import { ABOUT, ANALYSIS, BELONGINGS, DOORS, HOWTO, HUD, LIFT, NPC, OUTSIDE, REALISM, ROUND, SOUND } from './constants.js'
import {
  buildStaticLayer,
  createFog,
  drawMinimap,
  resetFog,
  updateFog,
} from './minimap.js'
import { drawCompass } from './compass.js'
import { interactionStore, teamStore } from './hudStore.js'

const TAU = Math.PI * 2

/** 60 -> "01:00", 57.4 -> "00:58". Tabular, fixed width, no layout shift. */
function formatTime(seconds) {
  const total = Math.max(0, Math.ceil(seconds))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function timerTone(timeLeft) {
  if (timeLeft < HUD.timer.redBelow) return 'red'
  if (timeLeft < HUD.timer.amberBelow) return 'amber'
  return 'green'
}

function breathColor(breath) {
  if (breath < HUD.breath.redBelow) return HUD.colors.red
  if (breath < HUD.breath.amberBelow) return HUD.colors.amber
  return HUD.colors.green
}

/** One status line, chosen by priority. The round ending outranks everything. */
function pickStatus(state) {
  const round = state.round
  if (round.status === 'won') return { text: HUD.status.escaped, tone: 'green' }
  if (round.status === 'lost') return { text: HUD.status.failed, tone: 'red' }

  if (state.fire?.playerTouchedFire) return { text: HUD.status.fire, tone: 'red' }

  // outside phase: the goal is the assembly point, the timer keeps running
  if (round.phase === 'outside') return { text: OUTSIDE.strings.goToAssembly, tone: 'green' }

  const smoky = state.localSmoke > HUD.smokeAlertAbove
  if (smoky && !state.crouching) return { text: HUD.status.smoke, tone: 'amber' }
  if (smoky && state.crouching) return { text: HUD.status.low, tone: 'green' }

  return {
    text: HUD.status.blocked(state.usualExit?.id ?? '?'),
    tone: 'red',
    flicker: true,
  }
}

/** Original stance silhouettes — standing and crouching, filled with currentColor. */
function StanceIcon() {
  return (
    <div className="hud-stance-icon" aria-hidden="true">
      <svg className="stance-stand" viewBox="0 0 24 32">
        <circle cx="12" cy="4.2" r="2.7" />
        <path d="M8.6 8.2h6.8l1.1 8.8-2.1.5-.9 14.3h-2.6l.2-11.2-1.2 11.2H7.6l.6-14.3-1.9-.5z" />
      </svg>
      <svg className="stance-crouch" viewBox="0 0 24 32">
        <circle cx="8.2" cy="11.6" r="2.7" />
        <path d="M5.6 15.4h8.2l4.9 5.2-1.8 1.7-3.4-3.5-1.1 5.2h-3l-1.5 8H4.6l1.4-9-3.2-2.5 1.5-2.5z" />
      </svg>
    </div>
  )
}

/** Bottom-centre interaction prompt. Empty until a mechanic publishes one. */
function InteractionPrompt() {
  const prompt = useSyncExternalStore(interactionStore.subscribe, interactionStore.get)
  if (!prompt) return null
  return (
    <div className="prompt notched">
      <span className="prompt-key">{prompt.key ?? HUD.prompt.defaultKey}</span>
      <span className="prompt-label">{prompt.label}</span>
    </div>
  )
}

/**
 * Bottom-right coworker roster, fed by the game loop through teamStore at
 * ~10 Hz. In dev only, a small toggle swaps in three fake entries so the
 * component can be seen without NPCs; the real roster stays in the store.
 */
function TeamStatus() {
  const team = useSyncExternalStore(teamStore.subscribe, teamStore.get)
  const isDev = import.meta.env.DEV
  const [showFake, setShowFake] = useState(false)
  const rows = isDev && showFake ? HUD.team.devFake : team

  if (rows.length === 0 && !isDev) return null

  return (
    <div className="team">
      {rows.length > 0 && (
        <div className="team-list notched">
          <div className="team-title">{HUD.team.title}</div>
          <ul className="team-rows">
            {rows.map((npc) => (
              <li className="team-row" key={npc.id}>
                <span className="team-name">{npc.name}</span>
                <span
                  className="team-state"
                  style={{ color: HUD.team.colors[npc.state] ?? HUD.colors.steel }}
                >
                  {HUD.team.states[npc.state] ?? npc.state}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {isDev && (
        <button
          type="button"
          className="team-dev"
          aria-pressed={showFake}
          onClick={() => setShowFake((v) => !v)}
        >
          {showFake ? 'DEV · HIDE FAKE TEAM' : 'DEV · SHOW FAKE TEAM'}
        </button>
      )}
    </div>
  )
}

/** Large centred posted wall map opened with Tab. Timer keeps running. */
function MapOverlay({ map, stateRef }) {
  const frameRef = useRef(null)
  const canvasRef = useRef(null)
  const layerRef = useRef(null)

  useEffect(() => {
    const frame = frameRef.current
    const canvas = canvasRef.current
    if (!frame || !canvas) return undefined

    const draw = () => {
      const layer = layerRef.current
      if (!layer) return
      const ctx = canvas.getContext('2d')
      drawMinimap(
        ctx,
        layer,
        map,
        stateRef.current ?? {},
        performance.now() / 1000,
        null,
      )
    }

    const build = () => {
      const w = frame.clientWidth
      const h = frame.clientHeight
      if (!w || !h) return
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      const ctx = canvas.getContext('2d')
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      layerRef.current = buildStaticLayer(map, w, h, dpr)
      draw()
    }

    build()
    const observer = new ResizeObserver(build)
    observer.observe(frame)
    const id = window.setInterval(draw, 1000 / HUD.updateHz)
    return () => {
      observer.disconnect()
      window.clearInterval(id)
    }
  }, [map, stateRef])

  const maxWidth = Math.round((74 * map.width) / map.height)

  return (
    <div className="map-overlay">
      <div className="map-overlay-panel notched">
        <div className="map-overlay-head">
          <span className="map-overlay-title">{HUD.map.title}</span>
          <span className="map-overlay-floor">{map.floorLabel || HUD.floorFallback}</span>
        </div>
        <div
          className="map-overlay-frame"
          ref={frameRef}
          style={{
            aspectRatio: `${map.width} / ${map.height}`,
            width: `min(820px, 86vw, ${maxWidth}vh)`,
          }}
        >
          <canvas className="map-overlay-canvas" ref={canvasRef} />
          <span className="minimap-tick tl" />
          <span className="minimap-tick tr" />
          <span className="minimap-tick bl" />
          <span className="minimap-tick br" />
        </div>
        <div className="map-overlay-foot">
          <span className="map-overlay-legend">
            <span className="minimap-swatch" />
            {HUD.map.legend}
          </span>
          <span className="map-overlay-close">{HUD.map.overlay.closeHint}</span>
        </div>
      </div>
    </div>
  )
}

/**
 * Sound on/off button under the minimap: 26 px speaker icon, 44 px+ hit area,
 * a clear SOUND ON (green) / SOUND OFF (red) label and the M key hint.
 */
function SoundButton({ muted, onToggle }) {
  const label = muted ? SOUND.strings.off : SOUND.strings.on
  return (
    <button
      type="button"
      className={`hud-sound${muted ? ' is-off' : ' is-on'}`}
      onClick={onToggle}
      aria-label={muted ? SOUND.strings.unmute : SOUND.strings.mute}
      aria-pressed={muted}
      title={`${muted ? SOUND.strings.unmute : SOUND.strings.mute} (${SOUND.strings.key})`}
    >
      <span className="hud-sound-icon" aria-hidden="true">
        <svg viewBox="0 0 32 32" width="26" height="26">
          <path d="M4 12h5l7-5.5v19L9 20H4z" fill="currentColor" />
          {muted ? (
            <path
              d="M20 11.5l8 9M28 11.5l-8 9"
              stroke="currentColor"
              strokeWidth="2.4"
              fill="none"
              strokeLinecap="round"
            />
          ) : (
            <>
              <path
                d="M20 10.5a7.5 7.5 0 0 1 0 11"
                stroke="currentColor"
                strokeWidth="2.2"
                fill="none"
                strokeLinecap="round"
              />
              <path
                d="M23.6 7.2a12 12 0 0 1 0 17.6"
                stroke="currentColor"
                strokeWidth="2.2"
                fill="none"
                strokeLinecap="round"
              />
            </>
          )}
        </svg>
      </span>
      <span className="hud-sound-label">{label}</span>
      <span className="hud-sound-key" aria-hidden="true">
        {SOUND.strings.key}
      </span>
    </button>
  )
}

/** Esc pause panel: freezes the round until Resume / Restart / Back. */
function PausePanel({
  mode,
  onResume,
  onRestart,
  onBack,
  onModeChange,
  onHowToPlay,
  onAbout,
  blockMode,
  onBlockModeChange,
  realism,
  onRealismChange,
  muted,
  onToggleMute,
}) {
  const resumeRef = useRef(null)
  useEffect(() => {
    resumeRef.current?.focus()
  }, [])

  return (
    <div className="pause-backdrop">
      <div
        className="pause-panel notched"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pause-title"
      >
        <div className="pause-kicker">{HUD.pause.subtitle}</div>
        <h2 className="pause-title" id="pause-title">
          {HUD.pause.title}
        </h2>
        <div className="pause-actions">
          <button
            ref={resumeRef}
            type="button"
            className="pause-btn is-primary"
            onClick={onResume}
          >
            {HUD.pause.resume}
          </button>
          <button type="button" className="pause-btn" onClick={onRestart}>
            {HUD.pause.restart}
          </button>
          <button type="button" className="pause-btn" onClick={onHowToPlay}>
            {HOWTO.strings.pauseButton}
            <span className="pause-btn-key">{HOWTO.strings.keyHint}</span>
          </button>
          <button type="button" className="pause-btn" onClick={onAbout}>
            {ABOUT.strings.pauseButton}
          </button>
          <button type="button" className="pause-btn" onClick={onBack}>
            {HUD.pause.back}
          </button>
        </div>
        <div className="pause-mode">
          <div className="pause-mode-label">{HUD.pause.modeLabel}</div>
          <div className="pause-mode-toggle" role="group" aria-label={HUD.pause.modeLabel}>
            {['training', 'real'].map((m) => (
              <button
                key={m}
                type="button"
                className={`pause-mode-btn${mode === m ? ' is-active' : ''}`}
                aria-pressed={mode === m}
                onClick={() => onModeChange(m)}
              >
                {HUD.pause.modes[m]}
              </button>
            ))}
          </div>
          <p className="pause-mode-hint">{HUD.pause.modeHint[mode]}</p>
        </div>
        {onBlockModeChange && (
          <div className="pause-mode">
            <div className="pause-mode-label">{ANALYSIS.blockMode.pauseLabel}</div>
            <div className="pause-mode-toggle" role="group" aria-label={ANALYSIS.blockMode.pauseLabel}>
              {[ANALYSIS.blockMode.usual, ANALYSIS.blockMode.critical].map((m) => (
                <button
                  key={m}
                  type="button"
                  className={`pause-mode-btn${blockMode === m ? ' is-active' : ''}`}
                  aria-pressed={blockMode === m}
                  onClick={() => onBlockModeChange(m)}
                >
                  {ANALYSIS.blockMode.modes[m]}
                </button>
              ))}
            </div>
            <p className="pause-mode-hint">{ANALYSIS.blockMode.pauseHint[blockMode] ?? ''}</p>
          </div>
        )}
        {onRealismChange && (
          <div className="pause-mode">
            <div className="pause-mode-label">{REALISM.strings.pauseLabel}</div>
            <div
              className="pause-mode-toggle"
              role="group"
              aria-label={REALISM.strings.pauseLabel}
            >
              {['on', 'off'].map((m) => {
                const active = (m === 'on') === Boolean(realism)
                return (
                  <button
                    key={m}
                    type="button"
                    className={`pause-mode-btn${active ? ' is-active' : ''}`}
                    aria-pressed={active}
                    onClick={() => onRealismChange(m === 'on')}
                  >
                    {REALISM.strings.modes[m]}
                  </button>
                )
              })}
            </div>
            <p className="pause-mode-hint">
              {REALISM.strings.pauseHint[realism ? 'on' : 'off']}
            </p>
          </div>
        )}
        {onToggleMute && (
          <div className="pause-mode">
            <div className="pause-mode-label">
              {SOUND.strings.pauseLabel}
              <span className="pause-mode-key">{SOUND.strings.key}</span>
            </div>
            <div
              className="pause-mode-toggle"
              role="group"
              aria-label={SOUND.strings.pauseLabel}
            >
              {['on', 'off'].map((m) => {
                const active = (m === 'on') === !muted
                return (
                  <button
                    key={m}
                    type="button"
                    className={`pause-mode-btn${active ? ' is-active' : ''}${
                      m === 'off' && active ? ' is-off' : ''
                    }`}
                    aria-pressed={active}
                    onClick={() => {
                      if (!active) onToggleMute()
                    }}
                  >
                    {SOUND.strings.modes[m]}
                  </button>
                )
              })}
            </div>
            <p className="pause-mode-hint">
              {muted ? SOUND.strings.pauseHintOff : SOUND.strings.pauseHintOn}
            </p>
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * In-game overlay: timer, breath, status, floor label, compass, stance, key
 * chips, interaction prompt, team roster, tactical minimap, large map overlay
 * and pause panel. Renders on React state changes only; live sim state arrives
 * through `stateRef` and is read at HUD.updateHz, updating the DOM and canvases
 * directly. React never re-renders during the round.
 */
export default function Hud({
  map,
  stateRef,
  paused,
  mapOpen,
  mode,
  onResume,
  onRestart,
  onBackToMenu,
  onModeChange,
  onHowToPlay,
  onAbout,
  blockMode = ANALYSIS.blockMode.usual,
  onBlockModeChange,
  realism = REALISM.defaultOn,
  onRealismChange,
  muted = false,
  onToggleMute = null,
}) {
  const [small, setSmall] = useState(
    () => window.matchMedia(`(max-width: ${HUD.map.breakpoint - 1}px)`).matches,
  )
  const [clean, setClean] = useState(false)

  const rootRef = useRef(null)
  const timerRef = useRef(null)
  const barRef = useRef(null)
  const statusRef = useRef(null)
  const stayOutRef = useRef(null)
  const readingRef = useRef(null)
  const liftWarnRef = useRef(null)
  const grabRef = useRef(null)
  const carryingRef = useRef(null)
  const shoutTextRef = useRef(null)
  const shoutRingRef = useRef(null)
  const shoutSeqRef = useRef(0)
  const stanceRef = useRef(null)
  const compassWrapRef = useRef(null)
  const chipsRef = useRef(null)
  const minimapRef = useRef(null)
  const frameRef = useRef(null)
  const canvasRef = useRef(null)
  const staticRef = useRef(null)
  const outsideStaticRef = useRef(null)
  const compassCanvasRef = useRef(null)
  const fogRef = useRef(null)
  if (fogRef.current === null) fogRef.current = createFog(map)
  const costRef = useRef({ draws: 0, ms: 0 })
  const signalRef = useRef({ key: '', at: 0 })

  // ---- responsive minimap size -------------------------------------------
  useEffect(() => {
    const query = window.matchMedia(`(max-width: ${HUD.map.breakpoint - 1}px)`)
    const onChange = (e) => setSmall(e.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  // ---- H toggles clean mode (only timer + breath) -------------------------
  // While the helper can be helped / released, H belongs to the game (KeyH
  // prompt), so clean mode leaves it alone.
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.code !== 'KeyH' || e.repeat) return
      if (stateRef.current?.helperKeyActive) return
      setClean((v) => !v)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [stateRef])

  // ---- compass canvas backing resolution ----------------------------------
  useEffect(() => {
    const canvas = compassCanvasRef.current
    if (!canvas) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = Math.round(HUD.compass.width * dpr)
    canvas.height = Math.round(HUD.compass.height * dpr)
    const ctx = canvas.getContext('2d')
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }, [])

  // ---- static minimap layer: built once, rebuilt only on resize ----------
  useEffect(() => {
    const canvas = canvasRef.current
    const frame = frameRef.current
    if (!canvas || !frame) return undefined

    const build = () => {
      const w = frame.clientWidth
      const h = frame.clientHeight
      if (!w || !h) return
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      const ctx = canvas.getContext('2d')
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      staticRef.current = buildStaticLayer(map, w, h, dpr)
      // expanded plan (building + outdoor margin) shown once the player is outside
      outsideStaticRef.current = buildStaticLayer(map, w, h, dpr, { margin: OUTSIDE.margin })
      drawMinimap(
        ctx,
        staticRef.current,
        map,
        stateRef.current ?? {},
        performance.now() / 1000,
        fogRef.current,
      )
    }

    build()
    const observer = new ResizeObserver(build)
    observer.observe(frame)
    return () => observer.disconnect()
  }, [map, stateRef, small])

  // ---- 10 Hz DOM + canvas refresh ----------------------------------------
  useEffect(() => {
    const tick = () => {
      const state = stateRef.current
      if (!state?.round) return
      const now = performance.now() / 1000
      const nowMs = now * 1000
      const round = state.round
      const fog = fogRef.current

      // fog of war: reset on a new round, then reveal what is in view now
      if (fog.roundId !== state.roundId) {
        resetFog(fog)
        fog.roundId = state.roundId
      }
      if (state.player) updateFog(fog, map, state.player)

      // timer ------------------------------------------------------------
      const timer = timerRef.current
      if (timer) {
        const text = formatTime(round.timeLeft)
        if (timer.textContent !== text) timer.textContent = text
        const tone = timerTone(round.timeLeft)
        const color = HUD.colors[tone]
        if (timer.style.color !== color) timer.style.color = color
        timer.classList.toggle('is-critical', tone === 'red')
      }

      // breath -----------------------------------------------------------
      const bar = barRef.current
      const lit = Math.ceil(round.breath * HUD.breath.segments)
      if (bar) {
        const color = breathColor(round.breath)
        for (let i = 0; i < bar.children.length; i++) {
          const segment = bar.children[i]
          const bg = i < lit ? color : HUD.colors.segmentOff
          if (segment.style.backgroundColor !== bg) segment.style.backgroundColor = bg
        }
        const draining =
          round.status === 'playing' &&
          round.breath > 0 &&
          state.localSmoke > HUD.smokeAlertAbove
        const flicker = draining
          ? HUD.breath.flickerFloor +
            (1 - HUD.breath.flickerFloor) *
              (0.5 + 0.5 * Math.sin(now * TAU * HUD.breath.flickerHz))
          : 1
        const opacity = flicker.toFixed(3)
        if (bar.style.opacity !== opacity) bar.style.opacity = opacity
      }

      // status -----------------------------------------------------------
      const next = pickStatus(state)
      const status = statusRef.current
      if (status) {
        // only touch textContent when the text changes: aria-live announces
        // a change, not the 10 Hz refresh
        if (status.textContent !== next.text) status.textContent = next.text
        const color = HUD.colors[next.tone]
        if (status.style.color !== color) status.style.color = color
        status.classList.toggle('is-flicker', Boolean(next.flicker))
      }

      // stay-out warning (outside phase, close to an exit from outside) ----
      const stayOut = stayOutRef.current
      if (stayOut) {
        const show = Boolean(state.stayOutWarning) && round.status === 'playing'
        const text = show ? OUTSIDE.strings.stayOutWarning : ''
        if (stayOut.textContent !== text) stayOut.textContent = text
        stayOut.style.visibility = show ? 'visible' : 'hidden'
      }

      // door thermal reading (TESTING DOOR... / DOOR: COOL / WARM / HOT) ---
      const reading = readingRef.current
      if (reading) {
        const dr = state.doorReading
        const text = dr ? dr.text : ''
        if (reading.textContent !== text) reading.textContent = text
        const color = dr ? DOORS.colors[dr.tone] ?? DOORS.colors.testing : DOORS.colors.testing
        if (reading.style.color !== color) reading.style.color = color
        reading.style.visibility = dr ? 'visible' : 'hidden'
      }

      // lift warning (near a lift and looking at it) ----------------------
      const liftWarn = liftWarnRef.current
      if (liftWarn) {
        const show = Boolean(state.liftWarning) && round.status === 'playing'
        const text = show ? LIFT.strings.warning : ''
        if (liftWarn.textContent !== text) liftWarn.textContent = text
        liftWarn.style.visibility = show ? 'visible' : 'hidden'
      }

      // belongings: GRABBING... while held, CARRYING note after grabbing --
      const grab = grabRef.current
      if (grab) {
        const text = state.grabReading ? BELONGINGS.strings.grabbing : ''
        if (grab.textContent !== text) grab.textContent = text
        grab.style.visibility = text ? 'visible' : 'hidden'
      }
      const carry = carryingRef.current
      if (carry) {
        const show = Boolean(state.carrying) && round.status === 'playing'
        const text = show ? BELONGINGS.strings.carrying : ''
        if (carry.textContent !== text) carry.textContent = text
        carry.style.visibility = text ? 'visible' : 'hidden'
      }

      // shout (Q): expanding HUD ring + camera-free "FIRE!" text line ------
      const shoutSeq = state.shoutSeq ?? 0
      if (shoutSeq !== shoutSeqRef.current) {
        shoutSeqRef.current = shoutSeq
        const ring = shoutRingRef.current
        if (ring) {
          ring.classList.remove('is-on')
          void ring.offsetWidth // restart the CSS animation
          ring.classList.add('is-on')
        }
      }
      const shoutText = shoutTextRef.current
      if (shoutText) {
        const show =
          Boolean(state.shoutAt) && nowMs - state.shoutAt < NPC.shout.lineSeconds * 1000
        const text = show ? NPC.strings.shout : ''
        if (shoutText.textContent !== text) shoutText.textContent = text
        shoutText.style.visibility = show ? 'visible' : 'hidden'
      }

      // stance -----------------------------------------------------------
      stanceRef.current?.classList.toggle('is-crouched', Boolean(state.crouching))

      // compass ----------------------------------------------------------
      const compassCanvas = compassCanvasRef.current
      if (compassCanvas) {
        drawCompass(
          compassCanvas.getContext('2d'),
          HUD.compass.width,
          HUD.compass.height,
          map,
          state,
          now,
        )
      }

      // minimal mode: secondary chrome dims after idleSeconds without a
      // meaningful state change (status, breath, round, timer tone, stance,
      // fire proximity, new round) — the ticking clock alone does not count
      const signalKey = `${state.roundId}|${next.text}|${lit}|${round.status}|${timerTone(round.timeLeft)}|${state.crouching ? 1 : 0}|${state.fireNear ? 1 : 0}|${state.doorReading?.text ?? ''}|${state.stayOutWarning ? 1 : 0}|${state.liftWarning ? 1 : 0}|${state.carrying ? 1 : 0}|${state.grabReading ? 1 : 0}`
      if (signalKey !== signalRef.current.key) {
        signalRef.current.key = signalKey
        signalRef.current.at = nowMs
      }
      const idle = nowMs - signalRef.current.at > HUD.minimal.idleSeconds * 1000
      compassWrapRef.current?.classList.toggle('is-idle', idle)
      chipsRef.current?.classList.toggle('is-idle', idle)

      // low-breath vignette: narrower + desaturated stage, red edge pulse
      // when fire is within HUD.vignette.fireNearCells
      const gameEl = rootRef.current?.parentElement
      if (gameEl) {
        const lowBreath = round.breath < HUD.vignette.lowBreathBelow
        gameEl.classList.toggle('is-low-breath', lowBreath)
        gameEl.classList.toggle('is-fire-near', lowBreath && Boolean(state.fireNear))
      }

      // minimap ----------------------------------------------------------
      const minimap = minimapRef.current
      const realOff = mode === 'real' && round.elapsed >= HUD.map.realModeSeconds
      minimap?.classList.toggle('is-real-off', realOff)
      if (!minimap || realOff) return
      const canvas = canvasRef.current
      const layer =
        round.phase === 'outside' && outsideStaticRef.current
          ? outsideStaticRef.current
          : staticRef.current
      if (!canvas || !layer) return

      const ctx = canvas.getContext('2d')
      const start = performance.now()
      drawMinimap(ctx, layer, map, state, now, fog)
      const cost = performance.now() - start

      // one quiet average so the redraw cost is visible in the console
      costRef.current.draws += 1
      costRef.current.ms += cost
      if (costRef.current.draws === HUD.logCostAfter) {
        console.info(
          `[Exit B] minimap redraw avg ${(costRef.current.ms / costRef.current.draws).toFixed(3)} ms`,
        )
      }
    }

    const id = window.setInterval(tick, 1000 / HUD.updateHz)
    tick()
    return () => window.clearInterval(id)
  }, [map, stateRef, mode])

  // ---- remove game-level vignette classes on unmount ----------------------
  useEffect(() => {
    const gameEl = rootRef.current?.parentElement
    return () => {
      gameEl?.classList.remove('is-low-breath', 'is-fire-near')
    }
  }, [])

  const floorLabel = map.floorLabel || HUD.floorFallback
  const panelSize = small ? HUD.map.sizeSmall : HUD.map.size
  const activeChips = HUD.chips.filter((chip) => chip.enabled)

  const vars = {
    '--hud-font-mono': HUD.fonts.mono,
    '--hud-font-numbers': HUD.fonts.numbers,
    '--hud-steel': HUD.colors.steel,
    '--hud-steel-dim': HUD.colors.steelDim,
    '--hud-steel-faint': HUD.colors.steelFaint,
    '--hud-green': HUD.colors.green,
    '--hud-amber': HUD.colors.amber,
    '--hud-red': HUD.colors.red,
    '--hud-stayout': OUTSIDE.colors.stayOutWarning,
    '--hud-lift-warning': LIFT.colors.warning,
    '--hud-grab': BELONGINGS.colors.grabbing,
    '--hud-carrying': BELONGINGS.colors.carrying,
    '--hud-shout-ring': `${NPC.shout.ringSeconds}s`,
    '--hud-fire': HUD.colors.fire,
    '--hud-ink': HUD.colors.ink,
    '--hud-panel': HUD.colors.panel,
    '--hud-border': HUD.colors.panelBorder,
    '--hud-backdrop': HUD.colors.backdrop,
    '--hud-seg-off': HUD.colors.segmentOff,
    '--hud-chip-bg': HUD.colors.chipBg,
    '--hud-margin': `${HUD.layout.margin}px`,
    '--hud-stack-gap': `${HUD.layout.stackGap}px`,
    '--hud-timer-size': `${HUD.layout.timerSize}`,
    '--hud-status-size': `${HUD.layout.statusSize}`,
    '--hud-label-size': `${HUD.layout.labelSize}`,
    '--hud-bar-height': `${HUD.layout.barHeight}px`,
    '--hud-bar-gap': `${HUD.layout.barGap}px`,
    '--hud-notch': `${HUD.layout.notch}px`,
    '--hud-tick-size': `${HUD.layout.cornerTick}px`,
    '--hud-status-flicker': `${HUD.layout.statusFlickerSeconds}s`,
    '--hud-pulse': `${(1 / HUD.timer.pulseHz).toFixed(3)}s`,
    '--hud-idle-opacity': HUD.minimal.idleOpacity,
    '--hud-compass-w': `${HUD.compass.width}px`,
    '--hud-compass-h': `${HUD.compass.height}px`,
    '--hud-stance-size': `${HUD.stance.size}px`,
    '--hud-chip-h': `${HUD.chip.height}`,
    '--hud-chip-min': `${HUD.chip.minWidth}`,
    '--hud-chip-font': `${HUD.chip.fontSize}`,
    '--hud-chip-label-size': HUD.layout.chipLabelSize,
    '--hud-chip-gap': `${HUD.chip.gap}px`,
    '--hud-chip-group-gap': `${HUD.chip.groupGap}px`,
    '--hud-map-size': `${panelSize}px`,
    '--hud-title-size': `${HUD.map.titleSize}`,
    '--hud-legend-size': `${HUD.map.legendSize}`,
    '--hud-overlay-title': `${HUD.map.overlay.titleSize}`,
    '--hud-overlay-legend': `${HUD.map.overlay.legendSize}`,
  }

  return (
    <div className={`hud${clean ? ' is-clean' : ''}`} style={vars} ref={rootRef}>
      <div className="hud-topleft">
        <div className="hud-timer" ref={timerRef}>
          {formatTime(ROUND.duration)}
        </div>

        <div className="hud-breath">
          <span className="hud-breath-label">BREATH</span>
          <div
            className="hud-breath-bar"
            ref={barRef}
            style={{ width: HUD.breath.width }}
            aria-hidden="true"
          >
            {Array.from({ length: HUD.breath.segments }, (_, i) => (
              <span className="hud-seg" key={i} />
            ))}
          </div>
        </div>

        <div className="hud-status" ref={statusRef} aria-live="polite" aria-atomic="true" />

        <div
          className="hud-stayout"
          ref={stayOutRef}
          aria-live="assertive"
          aria-atomic="true"
          style={{ visibility: 'hidden' }}
        />

        <div
          className="hud-door-reading"
          ref={readingRef}
          aria-live="polite"
          aria-atomic="true"
          style={{ visibility: 'hidden' }}
        />

        <div
          className="hud-lift-warning"
          ref={liftWarnRef}
          aria-live="assertive"
          aria-atomic="true"
          style={{ visibility: 'hidden' }}
        />

        <div
          className="hud-grab-reading"
          ref={grabRef}
          aria-live="polite"
          aria-atomic="true"
          style={{ visibility: 'hidden' }}
        />

        <div
          className="hud-carrying"
          ref={carryingRef}
          aria-live="polite"
          aria-atomic="true"
          style={{ visibility: 'hidden' }}
        />

        <div
          className="hud-shout"
          ref={shoutTextRef}
          aria-live="assertive"
          aria-atomic="true"
          style={{ visibility: 'hidden' }}
        />

        <div className="hud-floor">{floorLabel}</div>
      </div>

      <div className="shout-ring" ref={shoutRingRef} aria-hidden="true" />

      <div className="hud-compass" ref={compassWrapRef} aria-hidden="true">
        <canvas className="hud-compass-canvas" ref={compassCanvasRef} />
      </div>

      <div
        className="minimap notched"
        ref={minimapRef}
        style={{ width: panelSize, height: panelSize }}
        aria-hidden="true"
      >
        <div className="minimap-title">{HUD.map.title}</div>
        <div className="minimap-frame" ref={frameRef}>
          <canvas className="minimap-canvas" ref={canvasRef} />
          <span className="minimap-tick tl" />
          <span className="minimap-tick tr" />
          <span className="minimap-tick bl" />
          <span className="minimap-tick br" />
        </div>
        <div className="minimap-legend">
          <span className="minimap-swatch" />
          {HUD.map.legend}
        </div>
      </div>

      {onToggleMute && <SoundButton muted={muted} onToggle={onToggleMute} />}

      <div className="hud-bottomleft">
        <div className="hud-stance" ref={stanceRef}>
          <StanceIcon />
          <span className="hud-stance-label stance-label-stand">{HUD.stance.standing}</span>
          <span className="hud-stance-label stance-label-crouch">{HUD.stance.crouched}</span>
        </div>
        <div className="hud-chips" ref={chipsRef}>
          {activeChips.map((chip) => (
            <div className="chip-group" key={chip.label}>
              {chip.keys.map((key) => (
                <span className="chip-key" key={key}>
                  {key}
                </span>
              ))}
              <span className="chip-label">{chip.label}</span>
            </div>
          ))}
        </div>
      </div>

      <InteractionPrompt />
      <TeamStatus />

      {mapOpen && <MapOverlay map={map} stateRef={stateRef} />}
      {paused && (
        <PausePanel
          mode={mode}
          onResume={onResume}
          onRestart={onRestart}
          onBack={onBackToMenu}
          onModeChange={onModeChange}
          onHowToPlay={onHowToPlay}
          onAbout={onAbout}
          blockMode={blockMode}
          onBlockModeChange={onBlockModeChange}
          realism={realism}
          onRealismChange={onRealismChange}
          muted={muted}
          onToggleMute={onToggleMute}
        />
      )}
    </div>
  )
}
