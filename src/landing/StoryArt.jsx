import { useId } from 'react'
import office1 from '../maps/office1.json'
import { findUsualExit, isWalkable } from '../game/fire.js'

// ---------------------------------------------------------------------------
// Evacuation-plan art. Both cards are drawn from the real sample building so
// the "photo" and the "grid trace" are literally the same plan.
// ---------------------------------------------------------------------------

const CELL = 8
const COLS = office1.width
const ROWS = office1.height
const MAP_X = 20
const MAP_Y = 64
const MAP_W = COLS * CELL
const MAP_H = ROWS * CELL

const NEIGHBOURS = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
]

function bfsPath(map, from, to) {
  const key = (x, y) => `${x},${y}`
  const prev = new Map([[key(from.x, from.y), null]])
  const queue = [[from.x, from.y]]
  const target = key(to.x, to.y)
  let head = 0
  let found = key(from.x, from.y) === target
  while (head < queue.length && !found) {
    const [x, y] = queue[head++]
    for (const [dx, dy] of NEIGHBOURS) {
      const nx = x + dx
      const ny = y + dy
      if (!isWalkable(map, nx, ny)) continue
      const k = key(nx, ny)
      if (prev.has(k)) continue
      prev.set(k, key(x, y))
      queue.push([nx, ny])
      if (k === target) {
        found = true
        break
      }
    }
  }
  const path = []
  let cur = target
  while (cur) {
    const [x, y] = cur.split(',').map(Number)
    path.push({ x, y })
    cur = prev.get(cur)
  }
  return path.reverse()
}

const usualExit = findUsualExit(office1, office1.youAreHere)
const pathCells = bfsPath(office1, office1.youAreHere, usualExit ?? office1.youAreHere)

const exitByCell = new Map(office1.exits.map((e) => [`${e.x},${e.y}`, e.id]))

const planData = (() => {
  const walls = []
  const doors = []
  const specials = []
  const exits = []

  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const ch = office1.cells[y][x]
      const px = MAP_X + x * CELL
      const py = MAP_Y + y * CELL
      if (ch === '#') walls.push(`M${px} ${py}h${CELL}v${CELL}h-${CELL}z`)
      else if (ch === 'D') doors.push(`M${px} ${py}h${CELL}v${CELL}h-${CELL}z`)
      else if (ch === 'L' || ch === 'S') specials.push({ ch, px, py })
      else if (ch === 'E') {
        exits.push({ id: exitByCell.get(`${x},${y}`) ?? '?', x, y, px, py })
      }
    }
  }

  const pointOf = (cell) => ({
    x: MAP_X + cell.x * CELL + CELL / 2,
    y: MAP_Y + cell.y * CELL + CELL / 2,
  })

  return {
    walls: walls.join(''),
    doors: doors.join(''),
    specials,
    exits,
    pathPoints: pathCells.map(pointOf),
    you: pointOf(office1.youAreHere),
  }
})()

