// The gates that turn the leader's colour as they go round (docs/design/track-page.md, 12), shared by the server,
// which tells the lights, and the Track page's sample race.
//
// A pass is `{ obstacle, level, along }`: the gate flown through, which of a stack, and how far round the lap it
// is (0 at the start/finish). How far the leader has got is in laps, 1.4 being four tenths round the second.

import { levelsFlown } from "./openings.mjs";

// What a gate with a light is known by, as a stack can have one on each level.
export const gateKey = ({ obstacle, level }) => `${obstacle}:${level}`;

// Every opening flown in a course, in flying order, from its line (trackLine.mjs's courseLine). None until there is one.
export function passesOf({ course, obstacles }, { alongs, outline }) {
  if (!outline) return [];
  const byId = new Map(obstacles.map((obstacle) => [obstacle.id, obstacle]));
  return course.flatMap(({ obstacle, level }, idx) => (obstacle ? levelsFlown(byId.get(obstacle), level).map((each) => ({ obstacle, level: each, along: alongs[idx] })) : []));
}

// The keys of the gates flown through after `from`, up to and including `to`. The start/finish gate is flown at
// the end of each lap, and not when the race starts.
export function gatesPassed(passes, from, to) {
  const laps = Array.from({ length: Math.floor(to) - Math.floor(from) + 1 }, (_, idx) => Math.floor(from) + idx);
  return passes.filter(({ along }) => laps.some((lap) => lap + along > from && lap + along <= to)).map(gateKey);
}
