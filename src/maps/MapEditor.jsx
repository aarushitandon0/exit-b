import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ANALYSIS, EDITOR, MAPREAD, TRACE } from '../game/constants.js'
import { analyzeBuilding } from '../game/buildingAnalysis.js'
import HeatMap from '../game/HeatMap.jsx'
import {
  paintCell,
  fillRect,
  placeExit,
  placeSeat,
  placeRoom,
  placeCorridor,
  toggleDoor,
  resizeMap,
  parseMapJson,
  isOuterWallCell,
  setBuildingType,
  createHistory,
  commit,
  undo,
  redo,
  resetHistory,
  canUndo,
  canRedo,
  validateEditorMap,
  blockedExitForSeat,
} from './editorOps.js'
import { seatsOf } from './seats.js'
import { servedModelLabel } from './servedModel.js'
import EditorCanvas from './EditorCanvas.jsx'

const S = EDITOR.strings
const E = EDITOR.colors
const L = EDITOR.layout
const MR = MAPREAD.strings

function edVars() {
  return {
    '--ed-tool-bg': E.toolBg,
    '--ed-tool-border': E.toolBorder,
    '--ed-tool-text': E.toolText,
    '--ed-tool-active-bg': E.toolActiveBg,
    '--ed-tool-active-border': E.toolActiveBorder,
    '--ed-tool-active-text': E.toolActiveText,
    '--ed-tool-key': E.toolKey,
    '--ed-chip-bg': E.chipBg,
    '--ed-chip-border': E.chipBorder,
    '--ed-chip-text': E.chipText,
    '--ed-chip-active-bg': E.chipActiveBg,
    '--ed-chip-active-border': E.chipActiveBorder,
    '--ed-chip-active-text': E.chipActiveText,
    '--ed-blocked-exit': E.blockedExit,
    '--ed-open-exit': E.openExit,
    '--ed-exit-id': E.exitId,
    '--ed-list-border': E.listBorder,
    '--ed-status-ok': E.statusOk,
    '--ed-status-warn': E.statusWarn,
    '--ed-status-error': E.statusError,
    '--ed-pretraced': E.preTracedBadge,
    '--ed-toolbar-gap': `${L.toolbarGap}px`,
    '--ed-tool-pad-x': `${L.toolPadX}px`,
    '--ed-tool-pad-y': `${L.toolPadY}px`,
    '--ed-tool-font': `${L.toolFont}`,
    '--ed-tool-key-font': `${L.toolKeyFont}`,
    '--ed-tool-radius': `${L.toolRadius}px`,
    '--ed-chip-font': `${L.chipFont}`,
    '--ed-chip-pad-x': `${L.chipPadX}px`,
    '--ed-chip-pad-y': `${L.chipPadY}px`,
    '--ed-stack-gap': `${L.stackGap}px`,
    '--ed-seat-ring': `${L.seatRing}px`,
    '--ed-seat-radius': `${L.seatRadius}px`,
    '--ed-exit-list-gap': `${L.exitListGap}px`,
    '--ed-exit-list-font': `${L.exitListFont}`,
  }
}

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi)

/**
 * Editable map tracing screen: headline + three-step hint, building-type chip
 * row, GRID SIZE / grid lines / photo underlay controls, optional AUTO-SUGGEST,
 * tool toolbar (ROOM, CORRIDOR, WALL, FLOOR, DOOR, EXIT, LIFT, SEAT, ERASE),
 * editable canvas, save/load/copy, live validation, the exit list with the
 * blocked usual exit marked, and the play buttons.
 *
 * All edits go through the pure operations in editorOps.js and live in an undo
 * history; the canvas drawing is EditorCanvas.jsx.
 */
