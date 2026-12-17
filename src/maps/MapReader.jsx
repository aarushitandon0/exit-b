import { useCallback, useEffect, useRef, useState } from 'react'
import { MAPREAD, TRACE } from '../game/constants.js'
import MapEditor from './MapEditor.jsx'
import SamplePicker from './SamplePicker.jsx'
import StraightenView from './StraightenView.jsx'
import { traceAssist } from './traceAssist.js'
import { warpPerspective } from './homography.js'
import { blankMap, parseMapJson } from './editorOps.js'
import { chooseGrid } from './photoToMap.js'
import { exampleSources, loadExample, mapThumbUrl } from './examples.js'
import './mapread.css'

const C = MAPREAD.colors
const S = MAPREAD.strings
const P = MAPREAD.preview
const TS = TRACE.strings
const TC = TRACE.colors

// Live Fireworks reader switch — OFF by default (see MAPREAD.liveAI in constants.js).
const LIVE_AI = Boolean(MAPREAD.liveAI)

function rootVars() {
  return {
    '--mr-bg': C.bg,
    '--mr-glow': C.glow,
    '--mr-panel': C.panel,
    '--mr-panel-border': C.panelBorder,
    '--mr-steel': C.steel,
    '--mr-steel-dim': C.steelDim,
    '--mr-steel-faint': C.steelFaint,
    '--mr-green': C.green,
    '--mr-amber': C.amber,
    '--mr-red': C.red,
    '--mr-ink': C.ink,
    '--mr-button-bg': C.buttonBg,
    '--mr-button-border': C.buttonBorder,
    '--mr-button-disabled': C.buttonDisabled,
    '--mr-primary-bg': C.buttonPrimaryBg,
    '--mr-primary-border': C.buttonPrimaryBorder,
    '--mr-photo-border': C.photoBorder,
    '--mr-pad': `${MAPREAD.layout.panelPad}px`,
    '--mr-gutter': `${MAPREAD.layout.gutter}px`,
    '--mr-gap': `${MAPREAD.layout.gap}px`,
    '--mr-panel-max': `${MAPREAD.layout.panelMax}px`,
    '--mr-radius': `${MAPREAD.layout.panelRadius}px`,
    '--mr-title': `${MAPREAD.layout.titleSize}`,
    '--mr-body': `${MAPREAD.layout.bodySize}`,
    '--mr-label': `${MAPREAD.layout.labelSize}`,
    '--mr-btn': `${MAPREAD.layout.buttonSize}`,
    '--mr-issue': `${MAPREAD.layout.issueSize}`,
    '--mr-bracket': `${P.bracket}px`,
    '--mr-bracket-inset': `${P.bracketInset}px`,
    '--mr-scan': `${MAPREAD.tracing.scanSeconds}s`,
    '--mr-photo-opacity': MAPREAD.tracing.photoOpacity,
    // TRACE block (straighten / trace assist / underlay)
    '--tr-quad-line': TC.quadLine,
    '--tr-handle': TC.handle,
    '--tr-handle-fill': TC.handleFill,
    '--tr-handle-active': TC.handleActive,
    '--tr-blob-exit': TC.blobExit,
    '--tr-blob-seat': TC.blobSeat,
    '--tr-blob-ignored': TC.blobIgnored,
    '--tr-panel-border': TC.panelBorder,
    '--tr-slider-track': TC.sliderTrack,
    '--tr-slider-fill': TC.sliderFill,
    '--tr-slider-thumb': TC.sliderThumb,
    '--tr-summary': TC.summaryText,
    '--tr-label-size': `${TRACE.layout.labelSize}`,
    '--tr-body-size': `${TRACE.layout.bodySize}`,
    '--tr-panel-pad': `${TRACE.layout.panelPad}px`,
    '--tr-gap': `${TRACE.layout.gap}px`,
    '--tr-preview-max': `${TRACE.layout.previewMax}px`,
    '--tr-slider-h': `${TRACE.layout.sliderHeight}px`,
  }
}

