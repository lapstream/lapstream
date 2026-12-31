import { undoneBy } from "./raceEdits";
import { formatRaceTime, formatSpan } from "./raceTimeline";

// What each lane of the race timeline shows, from the race as the Race control page has it
// (server/services/timing/racePage.js): the passes that count, as flags; the timer's detections
// that don't, with why; and the pilot's place and progress. Which crossings count is race
// control's answer (scoreRace.js); nothing here decides it.

// What a lane's place is, for its heading and badge: position on track, as the overlays' badge has
// it, not the race's result, which is its slot's ranking and can differ (a qualifying race's).
export const ON_TRACK_TITLE = "Position on track: most laps, then whoever crossed the line first. The result is the slot's ranking.";

// What a finalised race's places are, for the side panel's heading.
export const RESULTS_TITLE = "The race's result, ranked by its slot's rules, as the standings have it.";

// The race's pilots as the side panel lists them, first place first: by position on track, or,
// once it is finalised in a slot, by its result (`ranked`, finishedRaces.js), whose figures each
// lane then has as its `result`.
export function pilotsInOrder(page, lanes) {
  const ranked = page.ranked && new Map(page.ranked.map((result) => [result.pilotId, result]));
  const rows = ranked ? lanes.map((lane) => ({ ...lane, result: ranked.get(lane.seat.pilotId) ?? null })) : [...lanes];
  return rows.sort((a, b) => (a.result?.position ?? Infinity) - (b.result?.position ?? Infinity));
}

// Why a crossing doesn't count, by its status, as the side panel says it.
const REASONS = {
  "before-start": "it came before the start tone",
  "after-end": "it came after the race ended",
  stopped: "you stopped it counting",
  "too-soon": "it came within the minimum lap of a lap that counts",
  "after-finish": "the pilot had already finished",
  "no-pilot": "nobody was on that timer slot then",
  "another-counts": "another crossing here counts for that lap",
  "out-of-order": "it came before the split before this one on that lap",
  "no-lap": "it wasn't during one of their laps",
};

// How a hand-timed lap was placed (raceChanges.js), as the side panel says it.
export const HAND_HOW = {
  peak: "Timed by hand at the top of the signal: the timer didn't detect it.",
  hand: "Timed by hand, where it was put on the timeline.",
  typed: "Timed by hand, typed into the table.",
};

// A crossing's key, or a lap timed by hand's: `split` is its split timer, null for the start/finish timer.
const keyOf = ({ crossingId, handLapId }, split) => `${split === null ? "" : `split${split}:`}${crossingId !== undefined ? `crossing:${crossingId}` : `hand:${handLapId}`}`;

// A pass that counts as a flag, as lanesOf has them.
export const flagOf = (pass, { split = null, label, number, peak }) => ({
  key: keyOf(pass, split),
  atMs: pass.atMs,
  label,
  number,
  hand: pass.crossingId === undefined,
  crossingId: pass.crossingId,
  handLapId: pass.handLapId,
  how: pass.how,
  peak,
});

// A timer's crossings on `timerSlot` that don't count, with why, as lanesOf has them: `score` says which do,
// null before the tone, when each is one before the start.
export function detectionsOn(timerSlot, { crossings, score, split = null }) {
  const statusById = new Map((score?.crossings ?? []).map((crossing) => [crossing.id, crossing.status]));
  return crossings
    .filter((crossing) => Number.isFinite(crossing.crossedAtMs) && crossing.timerSlot === timerSlot)
    .map((crossing) => ({ crossing, status: statusById.get(crossing.id) ?? "before-start" }))
    .filter(({ status }) => status !== "counted")
    .map(({ crossing, status }) => ({
      key: keyOf({ crossingId: crossing.id }, split),
      crossingId: crossing.id,
      atMs: crossing.crossedAtMs,
      peak: crossing.peak,
      status,
      reason: REASONS[status],
    }));
}

// What the page says of a pilot's threshold on a timer (`split`, 0 for the start/finish timer): the default there and their
// own (server/services/timing/customThresholds.js). Null on a timer that sets its own.
export const ownThreshold = (page, pilotId, split = 0) => page.customThresholds.find((own) => own.split === split && own.pilotId === pilotId) ?? null;

