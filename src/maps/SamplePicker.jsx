import { useEffect, useMemo, useRef, useState } from 'react'
import { ANALYSIS, EDITOR, MAPREAD } from '../game/constants.js'
import { analyzeBuilding } from '../game/buildingAnalysis.js'
import HeatMap from '../game/HeatMap.jsx'
import './picker.css'

const E = EDITOR.colors
const L = EDITOR.layout
const C = MAPREAD.colors
const P = MAPREAD.preview
const S = EDITOR.samples

function pickerVars() {
  return {
    '--pk-bg': MAPREAD.colors.backdrop,
    '--pk-panel': MAPREAD.colors.panel,
    '--pk-border': MAPREAD.colors.panelBorder,
    '--pk-steel': MAPREAD.colors.steel,
    '--pk-steel-dim': MAPREAD.colors.steelDim,
    '--pk-steel-faint': MAPREAD.colors.steelFaint,
    '--pk-green': MAPREAD.colors.green,
    '--pk-amber': MAPREAD.colors.amber,
    '--pk-bracket': MAPREAD.preview.bracket,
    '--pk-bracket-inset': MAPREAD.preview.bracketInset,
    '--pk-thumb': `${L.sampleThumb}px`,
    '--pk-radius': `${MAPREAD.layout.panelRadius}px`,
  }
}

/** Tiny top-down thumbnail of a map, drawn from its grid (no network, no image files). */
function SampleThumb({ map }) {
  const ref = useRef(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas || !map) return
    const size = L.sampleThumb
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = Math.round(size * dpr)
    canvas.height = Math.round(size * dpr)
    const ctx = canvas.getContext('2d')
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = C.bg
    ctx.fillRect(0, 0, size, size)

    const pad = L.sampleThumbPad
    const avail = size - pad * 2
    const cell = Math.min(avail / map.width, avail / map.height)
    const ox = (size - cell * map.width) / 2
    const oy = (size - cell * map.height) / 2
    const step = Math.max(1, cell)

    for (let y = 0; y < map.height; y++) {
      const row = map.cells[y]
      for (let x = 0; x < map.width; x++) {
        const ch = row[x]
        if (ch === '#') continue
        ctx.fillStyle = ch === 'E' ? C.green : ch === 'D' ? C.amber : C.floor
        ctx.fillRect(ox + x * cell, oy + y * cell, Math.ceil(step), Math.ceil(step))
      }
    }
    // exits as small green ticks, seats as dots
    ctx.fillStyle = C.green
    for (const e of map.exits ?? []) {
      ctx.fillRect(ox + e.x * cell, oy + e.y * cell, Math.ceil(step), Math.ceil(step))
    }
    ctx.fillStyle = C.green
    const seats = Array.isArray(map.seats) && map.seats.length ? map.seats : [map.youAreHere]
    for (const s of seats) {
      if (!s) continue
      ctx.beginPath()
      ctx.arc(ox + (s.x + 0.5) * cell, oy + (s.y + 0.5) * cell, Math.max(1.4, cell * 0.9), 0, Math.PI * 2)
      ctx.fill()
    }
    // hairline frame
    ctx.strokeStyle = C.panelBorder
    ctx.lineWidth = 1
    ctx.strokeRect(ox - 1.5, oy - 1.5, map.width * cell + 3, map.height * cell + 3)
  }, [map])

  return (
    <canvas
      ref={ref}
      className="pk-thumb"
      style={{ width: L.sampleThumb, height: L.sampleThumb }}
      aria-hidden="true"
    />
  )
}

/** Report preview: heat map + findings for one sample (mechanics 5). */
function SampleReport({ sample, onBack }) {
  const analysis = useMemo(() => analyzeBuilding(sample.map), [sample])
  const info = S.cards[sample.id] ?? { name: sample.id, typeLabel: sample.map.buildingType ?? 'AUTO' }
  const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1
  return (
    <div className="pk-report">
      <div className="pk-report-head">
        <div>
          <p className="pk-report-title">{ANALYSIS.strings.reportTitle}</p>
          <p className="pk-report-name">
            {info.name} <span>· {info.typeLabel}</span>
          </p>
        </div>
        <button type="button" className="pk-close" onClick={onBack}>
          {ANALYSIS.editor.back}
        </button>
      </div>
      <div className="pk-report-body">
        <div className="pk-report-map">
          <HeatMap
            map={sample.map}
            analysis={analysis}
            size={ANALYSIS.heat.width}
            dpr={dpr}
            className="heatmap-canvas pk-heatmap"
          />
          <div className="pk-report-legend" aria-hidden="true">
            <span className="pk-heat-gradient">
              <i>{ANALYSIS.strings.legendNear}</i>
              <i>{ANALYSIS.strings.legendFar}</i>
            </span>
            <span className="pk-heat-key is-critical">
              <b />
              {ANALYSIS.strings.legendCritical}
            </span>
            <span className="pk-heat-key is-farthest">
              <b />
              {ANALYSIS.strings.legendFarthest}
            </span>
          </div>
        </div>
        <div className="pk-report-text">
          <ul className="pk-findings">
            {analysis.findings.map((line, i) => (
              <li key={`${i}-${line}`}>{line}</li>
            ))}
          </ul>
          <p className="pk-note">
            {ANALYSIS.strings.note} {ANALYSIS.strings.cellsNote}
          </p>
        </div>
      </div>
    </div>
  )
}

/**
 * Small chooser for the three hand-made sample buildings: name, building type
 * and a tiny top-down thumbnail drawn from the map itself. Works offline.
 * Each card also opens a REPORT preview (heat map + building findings).
 */
export default function SamplePicker({ samples, onPick, onClose }) {
  const [reportSample, setReportSample] = useState(null)

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        if (reportSample) setReportSample(null)
        else onClose?.()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, reportSample])

  return (
    <div
      className="pk-backdrop"
      style={pickerVars()}
      role="dialog"
      aria-modal="true"
      aria-label={S.title}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose?.()
      }}
    >
      <div className="pk-panel">
        <span className="pk-corner pk-corner--tl" aria-hidden="true" />
        <span className="pk-corner pk-corner--tr" aria-hidden="true" />
        <span className="pk-corner pk-corner--bl" aria-hidden="true" />
        <span className="pk-corner pk-corner--br" aria-hidden="true" />
        <div className="pk-head">
          <div>
            <p className="pk-kicker">{S.title}</p>
            <p className="pk-sub">{S.subtitle}</p>
          </div>
          <button type="button" className="pk-close" onClick={onClose} aria-label={S.close}>
            {S.close}
          </button>
        </div>
        {reportSample ? (
          <SampleReport sample={reportSample} onBack={() => setReportSample(null)} />
        ) : (
          <div className="pk-cards">
            {samples.map((sample, i) => {
              const info = S.cards[sample.id] ?? { name: sample.id, typeLabel: sample.map.buildingType ?? 'AUTO' }
              return (
                <div key={sample.id} className="pk-card">
                  <button
                    type="button"
                    className="pk-card-main"
                    autoFocus={i === 0}
                    onClick={() => onPick?.(sample.map)}
                  >
                    <SampleThumb map={sample.map} />
                    <span className="pk-card-name">{info.name}</span>
                    <span className="pk-card-type">{info.typeLabel}</span>
                  </button>
                  <button
                    type="button"
                    className="pk-card-report"
                    onClick={() => setReportSample(sample)}
                  >
                    {ANALYSIS.editor.reportButton}
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