/** Resize a picked image in the browser for the live AI reader: long side <= maxSide, JPEG. */
function prepareImage(file) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//i.test(file.type || '')) {
      reject(Object.assign(new Error('not an image'), { code: 'UNREADABLE' }))
      return
    }
    const reader = new FileReader()
    reader.onerror = () => reject(Object.assign(new Error('unreadable'), { code: 'UNREADABLE' }))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(Object.assign(new Error('unreadable'), { code: 'UNREADABLE' }))
      img.onload = () => {
        try {
          const maxSide = MAPREAD.image.maxSide
          const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1))
          const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale))
          const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale))
          const canvas = document.createElement('canvas')
          canvas.width = w
          canvas.height = h
          const ctx = canvas.getContext('2d')
          ctx.fillStyle = C.bg
          ctx.fillRect(0, 0, w, h)
          ctx.drawImage(img, 0, 0, w, h)
          const dataUrl = canvas.toDataURL('image/jpeg', MAPREAD.image.jpegQuality)
          const base64 = dataUrl.split(',')[1] || ''
          if (!base64) throw new Error('empty image')
          resolve({ dataUrl, base64, width: w, height: h })
        } catch {
          reject(Object.assign(new Error('unreadable'), { code: 'UNREADABLE' }))
        }
      }
      img.src = reader.result
    }
    reader.readAsDataURL(file)
  })
}

// ---- on-device image preparation (EXIF orientation, downscale, memory only) --

async function decodeImageFile(file) {
  if (!file || !/^image\//i.test(file.type || '')) {
    throw Object.assign(new Error('not an image'), { code: 'UNREADABLE' })
  }
  // createImageBitmap with imageOrientation: 'from-image' applies EXIF rotation.
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        release: () => bitmap.close?.(),
      }
    } catch {
      // fall through to <img> decoding
    }
  }
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(Object.assign(new Error('unreadable'), { code: 'UNREADABLE' }))
    reader.onload = () => resolve(reader.result)
    reader.readAsDataURL(file)
  })
  const img = await new Promise((resolve, reject) => {
    const el = new Image()
    el.onerror = () => reject(Object.assign(new Error('unreadable'), { code: 'UNREADABLE' }))
    el.onload = () => resolve(el)
    el.src = dataUrl
  })
  return {
    source: img,
    width: img.naturalWidth || img.width || 1,
    height: img.naturalHeight || img.height || 1,
    release: () => {},
  }
}

