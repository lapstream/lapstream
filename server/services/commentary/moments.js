"use strict";

// Commentary moments: what is worth saying between two states of the store
// (docs/design/race-commentary-log.md, "The moments"). Pure: no database, no clock. It says
// what happened and with which values (kinds.js); the phrase library decides the words.
//
// The store sends a change for every update, heartbeats included, so each check reads only its
// own part of the state and returns as soon as that part is the same object as before.

const { namedByLabel } = require("../raceNames");

const OFF_PACE = { off: "off-pace", far: "far-off-pace", way: "way-off-pace" };

const moment = (kind, heatId, values) => ({ kind, heatId: heatId ?? null, values });
const eventOf = (state) => state.standings?.eventId ?? null;
const raceOf = (state) => state.session?.heatDbId ?? null;
const isHeadsUp = (state) => state.session?.startType === "heads_up";
const sameRace = (prev, next) => raceOf(next) !== null && raceOf(prev) === raceOf(next);

// What the commentary calls a pilot, as a commentator would: the name they race under, or their
// full name when they have no nickname.
const raceName = (pilot) => pilot?.nickname || pilot?.name || null;

// Every pilot's name by id (a string), as raceName gives it, from every list in the state that
// names pilots: the feed's, the event's roster, and the ones published for races not yet flown.
// The first list to name a pilot gives their name.
function pilotNames(state) {
  const names = new Map();
  const add = (id, pilot) => {
    const name = raceName(pilot);
    if (id != null && name && !names.has(String(id))) names.set(String(id), name);
  };
  (state.pilots || []).forEach((p) => add(p.id, p));
  (state.standings?.pilots || []).forEach((p) => add(p.id, p));
  (state.derived?.lastRace?.pilots || []).forEach((p) => add(p.pilotId, p));
  (state.derived?.nextHeat?.pilots || []).forEach((p) => add(p.pilotId ?? p.id, p));
  (state.derived?.brackets || []).forEach((b) => (b.pilots || []).forEach((p) => add(p.pilotId, p)));
  return names;
}

// A pilot's name by id, as pilotNames gives it, built on first use.
function namer(state) {
  let names = null;
  return (id) => {
    names = names || pilotNames(state);
    return names.get(String(id)) ?? null;
  };
}

const namesOf = (ids, name) => ids.map(name).filter(Boolean);

// A `race` value (kinds.js) from what the server calls the race (raceNames.js), or null.
const raceValue = (named) => named?.fullName || null;

// The race on the feed, by the label it was sent: the live race has no slot yet to be named by.
const liveRace = (state) => (state.session?.information ? raceValue(namedByLabel(state.session.information)) : null);

// The green flag.
function raceStart(prev, next) {
  if (next.raceFlags?.state !== "racing" || prev.raceFlags?.state === "racing") return [];
  return [
    moment("race-start", raceOf(next), {
      race: liveRace(next),
      pilots: (next.pilots || []).map(raceName).filter(Boolean),
    }),
  ];
}

// The race on the feed set up again with no checkered, so its next green flag is a restart. Only
// the same race: the feed moving on to a different one is no restart.
function calledBack(prev, next) {
  if (prev.raceFlags?.state !== "racing" || next.raceFlags?.state !== "staging") return [];
  const sameRace = ["round", "heat"].every((key) => prev.session?.[key] != null && prev.session[key] === next.session?.[key]);
  if (!sameRace) return [];
  return [moment("race-called-back", raceOf(prev), { race: liveRace(prev) })];
}

// The one pilot in first place on track, or null (none yet, or two level).
function leaderOf(state) {
  const first = Object.entries(state.derived?.positionByPilot || {}).filter(([, p]) => p.racePosition === 1);
  return first.length === 1 ? first[0][0] : null;
}

// The positions on track as two states have them, when the race calls them: heads-up only (in
// qualifying pilots start when they choose, so being ahead on track is not winning), and in the
// same race. Null when neither has changed.
function positionsOf(prev, next) {
  const before = prev.derived?.positionByPilot;
  const after = next.derived?.positionByPilot;
  if (!isHeadsUp(next) || !sameRace(prev, next) || before === after) return null;
  return { before: before || {}, after: after || {} };
}

// Whether a pilot has a lap behind them. The order is first told at the end of lap 1 (lapEnd);
// before then it is the field sorting itself out off the grid, which reads as noise.
const pastLapOne = (pos) => (pos?.completedLaps ?? 0) >= 1;

