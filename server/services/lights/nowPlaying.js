"use strict";

const { leaderRule } = require("../../shared/looks.mjs");
const { createLeaderTrail } = require("./leaderTrail");
const { createPreview } = require("./preview");
const { createRaceMoments } = require("./raceMoments");

// The moments nobody can try a look in. Not while a race is only staged: race control stages the next one by itself, so
// one is waiting nearly all day.
const RACE_ON = new Set(["countdown", "start", "racing"]);

// What the lights should be playing: the active event's look for the moment the race is at, from the feed, or
// what the Lights tab shows while someone has them follow that. `onChange()` is called when that may have changed.
//   - `current({ place, at })` is what a light there plays, `{ rule, sinceMs }`, null with no event: the leader's
//     colour where they have left it, else the look. `sinceMs` is when it began, so that a light joining late is in
//     step with the rest;
//   - `refresh()` reads the look again, after a change to one;
//   - `eventId()` is the event whose look and gates those are;
//   - `preview` and `endPreview` have them follow the Lights tab, or stop (preview.js).
function createNowPlaying({ raceStore, normalizedStore, clock, onChange }) {
  let playing = { rule: null, sinceMs: clock.now() };
  let leaderWay = "off";

  const preview = createPreview({ raceStore, clock, onChange: () => refresh() });
  // A race takes the lights back from whoever is trying a look, as its start is armed.
  const race = createRaceMoments({
    clock,
    onChange: (moment) => {
      if (RACE_ON.has(moment)) preview.stop();
      refresh();
    },
  });
  const trail = createLeaderTrail({ raceStore, clock, onChange });

  const showingEvent = () => preview.current()?.eventId ?? raceStore.resolveEventId();

  // A rule the same as the last one carries on where it was.
  function refresh() {
    const look = raceStore.getEventLook(showingEvent());
    const rule = look?.moments[preview.current()?.moment ?? race.current()] ?? null;
    leaderWay = look?.leader ?? "off";
    if (JSON.stringify(rule) !== JSON.stringify(playing.rule)) playing = { rule, sinceMs: clock.now() };
    onChange();
  }

  function keepPreview(eventId, wanted) {
    if (RACE_ON.has(race.current())) throw Object.assign(new Error("A race is on, so the lights are following that."), { status: 409, code: "RACE_ON" });
    preview.keep(eventId, wanted);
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

  function leaderColour(at) {
    const trying = preview.current();
    if (trying) return trying.colourFor(at);
    return race.current() === "racing" ? trail.colourFor(at, leaderWay) : null;
  }

  function current({ place, at }) {
    if (!playing.rule) return null;
    const colour = place === "course" ? leaderColour(at) : null;
    return colour ? { rule: leaderRule(colour), sinceMs: playing.sinceMs } : playing;
  }

  return { current, refresh, eventId: showingEvent, preview: keepPreview, endPreview: preview.stop, status: () => ({ moment: race.current() }) };
}

module.exports = { createNowPlaying };
