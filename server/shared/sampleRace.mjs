import { LEADER_LAP_MS, START_MS } from "./looks.mjs";
import { gateKey, gatesPassed } from "./leaderTrail.mjs";

// A race made up to try the lights with, shared by the server, which has the real ones follow it, and the Track page, which
// draws it.

// It is short enough to watch: each moment, how long it lasts, and what is happening.
const LAPS = 3;
const LAP_MS = 8000;
// From the tone to the first drone at the start/finish line.
const LAUNCH_MS = 1500;
const SAMPLE = [
  ["ready", 3000, "The race is staged."],
  ["countdown", 3000, "Counting down."],
  ["start", START_MS, "The tone has sounded."],
  // A little over, so that the last lap's end is seen.
  ["racing", LAUNCH_MS + LAPS * LAP_MS + 1500 - START_MS, "The pilots are racing."],
  ["finish", 5000, "The race has ended."],
];
const RACE_BEGINS_MS = 6000;
// Two pilots who lead, the second taking over part way through.
const LEADERS = [
  { until: 1.5, colour: "#ff0000", words: "The red pilot is leading." },
  { until: Infinity, colour: "#0000ff", words: "The blue pilot is leading." },
];

// How far behind the leader each of four pilots is, in laps, as `[the leader's laps, how far]`, in the order of their launch
// stands: red leads until LEADERS has blue take over.
const BEHIND = [
  [[0, 0], [1.5, 0], [3, 0.08]],
  [[0, 0], [0.4, 0.04], [1.5, 0], [3, 0]],
  [[0, 0], [0.4, 0.07], [3, 0.14]],
  [[0, 0], [0.4, 0.1], [2, 0.12], [3, 0.2]],
];

function behindAt(places, laps) {
  const next = places.findIndex(([at]) => at >= laps);
  if (next < 1) return next < 0 ? places.at(-1)[1] : places[0][1];
  const [[from, less], [to, more]] = [places[next - 1], places[next]];
  return less + ((more - less) * (laps - from)) / (to - from);
}

// Where the four drones are, `ms` after the sample race is staged, in the order of their launch stands: `launched`, 0 on
// the stand to 1 at the start/finish line, and then how many `laps` they have flown. Null for one that has finished, and for
// them all once the race has ended.
export function dronesAt(ms) {
  const racing = ms - RACE_BEGINS_MS;
  if (racing > LAUNCH_MS + LAPS * LAP_MS + 1500) return BEHIND.map(() => null);
  const launched = Math.min(1, Math.max(0, racing / LAUNCH_MS));
  const lead = Math.max(0, (racing - LAUNCH_MS) / LAP_MS);
  return BEHIND.map((places) => {
    const laps = lead - behindAt(places, lead);
    return laps < LAPS ? { launched, laps } : null;
  });
}

// The colours the leader has left, `ms` into the race: `held`, by gateKey, `everywhere`, the one on every light of the course,
// matched to a gate or not, or null, and the `leader` now, of LEADERS.
function leaderAt(ms, { way, passes, timingPoints }) {
  const timers = [...timingPoints.map(({ along }) => along), 1];
  const seen = Array.from({ length: LAPS }, (_, lap) => timers.map((along) => lap + along)).flat().filter((reached) => LAUNCH_MS + reached * LAP_MS <= ms);
  const leaderTo = (reached) => LEADERS.find(({ until }) => reached <= until);
  const leader = seen.length ? leaderTo(seen.at(-1)) : null;
  if (way === "round") {
    const held = seen.flatMap((reached, idx) => gatesPassed(passes, seen[idx - 1] ?? 0, reached).map((key) => [key, leaderTo(reached).colour]));
    return { leader, held: Object.fromEntries(held), everywhere: null };
  }
  const lap = seen.findLast((reached) => Number.isInteger(reached));
  const showing = way === "lap" && lap && ms - LAUNCH_MS - lap * LAP_MS < LEADER_LAP_MS;
  const everywhere = showing ? leaderTo(lap).colour : null;
  return { leader, held: showing ? Object.fromEntries(passes.map((pass) => [gateKey(pass), everywhere])) : {}, everywhere };
}

// The sample race `ms` after it is staged: the `moment`, its `words`, and the colours `held` and `everywhere` (leaderAt). Null
// once it is over. `course` is `{ way, passes, timingPoints }`: what the look does when a pilot leads, one of
// LEADER_WAYS, and the course's passes and timing points, each of which is taken to have a timer.
export function sampleAt(ms, course) {
  let began = 0;
  const now = SAMPLE.find(([, lasts]) => {
    if (ms < began + lasts) return true;
    began += lasts;
    return false;
  });
  if (!now) return null;
  const [moment, , words] = now;
  if (moment !== "racing" || course.way === "off") return { moment, words, held: {}, everywhere: null };
  const { leader, held, everywhere } = leaderAt(ms - RACE_BEGINS_MS, course);
  return { moment, words: leader?.words ?? words, held, everywhere };
}
