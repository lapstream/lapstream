"use strict";

const { createCourseTimer } = require("./courseTimer");
const { createTimerTuning } = require("./timerTuning");
const { linesOf } = require("./raceLog");
const { createSilences } = require("./splitGaps");
const { thresholdFor } = require("./customThresholds");
const { levelsOf, timerSlotsInUse } = require("./timerSetup");
const { levelsOnSlots, withLevelsOnSlots } = require("./seating");

// The timers part of the way round the course (docs/design/split-timing.md). They divide laps into sectors
// and nothing else, so nothing here can refuse, hold up or change a race: that is all the start/finish
// timer's, in raceControl.js. Split n's lines are in the race's log with `split: n`.

// The timer `given` describes ({ make, key, identity, shape, setup, savedSetup, onSetup }), which can be stopped and started again,
// its setup kept: `now()` is it while it runs ({ timer: courseTimer.js's, tuning: timerTuning.js's }), or null.
function createStoppableTimer({ clock, random, given, race, onLine, onHealth, write }) {
  let setup = given.setup;
  let now = null;
  return {
    now: () => now,
    // The timer's own while it runs, as a change stages the race again on it before it is saved.
    setup: () => now?.timer.setup() ?? setup,
    // As courseTimer.js's, a stopped one having nothing to be sent until it starts.
    savedSetup: given.savedSetup,
    swapSetup(next) {
      setup = next;
      now?.timer.swapSetup(next);
    },
    sendChanges: (was) => now?.timer.sendChanges(was),
    measuring: () => now?.timer.measuring() ?? false,
    start() {
      const timer = createCourseTimer({
        clock,
        random,
        make: given.make,
        key: given.key,
        identity: given.identity,
        shape: given.shape,
        setup,
        race,
        onLine,
        onHealth,
        onSetup(next) {
          setup = next;
          given.onSetup(next);
        },
      });
      now = { timer, tuning: createTimerTuning({ clock, timer: timer.timer, write: (command) => write({ ...command, atMs: clock.now() }) }) };
    },
    stop() {
      now?.timer.close();
      now = null;
    },
  };
}

// A split timer's part of a race staged with `seats` ({ seatIndex, pilotId }), on its `setup`: seat n on its
// nth timer slot in use, and none for a seat past its last, whose pilot gets no times here.
function partFor(seats, { split, key, name, shape, setup }) {
  const inUse = timerSlotsInUse(setup);
  const lineup = seats.filter(({ seatIndex }) => inUse[seatIndex]).map(({ seatIndex, pilotId }) => ({ pilotId, ...inUse[seatIndex] }));
  return { split, key, name, lineup, levels: levelsOf(shape, setup) };
}

// Whether a split timer is working, quiet or stopped, and since when, as its `split` line in the race's log
// says it (splitGaps.js), from its health's status, null while it is stopped.
function stateLine(health, atMs) {
  if (!health) return { state: "stopped", fromMs: atMs, atMs };
  if (health.level === "quiet") return { state: "quiet", fromMs: health.lastHeardAtMs ?? atMs, atMs };
  return { state: "working", fromMs: atMs, atMs };
}

// A split timer as the race bar has the start/finish one: `device` (createStoppableTimer), its `part` in the
// race, null for none, and which of the race's `pilotIds` have no timer slot on it.
function statusOf(device, part, pilotIds) {
  return {
    stopped: !device.now(),
    ...device.now()?.timer.health.status(),
    passings: part?.crossings.length ?? 0,
    pilotsWithoutTimes: part ? pilotIds.filter((pilotId) => !part.lineup.some((entry) => entry.pilotId === pilotId)) : [],
  };
}

// A pilot's timer slot on a split timer as it is tuned for them in `race`, of which it has `part`: their channel, and their threshold on it.
const tunedIn = (race, part) => (entry) => ({
  timerSlot: entry.timerSlot,
  frequencyMhz: race.lineup.find(({ pilotId }) => pilotId === entry.pilotId).frequencyMhz,
  threshold: thresholdFor(race, entry.pilotId, entry, part.levels.threshold),
});

