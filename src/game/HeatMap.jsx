import { useEffect, useRef } from 'react'
import { ANALYSIS } from './constants.js'
import { buildHeatMapLayer, drawHeatMapLayer } from './heatmapDraw.js'

/**
 * Safety-distance heat map canvas (mechanics 5). Builds the static layer once
 * offscreen per (map, analysis) and blits it onto the visible canvas.
 */
export default function HeatMap({
  map,
  analysis,
  size = ANALYSIS.heat.width,
  dpr = 1,
  className = 'heatmap-canvas',
  ariaLabel = 'Safety-distance heat map: cool steel near exits to amber far from any exit',
}) {
  const canvasRef = useRef(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !map) return
    const d = Math.max(1, Math.min(dpr, 2))
    canvas.width = Math.round(size * d)
    canvas.height = Math.round(size * d)
    const ctx = canvas.getContext('2d')
    ctx.setTransform(d, 0, 0, d, 0, 0)
    const layer = buildHeatMapLayer(map, analysis, size, size, d)
    drawHeatMapLayer(ctx, layer, size, size)
  }, [map, analysis, size, dpr])

  return (
    <canvas
      ref={canvasRef}
      className={className}
      style={{ width: `min(100%, ${size}px)`, aspectRatio: '1 / 1' }}
      role="img"
      aria-label={ariaLabel}
    />
  )
}
