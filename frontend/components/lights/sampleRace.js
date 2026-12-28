import { LEADER_LAP_MS, START_MS } from "@shared/looks.mjs";
import { gateKey, gatesPassed } from "@shared/leaderTrail.mjs";

// A race made short enough to watch: each moment, how long it lasts, and what is happening.
const LAPS = 3;
const LAP_MS = 4500;
const SAMPLE = [
  ["ready", 3000, "The race is staged."],
  ["countdown", 3000, "Counting down."],
  ["start", START_MS, "The tone has sounded."],
  // A little over, so that the last lap's end is seen.
  ["racing", LAPS * LAP_MS + 1500 - START_MS, "The pilots are racing."],
  ["finish", 5000, "The race has ended."],
];
const RACE_BEGINS_MS = 6000;
// Two pilots, the second taking the lead part way through.
const LEADERS = [
  { until: 1.5, colour: "#ff0000", words: "The red pilot is leading." },
  { until: Infinity, colour: "#0000ff", words: "The blue pilot is leading." },
];

// The colours the leader has left, `ms` into the race: `held`, by gateKey, and the `leader` now, of LEADERS.
function leaderAt(ms, { way, passes, timingPoints }) {
  const timers = [...timingPoints.map(({ along }) => along), 1];
  const seen = Array.from({ length: LAPS }, (_, lap) => timers.map((along) => lap + along)).flat().filter((reached) => reached * LAP_MS <= ms);
  const leaderTo = (reached) => LEADERS.find(({ until }) => reached <= until);
  const leader = seen.length ? leaderTo(seen.at(-1)) : null;
  if (way === "round") {
    const held = seen.flatMap((reached, idx) => gatesPassed(passes, seen[idx - 1] ?? 0, reached).map((key) => [key, leaderTo(reached).colour]));
    return { leader, held: Object.fromEntries(held) };
  }
  const lap = seen.findLast((reached) => Number.isInteger(reached));
  const showing = way === "lap" && lap && ms - lap * LAP_MS < LEADER_LAP_MS;
  return { leader, held: showing ? Object.fromEntries(passes.map((pass) => [gateKey(pass), leaderTo(lap).colour])) : {} };
}

// The sample race `ms` after it is staged: the `moment`, its `words`, and the colours `held` (ledStrips.js). Null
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
  if (moment !== "racing" || course.way === "off") return { moment, words, held: {} };
  const { leader, held } = leaderAt(ms - RACE_BEGINS_MS, course);
  return { moment, words: leader?.words ?? words, held };
}
