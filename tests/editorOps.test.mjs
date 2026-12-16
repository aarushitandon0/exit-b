// Node tests for the pure fix-the-map editor operations.
// Run with: npm test   (node --test tests/)

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  MAX_SEATS,
  paintCell,
  fillRect,
  placeExit,
  placeSeat,
  nextFreeExitId,
  setBuildingType,
  lineCells,
  createHistory,
  commit,
  undo,
  redo,
  resetHistory,
  canUndo,
  canRedo,
  validateEditorMap,
  blockedExitForSeat,
  cloneMap,
  blankMap,
  isDoorCandidate,
  toggleDoor,
  placeRoom,
  placeCorridor,
  resizeMap,
  parseMapJson,
  isOuterWallCell,
} from '../src/maps/editorOps.js'
import { seatsOf, mapForSeat, nextSeatIndex } from '../src/maps/seats.js'

const readMap = (name) =>
  JSON.parse(readFileSync(new URL(`../src/maps/${name}`, import.meta.url), 'utf8'))

const office1 = readMap('office1.json')
const errors = (map) => validateEditorMap(map).issues.filter((i) => i.level === 'error')

test('paint: wall, floor, door, lift change the cell and return a new map', () => {
  // (1, 1) is floor in office1
  assert.equal(office1.cells[1][1], '.')
  const walled = paintCell(office1, 1, 1, 'wall')
  assert.notEqual(walled, office1)
  assert.equal(walled.cells[1][1], '#')
  assert.equal(office1.cells[1][1], '.', 'original map is untouched')
  assert.equal(paintCell(walled, 1, 1, 'floor').cells[1][1], '.')
  assert.equal(paintCell(office1, 1, 1, 'door').cells[1][1], 'D')
  assert.equal(paintCell(office1, 1, 1, 'lift').cells[1][1], 'L')
  // painting the same value is a no-op (same reference)
  assert.equal(paintCell(office1, 1, 1, 'floor'), office1)
  // out of bounds is a no-op
  assert.equal(paintCell(office1, -1, 0, 'wall'), office1)
  assert.equal(paintCell(office1, 999, 0, 'wall'), office1)
})