// A new pilot in first place, once the one they took it from has a lap behind them.
function leadChange(prev, next, name) {
  const positions = positionsOf(prev, next);
  if (!positions) return [];
  const leader = leaderOf(next);
  const was = leaderOf(prev);
  if (!leader || !was || leader === was || !pastLapOne(positions.before[was])) return [];
  return [moment("lead-change", raceOf(next), { pilot: name(leader), lap: next.derived?.raceLap?.currentLap ?? null })];
}

// A pilot moving up a place below the lead, named with whoever they passed, by the order on track
// as timed. Once both have a lap behind them, and never past a pilot the timing has lost, whose
// place goes to everyone still flying.
function passes(prev, next, name) {
  const positions = positionsOf(prev, next);
  if (!positions) return [];
  const { before, after } = positions;
  const place = (pos) => pos?.trackPosition ?? null;
  const cut = next.derived?.throughGap?.places ?? null;
  return Object.entries(after)
    .filter(([pilotId, pos]) => place(pos) > 1 && place(before[pilotId]) > place(pos) && pastLapOne(before[pilotId]))
    .sort(([, a], [, b]) => place(a) - place(b))
    .flatMap(([pilotId, pos]) => {
      const passed = Object.entries(after)
        .filter(([other, otherPos]) => place(before[other]) < place(before[pilotId]) && place(otherPos) > place(pos))
        .filter(([other, otherPos]) => !otherPos.stale && pastLapOne(before[other]))
        .sort(([a], [b]) => place(before[a]) - place(before[b]))
        .map(([other]) => other);
      const through = cut !== null && place(pos) <= cut && place(before[pilotId]) > cut;
      return passed.length ? [moment(through ? "through-place" : "pass", raceOf(next), { pilot: name(pilotId), passed: namesOf(passed, name), place: place(pos) })] : [];
    });
}

// The pilot first on track lapping one still flying. One the timing has lost is not called: they
// are already a long way off the pace.
function lapping(prev, next, name) {
  const positions = positionsOf(prev, next);
  if (!positions) return [];
  const { before, after } = positions;
  const leader = Object.entries(after).find(([, pos]) => pos.trackPosition === 1)?.[0];
  if (!leader) return [];
  return Object.entries(after)
    .filter(([pilotId, pos]) => pos.lapsDown > (before[pilotId]?.lapsDown ?? 0) && !pos.stale && !pos.finished)
    .map(([pilotId]) => moment("lapped", raceOf(next), { pilot: name(leader), lapped: name(pilotId) }));
}

// The band a gap's words are chosen by: a part of its own kind per band (kinds.js).
const GAP_PART = { "neck-and-neck": "gap-neck-and-neck", close: "gap-close", clear: "gap-clear" };
const gapPart = (battle, name) => part(GAP_PART[battle.band] || "gap", { pilot: name(battle.behindPilotId), time: battle.gapMs });

// The fights for each place as two states have them, when the race calls them (as positionsOf).
function battlesOf(prev, next) {
  const before = prev.derived?.battles;
  const after = next.derived?.battles;
  if (!isHeadsUp(next) || !sameRace(prev, next) || before === after) return null;
  return { before: before || [], after: after || [] };
}

// The fight for first place, and the lap both in it have completed, or null.
function frontOf(state) {
  const battle = (state.derived?.battles || []).find((b) => b.position === 1);
  if (!battle) return null;
  const pos = state.derived?.positionByPilot || {};
  return { battle, lap: Math.min(pos[battle.aheadPilotId]?.completedLaps ?? 0, pos[battle.behindPilotId]?.completedLaps ?? 0) };
}

// The fight for the last place through in a race with a cut (computeThroughGap): the pilots either
// side of it and the lap both have completed. Null with no cut, and for a pilot the timing has lost
// or either having landed, when no gap is worth saying.
function throughFightOf(state) {
  const gaps = state.derived?.throughGap;
  const chaser = Object.entries(gaps?.byPilot || {}).find(([, gap]) => gap.position === gaps.places + 1);
  if (!chaser) return null;
  const [pilotId, gap] = chaser;
  const positions = state.derived?.positionByPilot || {};
  const behind = positions[pilotId] || {};
  const holder = positions[gap.toPilotId] || {};
  if (behind.stale || behind.finished || holder.finished) return null;
  return { pilotId, gap, place: gaps.places, lap: Math.min(behind.completedLaps ?? 0, holder.completedLaps ?? 0) };
}