// The start/finish timer's lanes, one per seat, in seat order: { seat, timerSlot, background, flags, detections,
// finishedAtMs, result, thresholds, own }. `timerSlot` is the one the pilot is on and `background`
// its level with nothing on, as the timer's setup has it, or null: the threshold is a height
// above it. A flag is a
// pass that counts ({ key, atMs, label: HS or L1..., number, hand, how, peak, and its crossingId
// or handLapId }); a detection is a crossing on the lane's timer slot that doesn't ({ key,
// crossingId, atMs, peak, status, reason }). Before the tone nothing is scored, so every crossing
// is one before the start. A crossing the timer's clock hasn't placed yet has no time to draw. `own` is ownThreshold's.
export function lanesOf(page) {
  const crossingById = new Map(page.crossings.map((crossing) => [crossing.id, crossing]));
  const scoredBy = new Map((page.score?.pilots ?? []).map((pilot) => [pilot.pilotId, pilot]));
  const resultBy = new Map(page.results.map((result) => [result.pilotId, result]));
  return page.race.seats.map((seat) => {
    const scored = scoredBy.get(seat.pilotId);
    const flags = (scored?.passes ?? []).map((pass, number) =>
      flagOf(pass, { label: number === 0 ? "HS" : `L${number}`, number, peak: crossingById.get(pass.crossingId)?.peak ?? null })
    );
    return {
      seat,
      timerSlot: seat.timerSlot,
      background: seat.background,
      flags,
      detections: detectionsOn(seat.timerSlot, page),
      finishedAtMs: scored?.finishedAtMs ?? null,
      result: resultBy.get(seat.pilotId) ?? null,
      thresholds: page.thresholds?.[seat.timerSlot] ?? [],
      own: ownThreshold(page, seat.pilotId),
    };
  });
}

// Whether a pilot can fall short of the race: it is to a number of laps. With a time limit alone, a
// pilot still on a lap when the window closes keeps the laps they flew (docs/design/
// race-situations.md, "The clock runs out mid-lap"); with neither, the race runs until End Race.
// Nobody in either is a DNF.
const hasDistance = ({ laps }) => laps !== null;

// What stands in for the time of a pilot who has none once the race has ended.
const noTimeText = (result) => (result?.didNotStart ? "DNS" : "DNF");

// A pilot's time as the results show it, { text, short, hand }: to their finish, or to their
// last lap once a race with no number of laps has ended; DNS, or DNF once a race to a number of
// laps has ended without their finish (`short`); "–" until then. `hand` when their finish was
// timed by hand. DQ for a disqualified pilot, in a race's result.
export function resultTime(lane, { race, state }) {
  if (lane.result?.disqualified) return { text: "DQ", short: false, hand: false };
  const distance = hasDistance(race.rules);
  const total = lane.result?.totalSeconds ?? null;
  const short = distance && lane.finishedAtMs === null && state === "ended";
  const hand = lane.finishedAtMs !== null && lane.flags.at(-1)?.hand === true;
  if (lane.finishedAtMs !== null || (!distance && state === "ended" && total !== null)) return { text: formatRaceTime(total * 1000, 2), short, hand };
  if (state !== "ended") return { text: "–", short, hand };
  return { text: noTimeText(lane.result), short, hand };
}

// How long pass `idx` in `lane` took from the pass before, the holeshot's from the tone: a lap as
// the race director's screens show it, the holeshot apart from lap 1 in every race. The results and the overlays count a heads-up race's lap 1 from the tone instead.
export const lapMs = (lane, idx, toneAtMs) => lane.flags[idx].atMs - (idx > 0 ? lane.flags[idx - 1].atMs : toneAtMs);