export default function MapEditor({
  initialMap,
  initialIssues = [],
  modelNotes = [],
  confidence = null,
  mock = false,
  onPlayMap,
  onTryAnother,
  onPlaySample,
  underlay = null, // { canvas } — straightened photo behind the grid
  trace = null, // optional AUTO-SUGGEST settings + button
  deviceTraced = false, // show the "TRACED ON YOUR DEVICE" honesty line
  aiTraced = false, // show the "READ BY AI" honesty line instead
  servedModel = '', // model that served the AI read (shown as "READ THROUGH NEXUS AUTO · <name>")
  preTraced = false, // loaded from public/examples/<name>.map.json
  notice = null, // { kind: 'ended' | 'failed' } shown at the top (AI reader unavailable / failed)
  onCloseNotice,
}) {
  const [history, setHistory] = useState(() => createHistory(initialMap))
  const [tool, setTool] = useState(EDITOR.tools[0].id)
  const [seatIndex, setSeatIndex] = useState(0)
  const [notes, setNotes] = useState(() => modelNotes)
  const [underlayOn, setUnderlayOn] = useState(true)
  const [underlayOpacity, setUnderlayOpacity] = useState(TRACE.underlay.opacity)
  const [gridOn, setGridOn] = useState(true)
  const [suggestBusy, setSuggestBusy] = useState(false)
  const [status, setStatus] = useState(null) // { text, kind: 'ok' | 'warn' | 'error' }
  // REPORT tab (mechanics 5): live building analysis + heat map, recomputed on
  // a short debounce after each edit while the tab is open.
  const [tab, setTab] = useState('trace') // 'trace' | 'report'
  const [report, setReport] = useState(null) // { analysis, ms, map }
  const historyRef = useRef(history)
  historyRef.current = history
  const toolRef = useRef(tool)
  toolRef.current = tool
  const importRef = useRef(null)

  const map = history.present
  const seats = useMemo(() => seatsOf(map), [map])
  const activeSeat = Math.min(seatIndex, Math.max(0, seats.length - 1))
  const blockedExit = useMemo(() => blockedExitForSeat(map, activeSeat), [map, activeSeat])
  const validation = useMemo(() => validateEditorMap(map), [map])

  // live validation + the trace / reader notes (carried through)
  const issues = useMemo(() => {
    const noteIssues = notes
      .filter((w) => typeof w === 'string' && w.trim())
      .map((message) => ({ level: 'warning', message: message.trim() }))
    return [...validation.issues, ...noteIssues]
  }, [validation, notes])
  const hasErrors = !validation.ok

  // keep the original reading's issues visible until the first edit
  const edited = history.past.length > 0 || history.future.length > 0
  const shownIssues =
    !edited && Array.isArray(initialIssues) && initialIssues.length > 0 ? initialIssues : issues

  const applyOp = useCallback((op) => {
    setStatus(null)
    setHistory((h) => commit(h, op(h.present)))
  }, [])

  const onPaintCells = useCallback(
    (cells) => {
      const activeTool = toolRef.current
      const c = cells?.[0]
      if (!c) return
      if (activeTool === 'exit') {
        if (!isOuterWallCell(historyRef.current.present, c.x, c.y)) {
          setStatus({ text: S.exitInnerHint, kind: 'warn' })
          return
        }
        applyOp((m) => placeExit(m, c.x, c.y))
        return
      }
      if (activeTool === 'door') {
        applyOp((m) => toggleDoor(m, c.x, c.y))
        return
      }
      if (activeTool === 'seat') {
        applyOp((m) => placeSeat(m, c.x, c.y))
        return
      }
      applyOp((m) => {
        let cur = m
        for (const cell of cells) cur = paintCell(cur, cell.x, cell.y, activeTool)
        return cur
      })
    },
    [applyOp],
  )

  const onRect = useCallback(
    (x0, y0, x1, y1) => {
      const activeTool = toolRef.current
      const cur = historyRef.current.present
      const rect = { x0, y0, x1, y1 }
      let next
      if (activeTool === 'room') next = placeRoom(cur, rect)
      else if (activeTool === 'corridor') next = placeCorridor(cur, rect)
      else next = fillRect(cur, x0, y0, x1, y1, activeTool)
      if (next === cur) {
        if (activeTool === 'corridor') setStatus({ text: S.corridorHint, kind: 'warn' })
        return
      }
      setStatus(null)
      setHistory((h) => commit(h, next))
    },
    [],
  )

  const doUndo = useCallback(() => {
    setStatus(null)
    setHistory((h) => undo(h))
  }, [])
  const doRedo = useCallback(() => {
    setStatus(null)
    setHistory((h) => redo(h))
  }, [])
  const doReset = useCallback(() => {
    setHistory((h) => resetHistory(h))
    setSeatIndex(0)
    setNotes(modelNotes)
    setStatus(null)
  }, [modelNotes])

  // GRID SIZE: change the width in cells; height follows the photo aspect
  const changeGridWidth = useCallback(
    (value) => {
      const w = clamp(Math.round(Number(value) || map.width), EDITOR.grid.min, EDITOR.grid.max)
      const aspect =
        underlay?.canvas?.width && underlay?.canvas?.height
          ? underlay.canvas.height / underlay.canvas.width
          : map.height / map.width
      const h = clamp(Math.round(w * aspect), EDITOR.grid.minHeight, EDITOR.grid.maxHeight)
      applyOp((m) => resizeMap(m, w, h))
    },
    [applyOp, map.width, map.height, underlay],
  )

  // save / load / copy map JSON
  const doExport = useCallback(() => {
    try {
      const blob = new Blob([JSON.stringify(map, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = S.exportFilename
      document.body.appendChild(a)
      a.click()
      a.remove()
      // keep the blob URL alive long enough for slow download managers
      window.setTimeout(() => URL.revokeObjectURL(url), 30000)
      setStatus({ text: S.exportOk, kind: 'ok' })
    } catch {
      setStatus({ text: S.exportError, kind: 'error' })
    }
  }, [map])

  const doImportFile = useCallback(async (event) => {
    const file = event.target?.files?.[0]
    if (event.target) event.target.value = ''
    if (!file) return
    try {
      const text = await file.text()
      const parsed = parseMapJson(text)
      if (!parsed) {
        setStatus({ text: S.importError, kind: 'error' })
        return
      }
      setHistory((h) => commit(h, parsed))
      setSeatIndex(0)
      setNotes([])
      setStatus({ text: S.importOk, kind: 'ok' })
    } catch {
      setStatus({ text: S.importError, kind: 'error' })
    }
  }, [])

  const doCopy = useCallback(async () => {
    const text = JSON.stringify(map, null, 2)
    let ok = false
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text)
        ok = true
      }
    } catch {
      ok = false
    }
    if (!ok) {
      try {
        const ta = document.createElement('textarea')
        ta.value = text
        ta.setAttribute('readonly', '')
        ta.style.position = 'fixed'
        ta.style.left = '-9999px'
        document.body.appendChild(ta)
        ta.select()
        ok = document.execCommand('copy')
        ta.remove()
      } catch {
        ok = false
      }
    }
    setStatus(ok ? { text: S.copied, kind: 'ok' } : { text: S.copyFailed, kind: 'error' })
  }, [map])

  // keyboard: tool shortcuts + G grid lines + P underlay + Ctrl+Z / Ctrl+Shift+Z
  useEffect(() => {
    const onKeyDown = (e) => {
      const target = e.target
      const tag = target?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return
      const key = (e.key || '').toLowerCase()
      if (e.ctrlKey || e.metaKey) {
        if (key === 'z') {
          e.preventDefault()
          if (e.shiftKey) doRedo()
          else doUndo()
        } else if (key === 'y') {
          e.preventDefault()
          doRedo()
        }
        return
      }
      if (e.altKey) return
      const upper = (e.key || '').toUpperCase()
      if (upper === 'P' && underlay) {
        e.preventDefault()
        setUnderlayOn((v) => !v)
        return
      }
      if (upper === 'G') {
        e.preventDefault()
        setGridOn((v) => !v)
        return
      }
      const match = EDITOR.tools.find((t) => t.key === upper)
      if (match) {
        e.preventDefault()
        setTool(match.id)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [doUndo, doRedo, underlay])

  const doSuggestAgain = useCallback(() => {
    if (!trace?.onSuggestAgain) return
    setSuggestBusy(true)
    // let the button paint its busy state before the synchronous trace runs
    window.setTimeout(() => {
      try {
        const res = trace.onSuggestAgain()
        if (res?.map) {
          setHistory((h) => commit(h, res.map))
          setNotes(Array.isArray(res.notes) ? res.notes : [])
          setSeatIndex(0)
          setStatus({ text: S.autoSuggestDone, kind: 'ok' })
        }
      } finally {
        setSuggestBusy(false)
      }
    }, 0)
  }, [trace])

  // REPORT tab: analyse the map after a short debounce whenever it changes, so
  // the report is live after each edit and ready the moment the tab opens.
  useEffect(() => {
    const id = window.setTimeout(() => {
      const t0 = performance.now()
      const analysis = analyzeBuilding(map)
      setReport({ analysis, ms: performance.now() - t0, map })
    }, ANALYSIS.editor.debounceMs)
    return () => window.clearTimeout(id)
  }, [map])
  const reportStale = report !== null && report.map !== map

  const activeType = map.buildingType ?? 'auto'
  const confidencePct =
    typeof confidence === 'number' && Number.isFinite(confidence)
      ? Math.round(Math.max(0, Math.min(1, confidence)) * 100)
      : null

  return (
    <div className="mr-result" style={edVars()}>
      {notice && (
        <div className="mr-notice" role="status">
          <div className="mr-notice-body">
            <p className="mr-notice-title">
              {notice.kind === 'ended' ? MR.noticeEndedTitle : MR.noticeFailedTitle}
            </p>
            <p className="mr-notice-text">
              {notice.kind === 'ended' ? MR.noticeEndedBody : MR.noticeFailedBody}
            </p>
          </div>
          <div className="mr-notice-actions">
            <button
              className="mr-btn mr-btn--primary"
              type="button"
              onClick={doSuggestAgain}
              disabled={suggestBusy || !trace?.onSuggestAgain}
            >
              {TRACE.strings.suggestAgain}
            </button>
            <button className="mr-btn" type="button" onClick={onCloseNotice}>
              {TRACE.strings.close}
            </button>
          </div>
        </div>
      )}
      <div className="mr-result-head">
        <div>
          <p className="mr-kicker">{S.kicker}</p>
          <h1 className="mr-title mr-title--small">{S.title}</h1>
          <ol className="mr-steps" aria-label="How to trace">
            {S.steps.map((step) => (
              <li key={step} className="mr-step">
                {step}
              </li>
            ))}
          </ol>
        </div>
        <div className="mr-head-badges">
          {preTraced && <span className="mr-pretraced">{S.preTracedLabel}</span>}
          {mock && <span className="mr-mock">{MR.mockBadge}</span>}
        </div>
      </div>
      {aiTraced ? (
        <p className="tr-device-note tr-device-note--result">
          {servedModelLabel(servedModel) ? MR.aiNoteNexus(servedModelLabel(servedModel)) : MR.aiNote}
        </p>
      ) : (
        deviceTraced && <p className="tr-device-note tr-device-note--result">{TRACE.strings.deviceNote}</p>
      )}

      <div className="mr-result-grid">
        <div className="mr-editor">
          {/* building type chip row */}
          <div className="mr-ed-section">
            <span className="mr-label">{S.buildingTypeLabel}</span>
            <div className="mr-chip-row" role="group" aria-label={S.buildingTypeLabel}>
              {EDITOR.buildingTypes.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`mr-chip${activeType === t.id ? ' is-active' : ''}`}
                  aria-pressed={activeType === t.id}
                  onClick={() => applyOp((m) => setBuildingType(m, t.id))}
                >
                  {t.label}
                </button>
              ))}
            </div>
            {activeType === 'auto' && <p className="mr-ed-note">{S.buildingTypeAutoHint}</p>}
          </div>

          {/* grid size + grid lines + photo underlay */}
          <div className="mr-ed-section">
            <span className="mr-label">{S.gridLabel}</span>
            <div className="tr-slider-row">
              <input
                id="ed-grid-size"
                className="tr-slider"
                type="range"
                min={EDITOR.grid.min}
                max={EDITOR.grid.max}
                step={EDITOR.grid.step}
                value={clamp(map.width, EDITOR.grid.min, EDITOR.grid.max)}
                aria-label={S.gridLabel}
                onChange={(e) => changeGridWidth(e.target.value)}
              />
              <span className="tr-value">{`${map.width} × ${map.height}`}</span>
              <button
                type="button"
                className={`mr-chip mr-chip--small${gridOn ? ' is-active' : ''}`}
                aria-pressed={gridOn}
                onClick={() => setGridOn((v) => !v)}
              >
                {S.gridLines}
              </button>
            </div>
            {underlay && <p className="mr-ed-note">{S.gridHint}</p>}
          </div>

          {/* photo underlay controls */}
          {underlay && (
            <div className="mr-ed-section">
              <span className="mr-label">{TRACE.strings.underlayLabel}</span>
              <div className="tr-slider-row">
                <label className="tr-label" htmlFor="tr-underlay-opacity">
                  {TRACE.strings.underlayOpacity}
                </label>
                <input
                  id="tr-underlay-opacity"
                  className="tr-slider"
                  type="range"
                  min={TRACE.underlay.minOpacity}
                  max={TRACE.underlay.maxOpacity}
                  step={TRACE.underlay.step}
                  value={underlayOpacity}
                  onChange={(e) => setUnderlayOpacity(Number(e.target.value))}
                />
                <span className="tr-value">{Math.round(underlayOpacity * 100)}%</span>
                <button
                  type="button"
                  className={`mr-chip mr-chip--small${underlayOn ? ' is-active' : ''}`}
                  aria-pressed={underlayOn}
                  onClick={() => setUnderlayOn((v) => !v)}
                >
                  {underlayOn ? TRACE.strings.underlayToggle : TRACE.strings.underlayHidden}
                </button>
              </div>
            </div>
          )}

          {/* OPTIONAL AUTO-SUGGEST (the old trace assist, now a button) */}
          {trace && (
            <div className="mr-ed-section">
              <span className="mr-label">{TRACE.strings.traceSettings}</span>
              <p className="mr-ed-note">{S.autoSuggestNote}</p>
              <div className="tr-panel tr-panel--editor">
                <div className="tr-slider-row">
                  <label className="tr-label" htmlFor="ed-darkness">
                    {TRACE.strings.darkness}
                  </label>
                  <input
                    id="ed-darkness"
                    className="tr-slider"
                    type="range"
                    min={TRACE.sliders.darkness.min}
                    max={TRACE.sliders.darkness.max}
                    step={TRACE.sliders.darkness.step}
                    value={trace.opts.darkness}
                    onChange={(e) => trace.onChangeOpts({ darkness: Number(e.target.value) })}
                  />
                  <span className="tr-value">{Number(trace.opts.darkness).toFixed(2)}</span>
                </div>
                <div className="tr-slider-row">
                  <label className="tr-label" htmlFor="ed-thickness">
                    {TRACE.strings.thickness}
                  </label>
                  <input
                    id="ed-thickness"
                    className="tr-slider"
                    type="range"
                    min={TRACE.sliders.thickness.min}
                    max={TRACE.sliders.thickness.max}
                    step={TRACE.sliders.thickness.step}
                    value={trace.opts.lineThickness}
                    onChange={(e) => trace.onChangeOpts({ lineThickness: Number(e.target.value) })}
                  />
                  <span className="tr-value">{trace.opts.lineThickness}</span>
                </div>
                <div className="tr-ed-suggest-row">
                  <button
                    type="button"
                    className={`mr-chip mr-chip--small${trace.opts.filled ? ' is-active' : ''}`}
                    aria-pressed={Boolean(trace.opts.filled)}
                    onClick={() => trace.onChangeOpts({ filled: !trace.opts.filled })}
                  >
                    {TRACE.strings.filled}
                  </button>
                  <button
                    type="button"
                    className="mr-btn mr-btn--small"
                    disabled={suggestBusy}
                    onClick={doSuggestAgain}
                  >
                    {suggestBusy ? TRACE.strings.tracing : TRACE.strings.suggestAgain}
                  </button>
                </div>
                {trace.blobs && (trace.blobs.exits.length > 0 || trace.blobs.seat) && (
                  <ul className="tr-blob-list tr-blob-list--compact">
                    {trace.blobs.exits.map((b, i) => {
                      const off = trace.ignoredExits.includes(i)
                      return (
                        <li key={`ed-exit-${i}`} className={`tr-blob${off ? ' is-ignored' : ''}`}>
                          <span
                            className="tr-blob-dot"
                            style={{
                              background: off ? TRACE.colors.blobIgnored : TRACE.colors.blobExit,
                            }}
                          />
                          <span className="tr-blob-name">
                            {TRACE.strings.exitBlob} {i + 1}
                          </span>
                          <button
                            type="button"
                            className={`mr-chip mr-chip--small${off ? '' : ' is-active'}`}
                            aria-pressed={!off}
                            onClick={() => trace.onToggleExit(i)}
                          >
                            {off ? TRACE.strings.ignore : TRACE.strings.accept}
                          </button>
                        </li>
                      )
                    })}
                    {trace.blobs.seat && (
                      <li className={`tr-blob${trace.ignoreSeat ? ' is-ignored' : ''}`}>
                        <span
                          className="tr-blob-dot"
                          style={{
                            background: trace.ignoreSeat
                              ? TRACE.colors.blobIgnored
                              : TRACE.colors.blobSeat,
                          }}
                        />
                        <span className="tr-blob-name">{TRACE.strings.seatBlob}</span>
                        <button
                          type="button"
                          className={`mr-chip mr-chip--small${trace.ignoreSeat ? '' : ' is-active'}`}
                          aria-pressed={!trace.ignoreSeat}
                          onClick={trace.onToggleSeat}
                        >
                          {trace.ignoreSeat ? TRACE.strings.ignore : TRACE.strings.accept}
                        </button>
                      </li>
                    )}
                  </ul>
                )}
              </div>
            </div>
          )}

          {/* tool toolbar + undo/redo/reset */}
          <div className="mr-ed-section">
            <div className="mr-toolbar" role="toolbar" aria-label={S.toolsLabel}>
              {EDITOR.tools.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`mr-tool${tool === t.id ? ' is-active' : ''}`}
                  aria-pressed={tool === t.id}
                  onClick={() => setTool(t.id)}
                >
                  <span className="mr-tool-label">{t.label}</span>
                  <span className="mr-tool-key" aria-hidden="true">
                    {t.key}
                  </span>
                </button>
              ))}
            </div>
            <div className="mr-ed-history">
              <button type="button" className="mr-btn mr-btn--small" disabled={!canUndo(history)} onClick={doUndo}>
                {S.undo}
              </button>
              <button type="button" className="mr-btn mr-btn--small" disabled={!canRedo(history)} onClick={doRedo}>
                {S.redo}
              </button>
              <button type="button" className="mr-btn mr-btn--small" onClick={doReset}>
                {S.reset}
              </button>
            </div>
            <p className="mr-ed-note">{S.toolsHint}</p>
          </div>

          <div className="mr-tabs" role="tablist" aria-label="Editor view">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'trace'}
              className={`mr-tab${tab === 'trace' ? ' is-active' : ''}`}
              onClick={() => setTab('trace')}
            >
              {ANALYSIS.editor.traceTab}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'report'}
              className={`mr-tab${tab === 'report' ? ' is-active' : ''}`}
              onClick={() => setTab('report')}
            >
              {ANALYSIS.editor.reportTab}
            </button>
          </div>
          {tab === 'trace' ? (
            <div className="mr-preview">
              <EditorCanvas
                map={map}
                blockedExit={blockedExit}
                seats={seats}
                seatIndex={activeSeat}
                tool={tool}
                gridLines={gridOn}
                onPaintCells={onPaintCells}
                onRect={onRect}
                underlay={underlay && underlayOn ? { canvas: underlay.canvas, opacity: underlayOpacity } : null}
              />
            </div>
          ) : (
            <div className="mr-preview mr-report">
              {report && report.analysis.exitCount === 0 ? (
                <p className="mr-ed-note">{ANALYSIS.strings.editorReportEmpty}</p>
              ) : report ? (
                <>
                  <HeatMap
                    map={report.map}
                    analysis={report.analysis}
                    size={EDITOR.layout.canvasMax}
                    dpr={Math.min(window.devicePixelRatio || 1, 2)}
                    className="heatmap-canvas mr-heatmap"
                  />
                  <div className="mr-report-legend" aria-hidden="true">
                    <span className="mr-heat-gradient">
                      <i>{ANALYSIS.strings.legendNear}</i>
                      <i>{ANALYSIS.strings.legendFar}</i>
                    </span>
                    <span className="mr-heat-key is-critical">
                      <b />
                      {ANALYSIS.strings.legendCritical}
                    </span>
                    <span className="mr-heat-key is-farthest">
                      <b />
                      {ANALYSIS.strings.legendFarthest}
                    </span>
                  </div>
                  <ul className="mr-findings">
                    {report.analysis.findings.map((line, i) => (
                      <li key={`${i}-${line}`}>{line}</li>
                    ))}
                  </ul>
                  <p className="mr-ed-note">
                    {reportStale ? `${ANALYSIS.strings.updating} · ` : ''}
                    {ANALYSIS.strings.analysedIn(report.ms)} · {ANALYSIS.strings.note}{' '}
                    {ANALYSIS.strings.cellsNote}
                  </p>
                </>
              ) : (
                <p className="mr-ed-note">{ANALYSIS.strings.updating}</p>
              )}
            </div>
          )}
          <p className={`mr-status mr-status--${status?.kind ?? 'idle'}`} role="status" aria-live="polite">
            {status?.text ?? ''}
          </p>

          {/* save / load / copy map JSON */}
          <div className="mr-ed-section">
            <span className="mr-label">{S.mapFileLabel}</span>
            <div className="mr-ed-history">
              <button type="button" className="mr-btn mr-btn--small" onClick={doExport}>
                {S.exportMap}
              </button>
              <button
                type="button"
                className="mr-btn mr-btn--small"
                onClick={() => importRef.current?.click()}
              >
                {S.importMap}
              </button>
              <input
                ref={importRef}
                className="mr-file"
                type="file"
                accept=".json,application/json"
                onChange={doImportFile}
                tabIndex={-1}
                aria-label={S.importMap}
              />
              <button type="button" className="mr-btn mr-btn--small" onClick={doCopy}>
                {S.copyJson}
              </button>
            </div>
          </div>
        </div>

        <div className="mr-info">
          {confidencePct !== null && (
            <div className="mr-conf">
              <span className="mr-label">{MR.confidence}</span>
              <span className="mr-conf-value">{`${confidencePct}%`}</span>
              <span className="mr-conf-bar" aria-hidden="true">
                <i style={{ width: `${confidencePct}%` }} />
              </span>
            </div>
          )}

          {/* seats + the blocked usual exit for the selected seat */}
          <div className="mr-exits">
            <div className="mr-exits-head">
              <span className="mr-label">{S.exitsTitle}</span>
              {seats.length > 1 && (
                <div className="mr-chip-row mr-chip-row--seats" role="group" aria-label="Seat">
                  {seats.map((_, i) => (
                    <button
                      key={i}
                      type="button"
                      className={`mr-chip mr-chip--small${activeSeat === i ? ' is-active' : ''}`}
                      aria-pressed={activeSeat === i}
                      onClick={() => setSeatIndex(i)}
                    >
                      {S.seatMarker(i + 1)}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {map.exits?.length ? (
              <ul className="mr-exit-list">
                {map.exits.map((exit) => {
                  const blocked = blockedExit && exit.id === blockedExit.id
                  return (
                    <li
                      key={`${exit.id}-${exit.x}-${exit.y}`}
                      className={`mr-exit-row${blocked ? ' is-blocked' : ''}`}
                    >
                      <span className="mr-exit-letter">{exit.id}</span>
                      <span className="mr-exit-tag">
                        {blocked ? S.blockedTag : S.openTag}
                      </span>
                      {blocked && (
                        <span className="mr-exit-x" aria-hidden="true">
                          ✕
                        </span>
                      )}
                    </li>
                  )
                })}
              </ul>
            ) : null}
            {!blockedExit && <p className="mr-ed-note">{S.noBlocked}</p>}
            {seats.length > 0 && (
              <p className="mr-ed-note">{S.seatCount(seats.length, EDITOR.seats.max)}</p>
            )}
          </div>

          <div className="mr-issues">
            <span className="mr-label">{S.issuesTitle}</span>
            {shownIssues?.length ? (
              <ul className="mr-issue-list">
                {shownIssues.map((issue, i) => (
                  <li key={`${i}-${issue.message}`} className={`mr-issue mr-issue--${issue.level}`}>
                    <span className="mr-issue-tag">
                      {issue.level === 'error' ? MR.errorPrefix : MR.warningPrefix}
                    </span>
                    <span>{issue.message}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mr-no-issues">{S.noIssues}</p>
            )}
          </div>

          <div className="mr-actions mr-actions--stack">
            <button
              className="mr-btn mr-btn--primary"
              type="button"
              disabled={hasErrors}
              onClick={() => onPlayMap?.(map)}
            >
              {S.play}
            </button>
            <p className="mr-hint">{hasErrors ? S.blockedHint : S.playHint}</p>
            <div className="mr-actions-row">
              <button className="mr-btn" type="button" onClick={onTryAnother}>
                {MR.tryAnother}
              </button>
              <button className="mr-btn" type="button" onClick={onPlaySample}>
                {MR.sample}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