// The pilot chasing the last place through and how far: laps when they are down, else as a gap.
function throughGapPart(fight, name) {
  if (fight.gap.lapsDown > 0) return part("gap-laps-down", { pilot: name(fight.pilotId), laps: fight.gap.lapsDown });
  return gapPart({ band: fight.gap.band, behindPilotId: fight.pilotId, gapMs: fight.gap.gapMs }, name);
}

// Heads-up, at the end of each lap: who leads, and how close the pilot in second is. Said once both have crossed the line, so the gap is the one there. The end of the
// lap before the last is the final lap's call; the last lap's end is the winner's. Before the final
// lap's call, a race with a cut leaves the lap to throughLapEnd.
function leadLapEnd(prev, next, name, total) {
  const front = frontOf(next);
  if (!front || front.lap < 1 || front.lap <= (frontOf(prev)?.lap ?? 0)) return [];
  if (total !== null && front.lap >= total) return [];
  const finalLap = total !== null && front.lap === total - 1;
  if (!finalLap && throughFightOf(next)) return [];
  const values = { lap: front.lap, leader: name(front.battle.aheadPilotId), gap: gapPart(front.battle, name) };
  return [moment(finalLap ? "final-lap" : "lap-end", raceOf(next), values)];
}

// A lap's end in a race with a cut, before the final lap's call: the fight for the last place
// through, which is what the race decides. Once both in it have crossed the line.
function throughLapEnd(prev, next, name, total) {
  const fight = throughFightOf(next);
  if (!fight || fight.lap < 1 || fight.lap <= (throughFightOf(prev)?.lap ?? 0)) return [];
  if (total !== null && fight.lap >= total - 1) return [];
  return [moment("lap-end-through", raceOf(next), { lap: fight.lap, holder: name(fight.gap.toPilotId), place: fight.place, gap: throughGapPart(fight, name) })];
}

// The calls at the end of a lap in a heads-up race.
function lapEnd(prev, next, name) {
  if (!battlesOf(prev, next)) return [];
  const total = next.derived?.raceLap?.totalLaps ?? null;
  return [...leadLapEnd(prev, next, name, total), ...throughLapEnd(prev, next, name, total)];
}

// Heads-up: a gap behind a pilot opening to clear, between the same two as before. Not behind a
// pilot the timing has lost, nor once the pilot ahead has finished: that is the winning margin.
function bigGap(prev, next, name) {
  const battles = battlesOf(prev, next);
  if (!battles) return [];
  const pos = next.derived?.positionByPilot || {};
  return battles.after
    .filter((b) => b.band === "clear" && !pos[b.behindPilotId]?.stale && !pos[b.aheadPilotId]?.finished)
    .filter((b) => battles.before.some((w) => w.aheadPilotId === b.aheadPilotId && w.behindPilotId === b.behindPilotId && w.band !== "clear"))
    .map((b) => moment("big-gap", raceOf(next), { pilot: name(b.aheadPilotId), behind: name(b.behindPilotId), time: b.gapMs }));
}

// The pilot with first place settled in a state's race, as `[pilotId, finish]`, or undefined.
const wonBy = (state) => Object.entries(state.derived?.finishByPilot || {}).find(([, f]) => f.place === 1 && !f.dnf);

// Heads-up only, the first time anyone has first place settled. The pilot's id is kept for the
// record: the service matches it with the result's, to leave out of the result a winner called.
function winner(prev, next, name) {
  if (!isHeadsUp(next) || !sameRace(prev, next)) return [];
  const won = wonBy(next);
  if (!won || wonBy(prev)) return [];
  return [moment("winner", raceOf(next), { pilot: name(won[0]), time: won[1].ms ?? null, pilotId: won[0] })];
}

// Said when set, never as a reminder. Only when it gets faster: rebuilt from the database between
// heats or after a penalty it can get slower, which is no record. Its holder must be in the race
// on the feed, so a typed-in result of an old heat is not news about this one. The consecutive
// record keeps its holder's id, as the winner does, for the service's readOn.
function records(prev, next, name) {
  const before = prev.derived?.eventRecords;
  const after = next.derived?.eventRecords;
  if (before === after || !after || !before) return [];
  const flying = new Set((next.pilots || []).map((p) => String(p.id)));
  const fasterBy = (now, then) => now && then && now.ms < then.ms && flying.has(String(now.pilotId));
  const out = [];
  const lap = after.fastestLap;
  if (fasterBy(lap, before.fastestLap)) {
    out.push(moment("lap-record", raceOf(next), { pilot: name(lap.pilotId), time: lap.ms, lap: lap.lapNumber ?? null }));
  }
  const consec = after.fastestConsec;
  if (fasterBy(consec, before.fastestConsec)) {
    out.push(moment("consec-record", raceOf(next), { pilot: name(consec.pilotId), time: consec.ms, laps: consec.count ?? null, pilotId: consec.pilotId }));
  }
  return out;
}