// The part of the race the timeline is shown for `selected`, by the table's "Show on the
// timeline" or a check: a lap with a little either side (30% of it, and at least 3 s), or the
// seconds about a detection. Null for a selection the race no longer has.
export function focusOf(lanes, selected, toneAtMs) {
  const lane = lanes.find((candidate) => candidate.timerSlot === selected.timerSlot);
  const idx = lane?.flags.findIndex((flag) => flag.key === selected.key) ?? -1;
  if (idx >= 0) {
    const fromMs = idx === 0 ? toneAtMs : lane.flags[idx - 1].atMs;
    const toMs = lane.flags[idx].atMs;
    const pad = Math.max(3000, (toMs - fromMs) * 0.3);
    return [fromMs - pad, toMs + pad];
  }
  const detection = lane?.detections.find((candidate) => candidate.key === selected.key);
  return detection ? [detection.atMs - 8000, detection.atMs + 8000] : null;
}

// A pilot's best lap as the results show it.
export const bestText = (lane) => (lane.result?.bestSeconds ? formatSpan(lane.result.bestSeconds * 1000) : "–");

// The line under a pilot's name: where they are in the race, and a tone for it (muted, ok, warn).
export function laneStatus(lane, { state, race }) {
  if (state === "staged" || state === "armed") return { text: "Not started", tone: "muted" };
  const laps = lane.flags.length - 1;
  const flown = `${laps} lap${laps === 1 ? "" : "s"}`;
  if (lane.finishedAtMs !== null) return { text: `Finished · ${formatRaceTime((lane.result?.totalSeconds ?? 0) * 1000, 2)}`, tone: "ok" };
  if (state === "ended" && laps < 0) return { text: "Didn't start", tone: "warn" };
  if (state === "ended") return hasDistance(race.rules) ? { text: `${flown} · didn't finish`, tone: "warn" } : { text: flown, tone: "muted" };
  if (laps < 0) return { text: "Waiting for the holeshot", tone: "muted" };
  const { laps: of } = race.rules;
  return { text: of !== null ? `On lap ${Math.min(laps + 1, of)} of ${of}` : `${laps} lap${laps === 1 ? "" : "s"} so far`, tone: "muted" };
}

// A pilot's gaps at the splits (`page.splitGaps`, splitGaps.js on the server), for beside their status:
// `text`, "no S2 on lap 3", and `title`, the same in full. Null with none.
export function splitNote(lane, { splitGaps }) {
  const gaps = splitGaps.filter((gap) => gap.pilotId === lane.seat.pilotId);
  if (!gaps.length) return null;
  const lapsText = (laps) => {
    if (laps.length > 1 && laps.length === lane.flags.length - 1) return "any lap";
    return `lap${laps.length === 1 ? "" : "s"} ${new Intl.ListFormat("en-GB").format(laps.map(String))}`;
  };
  return {
    text: gaps.map(({ split, laps }) => (laps ? `no S${split} on ${lapsText(laps)}` : `no times at S${split}`)).join(", "),
    title: gaps.map(({ split, laps }) => (laps ? `Split ${split} didn't time them on ${lapsText(laps)}.` : `Split ${split} has too few timer slots in use to time them.`)).join(" "),
  };
}

// The race's rules in a line, as the timeline's heading gives them.
export function rulesText({ laps, timeLimitMs, windowMs, minLapMs }) {
  const parts = [];
  if (laps !== null) parts.push(`${laps} lap${laps === 1 ? "" : "s"}`);
  if (timeLimitMs !== null) {
    const limit = formatRaceTime(timeLimitMs, 0);
    parts.push(windowMs > 0 ? `${limit}, then ${windowMs / 1000} s to finish the lap you're on` : `cut off at ${limit}`);
  }
  parts.push(`minimum lap ${minLapMs / 1000} s`);
  return parts.join(" · ");
}

