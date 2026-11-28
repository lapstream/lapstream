"use strict";

// When a flag counts (docs/design/judging-penalties.md, Flow): from when a race starts running
// until GRACE_MS after it stops. A press outside that is a fumble, and refused. The times are the
// server's own -- when it saw the race start and stop -- not an outside timing system's, which come
// from the race director's PC clock. The next race never starts within a minute of the last one
// finishing, so the grace can't reach into it.
const GRACE_MS = 10_000;

// A refusal carrying the code a button's LED is driven by (routes/judging.js).
function refusal(message, code) {
  return Object.assign(new Error(message), { status: 409, code });
}

// Follows the race on the feed, through `observe(state)` on every change to the live state. A
// race is running while the feed has it in progress (`session.inProgress`, not finished, with a
// heat), which every feed source sets. It keeps the last race that ran, with
// its pilots as they were, so a flag in the grace lands on it even once the next race is loaded
// and the feed lists that race's pilots. `now` is the clock, for tests.
function createFlagWindow({ now = Date.now, graceMs = GRACE_MS } = {}) {
  let race = null;

  function observe(state) {
    const session = state?.session || {};
    const heatId = session.heatDbId ?? null;
    const running = heatId !== null && Boolean(session.inProgress) && !session.finished;
    if (running) {
      // A restart after an aborted start is a new run of the same heat.
      if (!race || race.heatId !== heatId || race.closedAtMs !== null) {
        race = { heatId, openedAtMs: now(), closedAtMs: null, pilots: [] };
      }
      race.pilots = (state.pilots || []).map((pilot) => ({
        id: String(pilot.id),
        name: pilot.name ?? null,
        videoFrequency: pilot.videoFrequency ?? null,
      }));
    } else if (race && race.closedAtMs === null) {
      race.closedAtMs = now();
    }
  }

  // The race a press at `atMs` (the server's clock) is about, as { heatId, pilots }, or a
  // refusal when none was running then and none had stopped within the grace before.
  function raceAt(atMs) {
    const counts = race && atMs >= race.openedAtMs && (race.closedAtMs === null || atMs <= race.closedAtMs + graceMs);
    if (!counts) throw refusal("No race is running", "NO_RACE");
    return { heatId: race.heatId, pilots: race.pilots };
  }

  return { observe, raceAt };
}

module.exports = { createFlagWindow, refusal, GRACE_MS };
