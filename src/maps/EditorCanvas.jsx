import { useCallback, useEffect, useRef, useState } from 'react'
import { EDITOR, MAPREAD } from '../game/constants.js'
import { CELL_TOOLS, RECT_TOOLS, lineCells, isDoorCandidate, isOuterWallCell } from './editorOps.js'

const C = MAPREAD.colors
const P = MAPREAD.preview
const E = EDITOR.colors
const SIZE = EDITOR.layout.canvasMax

/** Grid layout for the editor canvas (all in logical canvas pixels). */
function layoutFor(map) {
  const pad = P.pad
  const avail = SIZE - pad * 2
  const cell = Math.min(avail / map.width, avail / map.height)
  const ox = (SIZE - cell * map.width) / 2
  const oy = (SIZE - cell * map.height) / 2
  return { cell, ox, oy }
}

/**
 * Editable top-down canvas for the map editor. All drawing lives here; the
 * editor state and the pure operations live in MapEditor.jsx / editorOps.js.
 *
 * Pointer (works with touch through pointer events):
 *  - ROOM / CORRIDOR: drag a rectangle (live preview with its size in cells).
 *  - DOOR / EXIT / SEAT: single click on a cell.
 *  - WALL / FLOOR / LIFT / ERASE: click or drag to paint; SHIFT+DRAG fills a
 *    rectangle between the two corners.
 */
