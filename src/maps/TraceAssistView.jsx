import { useEffect, useRef } from 'react'
import { TRACE } from '../game/constants.js'

const S = TRACE.strings
const C = TRACE.colors

/** Composite the wall mask (black ink / white paper) over the photo into a canvas. */
function drawMaskPreview(canvas, photoCanvas, imageData, mask) {
  const { width, height } = imageData
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  ctx.drawImage(photoCanvas, 0, 0, width, height)
  const src = imageData.data
  const m = mask.data
  const out = new ImageData(width, height)
  const o = out.data
  for (let i = 0, p = 0; i < width * height; i++, p += 4) {
    if (m[i]) {
      // ink: dark, nearly opaque
      o[p] = 11
      o[p + 1] = 13
      o[p + 2] = 16
      o[p + 3] = 235
    } else {
      // paper: white wash so the photo still shows through
      o[p] = 255
      o[p + 1] = 255
      o[p + 2] = 255
      o[p + 3] = 148
    }
    // keep the photo underneath the wash by pre-blending
    const a = o[p + 3] / 255
    const ia = 1 - a
    o[p] = Math.round(src[p] * ia + o[p] * a)
    o[p + 1] = Math.round(src[p + 1] * ia + o[p + 1] * a)
    o[p + 2] = Math.round(src[p + 2] * ia + o[p + 2] * a)
    o[p + 3] = 255
  }
  ctx.putImageData(out, 0, 0)
}

/**
 * STEP 3 · TRACE ASSIST. Sliders for DARKNESS and LINE THICKNESS, the
 * "walls are filled dark" toggle, a live black-and-white mask preview over
 * the photo, the list of coloured symbols found (accept / ignore each), and
 * a summary of the suggested grid. USE THIS TRACE opens the editor with the
 * photo as an underlay.
 */
export default function TraceAssistView({
  image,
  opts,
  onOptsChange,
  ignoredExits,
  onToggleExit,
  ignoreSeat,
  onToggleSeat,
  result,
  busy,
  onUse,
  onBack,
  onTryAnother,
}) {
  const maskRef = useRef(null)

  useEffect(() => {
    if (!result?.mask || !maskRef.current || !image) return
    drawMaskPreview(maskRef.current, image.canvas, image.imageData, result.mask)
  }, [result, image])

  const analysis = result?.analysis
  const blobs = result?.blobs
  const ignored = new Set(ignoredExits)

  return (
    <div className="tr-step tr-assist">
      <p className="mr-kicker">{S.assistKicker}</p>
      <h1 className="mr-title mr-title--small">{S.assistTitle}</h1>
      <p className="mr-intro">{S.assistHint}</p>

      <div className="tr-assist-grid">
        <div className="tr-assist-preview">
          <span className="tr-label">{S.maskLabel}</span>
          <div className="tr-mask-frame">
            <canvas ref={maskRef} className="tr-mask-canvas" aria-label="Wall mask preview over the photo" />
            {busy && <span className="tr-busy">{S.tracing}</span>}
          </div>
          {analysis && (
            <p className="tr-summary">
              {S.gridSummary(analysis.grid.width, analysis.grid.height)} ·{' '}
              {S.roomsSummary(analysis.floorRegions)} · {S.doorsSummary(analysis.doorCandidates.length)} ·{' '}
              {S.exitsSummary(result.map.exits.length)} ·{' '}
              {analysis.seatFound ? S.seatFound : S.seatMissing}
            </p>
          )}
        </div>

        <div className="tr-assist-side">
          <div className="tr-panel">
            <div className="tr-slider-row">
              <label className="tr-label" htmlFor="tr-darkness">
                {S.darkness}
              </label>
              <input
                id="tr-darkness"
                className="tr-slider"
                type="range"
                min={TRACE.sliders.darkness.min}
                max={TRACE.sliders.darkness.max}
                step={TRACE.sliders.darkness.step}
                value={opts.darkness}
                onChange={(e) => onOptsChange({ darkness: Number(e.target.value) })}
              />
              <span className="tr-value">{Number(opts.darkness).toFixed(2)}</span>
            </div>
            <div className="tr-slider-row">
              <label className="tr-label" htmlFor="tr-thickness">
                {S.thickness}
              </label>
              <input
                id="tr-thickness"
                className="tr-slider"
                type="range"
                min={TRACE.sliders.thickness.min}
                max={TRACE.sliders.thickness.max}
                step={TRACE.sliders.thickness.step}
                value={opts.lineThickness}
                onChange={(e) => onOptsChange({ lineThickness: Number(e.target.value) })}
              />
              <span className="tr-value">{opts.lineThickness}</span>
            </div>
            <button
              type="button"
              className={`mr-chip${opts.filled ? ' is-active' : ''}`}
              aria-pressed={Boolean(opts.filled)}
              onClick={() => onOptsChange({ filled: !opts.filled })}
            >
              {S.filled}
            </button>
          </div>

          <div className="tr-panel">
            <span className="tr-label">{S.blobsTitle}</span>
            {blobs && (blobs.exits.length > 0 || blobs.seat) ? (
              <ul className="tr-blob-list">
                {blobs.exits.map((b, i) => {
                  const off = ignored.has(i)
                  return (
                    <li key={`exit-${i}`} className={`tr-blob${off ? ' is-ignored' : ''}`}>
                      <span className="tr-blob-dot" style={{ background: off ? C.blobIgnored : C.blobExit }} />
                      <span className="tr-blob-name">
                        {S.exitBlob} {i + 1}
                      </span>
                      <span className="tr-blob-conf">{Math.round(b.confidence * 100)}%</span>
                      <button
                        type="button"
                        className={`mr-chip mr-chip--small${off ? '' : ' is-active'}`}
                        aria-pressed={!off}
                        onClick={() => onToggleExit(i)}
                      >
                        {off ? S.ignore : S.accept}
                      </button>
                    </li>
                  )
                })}
                {blobs.seat && (
                  <li className={`tr-blob${ignoreSeat ? ' is-ignored' : ''}`}>
                    <span
                      className="tr-blob-dot"
                      style={{ background: ignoreSeat ? C.blobIgnored : C.blobSeat }}
                    />
                    <span className="tr-blob-name">{S.seatBlob}</span>
                    <span className="tr-blob-conf">{Math.round(blobs.seat.confidence * 100)}%</span>
                    <button
                      type="button"
                      className={`mr-chip mr-chip--small${ignoreSeat ? '' : ' is-active'}`}
                      aria-pressed={!ignoreSeat}
                      onClick={onToggleSeat}
                    >
                      {ignoreSeat ? S.ignore : S.accept}
                    </button>
                  </li>
                )}
              </ul>
            ) : (
              <p className="mr-ed-note">{S.blobsEmpty}</p>
            )}
          </div>

          <p className="tr-device-note">{S.deviceNote}</p>
        </div>
      </div>

      <div className="mr-actions">
        <button
          className="mr-btn mr-btn--primary"
          type="button"
          disabled={busy || !result?.map}
          onClick={onUse}
        >
          {S.useTrace}
        </button>
        <button className="mr-btn" type="button" onClick={onBack}>
          {S.back}
        </button>
        <button className="mr-btn" type="button" onClick={onTryAnother}>
          {S.tryAnother}
        </button>
      </div>
    </div>
  )
}