function canvasOf(source, width, height, maxSide) {
  const scale = Math.min(1, maxSide / Math.max(width || 1, height || 1))
  const w = Math.max(1, Math.round((width || 1) * scale))
  const h = Math.max(1, Math.round((height || 1) * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = C.bg
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(source, 0, 0, w, h)
  return canvas
}

function wrapCanvas(canvas, originalCanvas = canvas) {
  const ctx = canvas.getContext('2d')
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
  return {
    canvas,
    url: canvas.toDataURL('image/jpeg', TRACE.image.jpegQuality),
    imageData,
    width: canvas.width,
    height: canvas.height,
    originalCanvas,
  }
}

async function prepareLocalImage(file) {
  const decoded = await decodeImageFile(file)
  // original-resolution copy kept only in memory (never uploaded or stored)
  const original = document.createElement('canvas')
  original.width = decoded.width
  original.height = decoded.height
  original.getContext('2d').drawImage(decoded.source, 0, 0, decoded.width, decoded.height)
  const down = canvasOf(decoded.source, decoded.width, decoded.height, TRACE.image.maxSide)
  decoded.release?.()
  return wrapCanvas(down, original)
}

function Corners() {
  return (
    <>
      <span className="mr-corner mr-corner--tl" aria-hidden="true" />
      <span className="mr-corner mr-corner--tr" aria-hidden="true" />
      <span className="mr-corner mr-corner--bl" aria-hidden="true" />
      <span className="mr-corner mr-corner--br" aria-hidden="true" />
    </>
  )
}

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------

export default function MapReader({ onBack, onPlaySample, onPlayMap, samples = [] }) {
  const [pickerOpen, setPickerOpen] = useState(false)
  const [phase, setPhase] = useState('pick') // pick | straighten | editor (+ live AI: tracing | result | error)
  const [image, setImage] = useState(null) // live AI: { dataUrl, base64 } · local: prepared image
  const [result, setResult] = useState(null) // live AI result
  const [error, setError] = useState(null)
  const [busyFile, setBusyFile] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const [stageIndex, setStageIndex] = useState(0)

  // local tracing state
  const [straightened, setStraightened] = useState(null)
  const [traceOpts, setTraceOpts] = useState(() => ({
    darkness: TRACE.assist.darkness,
    lineThickness: TRACE.assist.lineThickness,
    filled: TRACE.assist.filled,
  }))
  const [ignoredExits, setIgnoredExits] = useState([])
  const [ignoreSeat, setIgnoreSeat] = useState(false)
  const [traceResult, setTraceResult] = useState(null)
  const [traced, setTraced] = useState(null) // { map, issues, notes } for the editor
  const [blankOpen, setBlankOpen] = useState(false)
  const [examplesOpen, setExamplesOpen] = useState(false)
  const [examples, setExamples] = useState(null)
  const [exampleBusy, setExampleBusy] = useState(false)

  const inputRef = useRef(null)
  const cameraRef = useRef(null)
  const abortRef = useRef(null)
  const stageTimerRef = useRef(null)
  const aliveRef = useRef(true)
  const traceReqRef = useRef(0)

  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
      abortRef.current?.abort()
      window.clearInterval(stageTimerRef.current)
    }
  }, [])

  const stopStageTimer = () => {
    window.clearInterval(stageTimerRef.current)
    stageTimerRef.current = null
  }

  // ---- live AI reader (optional, off by default) ---------------------------

  const runRead = useCallback(async (base64) => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setError(null)
    setResult(null)
    setStageIndex(0)
    setPhase('tracing')

    stopStageTimer()
    stageTimerRef.current = window.setInterval(() => {
      setStageIndex((i) => (i + 1) % MAPREAD.tracing.stages.length)
    }, MAPREAD.tracing.stageMs)

    const timeout = window.setTimeout(() => controller.abort(), MAPREAD.image.requestTimeoutMs)
    try {
      const response = await fetch('/api/read-map', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: base64 }),
        signal: controller.signal,
      })
      let payload = null
      try {
        payload = await response.json()
      } catch {
        payload = null
      }
      if (!aliveRef.current) return
      if (!response.ok || !payload?.ok || !payload?.map) {
        const message = payload?.error?.message || S.errorGeneric
        throw Object.assign(new Error(message), { userMessage: message })
      }
      stopStageTimer()
      setResult(payload)
      setPhase('result')
    } catch (err) {
      if (!aliveRef.current) return
      stopStageTimer()
      const message = err?.userMessage || S.errorGeneric
      setError({ message })
      setPhase('error')
    } finally {
      window.clearTimeout(timeout)
    }
  }, [])

  // ---- local flow state helpers --------------------------------------------

  const clearLocal = () => {
    traceReqRef.current++
    setStraightened(null)
    setTraceResult(null)
    setTraced(null)
    setIgnoredExits([])
    setIgnoreSeat(false)
    setTraceOpts({
      darkness: TRACE.assist.darkness,
      lineThickness: TRACE.assist.lineThickness,
      filled: TRACE.assist.filled,
    })
  }

  const startLocalImage = useCallback((prepared) => {
    clearLocal()
    setError(null)
    setImage(prepared)
    setPhase('straighten')
  }, [])

  // ---- file / camera / drop ------------------------------------------------

  const handleFile = useCallback(
    async (file) => {
      if (!file) return
      if (LIVE_AI) {
        setBusyFile(true)
        setError(null)
        try {
          const prepared = await prepareImage(file)
          if (!aliveRef.current) return
          setImage(prepared)
          setBusyFile(false)
          runRead(prepared.base64)
        } catch {
          if (!aliveRef.current) return
          setBusyFile(false)
          setError({ message: S.errorUnreadable })
          setPhase('error')
        }
        return
      }
      setBusyFile(true)
      setError(null)
      try {
        const prepared = await prepareLocalImage(file)
        if (!aliveRef.current) return
        setBusyFile(false)
        startLocalImage(prepared)
      } catch {
        if (!aliveRef.current) return
        setBusyFile(false)
        setError({ message: TS.errorUnreadable })
        setPhase('error')
      }
    },
    [runRead, startLocalImage],
  )

  const onInputChange = (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    handleFile(file)
  }

  const onDrop = (event) => {
    event.preventDefault()
    setDragOver(false)
    const file = event.dataTransfer?.files?.[0]
    handleFile(file)
  }

  const reset = () => {
    abortRef.current?.abort()
    stopStageTimer()
    clearLocal()
    setImage(null)
    setResult(null)
    setError(null)
    setExamplesOpen(false)
    setBlankOpen(false)
    setPhase('pick')
  }

  const retry = () => {
    if (LIVE_AI && image?.base64) runRead(image.base64)
  }

  // ---- examples ------------------------------------------------------------

  const openExamples = () => {
    if (!examples) {
      const list = exampleSources().map((e) => ({
        ...e,
        thumb: e.synthetic
          ? e.canvas.toDataURL('image/jpeg', 0.72)
          : e.url || (e.preTraced ? mapThumbUrl(e.preTraced) : ''),
      }))
      setExamples(list)
    }
    setExamplesOpen((v) => !v)
  }

  const pickExample = async (example) => {
    setExamplesOpen(false)
    setError(null)
    // Pre-traced map examples have no photo: open the traced map in the editor
    // directly, with no underlay and no straighten step.
    if (!example.synthetic && !example.url && example.preTraced) {
      const map = parseMapJson(JSON.stringify(example.preTraced))
      if (!map) {
        setError({ message: TS.errorUnreadable })
        setPhase('error')
        return
      }
      clearLocal()
      setImage(null)
      setTraced({ map, issues: [], notes: [], preTraced: true })
      setPhase('editor')
      return
    }
    setExampleBusy(true)
    try {
      const prepared = await loadExample(example)
      if (!aliveRef.current) return
      setExampleBusy(false)
      startLocalImage({
        ...prepared,
        synthetic: Boolean(example.synthetic),
        preTraced: example.preTraced ?? null,
      })
    } catch {
      if (!aliveRef.current) return
      setExampleBusy(false)
      setError({ message: TS.errorUnreadable })
      setPhase('error')
    }
  }

  // ---- straighten ----------------------------------------------------------

  // Default after straighten: the editor with the photo underlay and the room
  // tools. A pre-traced example map loads when public/examples/<name>.map.json
  // exists; otherwise the grid starts empty (outer ring, open floor).
  const openEditorWithPhoto = useCallback((canvas, preTraced) => {
    let map = null
    if (preTraced) map = parseMapJson(JSON.stringify(preTraced))
    const isPreTraced = Boolean(map)
    if (!map) {
      const aspect = canvas.width && canvas.height ? canvas.width / canvas.height : 4 / 3
      const { width, height } = chooseGrid(aspect)
      map = blankMap(width, height)
    }
    setTraceResult(null)
    setTraced({ map, issues: [], notes: [], preTraced: isPreTraced })
    setPhase('editor')
  }, [])

  const applyStraighten = useCallback(
    (quad) => {
      if (!image) return
      try {
        const out = warpPerspective(image.imageData, quad, {
          outLongSide: TRACE.straighten.outLongSide,
        })
        const canvas = document.createElement('canvas')
        canvas.width = out.width
        canvas.height = out.height
        canvas.getContext('2d').putImageData(new ImageData(out.data, out.width, out.height), 0, 0)
        traceReqRef.current++
        setTraceResult(null)
        setStraightened(wrapCanvas(canvas))
        openEditorWithPhoto(canvas, image.preTraced ?? null)
      } catch {
        // degenerate quad — leave the handles where they are
      }
    },
    [image, openEditorWithPhoto],
  )

  const skipStraighten = useCallback(() => {
    if (!image) return
    traceReqRef.current++
    setTraceResult(null)
    setStraightened(image)
    openEditorWithPhoto(image.canvas, image.preTraced ?? null)
  }, [image, openEditorWithPhoto])

  const onToggleExit = useCallback((i) => {
    setIgnoredExits((prev) => (prev.includes(i) ? prev.filter((x) => x !== i) : [...prev, i]))
  }, [])
  const onToggleSeat = useCallback(() => setIgnoreSeat((v) => !v), [])

  // AUTO-SUGGEST in the editor (optional): run the pure trace assist with the
  // current settings and hand the suggested map to the editor's undo history.
  const suggestAgain = useCallback(() => {
    if (!straightened) return null
    const res = traceAssist(straightened.imageData, {
      ...traceOpts,
      ignoreExits: ignoredExits,
      ignoreSeat,
    })
    setTraceResult(res)
    return { map: res.map, issues: res.issues, notes: res.notes, blobs: res.blobs }
  }, [straightened, traceOpts, ignoredExits, ignoreSeat])

  const chooseBlank = (spec) => {
    clearLocal()
    setImage(null)
    setTraced({ map: blankMap(spec.width, spec.height), issues: [], notes: [] })
    setBlankOpen(false)
    setPhase('editor')
  }

  const openSample = () => {
    if (samples.length > 0) setPickerOpen(true)
    else onPlaySample?.()
  }
  const pickSample = (sampleMap) => {
    setPickerOpen(false)
    onPlaySample?.(sampleMap)
  }

  return (
    <div className="mr-screen" style={rootVars()}>
      <div className={`mr-panel mr-panel--${phase}`}>
        <Corners />

        {phase === 'pick' && (
          <div className="mr-pick">
            <p className="mr-kicker">{LIVE_AI ? S.kicker : TS.kicker}</p>
            <h1 className="mr-title">{LIVE_AI ? S.title : TS.title}</h1>
            <p className="mr-intro">{LIVE_AI ? S.intro : TS.intro}</p>

            <div
              className={`mr-drop${dragOver ? ' is-over' : ''}${busyFile ? ' is-busy' : ''}`}
              role="button"
              tabIndex={0}
              onClick={() => !busyFile && inputRef.current?.click()}
              onKeyDown={(e) => {
                if ((e.key === 'Enter' || e.key === ' ') && !busyFile) {
                  e.preventDefault()
                  inputRef.current?.click()
                }
              }}
              onDragOver={(e) => {
                e.preventDefault()
                setDragOver(true)
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={onDrop}
            >
              <span className="mr-drop-mark" aria-hidden="true">
                +
              </span>
              <span className="mr-drop-title">{busyFile ? S.dropBusy : TS.dropTitle}</span>
              <span className="mr-drop-hint">{LIVE_AI ? S.dropHint : TS.dropHint}</span>
              <input
                ref={inputRef}
                className="mr-file"
                type="file"
                accept={LIVE_AI ? MAPREAD.image.accept : TRACE.image.accept}
                onChange={onInputChange}
                tabIndex={-1}
                aria-label={TS.dropTitle}
              />
            </div>

            {!LIVE_AI && (
              <div className="tr-pick-extras">
                <button
                  className="mr-btn"
                  type="button"
                  disabled={busyFile || exampleBusy}
                  onClick={() => cameraRef.current?.click()}
                >
                  {TS.camera}
                </button>
                <input
                  ref={cameraRef}
                  className="mr-file"
                  type="file"
                  accept={TRACE.image.captureAccept}
                  capture="environment"
                  onChange={onInputChange}
                  tabIndex={-1}
                  aria-label={TS.camera}
                />
                <button
                  className="mr-btn"
                  type="button"
                  disabled={exampleBusy}
                  onClick={openExamples}
                  aria-expanded={examplesOpen}
                >
                  {exampleBusy ? S.dropBusy : TS.example}
                </button>
                <button
                  className="mr-btn"
                  type="button"
                  onClick={() => setBlankOpen((v) => !v)}
                  aria-expanded={blankOpen}
                >
                  {TS.blankTitle}
                </button>
              </div>
            )}

            {!LIVE_AI && blankOpen && (
              <div className="tr-choice-panel">
                <span className="tr-label">{TS.blankTitle}</span>
                <p className="mr-ed-note">{TS.blankHint}</p>
                <div className="mr-chip-row">
                  {TRACE.blank.map((spec) => (
                    <button
                      key={spec.id}
                      type="button"
                      className="mr-chip"
                      onClick={() => chooseBlank(spec)}
                    >
                      {spec.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {!LIVE_AI && examplesOpen && examples && (
              <div className="tr-choice-panel tr-examples">
                <div className="tr-choice-head">
                  <span className="tr-label">{TS.examplesTitle}</span>
                  <button className="mr-btn mr-btn--small" type="button" onClick={() => setExamplesOpen(false)}>
                    {TS.close}
                  </button>
                </div>
                <div className="tr-example-grid">
                  {examples.map((ex) => (
                    <button
                      key={ex.id}
                      type="button"
                      className="tr-example-card"
                      onClick={() => pickExample(ex)}
                    >
                      <img className="tr-example-thumb" src={ex.thumb} alt="" />
                      <span className="tr-example-name">{ex.name}</span>
                      <span
                        className={`tr-example-badge${ex.synthetic ? ' is-synthetic' : ''}${ex.preTraced ? ' is-pretraced' : ''}`}
                      >
                        {ex.preTraced
                          ? TS.preTracedBadge
                          : ex.synthetic
                            ? TS.syntheticBadge
                            : TS.exampleRealBadge}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="mr-actions">
              <button className="mr-btn mr-btn--primary" type="button" onClick={openSample}>
                {S.sample}
              </button>
              <button className="mr-btn" type="button" onClick={onBack}>
                {S.back}
              </button>
            </div>
          </div>
        )}

        {phase === 'straighten' && image && (
          <StraightenView
            key={image.url}
            image={image}
            onApply={applyStraighten}
            onSkip={skipStraighten}
            onBack={reset}
          />
        )}

        {phase === 'editor' && traced && (
          <MapEditor
            initialMap={traced.map}
            initialIssues={traced.issues}
            modelNotes={traced.notes}
            confidence={null}
            mock={false}
            deviceTraced
            preTraced={Boolean(traced.preTraced)}
            underlay={straightened ? { canvas: straightened.canvas } : null}
            trace={
              straightened
                ? {
                    opts: traceOpts,
                    onChangeOpts: (patch) => setTraceOpts((o) => ({ ...o, ...patch })),
                    blobs: traceResult?.blobs ?? null,
                    ignoredExits,
                    onToggleExit,
                    ignoreSeat,
                    onToggleSeat,
                    onSuggestAgain: suggestAgain,
                  }
                : null
            }
            onPlayMap={onPlayMap}
            onTryAnother={reset}
            onPlaySample={openSample}
          />
        )}

        {LIVE_AI && phase === 'tracing' && (
          <div className="mr-tracing">
            <div className="mr-trace-grid">
              <div className="mr-photo-frame">
                {image?.dataUrl && (
                  <img className="mr-photo" src={image.dataUrl} alt="Evacuation map photo being read" />
                )}
                <span className="mr-scan-trail" aria-hidden="true" />
                <span className="mr-scan-line" aria-hidden="true" />
                <span className="mr-photo-corner mr-photo-corner--tl" aria-hidden="true" />
                <span className="mr-photo-corner mr-photo-corner--tr" aria-hidden="true" />
                <span className="mr-photo-corner mr-photo-corner--bl" aria-hidden="true" />
                <span className="mr-photo-corner mr-photo-corner--br" aria-hidden="true" />
              </div>
              <div className="mr-trace-info">
                <p className="mr-kicker">{S.tracingTitle}</p>
                <ul className="mr-stages" aria-live="polite">
                  {MAPREAD.tracing.stages.map((stage, i) => (
                    <li
                      key={stage}
                      className={`mr-stage${i === stageIndex ? ' is-active' : ''}${i < stageIndex ? ' is-done' : ''}`}
                    >
                      <span className="mr-stage-dot" aria-hidden="true" />
                      {stage}
                    </li>
                  ))}
                </ul>
                <p className="mr-trace-note">{S.tracingNote}</p>
              </div>
            </div>
          </div>
        )}

        {phase === 'error' && (
          <div className="mr-error" role="alert">
            <p className="mr-kicker mr-kicker--red">{S.errorTitle}</p>
            <p className="mr-error-msg">{error?.message || S.errorGeneric}</p>
            <div className="mr-actions">
              {LIVE_AI && (
                <button className="mr-btn mr-btn--primary" type="button" onClick={retry}>
                  {S.retry}
                </button>
              )}
              <button className="mr-btn" type="button" onClick={reset}>
                {S.tryAnother}
              </button>
              <button className="mr-btn" type="button" onClick={openSample}>
                {S.sample}
              </button>
            </div>
          </div>
        )}

        {LIVE_AI && phase === 'result' && result?.map && (
          <MapEditor
            initialMap={result.map}
            initialIssues={result.issues ?? []}
            modelNotes={Array.isArray(result.data?.warnings) ? result.data.warnings : []}
            confidence={result.data?.confidence}
            mock={Boolean(result.mock)}
            onPlayMap={onPlayMap}
            onTryAnother={reset}
            onPlaySample={openSample}
          />
        )}
      </div>
      {pickerOpen && (
        <SamplePicker samples={samples} onPick={pickSample} onClose={() => setPickerOpen(false)} />
      )}
    </div>
  )
}
