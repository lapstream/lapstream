import { handTime } from "./raceEdits";
import { lapMs } from "./raceLanes";
import { formatRaceTime, formatSpan } from "./raceTimeline";

// The race timeline's table (docs/design/race-control.md, "The Race control
// page"): the same race as a spreadsheet, a row per pilot and a column per crossing, the
// holeshot's first. A lap runs from the crossing before it, as on the timeline, so the holeshot
// is apart from lap 1 in every race.

// Detections from outside the race, which no lap's cell holds.
const OUTSIDE = new Set(["before-start", "after-end"]);

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

// How many crossing columns the table has. A race to a number of laps shows them all; any other
// shows one empty column past the longest row, so a missed last crossing can be typed in.
export function columnCount(lanes, { laps }) {
  const most = Math.max(0, ...lanes.map((lane) => lane.flags.length));
  return laps !== null ? Math.max(laps + 1, most) : most + 1;
}

export const columnName = (col) => (col === 0 ? "HS" : `L${col}`);

// The column of the lap a detection that doesn't count came during, or null for one from before
// the tone or after the race.
export function detectionColumn(lane, detection, columns) {
  if (OUTSIDE.has(detection.status)) return null;
  const next = lane.flags.findIndex((flag) => flag.atMs > detection.atMs);
  return Math.min(next < 0 ? lane.flags.length : next, columns - 1);
}

// A crossing's cell, or null for an empty one: with `cells` "lap", its lap's time (the holeshot's
// from the tone); with "race", when it came, from the tone. `hand` when timed by hand, a lap's
// start included. `best` on the lap the results name the pilot's best, which in a heads-up race
// counts lap 1 from the tone, as the overlays show it.
export function cellOf(lane, col, cells, toneAtMs) {
  const flag = lane.flags[col];
  if (!flag) return null;
  const best = col > 0 && lane.result?.bestLap === col;
  if (cells === "race") return { text: formatRaceTime(flag.atMs - toneAtMs, 2), hand: flag.hand, best };
  return { text: formatSpan(lapMs(lane, col, toneAtMs)), hand: flag.hand || Boolean(lane.flags[col - 1]?.hand), best };
}

// A time typed into a cell, as ms: seconds ("21.6"), or minutes and seconds ("1:12.60"), with a
// comma for the point if wanted. Null when it isn't a time.
export function parseTyped(text) {
  const match = /^(?:(\d+):)?(\d+(?:\.\d*)?|\.\d+)$/.exec(text.trim().replace(",", "."));
  return match ? Math.round(((match[1] ? Number(match[1]) * 60 : 0) + Number(match[2])) * 1000) : null;
}

// Why nothing can be typed into column `col` of `lane` yet, or null: an empty cell waits for the
// one before it.
export const typingProblem = (lane, col) => (col > lane.flags.length ? `Fill in ${columnName(lane.flags.length)} first.` : null);

// Where a time typed into column `col` of `lane` puts its crossing: `insert` makes a new one
// before the one there; otherwise it moves that one, or makes the next in an empty cell. With
// `cells` "lap" the time is the lap's, from the crossing before (the holeshot's from the tone),
// so the next lap takes up the difference; with "race", from the tone. To the hundredth, as a
// lap timed by hand is. { atMs, flag } (the flag moved, or null for a new crossing), or
// { problem }.
export function typedTime(lane, col, typedMs, { insert, cells, toneAtMs, untilMs }) {
  const flag = insert ? null : (lane.flags[col] ?? null);
  const waiting = typingProblem(lane, col);
  if (waiting) return { problem: waiting };
  const before = lane.flags[col - 1] ?? null;
  const fromMs = cells === "race" ? toneAtMs : (before?.atMs ?? toneAtMs);
  const atMs = handTime(fromMs + typedMs, toneAtMs);
  const after = (insert ? lane.flags[col] : lane.flags[col + 1]) ?? null;
  if (atMs > (before?.atMs ?? toneAtMs) && atMs < (after?.atMs ?? untilMs)) return { atMs, flag };
  const when = (other) => `${other.label} at ${formatRaceTime(other.atMs - toneAtMs, 2)}`;
  return {
    problem: `That puts it at ${formatRaceTime(atMs - toneAtMs, 2)}. It has to come after ${before ? when(before) : "the start tone"} and before ${after ? when(after) : "the end of the race so far"}.`,
  };
}

// The cell the table's cursor is on ({ timerSlot, col }): the selected crossing's, or that of the
// lap a selected detection came during; with nothing selected, `cell`, an empty one clicked or
// moved to. Null for a selection the race no longer has.
export function cursorOf(lanes, selected, cell, columns) {
  if (!selected) return cell;
  const lane = lanes.find((candidate) => candidate.timerSlot === selected.timerSlot);
  const col = lane?.flags.findIndex((flag) => flag.key === selected.key) ?? -1;
  if (col >= 0) return { timerSlot: lane.timerSlot, col };
  const detection = lane?.detections.find((candidate) => candidate.key === selected.key);
  const at = detection ? detectionColumn(lane, detection, columns) : null;
  return at === null ? null : { timerSlot: lane.timerSlot, col: at };
}

// The cell `rows` down and `cols` across from `at`, kept inside the table: the lanes in seat
// order, `columns` wide. From no cell, the first.
export function stepCell(lanes, at, [rows, cols], columns) {
  if (!at) return { timerSlot: lanes[0].timerSlot, col: 0 };
  const row = lanes.findIndex((lane) => lane.timerSlot === at.timerSlot);
  return { timerSlot: lanes[clamp(row + rows, 0, lanes.length - 1)].timerSlot, col: clamp(at.col + cols, 0, columns - 1) };
}