// Whether a pilot raced earlier in the event: its figures hold more laps than this race has given
// them. In a pilot's first race every faster lap is a best, which is no news.
const racedBefore = (state, pilotId) => (state.standings?.totalsByPilot?.[pilotId]?.laps ?? 0) > (state.totalsByPilot?.[pilotId]?.laps ?? 0);

// Whether `ms`, the pilot's best with this race counted, beats what they had before by more than
// rounding. `was` is both places their best was: the published PB is null until this race gives
// them the figure, so a best on their first lap of a race has only the event's figures to beat.
function beatsBest(ms, status, was) {
  const earlier = was.filter(Number.isFinite);
  return status === "personal-best" && Number.isFinite(ms) && earlier.length > 0 && ms < Math.min(...earlier) - 0.5;
}

// Whether an event record is this pilot's, at this time. A best that is also the record is left
// to the record's line.
const holds = (record, pilotId, ms) => record && String(record.pilotId) === pilotId && record.ms === ms;

// A pilot's best single lap of the event falling, or nothing.
function lapPb(prev, next, name, pilotId, delta) {
  const was = [prev.derived?.pilotDelta?.[pilotId]?.lapPbMs, prev.standings?.totalsByPilot?.[pilotId]?.bestLapMs];
  if (!beatsBest(delta.lapPbMs, delta.lapPbStatus, was) || holds(next.derived?.eventRecords?.fastestLap, pilotId, delta.lapPbMs)) return [];
  return [moment("lap-pb", raceOf(next), { pilot: name(pilotId), time: delta.lapPbMs })];
}

// A pilot's best of the figure qualifying scores falling, or nothing. Not in a heads-up race, which
// is not scored on it, nor with a one-lap window, when it is the single lap.
function scorePb(prev, next, name, pilotId, delta) {
  const laps = next.standings?.scoringLaps ?? null;
  if (isHeadsUp(next) || !(laps > 1)) return [];
  const onFastest = next.session?.rankingMode === "fastest_laps";
  const totals = prev.standings?.totalsByPilot?.[pilotId];
  const was = [prev.derived?.pilotDelta?.[pilotId]?.pbMs, onFastest ? totals?.bestFastestAvgMs : totals?.bestConsecMs];
  if (!beatsBest(delta.pbMs, delta.pbStatus, was)) return [];
  if (!onFastest && holds(next.derived?.eventRecords?.fastestConsec, pilotId, delta.pbMs)) return [];
  return [moment(onFastest ? "average-pb" : "consec-pb", raceOf(next), { pilot: name(pilotId), time: delta.pbMs, laps })];
}

// A pilot who has raced earlier in the event beating their own best of it.
function personalBests(prev, next, name) {
  const before = prev.derived?.pilotDelta;
  const after = next.derived?.pilotDelta;
  if (before === after || !after || !sameRace(prev, next)) return [];
  return Object.entries(after)
    .filter(([pilotId]) => racedBefore(prev, pilotId))
    .flatMap(([pilotId, delta]) => [...lapPb(prev, next, name, pilotId, delta), ...scorePb(prev, next, name, pilotId, delta)]);
}

// A sector's record for the event falling in this race. Not the first time anyone is timed through
// a sector: with no time to beat, that is no record.
function sectorRecords(prev, next, name) {
  const before = prev.derived?.sectorRecords?.sectors;
  const after = next.derived?.sectorRecords?.sectors;
  if (before === after || !after || !sameRace(prev, next)) return [];
  return after
    .filter((sector) => sector.setThisHeat && before?.find((s) => s.idx === sector.idx)?.ms > sector.ms)
    .map((sector) => moment("sector-record", raceOf(next), { pilot: name(sector.pilotId), sector: sector.idx, time: sector.ms }));
}

// The fastest speed trap reading in a state's race, as `{ pilotId, kph }`, or null.
function topTrap(state) {
  return (state.laps || [])
    .flatMap((lap) => (lap.speedTraps || []).map((trap) => ({ pilotId: lap.pilotId, kph: trap.speedKph })))
    .filter((trap) => Number.isFinite(trap.kph))
    .reduce((top, trap) => (!top || trap.kph > top.kph ? trap : top), null);
}

