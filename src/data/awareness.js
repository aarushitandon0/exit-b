// ---------------------------------------------------------------------------
// "WHAT NOT TO DO" awareness content (text only).
//
// Shared by the landing page awareness block (Landing.jsx) and the About page
// (About.jsx). No building type, map or game logic reads this file.
//
// Every item is a short do/don't checked against public guidance from
// Ready.gov/FEMA, USFA, a fire and rescue service, a fire department or
// GOV.UK fire safety guidance (see `sources`). Items that could not be
// verified — for example "do not stop to film" — were left out.
// ---------------------------------------------------------------------------

export const AWARENESS = {
  kicker: 'AWARENESS',
  title: 'WHAT NOT TO DO',
  lead: 'Short reminders for the places people spend their days.',
  tabs: [
    {
      id: 'home',
      label: 'Home',
      items: [
        {
          kind: 'dont',
          text: 'Do not hide under a bed or in a cupboard — get out, or signal for help from a window.',
        },
        {
          kind: 'dont',
          text: 'Do not open a hot door — use your second way out.',
        },
        {
          kind: 'dont',
          text: 'Do not stop to collect things or go back inside — once out, stay out.',
        },
        {
          kind: 'do',
          text: 'If smoke blocks your way, stay in the room, seal the door, call the fire service and signal from a window.',
        },
        {
          kind: 'dont',
          text: 'Do not use the lift — use the stairs.',
        },
        {
          kind: 'dont',
          text: 'Do not block doors or windows — keep two ways out clear.',
        },
      ],
    },
    {
      id: 'school',
      label: 'School',
      items: [
        {
          kind: 'dont',
          text: 'Do not run — leave in a calm, orderly way.',
        },
        {
          kind: 'dont',
          text: 'Do not overtake or rush on the stairs — descend in single file.',
        },
        {
          kind: 'dont',
          text: 'Do not use the lifts — use the stairs.',
        },
        {
          kind: 'do',
          text: 'Follow your teacher’s exit route and leave in single file.',
        },
        {
          kind: 'do',
          text: 'Go to the assembly point and stay with your class for the roll call.',
        },
        {
          kind: 'dont',
          text: 'Do not re-enter the building until the fire brigade says it is safe.',
        },
      ],
    },
    {
      id: 'hostel',
      label: 'Hostel',
      items: [
        {
          kind: 'dont',
          text: 'Do not use the lift — use the stairs.',
        },
        {
          kind: 'dont',
          text: 'Do not open a hot door — use another way out.',
        },
        {
          kind: 'dont',
          text: 'Do not stop for belongings or go back in — once out, stay out.',
        },
        {
          kind: 'do',
          text: 'If you cannot get out, stay in your room, seal the door, call the fire service and signal from the window.',
        },
        {
          kind: 'do',
          text: 'Close doors behind you as you leave.',
        },
        {
          kind: 'do',
          text: 'Go to the assembly point and stay there until you are told it is safe.',
        },
      ],
    },
    {
      id: 'mall',
      label: 'Mall',
      items: [
        {
          kind: 'dont',
          text: 'Do not use lifts — and do not rely on escalators as exits. Use the stairs.',
        },
        {
          kind: 'dont',
          text: 'Do not stop for shopping or your belongings — leave them and go.',
        },
        {
          kind: 'dont',
          text: 'Do not run, push or block doors and stairs — move quickly and calmly.',
        },
        {
          kind: 'dont',
          text: 'Do not hide in a shop, toilet or cinema hall — head for the nearest exit.',
        },
        {
          kind: 'do',
          text: 'Follow staff and signs, but check the way is clear — a hot door means use another exit.',
        },
        {
          kind: 'dont',
          text: 'Once out, move away and do not go back in — tell staff or the fire service about anyone left behind.',
        },
      ],
    },
  ],
  sources: [
    {
      name: 'Ready.gov (FEMA) — Home Fires',
      url: 'https://www.ready.gov/home-fires',
    },
    {
      name: 'Ready.gov (FEMA) — Home Fire Escape Plan',
      url: 'https://www.ready.gov/home-fire-escape-plan',
    },
    {
      name: 'USFA (FEMA) — Home Fire Escape Plans',
      url: 'https://www.usfa.fema.gov/prevention/home-fires/prepare-for-fire/home-fire-escape-plans/',
    },
    {
      name: 'USFA (FEMA) — Protecting People Who Live or Work in High-Rises',
      url: 'https://www.usfa.fema.gov/blog/protecting-people-who-live-or-work-in-high-rises/',
    },
    {
      name: 'London Fire Brigade — Escape plan for blocks of flats',
      url: 'https://www.london-fire.gov.uk/safety/the-home/escape-plan/escape-plan-blocks-of-flats/',
    },
    {
      name: 'Dublin Fire Brigade — Fire Safety at School',
      url: 'https://www.dublincity.ie/residential/dublin-fire-brigade/find-out-about-fire-safety-community/fire-safety-school',
    },
    {
      name: 'Portland Fire & Rescue — Fire Safety & Evacuation Guide for Business and Industry',
      url: 'https://www.portland.gov/fire/your-safety/fire-safety-evacuation-guide-business-and-industry',
    },
    {
      name: 'GOV.UK — Fire safety risk assessment: offices and shops',
      url: 'https://www.gov.uk/government/publications/fire-safety-risk-assessment-offices-and-shops',
    },
  ],
}
