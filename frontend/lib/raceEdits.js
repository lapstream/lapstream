import { formatRaceTime, peakNear } from "./raceTimeline";

// The race director's changes on the race timeline (docs/design/race-control.md, "The race
// director's changes"), as the ops race control takes (server/services/timing/raceChanges.js).
// Every change is a decision on top of the timer's crossings, which never change: moving a lap
// stops one and counts another, or times one by hand, as one change and one undo.

// The magnet's reach: 10 px on the screen, but never under 0.4 s, as a peak is about 2 s wide.
const SNAP_PX = 10;
const SNAP_MIN_MS = 400;
// A flag can't be dragged onto its neighbours: it stops this far short of them.
const NEIGHBOUR_MS = 50;
// A lap placed this close to one already counted is the same lap.
const SAME_LAP_MS = 300;
// Hand-timed laps are to the hundredth, as the mock-up timed them.
const HAND_STEP_MS = 10;
// Counting a detection makes a difference only when race control left it out for the rules: one
// before the tone or after End Race never counts.
const COUNTABLE = new Set(["too-soon", "after-finish", "stopped", "another-counts"]);

// Whether counting `detection` would make it a lap.
export const countable = (detection) => COUNTABLE.has(detection.status);

// A time timed by hand, to the hundredth of a second of race time.
export const handTime = (atMs, toneAtMs) => toneAtMs + Math.round((atMs - toneAtMs) / HAND_STEP_MS) * HAND_STEP_MS;

// The changes still in force, and the change each undo took back, as race control works them
// out: each undo takes back the latest change not already taken back.
function undoWalk(changes) {
  const kept = [];
  const undone = new Map();
  for (const change of changes) {
    if (change.undo) undone.set(change, kept.pop());
    else kept.push(change);
  }
  return { kept, undone };
}

// The changes still in force. Undo has something to do while any are.
export const changesInForce = (changes) => undoWalk(changes).kept;

// The change each undo in `changes` took back, by the undo.
export const undoneBy = (changes) => undoWalk(changes).undone;

// The latest a lap can be placed or moved to: now while the race runs, the end once it has
// ended, as race control holds a lap timed by hand to before the race's end.
export function editUntilMs(page, nowMs) {
  const endsAtMs = page.score?.endsAtMs ?? Infinity;
  return page.state === "ended" ? Math.min(endsAtMs, page.ended?.atMs ?? Infinity) : Math.min(nowMs, endsAtMs);
}

// Where a flag can be dragged: between the flags either side of it (the tone before the first),
// and no later than `untilMs`. A split's has its own room in its lap (raceTimers.js).
export function dragRange(lane, flagIdx, toneAtMs, untilMs) {
  const neighbours = [lane.flags[flagIdx - 1]?.atMs ?? toneAtMs, lane.flags[flagIdx + 1]?.atMs ?? null];
  const [before, after] = lane.flags[flagIdx].room ?? neighbours;
  return [before + NEIGHBOUR_MS, (after ?? untilMs) - NEIGHBOUR_MS];
}

// Where the magnet pulls `atMs` in a lane: to the nearest detection that counting would make a
// lap (the timer's time), else to the top of a clear peak in the signal (timed by hand), else
// nowhere (null). `self` is the flag being dragged, which may go back to its own crossing.
// Detections reach as far as peaks, so a detected crossing never gets a hand time from its own
// peak. `msPerPx` sets the reach on the screen, and `peakAbove` (the race's levels') how far over
// its `background` a peak stands.
export function snapTarget({ lane, store, background, peakAbove, atMs, msPerPx, range, self = null }) {
  const reach = Math.max(SNAP_PX * msPerPx, SNAP_MIN_MS);
  const [from, to] = range;
  const candidates = lane.detections.filter((detection) => countable(detection) && detection.atMs >= from && detection.atMs <= to);
  if (self && !self.hand) candidates.push(self);
  const nearest = candidates.reduce((best, item) => (!best || Math.abs(item.atMs - atMs) < Math.abs(best.atMs - atMs) ? item : best), null);
  if (nearest && Math.abs(nearest.atMs - atMs) <= reach) return { crossingId: nearest.crossingId, atMs: nearest.atMs };
  const peak = peakNear(store, lane.timerSlot - 1, { atMs, reachMs: reach, range, background, peakAbove });
  return peak === null ? null : { atMs: peak, how: "peak" };
}

// The ops that take a counted flag away: its crossing stops counting, or its hand lap goes.
export const removeOps = (flag) => (flag.hand ? [{ op: "remove-lap", handLapId: flag.handLapId }] : [{ op: "stop", crossingId: flag.crossingId }]);

// The ops that make a lap at `target`: a detection counted ({ crossingId }), or a lap timed by
// hand for `pilotId` ({ atMs, how }).
export const placeOps = (pilotId, target) =>
  target.crossingId !== undefined ? [{ op: "count", crossingId: target.crossingId }] : [{ op: "add-lap", pilotId, atMs: target.atMs, how: target.how }];

// The ops that move a counted flag to `target`: none when it goes back to its own crossing.
export function moveOps(flag, pilotId, target) {
  if (!flag.hand && target.crossingId === flag.crossingId) return [];
  return [...removeOps(flag), ...placeOps(pilotId, target)];
}

// The lap a split timer's `lane` has its pilot flying at `atMs` (raceTimers.js), if any.
const lapAt = (lane, atMs) => lane.laps.find(({ fromMs, untilMs }) => atMs > fromMs && atMs < (untilMs ?? Infinity));

// Why a split timer's `lane` can't have a crossing at `atMs`, or null when it can.
function splitProblem(lane, atMs) {
  const lap = lapAt(lane, atMs);
  if (!lap) return "A split's crossing has to be during a lap, after the holeshot and before the finish.";
  const [from, until] = lap.room;
  return atMs > from && atMs < (until ?? Infinity) ? null : "That's out of order: a lap passes the splits one after another.";
}

// The crossing one placed at `atMs` in `lane` takes the place of, as a lap has one at each split; or null.
export function replacedBy(lane, atMs) {
  const lap = lane.laps && lapAt(lane, atMs)?.lap;
  return lane.flags.find((flag) => lap && flag.number === lap) ?? null;
}

// Why a lap can't be placed at `atMs` in `lane`, or null when it can.
export function placeProblem(lane, atMs, toneAtMs, untilMs) {
  if (toneAtMs === null || atMs <= toneAtMs) return "Laps can be placed once the start tone has sounded.";
  if (atMs >= untilMs) return "That's later than the race has got to.";
  if (lane.laps) return splitProblem(lane, atMs);
  if (lane.flags.some((flag) => Math.abs(flag.atMs - atMs) < SAME_LAP_MS)) return "There's already a lap there.";
  return null;
}

// What a flag being dragged says beside it: its time, and where the time comes from.
export function dragReadout(target, toneAtMs) {
  if (target.crossingId !== undefined) return `${formatRaceTime(target.atMs - toneAtMs, 3)} · the timer's time`;
  return `${formatRaceTime(target.atMs - toneAtMs, 2)} · ${target.how === "peak" ? "top of the signal, timed by hand" : "timed by hand"}`;
}