test('paint: exit places a cell and an exit with the next free letter', () => {
  // office1 has exits A and B; paint a new exit on the top wall at (10, 0)
  const next = placeExit(office1, 10, 0)
  assert.equal(next.cells[0][10], 'E')
  const added = next.exits.find((e) => e.x === 10 && e.y === 0)
  assert.equal(added.id, 'C')
  // painting over an exit with wall removes its exit entry
  const removed = paintCell(next, 10, 0, 'wall')
  assert.equal(removed.cells[0][10], '#')
  assert.equal(removed.exits.some((e) => e.id === 'C'), false)
  assert.equal(removed.exits.length, 2)
  // painting over exit A frees the letter A again
  const noA = paintCell(office1, 4, 0, 'floor')
  assert.deepEqual(noA.exits.map((e) => e.id), ['B'])
  assert.equal(placeExit(noA, 10, 0).exits.find((e) => e.x === 10 && e.y === 0).id, 'A')
  // lettering past Z falls back to X1
  assert.equal(nextFreeExitId('ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((id) => ({ id }))), 'X1')
  // placing on an existing exit is a no-op
  assert.equal(placeExit(office1, 4, 0), office1)
})

test('paint: erase clears doors/exits/lifts/stairs and seats, leaves plain floor/wall', () => {
  // door at (10, 4) in office1
  assert.equal(office1.cells[4][10], 'D')
  assert.equal(paintCell(office1, 10, 4, 'erase').cells[4][10], '.')
  // exit B at (25, 19)
  const noB = paintCell(office1, 25, 19, 'erase')
  assert.equal(noB.cells[19][25], '.')
  assert.deepEqual(noB.exits.map((e) => e.id), ['A'])
  // lift at (5, 13)
  assert.equal(paintCell(office1, 5, 13, 'erase').cells[13][5], '.')
  // stairs at (24, 16)
  assert.equal(paintCell(office1, 24, 16, 'erase').cells[16][24], '.')
  // plain floor and wall are unchanged (same reference)
  assert.equal(paintCell(office1, 1, 1, 'erase'), office1)
  assert.equal(paintCell(office1, 0, 0, 'erase'), office1)
  // erasing a seat removes it
  const erased = paintCell(office1, 4, 6, 'erase')
  assert.deepEqual(seatsOf(erased), [{ x: 24, y: 6 }])
  assert.deepEqual(erased.youAreHere, { x: 24, y: 6 })
})

test('seat: places up to 3 seats, syncs youAreHere, refuses walls/exits/duplicates', () => {
  const s1 = placeSeat(office1, 5, 13) // already floor, no seat
  assert.equal(seatsOf(s1).length, 3) // office1 ships with 2 seats
  // (youAreHere stays seats[0])
  assert.deepEqual(s1.youAreHere, { x: 24, y: 6 })
  // fourth seat is refused
  assert.equal(placeSeat(s1, 1, 1), s1)
  // duplicate is refused
  assert.equal(placeSeat(office1, 24, 6), office1)
  // wall cell is refused
  assert.equal(placeSeat(office1, 0, 0), office1)
  // exit cell is refused
  assert.equal(placeSeat(office1, 4, 0), office1)
  // old map without `seats`: youAreHere is the only seat; placing materialises the list
  const old = cloneMap(office1)
  delete old.seats
  assert.deepEqual(seatsOf(old), [{ x: 24, y: 6 }])
  const two = placeSeat(old, 4, 6)
  assert.deepEqual(two.seats, [{ x: 24, y: 6 }, { x: 4, y: 6 }])
  assert.equal(MAX_SEATS, 3)
})

test('fillRect fills an inclusive rectangle and clamps to the grid', () => {
  const filled = fillRect(office1, 1, 1, 3, 2, 'wall')
  for (let y = 1; y <= 2; y++) for (let x = 1; x <= 3; x++) assert.equal(filled.cells[y][x], '#')
  assert.equal(filled.cells[3][1], '.')
  const clamped = fillRect(office1, -5, -5, 0, 0, 'floor')
  assert.equal(clamped.cells[0][0], '.')
  // cell tools only: exit/seat are not rectangle tools
  assert.equal(fillRect(office1, 1, 1, 3, 3, 'exit'), office1)
  assert.equal(fillRect(office1, 1, 1, 3, 3, 'seat'), office1)
  // same-value rect is a no-op
  assert.equal(fillRect(office1, 1, 1, 2, 2, 'floor'), office1)
})

test('buildingType is saved and reset restores the AI result', () => {
  const old = cloneMap(office1)
  delete old.buildingType
  assert.equal(setBuildingType(old, 'auto'), old)
  const school = setBuildingType(old, 'school')
  assert.equal(school.buildingType, 'school')
  assert.equal(setBuildingType(school, 'nonsense'), school)
  let h = createHistory(old)
  h = commit(h, school)
  h = resetHistory(h)
  assert.equal(h.present.buildingType, undefined)
})

test('undo / redo stack: commit, undo, redo, reset, no-op commits ignored', () => {
  let h = createHistory(office1)
  assert.equal(canUndo(h), false)
  assert.equal(canRedo(h), false)
  assert.equal(undo(h), h)
  assert.equal(redo(h), h)

  const a = paintCell(h.present, 1, 1, 'wall')
  h = commit(h, a)
  const b = paintCell(h.present, 2, 1, 'wall')
  h = commit(h, b)
  assert.equal(canUndo(h), true)
  assert.equal(commit(h, h.present), h, 'no-op commit is ignored')
  assert.equal(h.past.length, 2)

  h = undo(h)
  assert.equal(h.present.cells[1][2], '.')
  assert.equal(h.present.cells[1][1], '#')
  h = undo(h)
  assert.equal(h.present.cells[1][1], '.')
  assert.equal(canUndo(h), false)
  assert.equal(canRedo(h), true)

  h = redo(h)
  assert.equal(h.present.cells[1][1], '#')
  // a new edit after undo drops the redo branch
  const c = paintCell(h.present, 3, 1, 'wall')
  h = commit(h, c)
  assert.equal(canRedo(h), false)
  assert.equal(h.present.cells[1][3], '#')

  // reset returns to the AI result and clears both stacks
  h = resetHistory(h)
  assert.equal(h.present.cells[1][1], '.')
  assert.equal(canUndo(h), false)
  assert.equal(canRedo(h), false)
})

test('validation after edits: closed wall, two exits, reachability from every seat', () => {
  const base = cloneMap(office1)
  base.seats = undefined
  delete base.seats
  delete base.buildingType
  assert.deepEqual(errors(base), [], 'old-style map without seats/buildingType is valid')

  // open the outer wall
  const open = paintCell(office1, 1, 0, 'floor')
  assert.ok(errors(open).some((e) => /not closed/i.test(e.message)))

  // drop to one exit -> error in the editor (two exits required)
  const one = paintCell(office1, 25, 19, 'erase')
  assert.ok(errors(one).some((e) => /at least two exits/i.test(e.message)))

  // zero exits
  const zero = paintCell(one, 4, 0, 'erase')
  assert.ok(errors(zero).some((e) => /no exits/i.test(e.message)))

  // wall off both doors into exit B's room -> unreachable from both seats
  const cut = paintCell(paintCell(office1, 24, 11, 'wall'), 20, 16, 'wall')
  const cutIssues = errors(cut)
  assert.ok(cutIssues.some((e) => /Exit B is not reachable from Seat 1/i.test(e.message)))
  assert.ok(cutIssues.some((e) => /Exit B is not reachable from Seat 2/i.test(e.message)))

  // wall off a seat -> seat error
  const seatWall = paintCell(office1, 4, 6, 'wall')
  assert.ok(errors(seatWall).some((e) => /Seat 2 is not on a floor cell/i.test(e.message)))

  // erase every seat -> needs a seat
  const noSeats = paintCell(paintCell(office1, 24, 6, 'erase'), 4, 6, 'erase')
  assert.ok(errors(noSeats).some((e) => /at least one seat/i.test(e.message)))

  // the clean edited map (add a wall inside a room, keeping reachability) stays valid
  const ok = paintCell(office1, 1, 1, 'wall')
  assert.deepEqual(errors(ok), [])
})

test('blocked usual exit follows the selected seat', () => {
  // office1: seat 1 (24,6) is closest to exit B; seat 2 (4,6) is closest to exit A
  assert.equal(blockedExitForSeat(office1, 0).id, 'B')
  assert.equal(blockedExitForSeat(office1, 1).id, 'A')
  // single-seat (old) map uses youAreHere
  const old = cloneMap(office1)
  delete old.seats
  assert.equal(blockedExitForSeat(old, 0).id, 'B')
  assert.equal(blockedExitForSeat(old, 2).id, 'B', 'index clamps to the last seat')
})

test('seats helpers: mapForSeat rotates youAreHere, nextSeatIndex wraps', () => {
  const old = cloneMap(office1)
  delete old.seats
  assert.equal(nextSeatIndex(old, 0), 0)
  const m1 = mapForSeat(office1, 1)
  assert.deepEqual(m1.youAreHere, { x: 4, y: 6 })
  assert.equal(m1.seatIndex, 1)
  assert.equal(m1.seatTotal, 2)
  assert.deepEqual(office1.youAreHere, { x: 24, y: 6 }, 'source map untouched')
  assert.equal(nextSeatIndex(office1, 0), 1)
  assert.equal(nextSeatIndex(office1, 1), 0)
})

test('lineCells walks a continuous line for drag-paint', () => {
  const line = lineCells(0, 0, 3, 0)
  assert.deepEqual(line, [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 2, y: 0 },
    { x: 3, y: 0 },
  ])
  const diag = lineCells(0, 0, 2, 2)
  assert.equal(diag.length, 3)
  assert.deepEqual(diag[0], { x: 0, y: 0 })
  assert.deepEqual(diag[2], { x: 2, y: 2 })
})

// ---- ROOM / CORRIDOR tools, one-click doors/exits, grid resize, import -------

test('room: draws a 1-cell wall outline with floor inside on a blank grid', () => {
  const blank = blankMap(20, 14)
  const room = placeRoom(blank, { x0: 3, y0: 3, x1: 9, y1: 8 })
  assert.notEqual(room, blank)
  // outline is wall
  for (let x = 3; x <= 9; x++) {
    assert.equal(room.cells[3][x], '#')
    assert.equal(room.cells[8][x], '#')
  }
  for (let y = 3; y <= 8; y++) {
    assert.equal(room.cells[y][3], '#')
    assert.equal(room.cells[y][9], '#')
  }
  // interior is floor
  for (let y = 4; y <= 7; y++) for (let x = 4; x <= 8; x++) assert.equal(room.cells[y][x], '.')
  // border stays closed, original untouched
  assert.equal(room.cells[0][0], '#')
  assert.equal(blank.cells[3][3], '.')
  // reversed corners work the same
  assert.deepEqual(placeRoom(blank, { x0: 9, y0: 8, x1: 3, y1: 3 }).cells, room.cells)
})

test('room: touching rooms share one wall (no double thickness), layout stays closed', () => {
  const blank = blankMap(24, 14)
  const a = placeRoom(blank, { x0: 2, y0: 2, x1: 10, y1: 9 })
  const b = placeRoom(a, { x0: 11, y0: 2, x1: 18, y1: 9 })
  // the shared wall is the single column x=10; x=11 is floor of room B
  for (let y = 2; y <= 9; y++) assert.equal(b.cells[y][10], '#', `shared wall row ${y}`)
  for (let y = 3; y <= 8; y++) assert.equal(b.cells[y][11], '.', `room B floor row ${y}`)
  // corners of the new room stay wall so nothing leaks
  assert.equal(b.cells[2][11], '#')
  assert.equal(b.cells[9][11], '#')
  // no floor on the outer edge, and the only error is the missing exits/seat
  for (let x = 0; x < 24; x++) assert.ok(b.cells[0][x] === '#' && b.cells[13][x] === '#')
  assert.equal(errors(b).some((e) => /not closed/i.test(e.message)), false)
  // same for rooms stacked vertically
  const c = placeRoom(b, { x0: 2, y0: 10, x1: 10, y1: 12 })
  for (let x = 2; x <= 10; x++) assert.equal(c.cells[9][x], '#')
  assert.equal(c.cells[10][3], '.')
  assert.equal(errors(c).some((e) => /not closed/i.test(e.message)), false)
})

test('room: never overwrites doors/exits; drawing over an old room replaces it', () => {
  const blank = blankMap(22, 14)
  let m = placeRoom(blank, { x0: 2, y0: 2, x1: 10, y1: 8 })
  // cut a door on the right wall and an exit on the outer wall
  assert.equal(isDoorCandidate(m, 10, 5), true)
  m = toggleDoor(m, 10, 5)
  assert.equal(m.cells[5][10], 'D')
  m = placeExit(m, 6, 0)
  assert.equal(m.cells[0][6], 'E')
  // draw a room whose outline runs across the door and exit cells
  const m2 = placeRoom(m, { x0: 6, y0: 0, x1: 16, y1: 6 })
  assert.equal(m2.cells[5][10], 'D', 'door cell survives the outline')
  assert.equal(m2.cells[0][6], 'E', 'exit cell survives the outline')
  assert.equal(m2.exits.length, 1)
  // redraw the first room smaller over itself: old interior walls inside the
  // new interior are cleared, the new outline is wall
  const old = placeRoom(blank, { x0: 2, y0: 2, x1: 12, y1: 10 })
  const replaced = placeRoom(old, { x0: 4, y0: 4, x1: 8, y1: 7 })
  // old wall segment inside the new interior is gone
  assert.equal(replaced.cells[4][6], '#')
  assert.equal(replaced.cells[6][5], '.')
  // old outline remains outside the new room
  assert.equal(replaced.cells[2][2], '#')
  assert.equal(errors(replaced).some((e) => /not closed/i.test(e.message)), false)
})

test('corridor: allows a long thin shape, minimum floor width 2 cells', () => {
  const blank = blankMap(30, 20)
  // 3 cells thick -> only 1 floor row -> rejected (same reference)
  assert.equal(placeCorridor(blank, { x0: 3, y0: 3, x1: 20, y1: 5 }), blank)
  // 4 cells thick -> 2 floor rows -> accepted
  const corr = placeCorridor(blank, { x0: 3, y0: 3, x1: 20, y1: 6 })
  assert.notEqual(corr, blank)
  assert.equal(corr.cells[3][10], '#')
  assert.equal(corr.cells[4][10], '.')
  assert.equal(corr.cells[5][10], '.')
  assert.equal(corr.cells[6][10], '#')
  // vertical corridor too
  const v = placeCorridor(blank, { x0: 4, y0: 2, x1: 7, y1: 15 })
  assert.equal(v.cells[8][4], '#')
  assert.equal(v.cells[8][5], '.')
  assert.equal(v.cells[8][6], '.')
  assert.equal(v.cells[8][7], '#')
})

test('door tool: candidates are interior walls next to floor; toggle cuts and removes', () => {
  const blank = blankMap(16, 12)
  const room = placeRoom(blank, { x0: 3, y0: 3, x1: 9, y1: 8 })
  // wall between the room and the open floor: candidate
  assert.equal(isDoorCandidate(room, 3, 5), true)
  // outer wall: not a door candidate (exits live there)
  assert.equal(isDoorCandidate(room, 0, 5), false)
  // centre of a solid 3x3 wall block has no floor neighbour: not a candidate
  const thick = fillRect(room, 11, 3, 13, 5, 'wall')
  assert.equal(isDoorCandidate(thick, 12, 4), false)
  // cut a door, then click again to remove it (back to wall)
  const withDoor = toggleDoor(room, 3, 5)
  assert.equal(withDoor.cells[5][3], 'D')
  assert.equal(toggleDoor(withDoor, 3, 5).cells[5][3], '#')
  // clicking a non-candidate is a no-op
  assert.equal(toggleDoor(room, 0, 5), room)
  assert.equal(toggleDoor(room, 12, 4), room)
})

test('exit tool: only outer-wall cells accept exits', () => {
  const blank = blankMap(16, 12)
  const room = placeRoom(blank, { x0: 3, y0: 3, x1: 9, y1: 8 })
  assert.equal(isOuterWallCell(room, 0, 4), true)
  assert.equal(isOuterWallCell(room, 15, 4), true)
  assert.equal(isOuterWallCell(room, 4, 0), true)
  assert.equal(isOuterWallCell(room, 4, 11), true)
  assert.equal(isOuterWallCell(room, 3, 5), false)
  assert.equal(placeExit(room, 3, 5), room, 'inner wall does nothing')
  assert.equal(placeExit(room, 6, 6), room, 'inner floor does nothing')
  const withExit = placeExit(room, 5, 0)
  assert.equal(withExit.cells[0][5], 'E')
  assert.equal(withExit.exits[0].id, 'A')
  const second = placeExit(withExit, 10, 11)
  assert.equal(second.exits.map((e) => e.id).join(''), 'AB')
})

test('resizeMap: scales walls, doors, exits and seats to a new grid and re-validates', () => {
  const big = resizeMap(office1, 45, 30)
  assert.equal(big.width, 45)
  assert.equal(big.height, 30)
  assert.equal(big.exits.length, office1.exits.length)
  assert.deepEqual(big.exits.map((e) => e.id), office1.exits.map((e) => e.id))
  assert.equal(seatsOf(big).length, seatsOf(office1).length)
  assert.ok(big.cells.some((row) => row.includes('D')), 'doors kept')
  assert.ok(big.cells.some((row) => row.includes('E')), 'exits kept')
  // border stays closed except exits
  assert.deepEqual(errors(big), [])
  // same size is a no-op
  assert.equal(resizeMap(office1, office1.width, office1.height), office1)
  // shrinking works too
  const small = resizeMap(office1, 24, 16)
  assert.equal(small.width, 24)
  assert.deepEqual(errors(small), [])
  // blank grid without seats survives
  const blank = resizeMap(blankMap(30, 20), 44, 29)
  assert.equal(blank.cells[0][0], '#')
  assert.equal(blank.exits.length, 0)
})

test('parseMapJson: accepts valid map JSON and rejects malformed files', () => {
  const parsed = parseMapJson(JSON.stringify(office1))
  assert.ok(parsed)
  assert.equal(parsed.width, office1.width)
  assert.equal(parsed.exits.length, office1.exits.length)
  assert.equal(parsed.cells[0], office1.cells[0])
  assert.equal(parseMapJson('not json'), null)
  assert.equal(parseMapJson('{}'), null)
  assert.equal(parseMapJson(JSON.stringify({ ...office1, width: 999 })), null)
  assert.equal(parseMapJson(JSON.stringify({ ...office1, cells: ['####'] })), null)
  const badChar = cloneMap(office1)
  badChar.cells[1] = '?' + badChar.cells[1].slice(1)
  assert.equal(parseMapJson(JSON.stringify(badChar)), null)
})

test('speed check: scripted hand trace on a blank grid takes under 25 actions and is playable', () => {
  // 30 x 20 blank grid: outer ring wall, open floor inside.
  // 5 rooms + 1 corridor + 4 doors + 2 exits + 1 seat = 13 placement actions.
  let map = blankMap(30, 20)
  let actions = 0
  const act = (next) => {
    assert.notEqual(next, map, `action ${actions + 1} changed the map`)
    map = next
    actions++
  }
  // rooms (tool ROOM + drag): two on top, three below
  act(placeRoom(map, { x0: 2, y0: 2, x1: 13, y1: 8 })) // A
  act(placeRoom(map, { x0: 14, y0: 2, x1: 27, y1: 8 })) // B (shares A's right wall)
  act(placeRoom(map, { x0: 2, y0: 13, x1: 9, y1: 17 })) // C
  act(placeRoom(map, { x0: 10, y0: 13, x1: 18, y1: 17 })) // D (shares C's right wall)
  act(placeRoom(map, { x0: 19, y0: 13, x1: 27, y1: 17 })) // E (shares D's right wall)
  // corridor (tool CORRIDOR + drag): 4 cells thick -> 2+ floor rows
  act(placeCorridor(map, { x0: 2, y0: 9, x1: 27, y1: 12 }))
  // 4 doors (tool DOOR + click): ring<->corridor, ring<->A, corridor<->B, corridor<->D
  act(toggleDoor(map, 2, 10))
  act(toggleDoor(map, 2, 5))
  act(toggleDoor(map, 20, 8))
  act(toggleDoor(map, 14, 13))
  // 2 exits on the outer wall (tool EXIT + click)
  act(placeExit(map, 5, 0))
  act(placeExit(map, 24, 19))
  // 1 seat in the open ring next to the exits' side (tool SEAT + click)
  act(placeSeat(map, 1, 5))

  const errors = validateEditorMap(map).issues.filter((i) => i.level === 'error')
  assert.deepEqual(errors, [])
  assert.equal(validateEditorMap(map).ok, true)
  assert.equal(map.exits.length, 2)
  assert.equal(seatsOf(map).length, 1)
  assert.equal(blockedExitForSeat(map, 0)?.id, 'A')
  // every exit is reachable from the seat (validator already errors if not)
  assert.ok(actions <= 25, `took ${actions} actions`)
  // plus 5 tool switches (ROOM, CORRIDOR, DOOR, EXIT, SEAT) = 18 total actions
  console.log(`  speed check: ${actions} placement actions (+5 tool switches = ${actions + 5})`)
})
