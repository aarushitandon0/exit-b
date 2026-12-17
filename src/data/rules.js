// ---------------------------------------------------------------------------
// ONE SOURCE OF TRUTH for every safety rule Exit B teaches.
//
// Read by:
//   - the landing rules deck (Landing.jsx + StoryArt.jsx pictograms)
//   - the About page safety rules list (About.jsx; ABOUT.strings.rules in
//     constants.js is derived from this array so the old content tests and the
//     page read the same data)
//   - the debrief checklist "why" lines (DEBRIEF.strings.checklist.items in
//     constants.js references each rule by id and copies its `why`)
//
// Fields:
//   id          stable key used by the debrief checklist and tests
//   title       card / About heading
//   short       compact chip label
//   why         one-line reason (landing card + debrief checklist)
//   icon        pictogram key in StoryArt.jsx (RulePictogram)
//   practisedIn where the player meets this rule in the game (key / mechanic)
//   about       slightly longer explanation shown on the About page
//   source      { name, url } — a plain https page that supports the wording
//
// Every safety statement was checked against the cited public guidance
// (Ready.gov/FEMA, USFA, a fire department, a fire and rescue service, OSHA or
// a university safety office). No building-code clause numbers are cited.
// "Cover your nose and mouth if you must pass through smoke" was dropped: no
// reliable source clearly supports the wording (Ready.gov says get low and,
// if trapped, seal the door with cloth — not breathe through it).
// ---------------------------------------------------------------------------

