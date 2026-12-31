"use strict";

const { readTiming, timerInWords, timerKey } = require("../settings");
const { withTimingPoints } = require("./timingPoints");
const { withoutBackgrounds } = require("./timerSetup");

// Another event's timers, to use at the active one (docs/design/split-timing.md, decision 7).

// The race control timers event `id` keeps, or none for one timed another way.
function timersAt(raceStore, id) {
  const timing = readTiming(raceStore.getEventTiming(id), raceStore.listTimers());
  return { timers: timing.source === "race-control" ? timing.raceControlTimers : [], setups: timing.raceControlTimerSetups, profile: timing.raceControlProfile };
}

// The events whose timers can be used at event `eventId`, newest first, each `{ eventId, name, timers }`
// with its timers in words. One on the virtual LapRF alone has nothing to bring, so it isn't listed.
function eventsWithTimers(raceStore, eventId) {
  return raceStore
    .listEvents()
    .filter((event) => event.id !== eventId)
    .sort((a, b) => b.id - a.id)
    .map((event) => ({ eventId: event.id, name: event.name, timers: timersAt(raceStore, event.id).timers }))
    .filter(({ timers }) => timers.some((timer) => timer.type !== "virtual"))
    .map((event) => ({ ...event, timers: event.timers.map(timerInWords) }));
}

// The settings that put event `id`'s timers in use, in its order: its profile and their setups come too, but not the
// backgrounds and timing points, which are the venue's, nor which were stopped. `setups` are those the active event has already.
function takingTimersFrom(raceStore, id, setups) {
  const { timers, setups: theirs, profile } = timersAt(raceStore, id);
  if (!timers.length) throw new Error("That event has no race control timers to use");
  const taken = Object.fromEntries(timers.map(timerKey).filter((key) => theirs[key]).map((key) => [key, theirs[key]]));
  return { source: "race-control", raceControlTimers: withTimingPoints(timers, null), raceControlProfile: raceStore.profileOr(profile).id, raceControlTimerSetups: { ...setups, ...withoutBackgrounds(taken) }, raceControlStoppedTimers: [] };
}

module.exports = { eventsWithTimers, takingTimersFrom };
