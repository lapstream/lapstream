"use strict";

const { TIMING_KEYS, readSettings, readTiming, timerEntry, timingInSettingsFile, writeSettings } = require("./settings");
const { withYourTimers } = require("../db/yourTimers");
const { withProfile } = require("../db/timerProfiles");
const { keptByEvent, levelsIn, setupFrom } = require("./timing/timerSetup");

// The timing in `settings` as the event keeps it: each timer by its id, or as given for one not yet in your timers.
const timingOf = (settings) => ({
  ...Object.fromEntries(TIMING_KEYS.map((key) => [key, settings[key]])),
  raceControlTimers: settings.raceControlTimers.map((timer) => timerEntry(timer) ?? timer),
});

// The settings in force: this computer's own, with how the active event is timed (each event keeps
// its own, docs/design/split-timing.md, decision 7) and which event that is, `eventId`, null for none.
// `current` is read afresh each time, so it follows the active event. `save(changes)` keeps each
// change where it belongs, adding a new timer to your timers, and refuses one to the timing with no event to keep it.
// `timerSetup(key)` is a timer's setup, its levels from the event's profile and the rest from the event, and null for
// one with neither. `saveTimerSetup(key, setup)` keeps each part where it came from.
function createSettingsBox({ raceStore, settings }) {
  let own = settings;
  const box = {
    get current() {
      const eventId = raceStore.resolveEventId();
      const timing = readTiming(eventId && raceStore.getEventTiming(eventId), raceStore.listTimers());
      return { ...own, ...timing, raceControlProfile: raceStore.profileOr(timing.raceControlProfile).id, eventId };
    },
    save(changes) {
      const before = box.current;
      const next = { ...before, ...changes };
      const timing = timingOf(next);
      if (JSON.stringify(timing) !== JSON.stringify(timingOf(before))) {
        if (!before.eventId) throw Object.assign(new Error("No event is active, and each event keeps its own timing: make one on the Events page first"), { status: 409, code: "NO_EVENT" });
        raceStore.setEventTiming(before.eventId, { ...timing, raceControlTimers: raceStore.withNewTimersAdded(timing.raceControlTimers) });
      }
      own = writeSettings(next);
      return box.current;
    },
    timerSetup(key) {
      const { raceControlProfile, raceControlTimerSetups } = box.current;
      return setupFrom(raceStore.getProfile(raceControlProfile).levels[key], raceControlTimerSetups[key]);
    },
    saveTimerSetup(key, setup) {
      const { raceControlProfile } = box.save({ raceControlTimerSetups: { ...box.current.raceControlTimerSetups, [key]: keptByEvent(setup) } });
      raceStore.saveLevels(raceControlProfile, key, levelsIn(setup));
    },
  };
  return box;
}

// Why something can't change while the timing runs or is paused, or null while it is stopped: `what`
// says what can't, as "its settings can't change".
function heldByTiming({ sourceEnabled, sourcePaused }, what) {
  return sourceEnabled ? `The timing source is ${sourcePaused ? "paused" : "running"}, so ${what}: stop it first` : null;
}

// Refuses, as a conflict, what heldByTiming says can't be done now.
function refuseWhileTiming(settings, what) {
  const held = heldByTiming(settings, what);
  if (held) throw Object.assign(new Error(held), { status: 409, code: "SOURCE_RUNNING" });
}

// The timing was the computer's until each event kept its own: what an old settings file holds goes to
// the active event, or the newest when none is. The file is then written without it, or the next event
// made active would be given it too. A migration of saved files, so it stays.
function moveTimingToEvent(raceStore) {
  const timing = timingInSettingsFile();
  if (!timing) return;
  const event = raceStore.getActiveEvent() ?? raceStore.listEvents()[0];
  if (event && !raceStore.getEventTiming(event.id)) {
    raceStore.setEventTiming(event.id, withProfile(withYourTimers(timing, raceStore.idOfTimerAt), event.name, raceStore.listProfiles(), raceStore.saveProfile));
  }
  writeSettings(readSettings());
}

module.exports = { createSettingsBox, refuseWhileTiming, moveTimingToEvent };