export default function EditorCanvas({
  map,
  blockedExit,
  seats,
  seatIndex,
  tool,
  onPaintCells,
  onRect,
  underlay = null,
  gridLines = true,
}) {
  const canvasRef = useRef(null)
  const [hover, setHover] = useState(null)
  const [rect, setRect] = useState(null)
  const dragRef = useRef(null)
  const toolRef = useRef(tool)
  toolRef.current = tool

  const cellAt = useCallback(
    (event) => {
      const canvas = canvasRef.current
      if (!canvas || !map) return null
      const bounds = canvas.getBoundingClientRect()
      if (!bounds.width || !bounds.height) return null
      const scale = SIZE / bounds.width
      const px = (event.clientX - bounds.left) * scale
      const py = (event.clientY - bounds.top) * scale
      const { cell, ox, oy } = layoutFor(map)
      const x = Math.floor((px - ox) / cell)
      const y = Math.floor((py - oy) / cell)
      if (x < 0 || y < 0 || x >= map.width || y >= map.height) return null
      return { x, y }
    },
    [map],
  )

  const onPointerDown = (event) => {
    if (event.button !== undefined && event.button !== 0) return
    const cell = cellAt(event)
    if (!cell) return
    event.preventDefault()
    const active = toolRef.current
    if (RECT_TOOLS.includes(active) || (event.shiftKey && CELL_TOOLS.includes(active))) {
      canvasRef.current?.setPointerCapture?.(event.pointerId)
      dragRef.current = { mode: 'rect', start: cell, last: cell }
      setRect({ x0: cell.x, y0: cell.y, x1: cell.x, y1: cell.y })
    } else if (active === 'door' || active === 'exit' || active === 'seat') {
      // one click, one action (no drag-painting doors/exits/seats)
      onPaintCells?.([cell])
    } else {
      canvasRef.current?.setPointerCapture?.(event.pointerId)
      dragRef.current = { mode: 'paint', start: cell, last: cell }
      onPaintCells?.([cell])
    }
  }

  const onPointerMove = (event) => {
    const cell = cellAt(event)
    setHover(cell)
    const drag = dragRef.current
    if (!drag) return
    if (!cell) return
    if (drag.mode === 'rect') {
      if (cell.x !== drag.last.x || cell.y !== drag.last.y) {
        drag.last = cell
        setRect({ x0: drag.start.x, y0: drag.start.y, x1: cell.x, y1: cell.y })
      }
      return
    }
    if (cell.x === drag.last.x && cell.y === drag.last.y) return
    // fill gaps between pointer samples so fast drags stay continuous
    const cells = lineCells(drag.last.x, drag.last.y, cell.x, cell.y).slice(1)
    drag.last = cell
    if (cells.length) onPaintCells?.(cells)
  }

  const finishDrag = (event) => {
    const drag = dragRef.current
    if (!drag) return
    dragRef.current = null
    if (drag.mode === 'rect') {
      const end = cellAt(event) ?? drag.last
      onRect?.(drag.start.x, drag.start.y, end.x, end.y)
      setRect(null)
    }
    if (event?.pointerId !== undefined) {
      canvasRef.current?.releasePointerCapture?.(event.pointerId)
    }
  }

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !map) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = Math.round(SIZE * dpr)
    canvas.height = Math.round(SIZE * dpr)
    const ctx = canvas.getContext('2d')
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, SIZE, SIZE)

    ctx.fillStyle = C.bg
    ctx.fillRect(0, 0, SIZE, SIZE)

    const { cell, ox, oy } = layoutFor(map)
    const gridW = map.width * cell
    const gridH = map.height * cell

    // photo underlay behind the grid (straightened photo, stretched to the grid box)
    const showUnderlay = Boolean(underlay?.canvas && underlay.opacity > 0)
    if (showUnderlay) {
      ctx.save()
      ctx.globalAlpha = underlay.opacity
      ctx.drawImage(underlay.canvas, ox, oy, gridW, gridH)
      ctx.restore()
    }

    // floor + wall cells (translucent over the photo so the trace can be checked)
    for (let y = 0; y < map.height; y++) {
      const row = map.cells[y]
      for (let x = 0; x < map.width; x++) {
        const wall = row[x] === '#'
        ctx.fillStyle = wall ? C.wall : C.floor
        if (showUnderlay) ctx.globalAlpha = wall ? 0.55 : 0.16
        ctx.fillRect(ox + x * cell, oy + y * cell, Math.ceil(cell), Math.ceil(cell))
        if (showUnderlay) ctx.globalAlpha = 1
      }
    }

    // grid hairlines (toggle with G)
    if (gridLines) {
      ctx.strokeStyle = C.gridLine
      ctx.lineWidth = P.wallWidth
      ctx.beginPath()
      for (let x = 0; x <= map.width; x++) {
        const px = ox + x * cell + 0.5
        ctx.moveTo(px, oy)
        ctx.lineTo(px, oy + gridH)
      }
      for (let y = 0; y <= map.height; y++) {
        const py = oy + y * cell + 0.5
        ctx.moveTo(ox, py)
        ctx.lineTo(ox + gridW, py)
      }
      ctx.stroke()
    }

    // DOOR tool: faint dots on every wall cell where a door can be cut
    if (tool === 'door') {
      ctx.fillStyle = E.doorValid
      for (let y = 1; y < map.height - 1; y++) {
        for (let x = 1; x < map.width - 1; x++) {
          if (!isDoorCandidate(map, x, y)) continue
          const cx = ox + (x + 0.5) * cell
          const cy = oy + (y + 0.5) * cell
          ctx.beginPath()
          ctx.arc(cx, cy, Math.max(1.4, Math.min(3, cell * 0.16)), 0, Math.PI * 2)
          ctx.fill()
        }
      }
    }

    // symbols: doors, lifts/stairs, exits (blocked usual exit = red with X)
    const exitAt = new Map((map.exits ?? []).map((e) => [`${e.x},${e.y}`, e]))
    const blockedKey = blockedExit ? `${blockedExit.x},${blockedExit.y}` : null
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    for (let y = 0; y < map.height; y++) {
      const row = map.cells[y]
      for (let x = 0; x < map.width; x++) {
        const ch = row[x]
        const cx = ox + (x + 0.5) * cell
        const cy = oy + (y + 0.5) * cell
        if (ch === 'D') {
          ctx.fillStyle = C.amber
          const s = Math.max(2, cell * 0.36)
          ctx.fillRect(cx - s / 2, cy - s / 2, s, s)
        } else if (ch === 'E') {
          const exit = exitAt.get(`${x},${y}`)
          const blocked = blockedKey === `${x},${y}`
          ctx.fillStyle = blocked ? E.blockedExit : C.green
          ctx.fillRect(ox + x * cell, oy + y * cell, Math.ceil(cell), Math.ceil(cell))
          if (blocked) {
            // red exit with a dark X cut across it (same as the minimap)
            const s = cell * 0.6
            ctx.strokeStyle = E.blockedExitInk
            ctx.lineWidth = Math.max(1, cell * 0.14)
            ctx.beginPath()
            ctx.moveTo(cx - s / 2, cy - s / 2)
            ctx.lineTo(cx + s / 2, cy + s / 2)
            ctx.moveTo(cx + s / 2, cy - s / 2)
            ctx.lineTo(cx - s / 2, cy + s / 2)
            ctx.stroke()
          } else if (exit?.id) {
            ctx.fillStyle = C.ink
            ctx.font = `700 ${P.exitFontPx}px "JetBrains Mono", ui-monospace, monospace`
            ctx.fillText(exit.id, cx, cy + 0.5)
          }
        } else if (ch === 'L' || ch === 'S') {
          ctx.fillStyle = C.steel
          ctx.font = `700 ${Math.max(7, Math.round(cell * 0.7))}px "JetBrains Mono", ui-monospace, monospace`
          ctx.fillText(ch, cx, cy + 0.5)
        }
      }
    }

    // seats: selected one green with a label, the others steel with their number
    const multi = seats.length > 1
    seats.forEach((seat, i) => {
      const cx = ox + (seat.x + 0.5) * cell
      const cy = oy + (seat.y + 0.5) * cell
      const selected = i === seatIndex
      const ring = Math.max(5, Math.min(EDITOR.layout.seatRing, cell * 0.7))
      ctx.strokeStyle = selected ? E.seatSelected : E.seatOther
      ctx.lineWidth = selected ? 1.5 : 1
      ctx.beginPath()
      ctx.arc(cx, cy, ring, 0, Math.PI * 2)
      ctx.stroke()
      ctx.fillStyle = selected ? E.seatSelected : E.seatOther
      ctx.beginPath()
      ctx.arc(cx, cy, Math.min(EDITOR.layout.seatRadius, cell * 0.28), 0, Math.PI * 2)
      ctx.fill()
      if (!selected && multi) {
        ctx.font = `700 ${Math.max(7, Math.round(cell * 0.6))}px "JetBrains Mono", ui-monospace, monospace`
        ctx.fillStyle = E.seatOther
        ctx.fillText(String(i + 1), cx, cy + 0.5)
      }
      if (selected) {
        const label = multi ? EDITOR.strings.seatMarker(i + 1) : MAPREAD.strings.seatLabel
        ctx.font = `600 ${P.labelPx}px "JetBrains Mono", ui-monospace, monospace`
        const tw = ctx.measureText(label).width
        const above = cy - ring - 10 > oy
        const ly = above ? cy - ring - 8 : cy + ring + 10
        const lx = Math.min(Math.max(cx, ox + tw / 2 + 4), ox + gridW - tw / 2 - 4)
        ctx.fillStyle = C.bg
        ctx.fillRect(lx - tw / 2 - 3, ly - 6, tw + 6, 12)
        ctx.fillStyle = E.seatSelected
        ctx.fillText(label, lx, ly)
      }
    })

    // faint snap guide on the hovered cell for the rectangle tools
    if (RECT_TOOLS.includes(tool) && hover && !rect) {
      const gx0 = ox + hover.x * cell
      const gx1 = ox + (hover.x + 1) * cell
      const gy0 = oy + hover.y * cell
      const gy1 = oy + (hover.y + 1) * cell
      ctx.save()
      ctx.strokeStyle = E.snapGuide
      ctx.lineWidth = 1
      ctx.setLineDash([2, 4])
      ctx.beginPath()
      ctx.moveTo(gx0 + 0.5, oy)
      ctx.lineTo(gx0 + 0.5, oy + gridH)
      ctx.moveTo(gx1 + 0.5, oy)
      ctx.lineTo(gx1 + 0.5, oy + gridH)
      ctx.moveTo(ox, gy0 + 0.5)
      ctx.lineTo(ox + gridW, gy0 + 0.5)
      ctx.moveTo(ox, gy1 + 0.5)
      ctx.lineTo(ox + gridW, gy1 + 0.5)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.strokeStyle = E.snapCorner
      ctx.lineWidth = 1.5
      const t = Math.min(4, cell * 0.35)
      for (const [cx, cy, sx, sy] of [
        [gx0, gy0, 1, 1],
        [gx1, gy0, -1, 1],
        [gx0, gy1, 1, -1],
        [gx1, gy1, -1, -1],
      ]) {
        ctx.beginPath()
        ctx.moveTo(cx + sx * t, cy)
        ctx.lineTo(cx, cy)
        ctx.lineTo(cx, cy + sy * t)
        ctx.stroke()
      }
      ctx.restore()
    }

    // rectangle preview (ROOM / CORRIDOR drag, or SHIFT+DRAG fill)
    if (rect) {
      const loX = Math.min(rect.x0, rect.x1)
      const hiX = Math.max(rect.x0, rect.x1)
      const loY = Math.min(rect.y0, rect.y1)
      const hiY = Math.max(rect.y0, rect.y1)
      const rx = ox + loX * cell
      const ry = oy + loY * cell
      const rw = (hiX - loX + 1) * cell
      const rh = (hiY - loY + 1) * cell
      const corridor = tool === 'corridor'
      ctx.fillStyle = corridor ? E.corridorFill : E.rectFill
      ctx.fillRect(rx, ry, rw, rh)

      // faint snap guides extending from the rectangle edges
      ctx.save()
      ctx.strokeStyle = E.snapGuide
      ctx.lineWidth = 1
      ctx.setLineDash([3, 4])
      ctx.beginPath()
      ctx.moveTo(rx + 0.5, oy)
      ctx.lineTo(rx + 0.5, oy + gridH)
      ctx.moveTo(rx + rw + 0.5, oy)
      ctx.lineTo(rx + rw + 0.5, oy + gridH)
      ctx.moveTo(ox, ry + 0.5)
      ctx.lineTo(ox + gridW, ry + 0.5)
      ctx.moveTo(ox, ry + rh + 0.5)
      ctx.lineTo(ox + gridW, ry + rh + 0.5)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.strokeStyle = E.snapCorner
      ctx.lineWidth = 1.5
      const t = 5
      for (const [cx, cy, sx, sy] of [
        [rx, ry, 1, 1],
        [rx + rw, ry, -1, 1],
        [rx, ry + rh, 1, -1],
        [rx + rw, ry + rh, -1, -1],
      ]) {
        ctx.beginPath()
        ctx.moveTo(cx + sx * t, cy)
        ctx.lineTo(cx, cy)
        ctx.lineTo(cx, cy + sy * t)
        ctx.stroke()
      }
      ctx.restore()

      ctx.strokeStyle = corridor ? C.steel : E.hover
      ctx.lineWidth = 1.5
      ctx.strokeRect(rx + 0.75, ry + 0.75, rw - 1.5, rh - 1.5)

      // live size label in cells
      const label = EDITOR.strings.rectSize(hiX - loX + 1, hiY - loY + 1)
      ctx.font = '600 9px "JetBrains Mono", ui-monospace, monospace'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      const tw = ctx.measureText(label).width
      const lx = Math.min(Math.max(rx + rw / 2, ox + tw / 2 + 4), ox + gridW - tw / 2 - 4)
      const above = ry - 12 >= oy
      const ly = above ? ry - 9 : Math.min(ry + rh + 10, oy + gridH - 8)
      ctx.fillStyle = C.bg
      ctx.fillRect(lx - tw / 2 - 4, ly - 7, tw + 8, 14)
      ctx.fillStyle = corridor ? C.steel : C.green
      ctx.fillText(label, lx, ly)
    }

    // hovered cell outline + tool-specific wash
    if (hover) {
      const hx = ox + hover.x * cell
      const hy = oy + hover.y * cell
      const ch = map.cells[hover.y]?.[hover.x]
      if (tool === 'door') {
        if (ch === 'D') {
          ctx.fillStyle = E.doorRemove
          ctx.fillRect(hx, hy, Math.ceil(cell), Math.ceil(cell))
        } else if (isDoorCandidate(map, hover.x, hover.y)) {
          ctx.fillStyle = E.doorHover
          ctx.fillRect(hx, hy, Math.ceil(cell), Math.ceil(cell))
        }
      } else if (tool === 'exit') {
        ctx.fillStyle = isOuterWallCell(map, hover.x, hover.y) ? E.exitHover : E.exitInvalid
        ctx.fillRect(hx, hy, Math.ceil(cell), Math.ceil(cell))
      }
      ctx.strokeStyle = E.hover
      ctx.lineWidth = 1.5
      ctx.strokeRect(hx + 0.75, hy + 0.75, cell - 1.5, cell - 1.5)
    }

    // outer frame + corner brackets
    ctx.strokeStyle = C.panelBorder
    ctx.lineWidth = 1
    ctx.strokeRect(ox - 3.5, oy - 3.5, gridW + 7, gridH + 7)
    ctx.strokeStyle = C.steel
    ctx.lineWidth = 1.5
    const inset = P.bracketInset
    const len = P.bracket
    const corners = [
      [inset, inset, 1, 1],
      [SIZE - inset, inset, -1, 1],
      [inset, SIZE - inset, 1, -1],
      [SIZE - inset, SIZE - inset, -1, -1],
    ]
    for (const [cx, cy, sx, sy] of corners) {
      ctx.beginPath()
      ctx.moveTo(cx + sx * len, cy)
      ctx.lineTo(cx, cy)
      ctx.lineTo(cx, cy + sy * len)
      ctx.stroke()
    }
  }, [map, blockedExit, seats, seatIndex, hover, rect, underlay?.canvas, underlay?.opacity, gridLines, tool])

  return (
    <canvas
      ref={canvasRef}
      className="mr-canvas mr-editor-canvas"
      style={{ width: `min(100%, ${SIZE}px)`, aspectRatio: '1 / 1' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onPointerLeave={() => {
        if (!dragRef.current) setHover(null)
      }}
      aria-label="Editable map grid. Drag rectangles for rooms, click walls for doors, click the outer wall for exits."
      role="application"
    />
  )
}