// A new top speed. A reading per pilot per lap is too many to say, so only the fastest of the race
// so far, once there is a reading to beat, or of the event, against its finished races.
function speedTraps(prev, next, name) {
  if (prev.laps === next.laps || !sameRace(prev, next)) return [];
  const top = topTrap(next);
  const was = topTrap(prev);
  if (!top || top.kph <= (was?.kph ?? -Infinity)) return [];
  const finished = Object.values(next.standings?.totalsByPilot || {}).map((t) => t.topSpeedKph).filter(Number.isFinite);
  const record = finished.length > 0 && top.kph > Math.max(...finished);
  if (!record && !was) return [];
  return [moment(record ? "speed-record" : "top-speed", raceOf(next), { pilot: name(top.pilotId), speed: top.kph })];
}

// A state's pit stops, as `{ pilotId, stopNumber, lapStart, lapFinish, timeMs }`.
const stopsOf = (state) => (state.laps || []).flatMap((lap) => (lap.pitStops || []).map((stop) => ({ ...stop, pilotId: String(lap.pilotId) })));

// A pit stop the timing has just reported. Two at once for a pilot is the feed catching up after a
// gap (seen in the GOTF captures, a whole race's stops in one frame), so neither is news.
function pitStops(prev, next, name) {
  if (prev.laps === next.laps || !sameRace(prev, next)) return [];
  const key = (stop) => `${stop.pilotId}:${stop.stopNumber}`;
  const seen = new Set(stopsOf(prev).map(key));
  const fresh = stopsOf(next).filter((stop) => !seen.has(key(stop)));
  return fresh
    .filter((stop) => fresh.filter((other) => other.pilotId === stop.pilotId).length === 1)
    .map((stop) => moment("pit-stop", raceOf(next), { pilot: name(stop.pilotId), time: stop.timeMs ?? null }));
}

// Whether pit stops are part of this event: seen in the race on the feed or a finished one.
const hasPitStops = (state) =>
  stopsOf(state).length > 0 || Object.values(state.standings?.totalsByPilot || {}).some((totals) => totals.pitStopCount > 0);

// Off the pace. Only against a usual lap that is the pilot's own: shrunk toward the field, a
// pilot slower than the field would grade off on their first flying laps. Called live only in a
// heads-up race at an event without pit stops: the feed reports a stop well into its lap, so a live
// call cannot tell a pilot in the pits from one in trouble. The first stop of an event still can be.
function offPace(prev, next, name) {
  if (!sameRace(prev, next) || prev.derived?.positionByPilot === next.derived?.positionByPilot) return [];
  if (isHeadsUp(next) && wonBy(next)) return [];
  const pace = next.derived?.paceByPilot || {};
  const own = (pilotId) => pace[pilotId]?.source === "pilot";
  return isHeadsUp(next) && !hasPitStops(next) ? liveOffPace(prev, next, name, own) : lapOffPace(prev, next, name, own);
}

// Whether a heads-up pilot's grade, climbing as a lap drags on, is said: at the first grade the
// lap reaches, then once more if it reaches way off, when their marker greys. Every step was a
// burst of three lines in ten seconds.
const saidLive = (was, now) => Boolean(now) && (!was || (now === "way" && was !== "way"));

// Heads-up: called live as a lap drags on (saidLive). The grade clears at the pilot's next
// crossing, so it starts again on the next lap. Nothing once the race is won: the pilots still
// out are finishing, or landing, and the result follows.
function liveOffPace(prev, next, name, own) {
  const before = prev.derived?.positionByPilot || {};
  const after = next.derived?.positionByPilot || {};
  const progress = next.derived?.lapProgressByPilot || {};
  return Object.entries(after)
    .filter(([pilotId, pos]) => own(pilotId) && saidLive(before[pilotId]?.paceGrade, pos.paceGrade))
    .map(([pilotId, pos]) =>
      moment(OFF_PACE[pos.paceGrade], raceOf(next), { pilot: name(pilotId), lap: progress[pilotId]?.currentLap ?? null })
    );
}

// Whether a stop accounts for a pilot's lap: the lap it is reported on (the in-lap, way off in 34 of
// 46 stops in the GOTF captures) or the one after (the out-lap, slowed less often).
const onPitLap = (stops, pilotId, lap) =>
  stops.some((stop) => stop.pilotId === String(pilotId) && lap >= stop.lapStart && lap <= (stop.lapFinish ?? stop.lapStart) + 1);

