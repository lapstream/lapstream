"use strict";

const { createTimerHealth } = require("./timerHealth");
const { MEASURE_MS, editedSetup, inUseTimerSlots, measuredBackgrounds, receiverOf, withBackgrounds } = require("./timerSetup");

const refused = (message, code = "REFUSED") => Object.assign(new Error(message), { status: 409, code });

// One of race control's timers on the course: the timer `make` makes (timers.js), kept under `key`, with
// its health, and its setup (`setup`, of `shape`, timerSetup.js), which the Timing page changes and
// measures the backgrounds of. Its lines go to `onLine`, a change of its health to `onHealth()`, and
// each new setup to `onSetup(setup)` to be saved. `race` is what its setup must fit in with:
// `refuseWhileFlying()` and `refuseUntilFinalised()` throw while a race is in the way of a change, and
// `stageAgain()` puts a race staged and not yet run on the new setup, or throws where it can't be.
function createCourseTimer({ clock, random, make, key, shape, setup: given, onSetup, onLine, onHealth, race }) {
  const health = createTimerHealth({ clock, onChange: onHealth });
  let setup = given;
  // "Measure backgrounds" while it reads ({ readings, cancel, reject }).
  let measuring = null;
  const { timer, pilots } = make({
    clock,
    random,
    onLine(line) {
      health.line(line);
      onLine(line);
      if (line.kind === "signal") measuring?.readings.push(line.levels);
    },
  });
  setup.receivers.forEach(({ gain }, idx) => timer.setGain(idx + 1, gain));
  // A timer whose `exit` follows `enter` (FPVGate's, RotorHazard's and NaeTime's) has it before any threshold is sent.
  if (setup.exitBelowPercent !== undefined) timer.setExitBelow(setup.exitBelowPercent);
  if (setup.levelsSetBy !== undefined) timer.setLevelsSetBy(setup.levelsSetBy);

  // The timer's setup as the Timing page shows it: the timer's name, each receiver's gain, each
  // timer slot's default threshold and background with when it was measured, what is set for the
  // whole timer, whether the backgrounds are being measured, and how long that takes.
  const timerSetup = () => ({ name: timer.name, ...setup, measuring: measuring !== null, measureMs: MEASURE_MS });

  // The timer slots in use, in order, each as a race is staged on it: its default threshold, and its
  // gain (its receiver's) and background as the setup has them, null where the timer's own, or not known.
  const timerSlotsInUse = () =>
    inUseTimerSlots(setup).map((timerSlot) => {
      const { threshold, background } = setup.timerSlots[timerSlot - 1];
      return { timerSlot, threshold, gain: setup.receivers[receiverOf(setup, timerSlot) - 1].gain ?? null, background };
    });

  // The new setup, saved, and a race staged but not yet run staged again, so it starts at it. One
  // that race can't be staged on is refused, keeping the old: between races it is taken, and the race
  // bar says why the next can't be staged.
  function adopt(next) {
    const was = setup;
    setup = next;
    try {
      race.stageAgain();
    } catch (error) {
      setup = was;
      throw Object.assign(error, { status: 409, code: "REFUSED" });
    }
    onSetup(setup);
  }

  // The Timing page's `edit` to the setup ({ timerSlots: [{ inUse, threshold }], receivers: [{
  // gain }] }, timerSetup.js): a changed gain or `exit` percentage, or who sets the levels, goes to the
  // timer at once, and the rest is each race's from the next staged. Throws on a value the timer can't
  // take, on one the staged race can't be staged on, or while a race is counting down or racing; and on
  // a change of who sets the levels until a race flown is finalised, as it is drawn, and would be run
  // again, with the levels it was staged with.
  function saveSetup(edit) {
    race.refuseWhileFlying();
    const was = setup;
    const next = editedSetup(setup, edit, shape);
    if (next.levelsSetBy !== was.levelsSetBy) race.refuseUntilFinalised();
    adopt(next);
    setup.receivers.forEach(({ gain }, idx) => gain !== was.receivers[idx].gain && timer.setGain(idx + 1, gain));
    if (setup.exitBelowPercent !== was.exitBelowPercent) timer.setExitBelow(setup.exitBelowPercent);
    if (setup.levelsSetBy !== was.levelsSetBy) timer.setLevelsSetBy(setup.levelsSetBy);
    return timerSetup();
  }

  // Reads every timer slot for MEASURE_MS and keeps each one's middle reading as its background
  // (timerSetup.js). Resolves with the setup; rejects, keeping the old backgrounds, when a
  // transmitter seemed to be on, too little signal came, a race started meanwhile, or the timer
  // stopped. Refused while a race is counting down or racing, or while measuring.
  function measureBackgrounds() {
    race.refuseWhileFlying();
    if (measuring) throw refused("The backgrounds are being measured already");
    return new Promise((resolve, reject) => {
      const finish = () => {
        const { readings } = measuring;
        measuring = null;
        try {
          race.refuseWhileFlying();
          adopt(withBackgrounds(setup, measuredBackgrounds(readings, shape), clock.now()));
          resolve(timerSetup());
        } catch (error) {
          reject(error);
        }
      };
      measuring = { readings: [], reject, cancel: clock.schedule(finish, MEASURE_MS) };
    });
  }

  function close() {
    measuring?.cancel();
    measuring?.reject(refused("Race control stopped while measuring the backgrounds", "NOT_RUNNING"));
    measuring = null;
    health.stop();
    pilots?.close();
    timer.close();
  }

  return { key, shape, timer, pilots, health, setup: () => setup, timerSetup, timerSlotsInUse, saveSetup, measureBackgrounds, close };
}

module.exports = { createCourseTimer };
