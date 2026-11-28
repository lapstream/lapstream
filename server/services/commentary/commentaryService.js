"use strict";

const { detectMoments, pilotNames } = require("./moments");
const { RESULT_KINDS, correctionsFor } = require("./corrections");
const { shippedPhrasebook } = require("./phrases");
const { isStaged, welcomesDue } = require("./welcome");

// How many of the latest lines the store carries, for the ticker and the Commentary panel.
const RECENT_LINES = 20;

// The lines that state a race's result as it finishes. The corrections name their winner whatever
// was said before: a changed winner is the news.
const STATED_RESULTS = new Set(["result", "result-provisional", "result-under-review"]);

// Whether two times sound the same: a line with one time says it to tenths (phrases.js).
const saidAlike = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.round(a / 100) === Math.round(b / 100);

// The race commentary (docs/design/race-commentary-log.md): follows the store, finds what is
// worth saying (moments.js) and the corrections to results already stated (corrections.js),
// writes each as a line of the active event's log, publishes the latest lines as
// `derived.commentary`, and hands them to `onWritten` (the speech feed).
//
// It has no broadcast of its own. It runs inside the update that caused the moment, and the store
// announces its update when that round of listeners ends, before the update returns: so its
// lines ride out on the broadcast that follows (a frame, publishStandings, syncDatabaseState).
// A fault here is logged and the change skipped, never thrown into the store's other listeners.

// The latest lines as the store carries them, newest first.
function recentLines(raceStore, eventId) {
  const lines = eventId ? raceStore.latestCommentaryLines(eventId, RECENT_LINES) : [];
  return { lines: lines.map(({ id, atMs, heatId, kind, text }) => ({ id, atMs, heatId, kind, text })) };
}

function createCommentaryService({ raceStore, normalizedStore, phrasebook = shippedPhrasebook(), now = Date.now, onWritten = () => {} }) {
  // Starts from the store as it is: created after the boot publish, the first comparison is
  // against a complete state.
  let previous = normalizedStore.getState();
  // Where the next line stands in its event's log, which seeds the phrase picked for it.
  const position = { eventId: null, next: 0 };
  let lastFault = null;

  // What each heat whose result the log has stated looks like now, for the correction check.
  function resultsNow(said) {
    const now = raceStore.heatOrders(said.map((line) => line.heatId));
    said
      .filter((line) => line.kind === "result-under-review")
      .forEach((line) => {
        const heat = now.get(line.heatId);
        if (!heat) return;
        heat.waiting = raceStore.underReviewPilotIds(line.heatId).length > 0;
        heat.upheld = raceStore.listPenalties(line.heatId).some((p) => !p.withdrawnAt);
      });
    return now;
  }

  // A line as it is said after its race's "wins it", reading on from it instead of saying a thing
  // twice: a result without the winner the race called, and the best consecutive laps without
  // their time when it is the race time the call has just said. Only the log knows what was
  // said: the feed can arrive in a race already won (a gap in it, a capture started late), when
  // nobody called it. `written` are the lines before it in this update, not in the log yet.
  function readOn(eventId, moment, written) {
    const { kind, values } = moment;
    const stated = STATED_RESULTS.has(kind) && values.winner;
    if (!stated && kind !== "consec-record") return moment;
    const calls = [...written, ...raceStore.latestCommentaryLinesByHeat(eventId, ["winner"])];
    const call = calls.find((line) => line.kind === "winner" && line.heatId === moment.heatId);
    if (!call) return moment;
    if (stated && String(call.values.pilotId) === values.orderIds[0]) return { ...moment, values: { ...values, winner: null } };
    const sameTime = kind === "consec-record" && String(call.values.pilotId) === String(values.pilotId) && saidAlike(call.values.time, values.time);
    return sameTime ? { ...moment, values: { ...values, time: null } } : moment;
  }

  // How the voice says each name a line can hold, for the pilots with a "say it as": by the
  // names the database keeps for them, and by the name the state gives their id, which can be
  // the timing system's callsign. Moments carry names, not ids.
  function sayAs(state) {
    const pilots = raceStore.listPilots().filter((pilot) => pilot.spokenName);
    const names = new Map();
    pilots.forEach((pilot) => [pilot.name, pilot.nickname].filter(Boolean).forEach((name) => names.set(name, pilot.spokenName)));
    const byId = new Map(pilots.map((pilot) => [String(pilot.id), pilot.spokenName]));
    if (byId.size) pilotNames(state).forEach((name, id) => byId.has(id) && names.set(name, byId.get(id)));
    return names;
  }

  // The moments as lines of the log, each worded by the library, written and spoken; a moment no
  // template can word is left out.
  function linesFor(eventId, moments, state) {
    if (position.eventId !== eventId) Object.assign(position, { eventId, next: raceStore.countCommentaryLines(eventId) });
    if (!moments.length) return [];
    const spokenNames = sayAs(state);
    const lines = [];
    moments.forEach((found) => {
      const moment = readOn(eventId, found, lines);
      const worded = phrasebook.render(moment, `${eventId}:${position.next}`, spokenNames);
      if (!worded) return;
      position.next += 1;
      lines.push({ heatId: moment.heatId ?? state.session?.heatDbId ?? null, atMs: now(), kind: moment.kind, ...worded, values: moment.values });
    });
    return lines;
  }

  // One change of the store: its moments, then, when the last race was republished (every change
  // to a finished race's result ends in that), the corrections. Most changes have neither, and
  // return before touching the database.
  function onChange(state) {
    const before = previous;
    // Before anything is published: this service's own update is a change too, and must find
    // nothing.
    previous = state;
    const welcome = isStaged(before, state) ? welcomesDue(raceStore, now()) : [];
    const moments = [...welcome, ...detectMoments(before, state)];
    const sameEvent = (before.standings?.eventId ?? null) === (state.standings?.eventId ?? null);
    const recheck = sameEvent && state.derived?.lastRace !== before.derived?.lastRace;
    if (!moments.length && !recheck) return;
    const eventId = raceStore.resolveEventId();
    if (!eventId) return;
    const written = raceStore.addCommentaryLines(eventId, linesFor(eventId, moments, state));
    if (recheck) {
      const said = raceStore.latestCommentaryLinesByHeat(eventId, RESULT_KINDS);
      written.push(...raceStore.addCommentaryLines(eventId, linesFor(eventId, correctionsFor(said, resultsNow(said)), state)));
    }
    if (!written.length) return;
    normalizedStore.setState({ derived: { commentary: recentLines(raceStore, eventId) } });
    onWritten(written);
  }

  normalizedStore.subscribe((state) => {
    try {
      onChange(state);
    } catch (error) {
      if (error.message !== lastFault) console.warn("[commentary] skipped a change:", error.message);
      lastFault = error.message;
    }
  });
}

module.exports = { createCommentaryService, recentLines };