// From each lap as it is completed, so a pilot who has landed is never called. Every slow lap is
// said, even at the same grade as the one before, unless a pit stop accounts for it.
function lapOffPace(prev, next, name, own) {
  const before = prev.derived?.positionByPilot || {};
  const after = next.derived?.positionByPilot || {};
  const pace = next.derived?.paceByPilot || {};
  const stops = stopsOf(next);
  return Object.entries(after)
    .filter(([pilotId, pos]) => pos.completedLaps > (before[pilotId]?.completedLaps ?? 0) && pace[pilotId]?.lastLapGrade && own(pilotId))
    .filter(([pilotId, pos]) => !onPitLap(stops, pilotId, pos.completedLaps))
    .map(([pilotId, pos]) =>
      moment(OFF_PACE[pace[pilotId].lastLapGrade], raceOf(next), { pilot: name(pilotId), lap: pos.completedLaps })
    );
}

// The last race when it names a heat the previous state did not, else null.
function newResult(prev, next) {
  const race = next.derived?.lastRace;
  return race && race.heatId !== prev.derived?.lastRace?.heatId && race.pilots?.length ? race : null;
}

const part = (kind, values) => ({ kind, values });

// Where the race leaves a pilot on the board it counts towards, or null when it counts towards
// none.
function boardPart(pilot) {
  const place = pilot.boardPosition;
  if (place === null || place === undefined) return null;
  if (pilot.enteredBoard) return part("board-new", { place });
  if (pilot.placesGained > 0) return part("board-up", { place, gained: pilot.placesGained });
  if (pilot.placesGained < 0) return part("board-down", { place });
  return part("board-held", { place });
}

// A qualifier's part of a result: their score and what it took, or the laps they managed
// without one, and where it leaves them on the board. A pilot who flew no lap, or was
// disqualified, sits on the board where the others put them, so their place goes unsaid.
function heatPilot(pilot, race) {
  const board = boardPart(pilot);
  if (pilot.disqualified) return part("heat-pilot-disqualified", { pilot: raceName(pilot) });
  if (pilot.scoringMs !== null && pilot.scoringMs !== undefined) {
    const kind = race.rankingMode === "fastest_laps" ? "heat-pilot-average" : "heat-pilot";
    return part(kind, { pilot: raceName(pilot), laps: race.scoringLaps, time: pilot.scoringMs, board });
  }
  if (pilot.lapsCounted > 0) return part("heat-pilot-short", { pilot: raceName(pilot), laps: pilot.lapsCounted, time: pilot.totalTimeMs ?? null, board });
  return part("heat-pilot-none", { pilot: raceName(pilot) });
}

// The result, worded by how far it can still change: judging off, judging on, or a flag on it
// waiting for the head judge. A race scored on its finishing order is told by its first three
// (the service leaves out a winner the log has already called); one scored on laps pilot by
// pilot, which says where it leaves each on the board. The order by pilot id and
// the status are kept for the record: the correction check compares what was said with the
// database.
function result(prev, next) {
  const race = newResult(prev, next);
  if (!race) return [];
  const waiting = new Set(next.derived?.underReview || []);
  const order = race.pilots.map(raceName);
  const reviewed = race.pilots.filter((p) => waiting.has(String(p.pilotId))).map(raceName);
  const judged = race.judging === "advisory" || race.judging === "judged";
  const byOrder = race.rankingMode === "race_result";
  let kind = "result";
  if (reviewed.length) kind = "result-under-review";
  else if (judged) kind = "result-provisional";
  return [
    moment(kind, race.heatId, {
      race: raceValue(race),
      winner: byOrder ? order[0] : null,
      second: byOrder ? order[1] ?? null : null,
      third: byOrder ? order[2] ?? null : null,
      order,
      reviewed,
      pilots: byOrder ? null : race.pilots.map((p) => heatPilot(p, race)),
      orderIds: race.pilots.map((p) => String(p.pilotId)),
      resultStatus: race.resultStatus,
    }),
  ];
}