export const RULES = [
  {
    id: 'crouch',
    title: 'Crouch under smoke',
    short: 'Crouch',
    why: 'Smoke is hottest and thickest near the ceiling. Stay low.',
    icon: 'crouch',
    practisedIn: 'Hold C to crouch under the smoke layer',
    about:
      'Smoke and toxic gases kill more people than flames, and heavy smoke and poisonous gases collect first along the ceiling — so drop down to the floor and crawl low under any smoke to your exit.',
    source: {
      name: 'Ready.gov (FEMA) — Home Fires',
      url: 'https://www.ready.gov/home-fires',
    },
  },
  {
    id: 'door',
    title: 'Feel the door first',
    short: 'Door',
    why: 'Use the back of your hand. A hot door means use another way out.',
    icon: 'door',
    practisedIn: 'Look at a door and press F to feel it before opening it (E)',
    about:
      'Before opening a door, feel the door and handle with the back of your hand. If it is hot, do not open it — use another way out. If you open it, open it slowly and be ready to close it quickly if smoke or fire is present.',
    source: {
      name: 'UConn Division of University Safety — Fire Safety',
      url: 'https://fire.universitysafety.uconn.edu/fire/safety/',
    },
  },
  {
    id: 'closeDoors',
    title: 'Close doors behind you',
    short: 'Close doors',
    why: 'A closed door slows fire and smoke.',
    icon: 'closeDoor',
    practisedIn: 'Press E at an open door to close it behind you',
    about:
      'Close doors as you leave and close doors behind you. A closed door helps stop smoke and fire from filling your escape route and the stairwell.',
    source: {
      name: 'USFA (FEMA) — Protecting People Who Live or Work in High-Rises',
      url: 'https://www.usfa.fema.gov/blog/protecting-people-who-live-or-work-in-high-rises/',
    },
  },
  {
    id: 'lift',
    title: 'Never use the lift',
    short: 'Lift',
    why: 'It can stop between floors or open onto the fire. Use the stairs.',
    icon: 'lift',
    practisedIn: 'Walk into a lift to see the trap — the drill warns you first',
    about:
      'Never use elevators during an emergency evacuation — use the stairs. A lift can be disabled by the fire or taken over by responders, or its doors can open onto the fire floor.',
    source: {
      name: 'USFA (FEMA) — Protecting People Who Live or Work in High-Rises',
      url: 'https://www.usfa.fema.gov/blog/protecting-people-who-live-or-work-in-high-rises/',
    },
  },
  {
    id: 'warn',
    title: 'Warn others',
    short: 'Warn',
    why: 'A shout gives people time to move. Warn others as you leave.',
    icon: 'warn',
    practisedIn: 'Press Q to shout "FIRE!" and alert coworkers',
    about:
      'Shout "fire" or pull the fire alarm as you make your way to the nearest exit so the people around you know to leave.',
    source: {
      name: 'USFA (FEMA) — Protecting People Who Live or Work in High-Rises',
      url: 'https://www.usfa.fema.gov/blog/protecting-people-who-live-or-work-in-high-rises/',
    },
  },
  {
    id: 'belongings',
    title: 'Leave your things',
    short: 'No return',
    why: 'Nothing inside is worth your life. Leave it and stay out.',
    icon: 'noReturn',
    practisedIn: 'Do not grab the laptop and bag — it costs 5 seconds',
    about:
      'Once you are out, stay out. Never go back inside a burning building — and do not stop to pick up valuables on your way out.',
    source: {
      name: 'London Fire Brigade — Escape plan for blocks of flats',
      url: 'https://www.london-fire.gov.uk/safety/the-home/escape-plan/escape-plan-blocks-of-flats/',
    },
  },
  {
    id: 'twoWays',
    title: 'Know two ways out',
    short: 'Two ways',
    why: 'Your usual exit may be blocked. Know the second way out.',
    icon: 'twoWays',
    practisedIn: 'Every round blocks your usual exit — the debrief shows the best route',
    about:
      'Find two ways out of every room in case one exit is blocked or dangerous to use. Exit B blocks your usual exit every round so you practise the second way out.',
    source: {
      name: 'Ready.gov (FEMA) — Home Fire Escape Plan',
      url: 'https://www.ready.gov/home-fire-escape-plan',
    },
  },
  {
    id: 'signs',
    title: 'Follow signs, but think',
    short: 'Signs',
    why: 'Exit signs show the planned route, not the safe one.',
    icon: 'signs',
    practisedIn: 'The red X on the blocked exit sign, floor strips and compass',
    about:
      'Exit routes must be clearly marked and lit, and exit signs show the planned route — not whether the way is safe. If the way is blocked or hot, use another exit.',
    source: {
      name: 'OSHA — Evacuation Plans and Procedures eTool: Exit Routes',
      url: 'https://www.osha.gov/etools/evacuation-plans-procedures/emergency-standards/maintenance-safeguards-features',
    },
  },
  {
    id: 'help',
    title: 'Help people who need it',
    short: 'Help',
    why: 'Guide them to an area of refuge and tell responders where they are.',
    icon: 'help',
    practisedIn:
      'Press H to help a coworker who cannot use the stairs and walk them to the area of refuge',
    about:
      'People who cannot use the stairs should wait in an area of refuge, and someone must tell the wardens or the fire service where they are. Do not attempt to carry anyone down the stairs unless conditions become life threatening.',
    source: {
      name: 'Portland Fire & Rescue — Fire Safety & Evacuation Guide for Business and Industry',
      url: 'https://www.portland.gov/fire/your-safety/fire-safety-evacuation-guide-business-and-industry',
    },
  },
  {
    id: 'assembly',
    title: 'Go to the assembly point',
    short: 'Assembly',
    why: 'Get counted. Responders risk their lives for anyone missing.',
    icon: 'assembly',
    practisedIn: 'Walk to the green flag and answer the warden’s roll call',
    about:
      'Go to the designated assembly area, stay there, and do not re-enter the building until you are told it is safe. The roll call tells the fire service who is still missing and where they were last seen.',
    source: {
      name: 'UConn Division of University Safety — Fire Safety',
      url: 'https://fire.universitysafety.uconn.edu/fire/safety/',
    },
  },
  {
    id: 'lights',
    title: 'Use floor strips and lights',
    short: 'Lights',
    why: 'When the lights fail, stay low and follow them.',
    icon: 'lights',
    practisedIn: 'Emergency lighting and floor strips switch on when a zone loses power',
    about:
      'Exit routes must be adequately lighted and exit signs illuminated. In the drill, emergency lighting and floor strips stay on when normal lights go out — stay low and follow them, but check the exit is clear.',
    source: {
      name: 'OSHA — Evacuation Plans and Procedures eTool: Exit Routes',
      url: 'https://www.osha.gov/etools/evacuation-plans-procedures/emergency-standards/maintenance-safeguards-features',
    },
  },
  {
    id: 'move',
    title: 'Move when the alarm sounds',
    short: 'Move fast',
    why: 'Every alarm is real — waiting costs minutes you do not have.',
    icon: 'move',
    practisedIn: 'The round timer starts with the alarm; the debrief tracks how long you stood still',
    about:
      'Residents could have less than two minutes to escape a home fire once the smoke alarm sounds. Treat every alarm as real and start moving to the nearest safe exit.',
    source: {
      name: 'USFA (FEMA) — Home Fire Escape Plans',
      url: 'https://www.usfa.fema.gov/prevention/home-fires/prepare-for-fire/home-fire-escape-plans/',
    },
  },
  {
    id: 'avoidSmoke',
    title: 'Stay out of smoke',
    short: 'Avoid smoke',
    why: 'Smoke is the main killer, not flames. Take a route that avoids it.',
    icon: 'avoidSmoke',
    practisedIn: 'Smoke spreads through open doors; the breath bar drains when your head is in it',
    about:
      'Smoke and toxic gases kill more people than flames. If you must pass through smoke, get low and go under it to your exit; where there is a clear route, avoid smoke altogether.',
    source: {
      name: 'Ready.gov (FEMA) — Home Fires',
      url: 'https://www.ready.gov/home-fires',
    },
  },
]

export const RULES_BY_ID = Object.fromEntries(RULES.map((rule) => [rule.id, rule]))
