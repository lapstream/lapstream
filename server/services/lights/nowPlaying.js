"use strict";

const { MOMENTS } = require("../../shared/looks.mjs");
const { createRaceMoments } = require("./raceMoments");

// How long a moment is shown on the lights for someone choosing what they do.
const SHOWN_MS = 10_000;

// What the lights should be playing: the active event's look for the moment the race is at, from the feed, or the
// one someone is trying. `onChange()` is called when that may have changed.
//   - `current()` is `{ rule, sinceMs }`, null with no event; `sinceMs` is when it began, so that a light joining
//     late is in step with the rest;
//   - `refresh()` reads the look again, after a change to one;
//   - `show(eventId, moment)` tries a moment of an event's look for a few seconds.
function createNowPlaying({ raceStore, normalizedStore, clock, onChange }) {
  let playing = { rule: null, sinceMs: clock.now() };
  let shown = null;
  let endShown = () => {};

  // A race takes the lights back from whoever is trying a look.
  const race = createRaceMoments({ clock, onChange: () => stopShowing() });

  // A rule the same as the last one carries on where it was.
  function refresh() {
    const look = raceStore.getEventLook(shown?.eventId ?? raceStore.resolveEventId());
    const rule = look?.moments[shown?.moment ?? race.current()] ?? null;
    if (JSON.stringify(rule) !== JSON.stringify(playing.rule)) playing = { rule, sinceMs: clock.now() };
    onChange();
  }

  function stopShowing() {
    endShown();
    shown = null;
    refresh();
  }

  function show(eventId, moment) {
    if (!MOMENTS.includes(moment)) throw new Error(`A moment is one of ${MOMENTS.join(", ")}`);
    if (!["idle", "finish"].includes(race.current())) throw Object.assign(new Error("A race is on, so the lights are following that."), { status: 409, code: "RACE_ON" });
    endShown();
    shown = { eventId, moment };
    endShown = clock.schedule(stopShowing, SHOWN_MS);
    refresh();
  }

  let eventId = null;
  function follow(state) {
    race.note(state?.raceFlags?.state);
    const active = state?.event?.id ?? null;
    if (active === eventId) return;
    eventId = active;
    refresh();
  }
  follow(normalizedStore.getState());
  normalizedStore.subscribe(follow);

  return { current: () => (playing.rule ? playing : null), refresh, show, status: () => ({ moment: race.current(), shown: shown?.moment ?? null }) };
}

module.exports = { createNowPlaying };
