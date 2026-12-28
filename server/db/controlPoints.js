// Migration 95's conversion of a track's course, kept apart from the course as it is now, which goes on changing.

const FRAME = 0.14;
const CLEAR = 0.5;
// How far beyond a gate it went over the line turned, as a share of the drawing area's shorter side.
const BEYOND = 0.05;

const clamp01 = (v) => Math.min(1, Math.max(0, v));

// The heights `size` gives a pass over the top of a gate: above it, and on the way down. None without a size.
function heightsOver({ high, raised = 0 }, level, size) {
  if (!size) return [{}, {}];
  const { gate } = size;
  const above = raised + gate * FRAME + high * gate * (1 + FRAME) + CLEAR * gate;
  const opening = raised + gate * (FRAME + 0.5) + (level - 1) * gate * (1 + FRAME);
  return [above, (above + opening) / 2].map((height) => ({ height: Number(height.toFixed(2)) }));
}

// A pass over the top of a gate and back through it as a control point above the gate, one beyond it, and a pass
// straight through the way it came back.
function flownOver({ flown, ...pass }, gate, { aspect, size }) {
  const turn = ((gate.orientation + (flown === "over-back" ? 180 : 0)) * Math.PI) / 180;
  const reach = BEYOND * Math.min(aspect, 1);
  const beyond = [gate.at[0] + (Math.cos(turn) * reach) / aspect, gate.at[1] + Math.sin(turn) * reach].map((v) => Number(clamp01(v).toFixed(5)));
  const [above, down] = heightsOver(gate, pass.level, size);
  return [{ controlPoint: gate.at, ...above }, { controlPoint: beyond, ...down }, { ...pass, flown: flown === "over" ? "back" : "through" }];
}

// Which way round a flag goes the line that passed it on the side its orientation points to, between the places
// `before` and `after` it.
function wayRound({ orientation }, before, after, aspect) {
  const turn = (orientation * Math.PI) / 180;
  const ahead = [(after[0] - before[0]) * aspect, after[1] - before[1]];
  return ahead[1] * Math.cos(turn) - ahead[0] * Math.sin(turn) > 0 ? "clockwise" : "anticlockwise";
}

// `course` with control points in place of its bends and of the passes over the top of a gate, and each flag passed on the
// side it was.
function withControlPoints(course, obstacles, { aspect, size }) {
  const byId = new Map(obstacles.map((obstacle) => [obstacle.id, obstacle]));
  const placeAt = (idx) => {
    const entry = course[(idx + course.length) % course.length];
    return entry.bend ?? byId.get(entry.obstacle).at;
  };
  const converted = course.map((entry, idx) => {
    if (entry.bend) return [{ controlPoint: entry.bend }];
    const obstacle = byId.get(entry.obstacle);
    if (entry.flown.startsWith("over")) return flownOver(entry, obstacle, { aspect, size });
    const flown = obstacle.kind === "flag" && entry.flown === "through" ? wayRound(obstacle, placeAt(idx - 1), placeAt(idx + 1), aspect) : entry.flown;
    return [{ ...entry, flown }];
  });
  // The lap goes on starting at its first pass, so the way over to it is the end of the lap.
  const [first = [], ...rest] = converted;
  return [...first.slice(-1), ...rest.flat(), ...first.slice(0, -1)];
}

module.exports = { withControlPoints };
