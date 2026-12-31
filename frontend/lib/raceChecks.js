import { channelListText } from "./frequencyCatalog";
import { focusOf } from "./raceLanes";
import { formatRaceTime, formatSpan } from "./raceTimeline";

// The race's checks as the Race control page and the race bar show them
// (server/services/timing/raceChecks.js works them out): what each says, where a click on one
// goes, and which laps they flag. A lap runs from the crossing before it, as on the timeline.

// The few seconds before a pilot's last counted crossing, and the 40 after, where a missed
// finish would be.
const BEFORE_LAST_MS = 6000;
const AFTER_LAST_MS = 40000;

// Whether a check is about the timer or a pilot's transmitter as they are now: it goes when that is
// put right, so there is nothing to go to or to mark as fine.
export const isLive = (check) => check.kind === "not-seen" || check.kind === "not-answering";

const laneOf = (lanes, pilotId) => lanes.find((lane) => lane.seat.pilotId === pilotId);
export const whoIs = (seat) => seat.callsign || seat.name || `Pilot ${seat.pilotId}`;

// When a split timer was quiet, in race time: "was quiet from 0:42 to 1:10", or "has been quiet since 0:42".
function quietText({ split, quiet }, toneAtMs) {
  const at = (ms) => formatRaceTime(ms - toneAtMs, 0);
  const now = quiet.find(({ untilMs }) => untilMs === null);
  const spells = quiet.filter(({ untilMs }) => untilMs !== null).map(({ fromMs, untilMs }) => `from ${at(fromMs)} to ${at(untilMs)}`);
  const said = [spells.length && `was quiet ${new Intl.ListFormat("en-GB").format(spells)}`, now && `has been quiet since ${at(now.fromMs)}`].filter(Boolean);
  return `Split ${split} ${said.join(", and ")}. Sector times from then may be missing. Lap times aren't affected.`;
}

// What a check says, from its figures and the pilot's seat (`seat`: callsign, name,
// frequencyMhz), which a split timer's has none of.
export function checkText(check, seat, toneAtMs) {
  if (check.kind === "split-quiet") return quietText(check, toneAtMs);
  const who = whoIs(seat);
  const channel = channelListText([seat.frequencyMhz]);
  if (check.kind === "not-answering") return `${who}'s timer slot, ${check.timerSlot}, isn't answering, so their laps aren't being timed. Check its receiver's connection to the timer.`;
  if (check.kind === "not-seen") return `${who} isn't seen on ${channel} yet. Check their video transmitter is on, and on ${channel}.`;
  if (check.kind === "short-lap") return `${who}: lap ${check.lap} is ${formatSpan(check.lapMs)}, under half the usual lap of ${formatSpan(check.usualMs)}. A false crossing may have split it.`;
  if (check.kind === "long-lap") return `${who}: lap ${check.lap} is ${formatSpan(check.lapMs)}, against a usual lap of ${formatSpan(check.usualMs)}. A crossing may have been missed.`;
  if (check.kind === "left-out-lap") {
    const gap = `${formatSpan(check.gapMs)} ${check.from === "last" ? "after the last one" : "before the next one"}`;
    return `${who}: the pass at ${formatRaceTime(check.atMs - toneAtMs, 2)} was left out. It is ${gap}, and the minimum lap is ${formatSpan(check.minLapMs)}. It may be a real lap.`;
  }
  if (check.atMs === null) return `${who} has no crossings counted.`;
  return `${who} didn't finish: the last crossing counted on ${channel} was at ${formatRaceTime(check.atMs - toneAtMs, 2)}.`;
}

// Where a click on a check goes ({ selected, cell, view }), or null for one with nowhere to go
// (a pilot not seen before the start, or whose timer slot isn't answering): a flagged lap or a pass
// left out selected and shown; for a pilot who didn't finish, the empty cell after their last lap,
// and the timeline from just before it; for a split timer, the timeline where it first went quiet.
export function checkFocus(check, lanes, toneAtMs) {
  if (check.kind === "split-quiet") return { selected: null, cell: null, view: [check.atMs - BEFORE_LAST_MS, (check.quiet[0].untilMs ?? check.atMs + AFTER_LAST_MS) + BEFORE_LAST_MS] };
  const lane = laneOf(lanes, check.pilotId);
  if (!lane || isLive(check)) return null;
  if (check.kind === "no-finish") {
    const fromMs = check.atMs ?? toneAtMs;
    return { selected: null, cell: { timerSlot: lane.timerSlot, col: lane.flags.length }, view: [fromMs - BEFORE_LAST_MS, fromMs + AFTER_LAST_MS] };
  }
  const key = check.kind === "left-out-lap" ? `crossing:${check.crossingId}` : lane.flags[check.lap]?.key;
  if (!key) return null;
  const selected = { timerSlot: lane.timerSlot, key };
  return { selected, cell: null, view: focusOf(lanes, selected, toneAtMs) };
}

// The laps the waiting checks flag, by `${pilotId}:${lap}`, with the check's level (bad or
// warn). A check marked fine flags nothing.
export function flaggedLaps(checks) {
  return new Map(checks.filter((check) => check.lap !== undefined && !check.fine).map((check) => [`${check.pilotId}:${check.lap}`, check.level]));
}
