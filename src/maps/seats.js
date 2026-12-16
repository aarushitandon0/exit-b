// Pure seat helpers shared by the map editor, the furnisher, the tests and the
// map-loading code. No DOM, no Three.js.
//
// Map JSON format stays the same; `seats` is optional. When it is absent the
// map has exactly one seat: `youAreHere` (old maps keep working unchanged).

/** All playable seats for a map: `map.seats` when present, else [youAreHere]. */
export function seatsOf(map) {
  if (!map || typeof map !== 'object') return []
  if (Array.isArray(map.seats)) {
    return map.seats
      .filter((s) => s && Number.isFinite(s.x) && Number.isFinite(s.y))
      .map((s) => ({ x: s.x, y: s.y }))
  }
  const here = map.youAreHere
  return here && Number.isFinite(here.x) && Number.isFinite(here.y)
    ? [{ x: here.x, y: here.y }]
    : []
}

export function seatCount(map) {
  return seatsOf(map).length
}

/**
 * The map as played from seat `index`: a shallow copy whose `youAreHere` is
 * that seat. `seatIndex` (0-based) and `seatTotal` ride along for the briefing.
 */
export function mapForSeat(map, index = 0) {
  const seats = seatsOf(map)
  const total = seats.length
  if (total === 0) return map
  const i = ((Math.trunc(index) % total) + total) % total
  const seat = seats[i]
  return {
    ...map,
    youAreHere: { x: seat.x, y: seat.y },
    seatIndex: i,
    seatTotal: total,
  }
}

/** Index of the seat after `current` (wraps; single-seat maps stay at 0). */
export function nextSeatIndex(map, current = 0) {
  const total = seatCount(map)
  if (total <= 1) return 0
  return (Math.max(0, Math.trunc(current)) + 1) % total
}
