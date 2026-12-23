import { formatRaceTime, formatSpan } from "./raceTimeline";
import { ordinalSuffix } from "./raceUtils";

// Scoring flown races again in words (components/raceControl/ScoreAgain.jsx), from what the server
// works out it would change (server/services/timing/scoringAgain.js).

const place = (position) => (position === null ? "no place" : `${position}${ordinalSuffix(position)}`);
const seconds = (ms) => `${ms / 1000} s`;
const time = (ms) => (ms === null ? "none" : formatSpan(ms));

// Each of the four rules, with how a value of it reads.
const RULES = [
  ["laps", "Race distance", (laps) => (laps === null ? "no limit" : `${laps} lap${laps === 1 ? "" : "s"}`)],
  ["timeLimitMs", "Time limit", (ms) => (ms === null ? "none" : formatRaceTime(ms, 0))],
  ["windowMs", "Time to finish a lap", seconds],
  ["minLapMs", "Minimum lap", seconds],
];

// The rules that differ between the ones a race is scored by and its group's now: "Minimum lap
// 10 s → 8 s". The time to finish a lap is left out where neither has a time limit for it.
export function rulesChangeText(from, to) {
  return RULES.filter(([rule]) => from[rule] !== to[rule] && !(rule === "windowMs" && from.timeLimitMs === null && to.timeLimitMs === null))
    .map(([rule, label, text]) => `${label} ${text(from[rule])} → ${text(to[rule])}`)
    .join(" · ");
}

// What changes for one pilot in a race: their laps and place, and their time or best lap only when
// neither of those moves, as a lap more changes both.
export function pilotText({ before, after }) {
  const parts = [];
  if (before?.laps !== after.laps) parts.push(`${before?.laps ?? 0} → ${after.laps} lap${after.laps === 1 ? "" : "s"}`);
  if ((before?.position ?? null) !== after.position) parts.push(`${place(before?.position ?? null)} → ${place(after.position)}`);
  if (parts.length) return parts.join(", ");
  if (before.totalTimeMs !== after.totalTimeMs) return `time ${time(before.totalTimeMs)} → ${time(after.totalTimeMs)}`;
  return `best lap ${time(before.bestLapMs)} → ${time(after.bestLapMs)}`;
}

// A pilot's move in a group's ranking.
export const moveText = ({ from, to }) => `${place(from)} → ${place(to)}`;

// The races on other rules that would come out the same, in a line, or null with none.
export function sameText(same) {
  if (!same) return null;
  return same === 1 ? "1 other race was scored with the old settings, and wouldn't change." : `${same} other races were scored with the old settings, and wouldn't change.`;
}