function PlanSvg({ trace = false }) {
  const rawId = useId()
  const gridId = `plan-grid-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`
  const { walls, doors, specials, exits, pathPoints, you } = planData
  const pathD = pathPoints.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ')
  const tracePathD = pathPoints.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ')

  return (
    <svg
      className={`plan-svg${trace ? ' plan-svg--trace' : ''}`}
      viewBox="0 0 280 360"
      role="img"
      aria-label={
        trace
          ? 'Grid trace of the office evacuation plan with the usual route to exit B highlighted'
          : 'Photograph of the office evacuation plan with the usual route to exit B marked'
      }
    >
      {trace && (
        <defs>
          <pattern id={gridId} width={CELL} height={CELL} patternUnits="userSpaceOnUse">
            <path
              d={`M${CELL} 0H0V${CELL}`}
              fill="none"
              stroke="rgba(217, 166, 120, 0.2)"
              strokeWidth="0.55"
            />
          </pattern>
        </defs>
      )}

      <text x="20" y="27" className="plan-title">
        EVACUATION PLAN
      </text>
      <text x="260" y="27" textAnchor="end" className="plan-meta">
        FLOOR 01
      </text>
      <line x1="20" y1="38" x2="260" y2="38" className="plan-rule" />
      <text x="20" y="53" className="plan-meta">
        OFFICE 01 · {COLS} × {ROWS} GRID
      </text>
      <text x="260" y="53" textAnchor="end" className="plan-meta plan-meta--accent">
        {trace ? 'TRACE READY' : 'SCAN 01'}
      </text>

      <rect x={MAP_X - 1} y={MAP_Y - 1} width={MAP_W + 2} height={MAP_H + 2} className="plan-frame" />
      <rect x={MAP_X} y={MAP_Y} width={MAP_W} height={MAP_H} fill="#0e1115" />

      {trace &&
        pathCells.map((c) => (
          <rect
            key={`${c.x},${c.y}`}
            x={MAP_X + c.x * CELL}
            y={MAP_Y + c.y * CELL}
            width={CELL}
            height={CELL}
            fill="rgba(61, 255, 143, 0.15)"
          />
        ))}

      <path d={walls} fill={trace ? '#323a44' : '#363d47'} />
      <path d={doors} fill="#6b5543" opacity="0.86" />

      {specials.map(({ ch, px, py }) => (
        <g key={`${px},${py}`}>
          {ch === 'L' ? (
            <>
              <rect x={px + 1} y={py + 1} width={CELL - 2} height={CELL - 2} className="plan-lift" />
              <text x={px + CELL / 2} y={py + 5.9} textAnchor="middle" className="plan-glyph">
                L
              </text>
            </>
          ) : (
            <>
              <rect x={px + 1} y={py + 1} width={CELL - 2} height={CELL - 2} className="plan-stairs" />
              <path
                d={`M${px + 2} ${py + 3.2}h${CELL - 4}M${px + 2} ${py + 4.8}h${CELL - 4}M${px + 2} ${py + 6.4}h${CELL - 4}`}
                stroke="rgba(217, 166, 120, 0.8)"
                strokeWidth="0.6"
              />
            </>
          )}
        </g>
      ))}

      {trace && (
        <>
          <rect x={MAP_X} y={MAP_Y} width={MAP_W} height={MAP_H} fill={`url(#${gridId})`} />
          <rect
            className="trace-scan"
            x={MAP_X}
            y={MAP_Y}
            width={MAP_W}
            height="1.6"
            fill="rgba(61, 255, 143, 0.62)"
          />
        </>
      )}

      {exits.map((exit) => {
        const blocked = trace && usualExit && exit.id === usualExit.id
        const cx = exit.px + CELL / 2
        const cy = exit.py + CELL / 2
        return (
          <g key={exit.id}>
            <rect
              x={exit.px + 0.5}
              y={exit.py + 0.5}
              width={CELL - 1}
              height={CELL - 1}
              fill={blocked ? '#ff3b3b' : '#3dff8f'}
            />
            {blocked && (
              <path
                d={`M${exit.px + 1.6} ${exit.py + 1.6}l${CELL - 3.2} ${CELL - 3.2}M${exit.px + CELL - 1.6} ${exit.py + 1.6}l-${CELL - 3.2} ${CELL - 3.2}`}
                stroke="#0b0d10"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            )}
            <text
              x={cx}
              y={exit.y === 0 ? MAP_Y - 4 : MAP_Y + MAP_H + 11}
              textAnchor="middle"
              className={`plan-exit-label${blocked ? ' is-blocked' : ''}`}
            >
              EXIT {exit.id}
            </text>
          </g>
        )
      })}

      <path
        d={trace ? tracePathD : pathD}
        fill="none"
        stroke={trace ? '#3dff8f' : '#d9a678'}
        strokeWidth={trace ? 2 : 1.7}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={trace ? '0.1 4.4' : '3.4 3.4'}
        opacity="0.95"
      />
      {trace &&
        pathPoints.map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y} r="1.55" fill="#3dff8f" />
        ))}

      <g className="plan-you">
        <circle cx={you.x} cy={you.y} r="6.5" className="plan-you-ring" />
        <circle cx={you.x} cy={you.y} r="3.1" fill="#3dff8f" />
        <path
          d={`M${you.x + 5} ${you.y - 5}L${you.x + 19} ${you.y - 15}H${you.x + 35}`}
          fill="none"
          stroke="rgba(61, 255, 143, 0.65)"
          strokeWidth="0.8"
        />
        <text x={you.x + 37} y={you.y - 12.8} className="plan-you-label">
          YOU
        </text>
      </g>

      <g transform="translate(0 248)">
        <rect x="20" y="-5.5" width="6" height="6" fill="#3dff8f" />
        <text x="30" y="0" className="plan-legend">
          EXIT
        </text>
        <rect x="70" y="-5.5" width="6" height="6" fill="#ff3b3b" />
        <text x="80" y="0" className="plan-legend">
          BLOCKED
        </text>
        <line
          x1="140"
          y1="-2.5"
          x2="154"
          y2="-2.5"
          stroke={trace ? '#3dff8f' : '#d9a678'}
          strokeWidth="1.6"
          strokeDasharray={trace ? '0.1 3.6' : '3 2.6'}
          strokeLinecap="round"
        />
        <text x="159" y="0" className="plan-legend">
          ROUTE
        </text>
        <circle cx="205" cy="-2.5" r="2.6" fill="#3dff8f" />
        <text x="212" y="0" className="plan-legend">
          YOU
        </text>
      </g>

      <line x1="20" y1="272" x2="260" y2="272" className="plan-rule" />

      <text x="20" y="288" className="plan-note">
        {trace
          ? 'Walls, doors, exits and the usual route snapped to the grid.'
          : 'Usual route from your desk to the nearest exit, Exit B.'}
      </text>
      <text x="20" y="304" className="plan-note plan-note--dim">
        {trace ? '30 × 20 cells · one cell = one walkable step' : 'Photographed on site · not to scale'}
      </text>

      <g transform="translate(0 328)">
        <line x1="20" y1="0" x2="260" y2="0" className="plan-rule" />
        <text x="20" y="17" className="plan-footer">
          EXIT B / OFFICE 01
        </text>
        <text x="260" y="17" textAnchor="end" className="plan-footer plan-footer--accent">
          {trace ? 'GRID TRACE' : 'EVAC MAP'}
        </text>
      </g>
    </svg>
  )
}

