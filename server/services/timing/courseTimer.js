"use strict";

const { createTimerHealth } = require("./timerHealth");
const { MEASURE_MS, editedSetup, measuredBackgrounds, needsMeasuringAgain, timerSlotsInUse, withBackgrounds } = require("./timerSetup");

const refused = (message, code = "REFUSED") => Object.assign(new Error(message), { status: 409, code });

// Sends a `timer` just made what isn't sent with each race.
function sendSetup(timer, setup) {
  setup.receivers.forEach(({ gain }, idx) => timer.setGain(idx + 1, gain));
  // A timer whose `exit` follows `enter` (FPVGate's, RotorHazard's and NaeTime's) has it before any threshold is sent.
  if (setup.exitBelowPercent !== undefined) timer.setExitBelow(setup.exitBelowPercent);
  if (setup.levelsSetBy !== undefined) timer.setLevelsSetBy(setup.levelsSetBy);
}

// Sends `timer` what it is told at once of how its setup has changed from `was` to `now`; the rest is each race's, from
// the next staged.
function sendChanges(timer, was, now) {
  now.receivers.forEach(({ gain }, idx) => gain !== was.receivers[idx].gain && timer.setGain(idx + 1, gain));
  if (now.exitBelowPercent !== was.exitBelowPercent) timer.setExitBelow(now.exitBelowPercent);
  if (now.levelsSetBy !== was.levelsSetBy) timer.setLevelsSetBy(now.levelsSetBy);
}

// One of race control's timers on the course: the timer `make` makes (timers.js), kept under `key`, with
// which timer it is (`identity`, timerIdentity.js), its health, and its setup (`setup`, of `shape`, timerSetup.js), which the Timing page changes and
// measures the backgrounds of. Its lines go to `onLine`, a change of its health to `onHealth()`, and
// each new setup to `onSetup(setup)` to be saved. `race` is what its setup must fit in with:
// `refuseWhileFlying()` and `refuseUntilFinalised()` throw while a race is in the way of a change, and
// `stageAgain()` puts a race staged and not yet run on the new setup, or throws where it can't be.
function createCourseTimer({ clock, random, make, key, identity, shape, setup: given, onSetup, onLine, onHealth, race }) {
  const health = createTimerHealth({ clock, onChange: onHealth });
  let setup = given;
  // "Measure backgrounds" while it reads ({ readings, cancel, reject }).
  let measuring = null;
  const { timer, pilots } = make({
    clock,
    random,
    onLine(line) {
      health.line(line);
      if (identity.line(line)) onHealth();
      onLine(line);
      if (line.kind === "signal") measuring?.readings.push(line.levels);
    },
  });
  sendSetup(timer, setup);

  // The timer's setup as the Timing page shows it: the timer's name, each receiver's gain, each
  // timer slot's default threshold and background with when it was measured, what is set for the
  // whole timer, whether the backgrounds need measuring again or are being measured, and how long that takes.
  const timerSetup = () => ({ name: identity.name(), ...setup, measureAgain: needsMeasuringAgain(setup, shape), measuring: measuring !== null, measureMs: MEASURE_MS });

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
    sendChanges(timer, was, setup);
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
          adopt(withBackgrounds(setup, measuredBackgrounds(readings, shape), clock.now(), shape));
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
    measuring?.reject(refused("The timer was stopped while its backgrounds were being measured", "NOT_RUNNING"));
    measuring = null;
    health.stop();
    pilots?.close();
    timer.close();
  }

  return {
    key,
    timer,
    pilots,
    health,
    setup: () => setup,
    // Puts it on a setup already saved, for the caller to stage the race again on and then have `sendChanges` tell the timer.
    swapSetup(next) {
      setup = next;
    },
    sendChanges: (was) => sendChanges(timer, was, setup),
    measuring: () => measuring !== null,
    timerSetup,
    timerSlotsInUse: () => timerSlotsInUse(setup),
    saveSetup,
    measureBackgrounds,
    close,
  };
}

module.exports = { createCourseTimer };
