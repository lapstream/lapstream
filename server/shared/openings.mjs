// The openings of an obstacle, each of which can have a light of its own, and the sides of a dive gate
// (docs/design/track-page.md, 6). Shared by the line, the lights and the Track page.
//
// A dive gate is a square on four legs, its top the opening. Its `side` is the one it is left through, or gone in by when
// it is flown up: 0 to 3, in quarter turns clockwise from its orientation, or left out for any. It is a place on the gate,
// so what a pilot calls it depends on which way they come (diveGate.js on the Track page). Sloped, side 0 is the high one.
const QUARTER = Math.PI / 2;
export const SIDES = [0, 1, 2, 3];

const isDive = ({ kind }) => kind === "dive";

// How many openings an obstacle has, numbered from 1 as levels: each gate of a stack from the bottom; and a dive gate's
// top, then its side where that has to be a certain one.
export const openingCount = ({ kind, high, side }) => (isDive({ kind }) ? (side === undefined ? 1 : 2) : high);

// The levels of the openings flown in one pass at `level`: all of a dive gate's.
export const levelsFlown = (obstacle, level) => (isDive(obstacle) ? Array.from({ length: openingCount(obstacle) }, (_, idx) => idx + 1) : [level]);

// Which way a side of a dive gate faces, in radians.
export const sideAngle = ({ orientation }, side) => (orientation * Math.PI) / 180 + side * QUARTER;

// Which side of a dive gate faces nearest to `angle`, in radians.
export const sideTowards = ({ orientation }, angle) => (((Math.round((angle - (orientation * Math.PI) / 180) / QUARTER) % 4) + 4) % 4);
