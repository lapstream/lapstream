"use strict";

const { withTimersOwn } = require("./raceFromLog");

// A race's channels and thresholds sent to `timer` (the driver interface's commands), each command
// written with `write(line)` as it goes, and each timer slot's thresholds kept in the order they came
// into force: [{ atMs, value }]. `begin` starts a race on it, or picks one up with the `thresholds` it
// had. With `ownLevels` the timer sets its own: it is sent none, and `line` keeps those it says it has.
function createTimerTuning({ clock, timer, write }) {
  let thresholds = {};
  let ownLevels = false;

  const send = (command, fields, act) => {
    write({ kind: "timer", command, ...fields });
    act();
  };

  // A threshold counts from now, as the timer judges a crossing by the one in force as it passes.
  function setThreshold(timerSlot, value) {
    send("threshold", { timerSlot, value }, () => timer.setThreshold(timerSlot, value));
    thresholds[timerSlot] = [...(thresholds[timerSlot] ?? []), { atMs: clock.now(), value }];
  }

  // `timerSlot` given to a pilot flying on `frequencyMhz`, at `threshold`.
  function tune({ timerSlot, frequencyMhz, threshold }) {
    send("frequency", { timerSlot, mhz: frequencyMhz }, () => timer.setFrequency(timerSlot, frequencyMhz));
    if (!ownLevels) setThreshold(timerSlot, threshold);
  }

  // Each of `slots` ({ timerSlot, threshold }) put on its threshold, where that isn't what it has.
  const adjustAll = (slots) =>
    slots.filter(({ timerSlot, threshold }) => !ownLevels && thresholds[timerSlot]?.at(-1).value !== threshold).forEach(({ timerSlot, threshold }) => setThreshold(timerSlot, threshold));

  // `timerSlot` taken out of use, with nobody on it.
  const park = (timerSlot) => send("frequency", { timerSlot, mhz: null }, () => timer.setFrequency(timerSlot, null));

  return {
    begin(race) {
      ({ ownLevels, thresholds = {} } = race);
    },
    // Every one of `slots` tuned, and every other timer slot out of use: a timer comes up with all of
    // them on, and one left on a pilot's channel would time them too.
    tuneAll(slots) {
      for (let timerSlot = 1; timerSlot <= timer.timerSlots; timerSlot += 1) if (!slots.some((slot) => slot.timerSlot === timerSlot)) park(timerSlot);
      slots.forEach(tune);
    },
    tune,
    adjustAll,
    park,
    start: () => send("start", {}, () => timer.start()),
    stop: () => send("stop", {}, () => timer.stop()),
    // A line from the timer: whether it changed the thresholds.
    line(driverLine) {
      if (!ownLevels || driverLine.kind !== "thresholds") return false;
      thresholds = withTimersOwn(thresholds, driverLine);
      return true;
    },
    thresholds: () => thresholds,
  };
}

module.exports = { createTimerTuning };
