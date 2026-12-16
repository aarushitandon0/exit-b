import { useEffect, useMemo, useRef, useState } from 'react'
import { TRACE } from '../game/constants.js'
import { warpPerspective } from './homography.js'

const S = TRACE.strings
const C = TRACE.colors
const T = TRACE.straighten

function initialCorners(width, height, inset) {
  const ix = width * inset
  const iy = height * inset
  return [
    { x: ix, y: iy }, // top-left
    { x: width - ix, y: iy }, // top-right
    { x: width - ix, y: height - iy }, // bottom-right
    { x: ix, y: height - iy }, // bottom-left
  ]
}

/**
 * STEP 2 · STRAIGHTEN. Shows the photo with four draggable corner handles
 * (mouse, pen and touch through pointer events), pre-placed as a slightly
 * inset rectangle, plus a live straightened preview computed with the pure
 * homography warp. SKIP passes the photo through unchanged.
 */
export default function StraightenView({ image, onApply, onSkip, onBack }) {
  const { width, height, url, imageData } = image
  // synthetic examples are drawn edge to edge, so their handles start on the corners
  const [corners, setCorners] = useState(() => initialCorners(width, height, image.synthetic ? 0 : T.inset))
  const [dragIndex, setDragIndex] = useState(null)
  const frameRef = useRef(null)
  const previewRef = useRef(null)
  const cornersRef = useRef(corners)
  cornersRef.current = corners

  // live straightened preview (debounced while dragging)
  useEffect(() => {
    let cancelled = false
    const timer = window.setTimeout(() => {
      if (cancelled) return
      const canvas = previewRef.current
      if (!canvas) return
      try {
        const out = warpPerspective(imageData, cornersRef.current, { outLongSide: T.previewLongSide })
        canvas.width = out.width
        canvas.height = out.height
        const ctx = canvas.getContext('2d')
        ctx.putImageData(new ImageData(out.data, out.width, out.height), 0, 0)
      } catch {
        // degenerate quad while dragging — keep the last good preview
      }
    }, T.previewDebounceMs)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [corners, imageData])

  const pointToImage = (event) => {
    const rect = frameRef.current?.getBoundingClientRect()
    if (!rect || !rect.width || !rect.height) return null
    const x = ((event.clientX - rect.left) / rect.width) * width
    const y = ((event.clientY - rect.top) / rect.height) * height
    return { x: Math.min(Math.max(x, 0), width), y: Math.min(Math.max(y, 0), height) }
  }

  const startDrag = (index) => (event) => {
    if (event.button !== undefined && event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture?.(event.pointerId)
    setDragIndex(index)
  }

  const moveDrag = (event) => {
    if (dragIndex === null) return
    event.preventDefault()
    const p = pointToImage(event)
    if (!p) return
    setCorners((prev) => prev.map((c, i) => (i === dragIndex ? p : c)))
  }

  const endDrag = (event) => {
    if (dragIndex === null) return
    if (event?.pointerId !== undefined) {
      try {
        event.currentTarget.releasePointerCapture?.(event.pointerId)
      } catch {
        // ignore
      }
    }
    setDragIndex(null)
  }

  const polygonPoints = useMemo(() => corners.map((c) => `${c.x},${c.y}`).join(' '), [corners])

  return (
    <div className="tr-step tr-straighten">
      <p className="mr-kicker">{S.straightenKicker}</p>
      <h1 className="mr-title mr-title--small">{S.straightenTitle}</h1>
      <p className="mr-intro">{S.straightenHint}</p>

      <div className="tr-straighten-grid">
        <div className="tr-frame-wrap">
          <div className="tr-frame" ref={frameRef} style={{ aspectRatio: `${width} / ${height}` }}>
            <img className="tr-photo" src={url} alt="Evacuation map photo to straighten" draggable={false} />
            <svg
              className="tr-quad"
              viewBox={`0 0 ${width} ${height}`}
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <polygon
                points={polygonPoints}
                fill="none"
                stroke={C.quadLine}
                strokeWidth="1.5"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            {corners.map((c, i) => (
              <div
                key={i}
                className={`tr-handle${dragIndex === i ? ' is-dragging' : ''}`}
                style={{
                  left: `${(c.x / width) * 100}%`,
                  top: `${(c.y / height) * 100}%`,
                  width: `${T.handleSize}px`,
                  height: `${T.handleSize}px`,
                }}
                role="slider"
                tabIndex={0}
                aria-label={`Corner ${i + 1} of 4. Drag to line up the plan.`}
                aria-valuetext={`x ${Math.round(c.x)}, y ${Math.round(c.y)}`}
                onPointerDown={startDrag(i)}
                onPointerMove={moveDrag}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
              >
                <span
                  className="tr-handle-dot"
                  style={{ width: `${T.handleRadius * 2}px`, height: `${T.handleRadius * 2}px` }}
                />
              </div>
            ))}
          </div>
        </div>

        <div className="tr-preview-panel">
          <span className="tr-label">{S.straightenPreview}</span>
          <div className="tr-preview-frame">
            <canvas ref={previewRef} className="tr-preview-canvas" aria-label="Live straightened preview" />
          </div>
        </div>
      </div>

      <div className="mr-actions">
        <button className="mr-btn mr-btn--primary" type="button" onClick={() => onApply(corners)}>
          {S.straightenApply}
        </button>
        <button className="mr-btn" type="button" onClick={onSkip}>
          {S.straightenSkip}
        </button>
        <button className="mr-btn" type="button" onClick={onBack}>
          {S.back}
        </button>
      </div>
    </div>
  )
}