// Split timer `split`, as `given` (as above, with whether it is `stopped`; timers.js). Its
// part in the race staged is `partNow()`, null for none, and its lines go to `record`.
function createSplitTimer({ clock, random, split, given, race, partNow, record, onChange }) {
  const { key, identity, shape } = given;
  const write = (line) => {
    record(line);
    partNow()?.silences.line(line);
  };
  // Tells the race's log how the timer is, if that has changed.
  function sayState() {
    const now = stateLine(device.now()?.timer.health.status() ?? null, clock.now());
    if (partNow() && partNow().silences.state() !== now.state) write({ kind: "split", ...now });
  }
  function onHealth() {
    sayState();
    onChange();
  }

  // What the timer says, once there is a race for it to be about.
  function onLine(driverLine) {
    const part = partNow();
    if (!part) return;
    write(driverLine);
    if (device.now()?.tuning.line(driverLine)) onChange();
    if (driverLine.kind !== "crossing" || driverLine.repeat) return;
    const { timerSlot, crossedAtMs, peak } = driverLine;
    part.crossings.push({ id: part.crossings.length + 1, timerSlot, crossedAtMs, peak });
    onChange();
  }
  const device = createStoppableTimer({ clock, random, given, race, onLine, onHealth, write });
  if (!given.stopped) device.start();

  // Puts the pilots of `race` with a timer slot here on it, the thresholds it has had this race kept.
  function tune(race) {
    const part = partNow();
    if (!device.now() || !part) return;
    const { tuning } = device.now();
    tuning.begin({ ownLevels: part.levels.threshold.automatic, thresholds: part.thresholds });
    tuning.tuneAll(part.lineup.map(tunedIn(race, part)));
  }

  return {
    split,
    key,
    device,
    staged: (seats) => partFor(seats, { split, key, name: identity.name(), shape, setup: device.setup() }),
    tune,
    sayState,
    // The pilots `changed` put on their new channels in `race` here too.
    rechannel(race, changed) {
      const here = (device.now() && partNow()?.lineup) || [];
      here.filter(({ pilotId }) => changed.some((entry) => entry.pilotId === pilotId)).forEach((entry) => device.now().tuning.tune(tunedIn(race, partNow())(entry)));
    },
    // `part`, its part in a race, on the levels it is set up with now.
    atLevelsNow: (part) => withLevelsOnSlots(part, timerSlotsInUse(device.setup())),
    // The custom thresholds of `race`, and its timer slots' levels here, changed, here too.
    retune(race) {
      const part = partNow();
      if (!part) return;
      const { lineup } = race.splits.find((given) => given.split === split);
      if (JSON.stringify(levelsOnSlots({ lineup })) !== JSON.stringify(levelsOnSlots(part))) write({ kind: "levels", slots: levelsOnSlots({ lineup }), atMs: clock.now() });
      part.lineup = lineup;
      device.now()?.tuning.adjustAll(lineup.map(tunedIn(race, part)));
    },
    recall(lines) {
      device.now()?.timer.timer.recall(lines);
      device.now()?.timer.health.recall(lines);
    },
    // Stops it by itself, or starts it again, tuned to the race there is. What it missed meanwhile is a gap.
    setStopped(stopped, race) {
      if (stopped === !device.now()) return;
      if (stopped) {
        if (partNow()) partNow().thresholds = device.now().tuning.thresholds();
        device.stop();
      } else device.start();
      sayState();
      if (!stopped) tune(race);
      onChange();
    },
    thresholds: () => device.now()?.tuning.thresholds(),
    // Its timer, for its setup, which is changed only while it runs.
    connected() {
      if (!device.now()) throw Object.assign(new Error("This timer is stopped. Start it to change its settings"), { status: 409, code: "REFUSED" });
      return device.now().timer;
    },
    status: (pilotIds) => ({ split, key, name: identity.name(), other: device.now() && identity.other(), ...statusOf(device, partNow(), pilotIds) }),
    newRace: () => device.now()?.timer.health.newRace(),
    close: device.stop,
  };
}

