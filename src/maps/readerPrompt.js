// Prompt text for the Fireworks vision model that reads an evacuation-map photo.
// Pure data + string builders, no DOM, no network — imported by api/read-map.js.

/** Shared description of the JSON shape and coordinate system. */
export const READER_SCHEMA = `Return ONE strict JSON object with EXACTLY this shape and nothing else:
{
  "floorAreas": [ { "x": 0, "y": 0, "w": 0, "h": 0, "label": "", "roomId": "" } ],
  "doors": [ { "x": 0, "y": 0 } ],
  "exits": [ { "id": "A", "printedId": "", "x": 0, "y": 0, "label": "" } ],
  "lifts": [ { "x": 0, "y": 0 } ],
  "stairs": [ { "x": 0, "y": 0 } ],
  "youAreHere": { "x": 0, "y": 0 },
  "assemblyPoint": { "label": "" },
  "confidence": 0.0,
  "warnings": [ "" ]
}`

export const READER_RULES = `Coordinates are integers normalised to a 0 to 1000 box over the WHOLE image:
(0,0) is the top-left corner of the image, (1000,1000) is the bottom-right corner.
x grows to the right, y grows downward.

What each field means:
- floorAreas: every room AND every corridor as axis-aligned rectangles (x, y = top-left corner, w, h = width and height). label is the room name as printed on the map (any language is fine, copy it as written; for a corridor use its label, or "CORRIDOR" if none is printed). roomId is a short identifier for the SPACE: every rectangle that is a piece of the same L-shaped or U-shaped space (a corridor that turns, a room that wraps around another) must carry the SAME non-empty roomId (e.g. "corridor-1", "lunchroom"). Separate rooms never share a roomId, even when they have the same name such as two rooms called OFFICE. A space described by a single rectangle may use "" or any unique id. Cover the walkable interior only — do NOT include walls, stairs symbols or the outside. If the plan is photographed at an angle, give the axis-aligned rectangle that best covers each room's floor area in image coordinates.
- doors: one point (x, y) at the centre of each door opening or doorway symbol.
- exits: one entry per emergency exit / final exit. An exit is where an escape route leaves the building through its OUTER wall. An exit sign, an arrow, and outside stairs at the same opening are all ONE exit — report that opening once, at the point where it meets the outer wall. id is a short label such as "A", "B", "1" (pick a different id per exit); printedId is the letter or number printed on the plan beside that exit (copy it exactly, e.g. "A" or "1"), or "" when no letter or number is printed beside it; x, y is the point where the exit meets the edge of the floor plan; label is the text printed beside it.
- lifts: one point (x, y) at each lift / elevator symbol INSIDE the building.
- stairs: one point (x, y) at each stairwell symbol INSIDE the building. Outside stairs (such as a fire escape drawn beyond the outer wall) are NOT stairs and must not be reported here.
- youAreHere: point (x, y) at the "you are here" / current-location marker if one is drawn, otherwise null.
- assemblyPoint: { "label": "<text printed for the assembly point>" } if an assembly point is marked, otherwise null.
- confidence: number from 0 to 1 — how sure you are that the reading is complete and correct.
- warnings: list of short strings describing anything unclear, cut off, hidden by glare, or missing.

Rules:
- The map may be a photo: angled, folded, glared, low resolution, with text in any language.
- Only describe what is actually drawn. Do NOT invent rooms, doors, exits or markers that are not on the map.
- Use [] for a list that is not on the map, and null for youAreHere or assemblyPoint when they are not on the map.
- Exits are usually marked with green running-man signs, the word "EXIT" (or its translation), or arrows pointing out of the building.
- Ignore legends, keys, title blocks and anything drawn outside the building outline. Never report a symbol from a legend or key as a room, door, exit, lift, stair or marker (for example a legend's example EXIT arrow or EXIT SIGN is not an exit).
- An exit is where a route leaves through the outer wall of the building. An exit sign, an arrow and outside stairs at the same opening are one exit, not several.
- Outside stairs are not a room, and not inside stairs.
- Describe an L-shaped or U-shaped space (such as a corridor that turns or a room that wraps around another room) as several touching rectangles with the same roomId. The rectangles must touch or slightly overlap along an edge (not only at a corner), with no gap between them, and together they must cover the whole space including its corners.
- Fit each rectangle to that room's own walls: its edges must line up with the walls drawn around that room. Do not stretch a room's rectangle over a corridor or into a neighbouring room, and do not stop it short of its wall.
- Every room connects to a corridor or to another room through a doorway in its wall, so each room's rectangle must share a wall edge with the corridor or the room it opens onto.
- Doors are gaps in inner walls. Windows on outer walls are not doors. Thin route lines drawn on the plan are not walls. List every doorway: each room that opens onto a corridor or another room must have its door point in doors (on the wall between them), so do not leave out any room's door.
- Coordinates must be measured on the whole image (0 to 1000 across the full picture), even when there is a legend, title or margin beside the plan.
- Output strict JSON only: no markdown, no code fences, no commentary before or after.`

export const READER_SYSTEM_PROMPT =
  'You are a precise building-plan reader. You convert a photo of an evacuation map into structured JSON data. You never guess and you never output anything except valid JSON.'

/** Full user prompt sent alongside the image. */
export function buildReaderPrompt() {
  return `Read this photo of a building evacuation map and describe it as JSON.\n\n${READER_SCHEMA}\n\n${READER_RULES}`
}

/** Repair prompt used for the single retry when the model returned invalid JSON. */
export function buildRepairPrompt(badOutput) {
  const clipped = String(badOutput ?? '').slice(0, 12000)
  return `Your previous reply was not valid JSON. Here it is:

<<<BAD_OUTPUT
${clipped}
BAD_OUTPUT>>>

Return the SAME information again as ONE valid JSON object only, with no markdown, no code fences and no commentary. It must have exactly this shape:
${READER_SCHEMA}`
}

export const REPAIR_SYSTEM_PROMPT =
  'You repair malformed JSON. Output only one valid JSON object, nothing else.'
