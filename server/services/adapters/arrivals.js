"use strict";

// How many different reasons for refusing are kept.
const KEPT = 5;
const NO_EVENT = "Its race isn't recorded: no event is active. Make one on the Events page";

// What the Timing page shows arriving from another timing system (docs/design/timing-page.md,
// 23): when the last frame came, changed or not, the race in it as the timing system names it, its pilots and
// which aren't matched to the roster, and what was refused and why. Each reason is kept once,
// with when it last happened and how many times, newest first, as a feed repeats its frames. A
// race being recorded with no event active is one (decision 10): every event has a session, so
// an event active always gives the race a heat. One per adapter, so it starts afresh with the
// source.
function createArrivals({ raceStore, now = () => Date.now() }) {
  let lastFrameAtMs = null;
  let race = null;
  let pilots = null;
  // By reason, in the order each last happened.
  const refusals = new Map();

  // A frame read the same as the last: the timing system is still answering.
  function heard() {
    lastFrameAtMs = now();
  }

  function refuse(why) {
    const times = (refusals.get(why)?.times ?? 0) + 1;
    refusals.delete(why);
    refusals.set(why, { why, lastAtMs: now(), times });
    if (refusals.size > KEPT) refusals.delete(refusals.keys().next().value);
  }

  // A frame read (`raceFrame`, null for the timing system on no race), the race the
  // cross-reference made of it (`resolved`, its entrants matched to our pilots), and whether
  // that race is being recorded (`recording`).
  function frame(raceFrame, resolved, recording) {
    heard();
    if (!raceFrame) {
      race = null;
      pilots = null;
      return;
    }
    const { label, ref, state } = raceFrame.race;
    race = { label, round: ref.round, heat: ref.heat, state };
    const unmatched = resolved.entrants.filter((entrant) => entrant.pilotId == null).map((entrant) => entrant.callsign ?? entrant.name ?? String(entrant.ref));
    pilots = { count: resolved.entrants.length, matched: resolved.entrants.length - unmatched.length, unmatched };
    if (recording && !raceStore.getActiveEvent()) refuse(NO_EVENT);
  }

  return {
    frame,
    heard,
    refuse,
    summary: () => ({ lastFrameAtMs, race, pilots, refused: [...refusals.values()].reverse() }),
  };
}

module.exports = { createArrivals };