// A bracket race just run: where each pilot goes next, or where in the event they finish.
function progression(prev, next, name) {
  const before = prev.derived?.brackets;
  const after = next.derived?.brackets;
  if (before === after || !after?.length) return [];
  const doneBefore = new Set((before || []).flatMap((b) => b.races.filter((r) => r.state === "done").map((r) => r.id)));
  const out = [];
  after.forEach((bracket) => {
    const ahead = [...bracket.races, bracket.smallFinal, bracket.final].filter((box) => box && box.state !== "done");
    const seatedIn = (pilotId) => ahead.find((box) => box.seats.some((s) => s.pilotId === pilotId)) || null;
    bracket.races
      .filter((race) => race.state === "done" && !doneBefore.has(race.id))
      .forEach((race) =>
        race.seats.forEach((seat) => {
          const pilot = name(seat.pilotId);
          if (seat.outcome === "out") {
            out.push(moment("bracket-out", null, { pilot, place: seat.place, finishes: seat.finishes, result: bracket.result }));
          } else if (seat.outcome === "through" || seat.outcome === "drop") {
            const to = seatedIn(seat.pilotId);
            out.push(moment(`bracket-${seat.outcome}`, null, { pilot, place: seat.place, race: to ? to.title : null }));
          }
        })
      );
  });
  return out;
}

// How much of the board is said at the end of a round, and how many climbers below that.
const ROUND_TOP = 5;
const ROUND_CLIMBERS = 3;

// A final the race decided: the winner of the event, or of one of its results, with second and third, or a lower
// final's winner alone. However many races it took, only the outcome.
function finalOutcome(prev, next) {
  const race = newResult(prev, next);
  const final = race?.finalDecided;
  if (!final?.pilots.length) return [];
  const [winner, second, third] = final.pilots.map(raceName);
  if (!final.decidesResult) return [moment("final-won", race.heatId, { pilot: winner, final: final.title })];
  return [moment("event-won", race.heatId, { pilot: winner, second: second ?? null, third: third ?? null, final: final.title, result: final.result })];
}

// The board at the end of a round the race completed: its top places, each with how the round
// moved them, then the pilots below who climbed most over the round. Not when the race decided
// its final: who won it says more.
function roundEnd(prev, next) {
  const race = newResult(prev, next);
  const end = race?.roundEnd;
  if (!end || race.finalDecided) return [];
  const moved = (row) => ({
    gained: row.placesGained > 0 ? row.placesGained : null,
    dropped: row.placesGained < 0 ? -row.placesGained : null,
  });
  const top = end.rows.slice(0, ROUND_TOP).map((row) => part("standing", { pilot: raceName(row), place: row.position, ...moved(row) }));
  const out = [moment("round-board", race.heatId, { round: end.round, board: end.title, pilots: top })];
  const climbers = end.rows
    .slice(ROUND_TOP)
    .filter((row) => row.placesGained > 0)
    .sort((a, b) => b.placesGained - a.placesGained || a.position - b.position)
    .slice(0, ROUND_CLIMBERS);
  if (climbers.length) {
    const pilots = climbers.map((row) => part("climber", { pilot: raceName(row), place: row.position, gained: row.placesGained }));
    out.push(moment("round-climbers", race.heatId, { round: end.round, pilots }));
  }
  return out;
}

// A bracket race's box in the state, by its id, or null.
function bracketBox(state, raceId) {
  const boxes = (state.derived?.brackets || []).flatMap((b) => [...b.races, b.smallFinal, b.final]).filter(Boolean);
  return boxes.find((b) => b.id === raceId) || null;
}

// The pilots of a race a ranking seeds, in seat order: a bracket race's from its seats there.
function seededPilots(state, race) {
  if (race.pilotIds) return race.pilotIds.filter((id) => id !== null);
  const box = bracketBox(state, race.race);
  return box ? box.seats.map((s) => s.pilotId).filter((id) => id !== null) : [];
}

