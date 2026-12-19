import { useCallback, useEffect, useRef, useState } from 'react'
import { MAPREAD, TRACE } from '../game/constants.js'
import MapEditor from './MapEditor.jsx'
import SamplePicker from './SamplePicker.jsx'
import StraightenView from './StraightenView.jsx'
import { traceAssist } from './traceAssist.js'
import { warpPerspective } from './homography.js'
import { blankMap, parseMapJson } from './editorOps.js'
import { chooseGrid } from './photoToMap.js'
import { servedModelLabel } from './servedModel.js'
import { exampleSources, loadExample, mapThumbUrl } from './examples.js'
import './mapread.css'

const C = MAPREAD.colors
const S = MAPREAD.strings
const P = MAPREAD.preview
const TS = TRACE.strings
const TC = TRACE.colors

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
  // original-resolution copy kept only in memory (never stored; sent to Fireworks only if READ WITH AI is clicked)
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
  const [phase, setPhase] = useState('pick') // pick | straighten | choice | tracing | editor | error
  const [image, setImage] = useState(null) // prepared photo (straighten step)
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
  const [traced, setTraced] = useState(null) // { map, issues, notes, aiTraced?, preTraced? } for the editor
  const [notice, setNotice] = useState(null) // { kind: 'ended' | 'failed' } shown at the top of the editor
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
  const readReqRef = useRef(0)
  // AI reader availability from GET /api/read-map: pending | available | unavailable | no-answer
  const availabilityRef = useRef({ state: 'pending', reason: null })

  useEffect(() => {
    aliveRef.current = true

    // Availability check when the upload screen opens. Never blocks the UI:
    // the pick screen renders immediately and this resolves (or times out) in
    // the background. No answer within status.timeoutMs counts as unavailable.
    const statusController = new AbortController()
    const statusTimer = window.setTimeout(() => statusController.abort(), MAPREAD.status.timeoutMs)
    fetch('/api/read-map', { method: 'GET', signal: statusController.signal })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('status'))))
      .then((payload) => {
        if (!aliveRef.current) return
        if (payload?.ok && payload.available === true) {
          availabilityRef.current = { state: 'available', reason: null }
        } else if (payload?.ok && payload.available === false) {
          availabilityRef.current = { state: 'unavailable', reason: payload.reason ?? null }
        } else {
          availabilityRef.current = { state: 'no-answer', reason: null }
        }
      })
      .catch(() => {
        if (!aliveRef.current) return
        if (availabilityRef.current.state === 'pending') {
          availabilityRef.current = { state: 'no-answer', reason: null }
        }
      })
      .finally(() => window.clearTimeout(statusTimer))

    return () => {
      aliveRef.current = false
      window.clearTimeout(statusTimer)
      statusController.abort()
      abortRef.current?.abort()
      window.clearInterval(stageTimerRef.current)
    }
  }, [])

  const stopStageTimer = () => {
    window.clearInterval(stageTimerRef.current)
    stageTimerRef.current = null
  }

  // ---- editor opening helpers ----------------------------------------------

  // Opens the editor with the straightened photo underlay. Used by TRACE ON MY
  // DEVICE, by AI failures (with a notice) and by pre-traced examples.
  const openEditorWithPhoto = useCallback((canvas, preTraced, noticeKind = null) => {
    let map = null
    if (preTraced) map = parseMapJson(JSON.stringify(preTraced))
    const isPreTraced = Boolean(map)
    if (!map) {
      const aspect = canvas.width && canvas.height ? canvas.width / canvas.height : 4 / 3
      const { width, height } = chooseGrid(aspect)
      map = blankMap(width, height)
    }
    setTraceResult(null)
    setNotice(noticeKind ? { kind: noticeKind } : null)
    setTraced({ map, issues: [], notes: [], preTraced: isPreTraced, aiTraced: false })
    setPhase('editor')
  }, [])

  // Notice to show when AI reading is not offered after straightening:
  // only ENDED, or a status check that got no answer. DISABLED / NO_KEY show
  // nothing, so the flow is exactly the on-device one.
  const noticeForAvailability = () => {
    const av = availabilityRef.current
    if (av.state === 'unavailable' && av.reason === 'ENDED') return 'ended'
    if (av.state === 'no-answer') return 'failed'
    return null
  }

  const afterStraighten = useCallback(
    (canvas, preTraced) => {
      if (preTraced) {
        openEditorWithPhoto(canvas, preTraced, null)
        return
      }
      if (availabilityRef.current.state === 'available') {
        setNotice(null)
        setPhase('choice')
        return
      }
      openEditorWithPhoto(canvas, null, noticeForAvailability())
    },
    [openEditorWithPhoto],
  )

  // ---- AI read: READ WITH AI ------------------------------------------------

  const cancelRead = () => {
    readReqRef.current++
    abortRef.current?.abort()
    abortRef.current = null
    stopStageTimer()
    setPhase('choice')
  }

  const runRead = useCallback(async () => {
    const canvas = straightened?.canvas
    if (!canvas) return
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    const token = ++readReqRef.current
    setNotice(null)
    setStageIndex(0)
    setPhase('tracing')

    stopStageTimer()
    stageTimerRef.current = window.setInterval(() => {
      setStageIndex((i) => (i + 1) % MAPREAD.tracing.stages.length)
    }, MAPREAD.tracing.stageMs)

    const timeout = window.setTimeout(() => controller.abort(), MAPREAD.image.requestTimeoutMs)
    // A cancel or a newer request bumps the token: any late reply is ignored.
    const stillCurrent = () =>
      aliveRef.current && readReqRef.current === token && abortRef.current === controller
    const failToEditor = (kind) => {
      if (!stillCurrent()) return
      stopStageTimer()
      abortRef.current = null
      openEditorWithPhoto(canvas, null, kind)
    }

    try {
      const dataUrl = canvas.toDataURL('image/jpeg', MAPREAD.image.jpegQuality)
      const base64 = dataUrl.split(',')[1] || ''
      if (!base64) throw new Error('empty image')
      const response = await fetch('/api/read-map', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: base64, width: canvas.width, height: canvas.height }),
        signal: controller.signal,
      })
      let payload = null
      try {
        payload = await response.json()
      } catch {
        payload = null
      }
      if (!stillCurrent()) return
      if (response.ok && payload?.ok && payload?.map) {
        stopStageTimer()
        abortRef.current = null
        setTraceResult(null)
        setNotice(null)
        setTraced({
          map: payload.map,
          issues: Array.isArray(payload.issues) ? payload.issues : [],
          notes: Array.isArray(payload.data?.warnings) ? payload.data.warnings : [],
          preTraced: false,
          aiTraced: true,
          servedModel: servedModelLabel(payload?.servedModel),
          confidence: payload.data?.confidence,
          mock: Boolean(payload.mock),
        })
        setPhase('editor')
        return
      }
      failToEditor(payload?.error?.code === 'ACCESS_ENDED' ? 'ended' : 'failed')
    } catch {
      if (!stillCurrent()) return
      failToEditor('failed')
    } finally {
      window.clearTimeout(timeout)
    }
  }, [straightened, openEditorWithPhoto])

  // ---- local flow state helpers --------------------------------------------

  const clearLocal = () => {
    traceReqRef.current++
    setStraightened(null)
    setTraceResult(null)
    setTraced(null)
    setNotice(null)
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
    [startLocalImage],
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
    readReqRef.current++
    abortRef.current?.abort()
    abortRef.current = null
    stopStageTimer()
    clearLocal()
    setImage(null)
    setError(null)
    setExamplesOpen(false)
    setBlankOpen(false)
    setPhase('pick')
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
      setTraced({ map, issues: [], notes: [], preTraced: true, aiTraced: false })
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
        afterStraighten(canvas, image.preTraced ?? null)
      } catch {
        // degenerate quad — leave the handles where they are
      }
    },
    [image, afterStraighten],
  )

  const skipStraighten = useCallback(() => {
    if (!image) return
    traceReqRef.current++
    setTraceResult(null)
    setStraightened(image)
    afterStraighten(image.canvas, image.preTraced ?? null)
  }, [image, afterStraighten])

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
    setTraced({ map: blankMap(spec.width, spec.height), issues: [], notes: [], aiTraced: false })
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

  const traceProps = straightened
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

  return (
    <div className="mr-screen" style={rootVars()}>
      <div className={`mr-panel mr-panel--${phase}`}>
        <Corners />

        {phase === 'pick' && (
          <div className="mr-pick">
            <p className="mr-kicker">{TS.kicker}</p>
            <h1 className="mr-title">{TS.title}</h1>
            <p className="mr-intro">{TS.intro}</p>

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
              <span className="mr-drop-hint">{TS.dropHint}</span>
              <input
                ref={inputRef}
                className="mr-file"
                type="file"
                accept={TRACE.image.accept}
                onChange={onInputChange}
                tabIndex={-1}
                aria-label={TS.dropTitle}
              />
            </div>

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

            {blankOpen && (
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

            {examplesOpen && examples && (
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

        {phase === 'choice' && straightened && (
          <div className="mr-choice">
            <p className="mr-kicker">{S.choiceKicker}</p>
            <h1 className="mr-title mr-title--small">{S.choiceTitle}</h1>
            <div className="mr-choice-grid">
              <div className="mr-choice-frame">
                <img className="mr-choice-photo" src={straightened.url} alt={S.choicePreviewAlt} />
              </div>
              <div className="mr-choice-side">
                <div className="mr-actions mr-actions--stack">
                  <button className="mr-btn mr-btn--primary" type="button" onClick={runRead}>
                    {S.choiceAi}
                  </button>
                  <button
                    className="mr-btn"
                    type="button"
                    onClick={() => openEditorWithPhoto(straightened.canvas, null, null)}
                  >
                    {S.choiceDevice}
                  </button>
                </div>
                <p className="mr-choice-note">{S.choiceNote}</p>
              </div>
            </div>
          </div>
        )}

        {phase === 'tracing' && (
          <div className="mr-tracing">
            <div className="mr-trace-grid">
              <div className="mr-photo-frame">
                {(straightened?.url || image?.url) && (
                  <img
                    className="mr-photo"
                    src={straightened?.url || image?.url}
                    alt="Evacuation map photo being read"
                  />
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
                <div className="mr-actions">
                  <button className="mr-btn" type="button" onClick={cancelRead}>
                    {S.cancel}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {phase === 'editor' && traced && (
          <MapEditor
            initialMap={traced.map}
            initialIssues={traced.issues}
            modelNotes={traced.notes}
            confidence={traced.aiTraced ? traced.confidence : null}
            mock={Boolean(traced.mock)}
            deviceTraced={!traced.aiTraced}
            aiTraced={Boolean(traced.aiTraced)}
            servedModel={traced.aiTraced ? traced.servedModel || '' : ''}
            preTraced={Boolean(traced.preTraced)}
            underlay={straightened ? { canvas: straightened.canvas } : null}
            trace={traceProps}
            notice={notice}
            onCloseNotice={() => setNotice(null)}
            onPlayMap={onPlayMap}
            onTryAnother={reset}
            onPlaySample={openSample}
          />
        )}

        {phase === 'error' && (
          <div className="mr-error" role="alert">
            <p className="mr-kicker mr-kicker--red">{S.errorTitle}</p>
            <p className="mr-error-msg">{error?.message || S.errorGeneric}</p>
            <div className="mr-actions">
              <button className="mr-btn" type="button" onClick={reset}>
                {S.tryAnother}
              </button>
              <button className="mr-btn" type="button" onClick={openSample}>
                {S.sample}
              </button>
            </div>
          </div>
        )}
      </div>
      {pickerOpen && (
        <SamplePicker samples={samples} onPick={pickSample} onClose={() => setPickerOpen(false)} />
      )}
    </div>
  )
}