// The split timers `given`, in course order, as createSplitTimer takes each. Race control stages, picks
// up and re-channels them with its race (raceControl.js, `splits`), and `onChange()` says when a crossing,
// a level or a timer's health has changed, `onSignal(split, line)` each reading of the signal in a race.
function createSplitTimers({ clock, random, given, race, onChange, onSignal = () => {} }) {
  // The race race control has, where its lines go, and each split timer's part in it: as staged, with its
  // crossings and thresholds. A race picked up can have been staged on other split timers since taken
  // away: their parts stay, for the sectors flown, and the ones there now join in from the next race.
  let raceNow = null;
  let record = () => {};
  let parts = [];
  let recalled = [];
  const partOf = ({ split, key }) => parts.find((part) => part.split === split && part.key === key) ?? null;
  const timers = given.map((entry, idx) =>
    createSplitTimer({
      clock,
      random,
      split: idx + 1,
      given: entry,
      race,
      partNow: () => partOf({ split: idx + 1, key: entry.key }),
      record(line) {
        if (line.kind === "signal") onSignal(idx + 1, line);
        record({ ...line, split: idx + 1 });
      },
      onChange,
    })
  );
  const byKey = (key) => {
    const timer = timers.find((candidate) => candidate.key === key);
    if (!timer) throw Object.assign(new Error("Race control has no such split timer"), { status: 404, code: "NO_TIMER" });
    return timer;
  };

  // The race's parts, `flown` giving each what it has had so far, and every timer tuned to it.
  function begin(raceGiven, write, flown) {
    raceNow = raceGiven;
    record = write;
    parts = (raceGiven.splits ?? []).map((part) => ({ ...part, crossings: [], thresholds: {}, silences: createSilences(), ...flown(part.split) }));
    timers.forEach((timer) => timer.sayState());
    timers.forEach((timer) => timer.tune(raceNow));
  }

  return {
    staged: (seats) => timers.map((timer) => timer.staged(seats)),
    stage(raceGiven, write) {
      timers.forEach((timer) => timer.newRace());
      begin(raceGiven, write, () => ({}));
    },
    // Carries on with a race picked up from its log, once its lines have been given to `recall`: `read` as
    // raceFromLog.lastAttemptOf gives it.
    resume(read, write) {
      begin(read.race, write, (split) => {
        const { crossings, thresholds } = read.splits.find((had) => had.split === split);
        const silences = createSilences();
        linesOf(recalled, split).forEach(silences.line);
        return { crossings, thresholds, silences };
      });
    },
    // No race: what the timers send is nobody's until the next is staged.
    clear() {
      raceNow = null;
      record = () => {};
      parts = [];
    },
    recall(lines) {
      recalled = lines;
      timers.forEach((timer) => timer.recall(linesOf(lines, timer.split)));
    },
    rechannel(raceGiven, changed) {
      raceNow = raceGiven;
      timers.forEach((timer) => timer.rechannel(raceNow, changed));
    },
    // `given`, the parts of a race already staged, on the levels the timers are set up with now.
    atLevelsNow: (given) => given.map((part) => timers.find(({ split, key }) => split === part.split && key === part.key)?.atLevelsNow(part) ?? part),
    retune(raceGiven) {
      raceNow = raceGiven;
      timers.forEach((timer) => timer.retune(raceNow));
    },
    // Each part's seats, crossings and thresholds, as race control's status has the start/finish line's, and
    // when its timer was silent (splitGaps.js).
    status: () =>
      parts.map((part) => {
        const timer = timers.find((candidate) => partOf(candidate) === part);
        return { split: part.split, seats: part.lineup.map(({ pilotId, timerSlot }) => ({ pilotId, timerSlot })), crossings: part.crossings, thresholds: timer?.thresholds() ?? part.thresholds, silences: part.silences.at(clock.now()) };
      }),
    timers: () => timers.map((timer) => timer.status(raceNow?.lineup.map((entry) => entry.pilotId) ?? [])),
    connected: (key) => byKey(key).connected(),
    devices: () => timers.map(({ device }) => device),
    setStopped: (key, stopped) => byKey(key).setStopped(stopped, raceNow),
    close: () => timers.forEach((timer) => timer.close()),
  };
}

module.exports = { createSplitTimers };
