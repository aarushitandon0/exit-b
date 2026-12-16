import { Component } from 'react'
import { HUD, PERF } from './constants.js'

const vars = {
  '--ge-font-mono': HUD.fonts.mono,
  '--ge-font-numbers': HUD.fonts.numbers,
  '--ge-max-w': `${PERF.errorCard.maxWidth}px`,
  '--ge-pad': `${PERF.errorCard.pad}px`,
  '--ge-title-size': `${PERF.errorCard.titleSize}px`,
  '--ge-body-size': `${PERF.errorCard.bodySize}px`,
  '--ge-small-size': `${PERF.errorCard.smallSize}px`,
  '--ge-notch': `${PERF.errorCard.notch}px`,
}

/** True when the browser can create a WebGL context (checked before Three.js). */
export function hasWebGL() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false
  try {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl')
    if (!gl) return false
    const lose = gl.getExtension('WEBGL_lose_context')
    lose?.loseContext()
    return true
  } catch {
    return false
  }
}

/** Friendly dark card shown instead of a blank page when something breaks. */
export function GameErrorCard({ title, body, error = null, onReload, onSample }) {
  const S = PERF.strings
  return (
    <div className="game-error" style={vars} role="alert">
      <div className="game-error-card notched">
        <div className="game-error-kicker">EXIT B</div>
        <h2 className="game-error-title">{title ?? S.errorTitle}</h2>
        <p className="game-error-body">{body ?? S.errorBody}</p>
        <div className="game-error-actions">
          <button type="button" className="game-error-btn is-primary" onClick={onSample}>
            {S.errorSample}
          </button>
          <button
            type="button"
            className="game-error-btn"
            onClick={onReload ?? (() => window.location.reload())}
          >
            {S.errorReload}
          </button>
        </div>
        {error && (
          <details className="game-error-details" open>
            <summary>{S.errorDetails}</summary>
            <pre>
              {String(error?.stack || error?.message || error)}
            </pre>
          </details>
        )}
      </div>
    </div>
  )
}

/** React error boundary around the 3D game: shows the card instead of a blank page. */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('[Exit B] game crashed:', error, info?.componentStack)
  }

  render() {
    if (this.state.error) {
      return (
        <GameErrorCard
          error={this.state.error}
          onReload={() => window.location.reload()}
          onSample={this.props.onPlaySample}
        />
      )
    }
    return this.props.children
  }
}
