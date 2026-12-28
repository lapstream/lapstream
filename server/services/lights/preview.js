"use strict";

const { MOMENTS } = require("../../shared/looks.mjs");
const { gateKey } = require("../../shared/leaderTrail.mjs");
const { sampleAt } = require("../../shared/sampleRace.mjs");

// How often a sample race is looked at, as the page's picture does.
const TICK_MS = 100;
// How long the lights stay with a page that has gone without saying so. A browser lets a page out of sight do something only
// once a minute.
const KEPT_MS = 75_000;
// The page says how far its sample race has got each time it asks, a little late. Nearer than this it is the same one.
const SAME_RACE_MS = 1000;

// What the Lights tab shows, put on the real lights as well (docs/design/track-page.md, 11): a moment of an event's look, or a
// whole sample race, run here from the same script as the page's (sampleRace.mjs). Calls `onChange` when what they show has changed.
//   - `keep(eventId, { moment, sampleMs })` starts it, changes it, or only says that the page is still there: `moment` is
//     what is open there, and `sampleMs` how far a sample race is, null for none;
//   - `current()` is `{ eventId, moment, colourFor(at) }`, the last a leader's colour on a light of the course, or null for
//     no preview; and `stop()` ends it.
function createPreview({ raceStore, clock, onChange }) {
  let kept = null;
  let sample = null;
  let cancelTick = () => {};
  let cancelEnd = () => {};

  function stop() {
    cancelTick();
    cancelEnd();
    const was = kept;
    kept = sample = null;
    if (was) onChange();
  }

  function tick() {
    const { eventId, race } = kept;
    const next = sampleAt(clock.now() - race.began, { ...race.course, way: raceStore.getEventLook(eventId)?.leader ?? "off" });
    const changed = JSON.stringify(next) !== JSON.stringify(sample);
    sample = next;
    if (next) cancelTick = clock.schedule(tick, TICK_MS);
    if (changed) onChange();
  }

  function raceFrom(eventId, sampleMs) {
    const began = clock.now() - sampleMs;
    if (kept?.eventId === eventId && kept.race && Math.abs(kept.race.began - began) < SAME_RACE_MS) return kept.race;
    return { began, course: { passes: raceStore.eventPasses(eventId), timingPoints: raceStore.getEventTrack(eventId)?.timingPoints ?? [] } };
  }

  function keep(eventId, { moment, sampleMs = null }) {
    if (!MOMENTS.includes(moment)) throw new Error(`A moment is one of ${MOMENTS.join(", ")}`);
    if (sampleMs !== null && !(sampleMs >= 0)) throw new Error("How far the sample race is has to be a time in milliseconds");
    if (!raceStore.getEventLook(eventId)) throw Object.assign(new Error("Event not found"), { status: 404, code: "NOT_FOUND" });
    cancelEnd();
    cancelEnd = clock.schedule(stop, KEPT_MS);
    const race = sampleMs === null ? null : raceFrom(eventId, sampleMs);
    const same = kept && kept.eventId === eventId && kept.moment === moment && kept.race === race;
    if (same) return;
    cancelTick();
    kept = { eventId, moment, race };
    sample = null;
    if (race) tick();
    onChange();
  }

  function current() {
    if (!kept) return null;
    const { eventId, moment } = kept;
    return { eventId, moment: sample?.moment ?? moment, colourFor: (at) => sample?.everywhere ?? (at && sample?.held[gateKey(at)]) ?? null };
  }

  return { keep, stop, current };
}

module.exports = { createPreview };