// A ranking that seeds later races becoming complete: the whole field run down, a
// line per race it seeds, then the pilots whose event ends there. Until it is complete nobody's
// seat is settled, so nothing is said about seats. A complete ranking's seats changing later (a
// penalty, an import) is said race by race.
function rundown(prev, next, name) {
  const before = prev.derived?.seeding;
  const after = next.derived?.seeding;
  if (before === after || !after?.length) return [];
  const was = new Map((before || []).map((entry) => [entry.ranking, entry]));
  const out = [];
  after
    .filter((entry) => entry.complete)
    .forEach((entry) => {
      const earlier = was.get(entry.ranking);
      if (!earlier?.complete) {
        out.push(moment("ranking-complete", null, { ranking: entry.title }));
        entry.races.forEach((race) =>
          out.push(moment("rundown", null, { race: race.title, pilots: namesOf(seededPilots(next, race), name) }))
        );
        if (entry.out.length) {
          const [from, to] = [entry.out[0].place, entry.out.at(-1).place];
          out.push(moment("rundown-out", null, { pilots: namesOf(entry.out.map((o) => o.pilotId), name), finishes: from === null ? null : { from, to }, result: entry.result }));
        }
        return;
      }
      entry.races.forEach((race) => {
        // Once a bracket race is under way its seats are listed by place, which moves no seat.
        if (["running", "done"].includes(bracketBox(next, race.race)?.state)) return;
        const then = earlier.races.find((r) => r.race === race.race && r.lineup === race.lineup);
        const pilots = seededPilots(next, race);
        if (then && pilots.join() !== seededPilots(prev, then).join()) {
          out.push(moment("rundown-changed", null, { race: race.title, pilots: namesOf(pilots, name) }));
        }
      });
    });
  return out;
}

// How close a pilot has to be to the last seat of a final for it to be said.
const SEAT_EDGE_MS = 1000;

// After a heat, as the ranking stands: the first pilot outside the first final's seats, if they
// flew in that heat and are that close. A projection, so worded as one; once the ranking is
// complete the run-down says where everyone goes. Lower finals' cuts are published but not said.
function seatEdge(prev, next, name) {
  const race = newResult(prev, next);
  if (!race) return [];
  const flew = new Set(race.pilots.map((p) => String(p.pilotId)));
  return (next.derived?.seeding || [])
    .filter((entry) => !entry.complete && entry.cuts?.length)
    .flatMap((entry) => {
      const [cut] = entry.cuts;
      const [first] = cut.behind;
      if (!first || !flew.has(String(first.pilotId)) || first.gapMs > SEAT_EDGE_MS) return [];
      return [moment("seat-edge", race.heatId, { pilot: name(first.pilotId), final: cut.title, time: first.gapMs, place: cut.place })];
    });
}

// Who is up next, and what the race decides when it is a bracket's. A round is said once, when
// the next race is in a later round than the one named before it, so a group that
// runs once (a bracket race, each its own round 1) never names one, and nor does a new session.
function upNext(prev, next, name) {
  const heat = next.derived?.nextHeat;
  const before = prev.derived?.nextHeat;
  if (!heat || heat.slot === before?.slot) return [];
  const laterRound = Number.isFinite(before?.roundNumber) && heat.roundNumber > before.roundNumber;
  const out = laterRound ? [moment("round-start", null, { round: heat.roundNumber })] : [];
  out.push(
    moment("up-next", null, {
      race: raceValue(heat),
      pilots: namesOf((heat.pilots || []).map((p) => p.pilotId ?? p.id), name),
    })
  );
  (heat.stakes?.places || []).forEach((group) => {
    if (group.outcome === "out") {
      out.push(moment("stakes-out", null, { places: group.places, finishes: group.finishes, result: heat.stakes.result }));
    } else if (group.outcome === "through" || group.outcome === "drop") {
      out.push(moment(`stakes-${group.outcome}`, null, { places: group.places, race: group.to?.title ?? null }));
    }
  });
  return out;
}

// Every moment between two states of the store, in the order they are said: the race calls, then
// the post-race block (result, where pilots go, a final decided, the board at a round's end, the
// run-down, the next round, up next), which arrives in one update at the checkered. Nothing across a change of event: the two states describe
// different events, and the next comparison starts from the new one.
function detectMoments(prev, next) {
  if (!prev || !next || eventOf(prev) !== eventOf(next)) return [];
  const name = namer(next);
  return [
    ...raceStart(prev, next),
    ...calledBack(prev, next),
    ...leadChange(prev, next, name),
    ...passes(prev, next, name),
    ...lapping(prev, next, name),
    ...lapEnd(prev, next, name),
    ...bigGap(prev, next, name),
    ...winner(prev, next, name),
    ...records(prev, next, name),
    ...personalBests(prev, next, name),
    ...sectorRecords(prev, next, name),
    ...speedTraps(prev, next, name),
    ...pitStops(prev, next, name),
    ...offPace(prev, next, name),
    ...result(prev, next),
    ...progression(prev, next, name),
    ...finalOutcome(prev, next),
    ...roundEnd(prev, next),
    ...seatEdge(prev, next, name),
    ...rundown(prev, next, name),
    ...upNext(prev, next, name),
  ];
}

module.exports = { detectMoments, pilotNames, raceName, raceValue };