export function PlanCard() {
  return (
    <div className="art-card art-card--plan">
      <PlanSvg />
      <span className="art-card-corner art-card-corner--tl" aria-hidden="true" />
      <span className="art-card-corner art-card-corner--br" aria-hidden="true" />
    </div>
  )
}

export function TraceCard() {
  return (
    <div className="art-card art-card--trace">
      <PlanSvg trace />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Corridor card: a small perspective illustration of the 3D scene — red X sign,
// fire glow and smoke rolling in from the far end.
// ---------------------------------------------------------------------------

export function CorridorCard() {
  const rawId = useId()
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, '')
  const floorGrad = `corridor-floor-${uid}`
  const wallL = `corridor-wall-l-${uid}`
  const wallR = `corridor-wall-r-${uid}`
  const smokeGrad = `corridor-smoke-${uid}`
  const fireGrad = `corridor-fire-${uid}`
  const signGlow = `corridor-sign-${uid}`

  return (
    <div className="art-card art-card--corridor">
      <div className="art-card-chrome">
        <span className="art-card-chrome-label">LIVE SCENE / FLOOR 01</span>
        <span className="art-card-rec">
          <i aria-hidden="true" />
          BLOCKED
        </span>
      </div>
      <svg
        className="corridor-svg"
        viewBox="0 0 520 380"
        preserveAspectRatio="xMidYMid slice"
        role="img"
        aria-label="First-person corridor with smoke, fire glow and a red X over the blocked exit sign"
      >
        <defs>
          <linearGradient id={floorGrad} x1="0" y1="1" x2="0" y2="0">
            <stop offset="0" stopColor="#232931" />
            <stop offset="1" stopColor="#12161b" />
          </linearGradient>
          <linearGradient id={wallL} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#303741" />
            <stop offset="1" stopColor="#1b2027" />
          </linearGradient>
          <linearGradient id={wallR} x1="1" y1="0" x2="0" y2="0">
            <stop offset="0" stopColor="#282f38" />
            <stop offset="1" stopColor="#161b21" />
          </linearGradient>
          <radialGradient id={smokeGrad} cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor="#aeb7c1" stopOpacity="0.46" />
            <stop offset="0.55" stopColor="#aeb7c1" stopOpacity="0.22" />
            <stop offset="1" stopColor="#aeb7c1" stopOpacity="0" />
          </radialGradient>
          <radialGradient id={fireGrad} cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor="#ffb35c" stopOpacity="0.95" />
            <stop offset="0.45" stopColor="#ff6a1a" stopOpacity="0.55" />
            <stop offset="1" stopColor="#ff6a1a" stopOpacity="0" />
          </radialGradient>
          <radialGradient id={signGlow} cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor="#ff3b3b" stopOpacity="0.65" />
            <stop offset="1" stopColor="#ff3b3b" stopOpacity="0" />
          </radialGradient>
        </defs>

        <rect width="520" height="380" fill="#0c0f13" />

        {/* ceiling, floor, walls and end wall */}
        <polygon points="0,0 520,0 312,150 208,150" fill="#15191e" />
        <polygon points="0,0 208,150 208,238 0,380" fill={`url(#${wallL})`} />
        <polygon points="520,0 312,150 312,238 520,380" fill={`url(#${wallR})`} />
        <polygon points="0,380 520,380 312,238 208,238" fill={`url(#${floorGrad})`} />
        <rect x="208" y="150" width="104" height="88" fill="#0f1318" />

        {/* floor perspective grid */}
        <g stroke="rgba(201, 205, 211, 0.12)" strokeWidth="1">
          <path d="M0 380L208 238M65 380L221 238M130 380L234 238M195 380L247 238M260 380L260 238M325 380L273 238M390 380L286 238M455 380L299 238M520 380L312 238" />
          <path d="M194 260H326M155 290H365M104 325H416M44 360H476" />
        </g>

        {/* wall seams */}
        <g stroke="rgba(201, 205, 211, 0.1)" strokeWidth="1">
          <path d="M0 96L208 181M0 214L208 209M520 96L312 181M520 214L312 209" />
          <path d="M92 66V282M428 66V282" />
        </g>

        {/* ceiling lights receding into the corridor */}
        <g>
          <polygon points="214,15 306,15 292,26 228,26" fill="#e7c8a4" opacity="0.85" />
          <polygon points="232,68 288,68 279,75 241,75" fill="#e7c8a4" opacity="0.7" />
          <polygon points="244,108 276,108 271,113 249,113" fill="#e7c8a4" opacity="0.55" />
        </g>

        {/* side doors */}
        <polygon points="30,116 104,149 104,237 30,300" fill="#14191f" stroke="#3b434e" strokeWidth="1.4" />
        <polygon points="40,137 94,160 94,228 40,271" fill="#1a2027" stroke="#2f3741" strokeWidth="1" />
        <circle cx="84" cy="205" r="2.6" fill="#b98a63" />
        <polygon points="490,116 416,149 416,237 490,300" fill="#11161b" stroke="#343c46" strokeWidth="1.4" />
        <polygon points="480,137 426,160 426,228 480,271" fill="#171c23" stroke="#2b333c" strokeWidth="1" />
        <circle cx="436" cy="205" r="2.6" fill="#b98a63" />

        {/* fire glow at the far end */}
        <ellipse cx="298" cy="232" rx="58" ry="34" fill={`url(#${fireGrad})`} className="corridor-fire" />
        <g className="corridor-flames" fill="#ff8a3d">
          <path d="M296 238C292 226 300 220 298 210C307 220 310 228 306 238Z" />
          <path d="M284 238C282 230 286 225 286 218C292 225 293 231 291 238Z" fill="#ffc46b" />
          <path d="M308 238C306 231 310 226 310 221C316 227 316 233 314 238Z" fill="#ffc46b" />
        </g>

        {/* blocked exit sign */}
        <ellipse cx="260" cy="184" rx="64" ry="36" fill={`url(#${signGlow})`} className="corridor-sign-glow" />
        <rect x="228" y="160" width="64" height="24" rx="3" fill="#ff3b3b" className="corridor-sign" />
        <rect x="232" y="164" width="56" height="16" rx="1.5" fill="none" stroke="rgba(11, 13, 16, 0.35)" strokeWidth="1" />
        <text x="260" y="175.6" textAnchor="middle" className="corridor-sign-text">
          EXIT B
        </text>
        <path
          d="M235 165L285 179M285 165L235 179"
          stroke="#0b0d10"
          strokeWidth="4.2"
          strokeLinecap="round"
        />

        {/* smoke rolling in — soft radial gradients, no SVG blur filter */}
        <g>
          <ellipse className="corridor-smoke corridor-smoke--a" cx="392" cy="120" rx="142" ry="62" fill={`url(#${smokeGrad})`} />
          <ellipse className="corridor-smoke corridor-smoke--b" cx="146" cy="102" rx="118" ry="54" fill={`url(#${smokeGrad})`} opacity="0.85" />
          <ellipse className="corridor-smoke corridor-smoke--c" cx="270" cy="140" rx="108" ry="40" fill={`url(#${smokeGrad})`} opacity="0.78" />
        </g>

      </svg>
      <div className="corridor-shade" aria-hidden="true" />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Rule pictograms: original, stroke-first SVGs. No icon library.
// ---------------------------------------------------------------------------

function PictogramCrouch() {
  return (
    <svg viewBox="0 0 160 160" aria-hidden="true" focusable="false">
      <g className="pic-muted" strokeWidth="3">
        <path d="M22 38c10-9 20-9 30 0s20 9 30 0 20-9 30 0 16 7 26 2" />
        <path d="M40 54c8-7 16-7 24 0s16 7 24 0 16-7 24 0 12 5 20 2" opacity="0.65" />
      </g>
      <g className="pic-main" strokeWidth="3.2">
        <circle cx="66" cy="79" r="9" />
        <path d="M73 89c16 4 24 15 24 28" />
        <path d="M97 117L72 122 66 139h27" />
        <path d="M80 97l23 13 9 17" />
        <path d="M28 142h104" className="pic-warm" strokeWidth="2" opacity="0.6" />
      </g>
      <path d="M28 102h18m-7-6l7 6-7 6" className="pic-green" strokeWidth="3" />
    </svg>
  )
}

function PictogramDoor() {
  return (
    <svg viewBox="0 0 160 160" aria-hidden="true" focusable="false">
      <g className="pic-main" strokeWidth="3.2">
        <rect x="88" y="26" width="42" height="108" rx="2" />
        <path d="M95 34v92h28V34" opacity="0.55" strokeWidth="2" />
        <circle cx="116" cy="88" r="2.8" className="pic-warm-fill" stroke="none" />
        <path d="M38 88c8-9 22-10 31-5l17 2c5 1 6 8 1 9l-18 1" />
        <path d="M38 88l-8 14v14h26l8-13" />
        <path d="M48 88l14 6" opacity="0.7" />
      </g>
      <g className="pic-red" strokeWidth="3">
        <path d="M140 58c5 5 5 11 0 16" />
        <path d="M147 50c8 9 8 23 0 32" opacity="0.7" />
        <path d="M140 86c4 4 4 9 0 13" opacity="0.5" />
      </g>
      <path d="M88 26v108" className="pic-warm" strokeWidth="2" opacity="0.55" />
    </svg>
  )
}

function PictogramLift() {
  return (
    <svg viewBox="0 0 160 160" aria-hidden="true" focusable="false">
      <g className="pic-main" strokeWidth="3.2">
        <rect x="46" y="28" width="68" height="104" rx="3" />
        <path d="M80 28v104" opacity="0.55" />
        <path d="M66 96V62m-7 8l7-8 7 8" className="pic-green" />
        <path d="M94 64v34m-7-8l7 8 7-8" className="pic-warm" />
        <path d="M56 40h10M94 40h10" opacity="0.5" strokeWidth="2" />
      </g>
      <g className="pic-red" strokeWidth="4">
        <circle cx="80" cy="80" r="64" />
        <path d="M36 124L124 36" />
      </g>
    </svg>
  )
}

function PictogramWarn() {
  return (
    <svg viewBox="0 0 160 160" aria-hidden="true" focusable="false">
      <g className="pic-main" strokeWidth="3.2">
        <path d="M30 68l54-24v72l-54-24z" className="pic-warm-fill" />
        <rect x="20" y="68" width="12" height="24" rx="3" />
        <path d="M46 94l6 26h16l-7-23" />
        <path d="M84 70v28" />
      </g>
      <g className="pic-green" strokeWidth="3">
        <path d="M100 62c8 10 8 26 0 36" />
        <path d="M112 52c13 15 13 41 0 56" opacity="0.8" />
        <path d="M124 42c18 21 18 55 0 76" opacity="0.55" />
      </g>
      <circle cx="80" cy="44" r="3" className="pic-warm-fill" stroke="none" />
    </svg>
  )
}

function PictogramNoReturn() {
  return (
    <svg viewBox="0 0 160 160" aria-hidden="true" focusable="false">
      <g className="pic-main" strokeWidth="3.2">
        <path d="M34 30h46v100H34" />
        <path d="M42 38h30v84H42" opacity="0.45" strokeWidth="2" />
        <path d="M88 80h42m-10-9l10 9-10 9" className="pic-green" strokeWidth="3.6" />
        <circle cx="80" cy="82" r="3" className="pic-warm-fill" stroke="none" />
      </g>
      <g className="pic-red" strokeWidth="3.2">
        <path d="M126 116c-6 13-24 18-40 12-11-4-18-12-18-22" />
        <path d="M74 98l-6 9 10 4" />
        <path d="M104 104l24 24m0-24l-24 24" strokeWidth="4" />
      </g>
    </svg>
  )
}

function PictogramCloseDoor() {
  return (
    <svg viewBox="0 0 160 160" aria-hidden="true" focusable="false">
      <g className="pic-main" strokeWidth="3.2">
        <rect x="44" y="28" width="46" height="104" rx="2" />
        <path d="M52 36v88h30V36" opacity="0.45" strokeWidth="2" />
        <circle cx="76" cy="84" r="2.8" className="pic-warm-fill" stroke="none" />
        <path d="M98 80h26m-8-8l8 8-8 8" className="pic-green" strokeWidth="3.2" />
      </g>
      <g className="pic-red" strokeWidth="3.2">
        <path d="M128 58c5 7 5 17 0 24" />
        <path d="M136 50c8 11 8 29 0 40" opacity="0.55" />
        <path d="M44 132h58" opacity="0.5" />
      </g>
      <g className="pic-muted" strokeWidth="2.6">
        <path d="M118 96c8-4 12 3 19 0" opacity="0.8" />
      </g>
    </svg>
  )
}

function PictogramTwoWays() {
  return (
    <svg viewBox="0 0 160 160" aria-hidden="true" focusable="false">
      <g className="pic-main" strokeWidth="3.2">
        <circle cx="80" cy="122" r="8" />
        <path d="M80 114v-22" />
      </g>
      <g className="pic-green" strokeWidth="3.4">
        <path d="M80 92c-12-10-24-14-36-14" />
        <path d="M52 70l-8 8 8 8" />
      </g>
      <g className="pic-main" strokeWidth="3.2">
        <path d="M80 92c12-10 24-14 36-14" opacity="0.55" />
      </g>
      <g className="pic-red" strokeWidth="4">
        <path d="M108 70l16 16m0-16l-16 16" />
      </g>
    </svg>
  )
}

function PictogramSigns() {
  return (
    <svg viewBox="0 0 160 160" aria-hidden="true" focusable="false">
      <g className="pic-main" strokeWidth="3.2">
        <rect x="34" y="26" width="92" height="34" rx="4" />
        <path d="M48 43h20" className="pic-green" strokeWidth="4" />
        <path d="M78 43h30m-8-8l8 8-8 8" className="pic-green" strokeWidth="3.2" />
        <circle cx="52" cy="118" r="8" />
        <path d="M60 112c16-14 34-10 44 6" />
      </g>
      <g className="pic-red" strokeWidth="3.4">
        <path d="M112 108l22 22m0-22l-22 22" />
      </g>
      <g className="pic-muted" strokeWidth="2.8">
        <path d="M40 98c8-8 18-8 26 0s18 8 26 0" opacity="0.7" />
      </g>
    </svg>
  )
}

function PictogramHelp() {
  return (
    <svg viewBox="0 0 160 160" aria-hidden="true" focusable="false">
      <g className="pic-main" strokeWidth="3.2">
        <circle cx="58" cy="46" r="9" />
        <path d="M58 55v28h20" />
        <path d="M50 68l-6 20 16 10" />
        <circle cx="60" cy="104" r="24" />
        <path d="M78 104h18" opacity="0.6" />
      </g>
      <g className="pic-green" strokeWidth="3.2">
        <path d="M100 62h26m-8-8l8 8-8 8" />
        <rect x="104" y="82" width="34" height="52" rx="3" />
        <path d="M112 90h18v16h-18z" opacity="0.7" />
      </g>
      <g className="pic-warm" strokeWidth="2.6">
        <path d="M36 46c-5 7-5 17 0 24" opacity="0.8" />
        <path d="M28 40c-8 11-8 29 0 40" opacity="0.55" />
      </g>
    </svg>
  )
}

function PictogramAssembly() {
  return (
    <svg viewBox="0 0 160 160" aria-hidden="true" focusable="false">
      <g className="pic-green" strokeWidth="3.2">
        <path d="M80 132c-26 0-46-16-46-38s20-38 46-38 46 16 46 38-20 38-46 38z" opacity="0.45" />
        <path d="M112 34v52" />
        <path d="M112 36h24l-7 10 7 10h-24" className="pic-warm-fill" />
      </g>
      <g className="pic-main" strokeWidth="3.2">
        <circle cx="58" cy="92" r="7" />
        <path d="M58 99v20" />
        <circle cx="80" cy="84" r="7" />
        <path d="M80 91v28" />
        <circle cx="102" cy="92" r="7" />
        <path d="M102 99v20" />
        <path d="M46 128h72" opacity="0.5" strokeWidth="2.4" />
      </g>
    </svg>
  )
}

function PictogramLights() {
  return (
    <svg viewBox="0 0 160 160" aria-hidden="true" focusable="false">
      <g className="pic-muted" strokeWidth="2.8">
        <path d="M30 38h100" />
        <path d="M52 38v10m28-10v10m28-10v10" />
        <path d="M64 28l-6-8m22 8v-10m16 10l6-8" opacity="0.6" />
      </g>
      <g className="pic-main" strokeWidth="3.2">
        <rect x="108" y="54" width="22" height="14" rx="2" />
        <path d="M112 68l-4 8m10-8v8m10-8l4 8" className="pic-warm" strokeWidth="2.6" />
      </g>
      <g className="pic-green" strokeWidth="3.4">
        <path d="M26 112l16-10 16 10" />
        <path d="M54 112l16-10 16 10" opacity="0.8" />
        <path d="M82 112l16-10 16 10" opacity="0.6" />
        <path d="M110 112l16-10 16 10" opacity="0.45" />
        <path d="M26 130h108" opacity="0.5" strokeWidth="2.4" />
      </g>
    </svg>
  )
}

function PictogramMove() {
  return (
    <svg viewBox="0 0 160 160" aria-hidden="true" focusable="false">
      <g className="pic-main" strokeWidth="3.2">
        <path d="M48 62a22 22 0 0 1 44 0v16H48z" />
        <path d="M44 78h52" />
        <path d="M64 86v8m12-8v8" opacity="0.6" />
        <circle cx="70" cy="54" r="4" className="pic-warm-fill" stroke="none" />
      </g>
      <g className="pic-warm" strokeWidth="3">
        <path d="M42 46c-7 8-7 20 0 28" />
        <path d="M30 38c-11 14-11 36 0 50" opacity="0.6" />
        <path d="M98 46c7 8 7 20 0 28" />
        <path d="M110 38c11 14 11 36 0 50" opacity="0.6" />
      </g>
      <g className="pic-green" strokeWidth="3.4">
        <path d="M44 122h64m-12-10l12 10-12 10" />
        <path d="M124 122h8" opacity="0.5" />
      </g>
    </svg>
  )
}

function PictogramAvoidSmoke() {
  return (
    <svg viewBox="0 0 160 160" aria-hidden="true" focusable="false">
      <g className="pic-muted" strokeWidth="3">
        <path d="M78 44c10-9 22-9 32 0s22 9 32 0" />
        <path d="M66 62c12-10 26-10 38 0s26 10 38 0" opacity="0.7" />
        <path d="M78 80c10-9 22-9 32 0s22 9 32 0" opacity="0.5" />
      </g>
      <g className="pic-main" strokeWidth="3.2">
        <circle cx="36" cy="126" r="8" />
        <path d="M36 118v-16" />
      </g>
      <g className="pic-green" strokeWidth="3.4">
        <path d="M36 102c0-24 14-30 30-30h30" />
        <path d="M88 62l10 10-10 10" />
        <path d="M36 110c8-4 12 4 20 0" opacity="0.6" strokeWidth="2.6" />
      </g>
      <g className="pic-red" strokeWidth="3.2">
        <path d="M120 108l22 22m0-22l-22 22" />
      </g>
    </svg>
  )
}

const PICTOGRAMS = {
  crouch: PictogramCrouch,
  door: PictogramDoor,
  closeDoor: PictogramCloseDoor,
  lift: PictogramLift,
  warn: PictogramWarn,
  noReturn: PictogramNoReturn,
  twoWays: PictogramTwoWays,
  signs: PictogramSigns,
  help: PictogramHelp,
  assembly: PictogramAssembly,
  lights: PictogramLights,
  move: PictogramMove,
  avoidSmoke: PictogramAvoidSmoke,
}

export function RulePictogram({ icon }) {
  const Pictogram = PICTOGRAMS[icon] ?? PictogramCrouch
  return <Pictogram />
}