// Where each op of a race's changes puts or takes a lap, { seat, atMs }: a crossing's, from the
// seat on its timer slot, on the split timer the op is about if it is about one; a hand lap being added, from
// the op; one taken away, from the change that made it.
function lapPlaces(page) {
  const seatBy = (match) => page.race.seats.find(match);
  const crossingPlace = ({ split, crossingId }) => {
    const { crossings, seats } = split === undefined ? { crossings: page.crossings, seats: page.race.seats } : page.splits.find((timer) => timer.split === split);
    const crossing = crossings.find(({ id }) => id === crossingId);
    const pilotId = seats.find(({ timerSlot }) => timerSlot === crossing?.timerSlot)?.pilotId;
    return crossing && { seat: seatBy((seat) => seat.pilotId === pilotId), atMs: crossing.crossedAtMs };
  };
  const handLaps = new Map(
    page.changes.flatMap((change) => change.ops ?? []).filter((op) => op.op === "add-lap").map((op) => [op.handLapId, { seat: seatBy((seat) => seat.pilotId === op.pilotId), atMs: op.atMs }])
  );
  return (op) => {
    if (op.crossingId !== undefined) return crossingPlace(op);
    if (op.op === "add-lap") return { seat: seatBy((seat) => seat.pilotId === op.pilotId), atMs: op.atMs };
    return handLaps.get(op.handLapId);
  };
}

// What each kind of check marked fine was about, after the pilot's name.
const FINE_WORDS = { "short-lap": "'s short lap", "long-lap": "'s long lap", "left-out-lap": "'s left-out pass", "no-finish": " not finishing" };

// A pilot in the race, by name.
function nameOf(pilotId, page) {
  const seat = page.race.seats.find((candidate) => candidate.pilotId === pilotId);
  return seat?.callsign || seat?.name || "someone";
}

// A check marked fine, in words, from its key (`kind:pilotId:...`, or a split timer's `kind:split:...`,
// raceChecks.js on the server).
function fineText(key, page) {
  const [kind, pilotId] = key.split(":");
  if (kind === "split-quiet") return `Marked Split ${pilotId} being quiet as fine`;
  return `Marked ${nameOf(Number(pilotId), page)}${FINE_WORDS[kind] ?? "'s check"} as fine`;
}

const lowerFirst = (text) => text.charAt(0).toLowerCase() + text.slice(1);

// Undoing `change`, in words, `done` or still to come.
export const undoText = (change, page, done) => `${done ? "Undid" : "Undo"}: ${lowerFirst(changeText(change, page))}`;

// One of the race director's changes in `page.changes`, in words, for the side panel's list, with
// the pilot's name and the race times. A lap taken away and one put back in the same change is a
// lap moved; an undo names what it took back.
export function changeText(change, page) {
  if (change.undo) return undoText(undoneBy(page.changes).get(change), page, true);
  const placeOf = lapPlaces(page);
  const who = (place) => place?.seat?.callsign || place?.seat?.name || "Someone";
  const at = (place) => (place ? formatRaceTime(place.atMs - page.toneAtMs, 2) : "?");
  // What the change is to: a lap, or a split timer's crossing.
  const lapOr = ({ split }) => (split === undefined ? "lap" : `S${split} crossing`);
  const [first, second] = change.ops;
  const taken = first && (first.op === "stop" || first.op === "remove-lap");
  const put = second && (second.op === "count" || second.op === "add-lap");
  if (change.ops.length === 2 && taken && put) {
    const [from, to] = [placeOf(first), placeOf(second)];
    return `Moved ${who(from)}'s ${lapOr(first)} from ${at(from)} to ${at(to)}${second.op === "count" ? ", a detection" : ", timed by hand"}`;
  }
  return change.ops
    .map((op) => {
      if (op.op === "fine") return fineText(op.check, page);
      // Only in races flown when a pilot could be moved mid-race (movedMidRace.js on the server).
      if (op.op === "move") return `Moved ${nameOf(op.pilotId, page)} to timer slot ${op.to}`;
      if (op.op === "rules") return `Scored again with new settings: ${rulesText(op.rules)}`;
      const place = placeOf(op);
      const crossing = op.split === undefined ? "crossing" : lapOr(op);
      if (op.op === "stop") return `Stopped ${who(place)}'s ${crossing} at ${at(place)} counting`;
      if (op.op === "count") return `Counted ${who(place)}'s ${crossing} at ${at(place)}`;
      if (op.op === "add-lap") return `Added ${op.split === undefined ? "a lap" : `an ${lapOr(op)}`} for ${who(place)} at ${at(place)}, timed by hand`;
      return `Removed ${who(place)}'s ${lapOr(op)} timed by hand at ${at(place)}`;
    })
    .join("; ");
}
