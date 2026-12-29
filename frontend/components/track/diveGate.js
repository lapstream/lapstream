import { SIDES, sideAngle, sideTowards } from "@shared/openings.mjs";

// What a pilot calls the sides of a dive gate. The course keeps which side of the gate itself it is (openings.mjs), so the
// words go by `coming`, the angle in radians at which the lap comes to it (coursePlan.js's comingTo).

// The words for each side, by quarter turns clockwise from straight on: in a list, and in howFlown's sentence.
const WORDS = {
  down: [
    ["Straight on", "leave straight on"],
    ["On your right", "leave on your right"],
    ["Back the way you came", "leave back the way you came"],
    ["On your left", "leave on your left"],
  ],
  up: [
    ["The far side", "the far side"],
    ["The side on your right", "the side on your right"],
    ["The side facing you", "the side facing you"],
    ["The side on your left", "the side on your left"],
  ],
};
// The order they are offered in, the usual one first.
const ORDER = { down: [0, 1, 3, 2], up: [2, 1, 3, 0] };

// The sides of the dive gate `obstacle` flown `flown`, as [side, words].
export const sidesOf = (obstacle, flown, coming) => ORDER[flown].map((turns) => [sideTowards(obstacle, coming + (turns * Math.PI) / 2), WORDS[flown][turns][0]]);

// How it is flown, in a sentence.
export function howDived(obstacle, flown, coming) {
  const turns = SIDES.find((quarter) => sideTowards(obstacle, coming + (quarter * Math.PI) / 2) === obstacle.side);
  const words = WORDS[flown][turns]?.[1];
  if (flown === "down") return `Drop down through the top, then ${words ?? "leave by any side"}.`;
  return `Go in by ${words ?? "any side"}, then climb out of the top.`;
}

// Which way it faces for a lap that comes to it at `coming`, in radians: its high side, if it has one, is the far one flown
// down, and the near one flown up.
export const facingFor = (flown, coming) => coming + (flown === "up" ? Math.PI : 0);

// The way the lap comes to it going by the way it faces, for one with nothing before it.
export const comingFrom = (obstacle, flown) => sideAngle(obstacle, flown === "up" ? 2 : 0);
