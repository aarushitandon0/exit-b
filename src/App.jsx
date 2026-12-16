import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Game from './game/Game.jsx'
import Landing from './landing/Landing.jsx'
import MapReader from './maps/MapReader.jsx'
import { mapForSeat, nextSeatIndex, seatCount } from './maps/seats.js'
import office1 from './maps/office1.json'
import school1 from './maps/school1.json'
import hostel1 from './maps/hostel1.json'

// The three hand-made sample buildings (names/types come from EDITOR.samples).
const SAMPLES = [
  { id: 'office1', map: office1 },
  { id: 'school1', map: school1 },
  { id: 'hostel1', map: hostel1 },
]

export default function App() {
  const [screen, setScreen] = useState('landing') // 'landing' | 'game' | 'upload'
  const [map, setMap] = useState(office1) // any valid map JSON can be played
  const [seatIndex, setSeatIndex] = useState(0) // active seat on the current map
  const [gameKey, setGameKey] = useState(0) // bumps to remount Game on a new seat/round
  const [fading, setFading] = useState(false)
  const timers = useRef([])

  useEffect(() => {
    return () => timers.current.forEach((id) => window.clearTimeout(id))
  }, [])

  // fade to black, swap screen, fade back — 400 ms total.
  // Map loading: every new map starts at seat 0.
  const startGame = useCallback((nextMap) => {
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

  const playSample = useCallback((sampleMap) => startGame(sampleMap ?? office1), [startGame])
  const openUpload = useCallback(() => setScreen('upload'), [])
  const backToLanding = useCallback(() => setScreen('landing'), [])

  // The map as played from the active seat (youAreHere = that seat).
  const playMap = useMemo(() => mapForSeat(map, seatIndex), [map, seatIndex])

  return (
    <>
      {screen === 'landing' && (
        <Landing onPlaySample={playSample} onUpload={openUpload} samples={SAMPLES} />
      )}
      {screen === 'game' && (
        <Game
          key={gameKey}
          map={playMap}
          onExit={backToLanding}
          onNextSeat={seatCount(map) > 1 ? playNextSeat : undefined}
        />
      )}
      {screen === 'upload' && (
        <MapReader
          onBack={backToLanding}
          onPlaySample={playSample}
          onPlayMap={startGame}
          samples={SAMPLES}
        />
      )}
      <div className={`fade-overlay${fading ? ' is-on' : ''}`} aria-hidden="true" />
    </>
  )
}
