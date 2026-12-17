import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Landing from './landing/Landing.jsx'
import ErrorBoundary from './game/ErrorBoundary.jsx'
import { ABOUT, ANALYSIS, PERF, REALISM } from './game/constants.js'
import { mapForSeat, nextSeatIndex, seatCount } from './maps/seats.js'
import office1 from './maps/office1.json'
import school1 from './maps/school1.json'
import hostel1 from './maps/hostel1.json'

// Code-split heavy screens (polish stage 4): the landing page loads without
// the 3D game, editor or audio code. Each chunk is imported on demand and the
// game chunk is preloaded after the hero has loaded / on hovering a play button.
const loadGame = () => import('./game/Game.jsx')
const loadReader = () => import('./maps/MapReader.jsx')
const loadAbout = () => import('./About.jsx')
const Game = lazy(loadGame)
const MapReader = lazy(loadReader)
const About = lazy(loadAbout)

/** Block mode from localStorage: 'usual' (default) or 'critical'. */
function readBlockMode() {
  try {
    return window.localStorage.getItem(ANALYSIS.blockMode.storageKey) === ANALYSIS.blockMode.critical
      ? ANALYSIS.blockMode.critical
      : ANALYSIS.blockMode.usual
  } catch {
    return ANALYSIS.blockMode.usual
  }
}

/** Realism effects toggle from localStorage: default ON; '0' = off. */
function readRealism() {
  try {
    return window.localStorage.getItem(REALISM.storageKey) !== '0'
  } catch {
    return REALISM.defaultOn
  }
}

// The three hand-made sample buildings (names/types come from EDITOR.samples).
const SAMPLES = [
  { id: 'office1', map: office1 },
  { id: 'school1', map: school1 },
  { id: 'hostel1', map: hostel1 },
]

export default function App() {
  const [screen, setScreen] = useState('landing') // 'landing' | 'game' | 'upload' | 'about'
  const [aboutReturn, setAboutReturn] = useState('landing') // screen to go back to from About
  const [map, setMap] = useState(office1) // any valid map JSON can be played
  const [seatIndex, setSeatIndex] = useState(0) // active seat on the current map
  const [gameKey, setGameKey] = useState(0) // bumps to remount Game on a new seat/round
  const [fading, setFading] = useState(false)
  // Block mode (mechanics 5): which exit the drill blocks. Changing it remounts
  // Game so the fire start, red X sign, assembly point and briefing rebuild.
  const [blockMode, setBlockMode] = useState(readBlockMode)
  // Realism effects (V1): default ON; off plays exactly as before. Changing it
  // remounts Game so the extra systems/meshes are built or skipped cleanly.
  const [realism, setRealism] = useState(readRealism)
  const timers = useRef([])

  useEffect(() => {
    return () => timers.current.forEach((id) => window.clearTimeout(id))
  }, [])

  // Preload the game chunk after the landing hero has loaded, and when the
  // pointer hovers a play / sample button (so Play feels instant).
  useEffect(() => {
    if (screen !== 'landing') return
    const timer = window.setTimeout(() => {
      loadGame().catch(() => {})
    }, PERF.preloadDelayMs)
    const onOver = (e) => {
      const el = e.target && e.target.closest ? e.target.closest('button, a') : null
      if (!el) return
      const text = (el.textContent || '').toLowerCase()
      if (/upload/.test(text)) loadReader().catch(() => {})
      else if (/play|sample|start/.test(text)) loadGame().catch(() => {})
    }
    window.addEventListener('pointerover', onOver, { passive: true })
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('pointerover', onOver)
    }
  }, [screen])

  // fade to black, swap screen, fade back — 400 ms total.
  // Map loading: every new map starts at seat 0.
  const startGame = useCallback((nextMap) => {
    loadGame().catch(() => {})
    if (nextMap && typeof nextMap === 'object' && Array.isArray(nextMap.cells)) {
      setMap(nextMap)
    }
    setSeatIndex(0)
    setGameKey((k) => k + 1)
    setFading(true)
    timers.current.push(
      window.setTimeout(() => {
        setScreen('game')
        setFading(false)
      }, 200),
    )
  }, [])

  // PLAY AGAIN on a multi-seat map: rotate to the next seat, so a different
  // exit becomes the usual (blocked) exit. Single-seat maps stay on seat 0.
  const playNextSeat = useCallback(() => {
    setSeatIndex((i) => nextSeatIndex(map, i))
    setGameKey((k) => k + 1)
  }, [map])

  const changeBlockMode = useCallback(
    (next) => {
      const v = next === ANALYSIS.blockMode.critical ? ANALYSIS.blockMode.critical : ANALYSIS.blockMode.usual
      if (v === blockMode) return
      setBlockMode(v)
      try {
        window.localStorage.setItem(ANALYSIS.blockMode.storageKey, v)
      } catch {
        // storage can be unavailable (private mode); the mode still applies
      }
      setGameKey((k) => k + 1)
    },
    [blockMode],
  )

  const changeRealism = useCallback(
    (next) => {
      const v = Boolean(next)
      if (v === realism) return
      setRealism(v)
      try {
        window.localStorage.setItem(REALISM.storageKey, v ? '1' : '0')
      } catch {
        // storage can be unavailable (private mode); the choice still applies
      }
      setGameKey((k) => k + 1)
    },
    [realism],
  )

  const playSample = useCallback((sampleMap) => startGame(sampleMap ?? office1), [startGame])
  const openUpload = useCallback(() => {
    loadReader().catch(() => {})
    setScreen('upload')
  }, [])
  const backToLanding = useCallback(() => setScreen('landing'), [])
  const openAbout = useCallback((from = 'landing') => {
    loadAbout().catch(() => {})
    setAboutReturn(from)
    setScreen('about')
  }, [])
  const closeAbout = useCallback(() => setScreen(aboutReturn), [aboutReturn])

  // The map as played from the active seat (youAreHere = that seat).
  const playMap = useMemo(() => mapForSeat(map, seatIndex), [map, seatIndex])

  return (
    <>
      {screen === 'landing' && (
        <Landing
          onPlaySample={playSample}
          onUpload={openUpload}
          onAbout={() => openAbout('landing')}
          aboutLabel={ABOUT.strings.footerLink}
          samples={SAMPLES}
        />
      )}
      <Suspense
        fallback={
          <div className="loading-screen" role="status">
            {PERF.strings.loading}
          </div>
        }
      >
        {screen === 'game' && (
          <ErrorBoundary key={`eb-${gameKey}`} onPlaySample={() => playSample(office1)}>
            <Game
              key={gameKey}
              map={playMap}
              onExit={backToLanding}
              onAbout={() => openAbout('landing')}
              onPlaySample={() => playSample(office1)}
              onNextSeat={seatCount(map) > 1 ? playNextSeat : undefined}
              blockMode={blockMode}
              onBlockModeChange={changeBlockMode}
              realism={realism}
              onRealismChange={changeRealism}
            />
          </ErrorBoundary>
        )}
        {screen === 'about' && <About onBack={closeAbout} />}
        {screen === 'upload' && (
          <MapReader
            onBack={backToLanding}
            onPlaySample={playSample}
            onPlayMap={startGame}
            samples={SAMPLES}
          />
        )}
      </Suspense>
      <div className={`fade-overlay${fading ? ' is-on' : ''}`} aria-hidden="true" />
    </>
  )
}
