"use strict";

const { MOMENTS, leaderRule } = require("../../shared/looks.mjs");
const { createLeaderTrail } = require("./leaderTrail");
const { createRaceMoments } = require("./raceMoments");

// How long a moment is shown on the lights for someone choosing what they do.
const SHOWN_MS = 10_000;

// What the lights should be playing: the active event's look for the moment the race is at, from the feed, or the
// one someone is trying. `onChange()` is called when that may have changed.
//   - `current({ place, at })` is what a light there plays, `{ rule, sinceMs }`, null with no event: the leader's
//     colour where they have left it, else the look. `sinceMs` is when it began, so that a light joining late is in
//     step with the rest;
//   - `refresh()` reads the look again, after a change to one;
//   - `show(eventId, moment)` tries a moment of an event's look for a few seconds.
function createNowPlaying({ raceStore, normalizedStore, clock, onChange }) {
  let playing = { rule: null, sinceMs: clock.now() };
  let leaderWay = "off";
  let shown = null;
  let endShown = () => {};

  // A race takes the lights back from whoever is trying a look.
  const race = createRaceMoments({ clock, onChange: () => stopShowing() });
  const trail = createLeaderTrail({ raceStore, clock, onChange });

  // A rule the same as the last one carries on where it was.
  function refresh() {
    const look = raceStore.getEventLook(shown?.eventId ?? raceStore.resolveEventId());
    const rule = look?.moments[shown?.moment ?? race.current()] ?? null;
    leaderWay = look?.leader ?? "off";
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
    trail.note(state);
    const active = state?.event?.id ?? null;
    if (active === eventId) return;
    eventId = active;
    refresh();
  }
  follow(normalizedStore.getState());
  normalizedStore.subscribe(follow);

  function current({ place, at }) {
    if (!playing.rule) return null;
    const colour = race.current() === "racing" && place === "course" ? trail.colourFor(at, leaderWay) : null;
    return colour ? { rule: leaderRule(colour), sinceMs: playing.sinceMs } : playing;
  }

  return { current, refresh, show, status: () => ({ moment: race.current(), shown: shown?.moment ?? null }) };
}

module.exports = { createNowPlaying };
