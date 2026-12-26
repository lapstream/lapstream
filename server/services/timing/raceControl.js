"use strict";

const { scoreRace } = require("./scoreRace");
const { changeLine, decisionsOf, undoLine } = require("./raceChanges");
const { lateLapsOf, stoppedTimingDuring } = require("./lateLaps");
const { pilotOn, usableSlots, sparesOf } = require("./seating");
const { withTimersOwn } = require("./raceFromLog");

// Race control (docs/design/race-control.md): runs a race on our own timing hardware. Commands
// come in (stage, start, end, re-run, finalise, and the race director's changes) beside the
// driver's lines; out go the timer's commands, the sounds to play and the race's status whenever
// it changes, and everything goes in the race's log as it happens. All its time comes from
// `clock`, so a race played back fast runs race control's timers on the same clock.

// The warning before the window closes: "10 seconds remaining".
const WARNING_MS = 10000;
// How long "starting on the tone in less than five" takes to say, taken as this until something
// says it (the plan's decision 4: what plays the sounds, and when they come out).
const ANNOUNCEMENT_MS = 3000;
const COUNTDOWNS = new Set(["beeps", "random"]);

// The countdown's sounds when Start is pressed at `startMs`, and when the tone sounds. One of two
//: "beep, beep, beeeeep" a second apart, the long one the tone; or "starting on the
// tone in less than five", and the tone 1 to 5 seconds after it, at random.
function countdownOf(style, startMs, random) {
  if (style === "beeps") {
    return { sounds: [{ atMs: startMs, sound: "beep" }, { atMs: startMs + 1000, sound: "beep" }], toneAtMs: startMs + 2000 };
  }
  const toneAtMs = Math.round(startMs + ANNOUNCEMENT_MS + 1000 + random() * 4000);
  return { sounds: [{ atMs: startMs, sound: "starting-on-the-tone" }], toneAtMs };
}

// The sounds a race's time limit calls for after the tone: a tone at the limit and the warning
// 10 seconds before the window closes. The window closing ends the race, which sounds the end.
// A window of 0 cuts the race off at the limit, so only the end sounds then.
function limitSoundsOf({ timeLimitMs = null, windowMs = 0 }, toneAtMs) {
  if (timeLimitMs === null) return [];
  const limitAtMs = toneAtMs + timeLimitMs;
  const closesAtMs = limitAtMs + windowMs;
  const sounds = windowMs > 0 ? [{ atMs: limitAtMs, sound: "time" }] : [];
  if (closesAtMs - WARNING_MS > limitAtMs) sounds.push({ atMs: closesAtMs - WARNING_MS, sound: "warning" });
  return sounds;
}

// A race control on `clock`, sending the timer's commands to `timer` ({ timerSlots, the count;
// setFrequency(timerSlot, mhz), where null takes a timer slot out of use; setThreshold(timerSlot,
// value); start(); stop() }), whose thresholds take `thresholdRange` ({ lowest, highest }, its
// type's, timerSetup.thresholdsOf) and whose silences `timerHearing()` gives (timerHealth.js),
// each race's lines to the log `openLog(raceId)` returns ({ write, close }), and its messages to
// `onMessage`: `status` on every change, `sound` for each sound to play, and `finalised` with
// the race to hand over. `command(message)` takes the race director's commands and throws on
// one that doesn't apply now; `line(driverLine)` takes the driver's lines. The race's id is the
// caller's, and each staging needs a new one, as it names the log. `resume(read)` picks up a race
// another race control was stopped in the middle of, and `close()` stops this one, leaving its race
// in its log to be picked up.
function createRaceControl({ clock, timer, thresholdRange, timerHearing, openLog, onMessage, random = Math.random }) {
  let race = null;
  let log = null;
  let state = "idle";
  let attempt = 0;
  let toneAtMs = null;
  let endedAtMs = null;
  let ended = null;
  let crossings = [];
  let seats = [];
  let score = null;
  let announced = new Set();
  let changes = [];
  // Each timer slot's thresholds this race, in the order sent, or said by a timer that sets its own: [{ atMs, value }].
  let thresholds = {};
  let cancels = [];

  const write = (line) => log.write({ ...line, atMs: clock.now() });
  const status = () => ({
    state,
    raceId: race?.id ?? null,
    attempt,
    toneAtMs,
    endedAtMs,
    ended,
    ...lateLapsOf({ toneAtMs, ended }, timerHearing()),
    timerStoppedTiming: stoppedTimingDuring({ toneAtMs, ended }, timerHearing()),
    seats,
    crossings,
    score,
    changes,
    thresholds,
  });
  const publish = () => onMessage({ kind: "status", status: status() });
  const setState = (next) => {
    state = next;
    write({ kind: "state", state, attempt });
    publish();
  };
  const sound = (name, fields = {}) => {
    write({ kind: "sound", sound: name, ...fields });
    onMessage({ kind: "sound", sound: name, ...fields });
  };
  const toTimer = (command, fields, send) => {
    write({ kind: "timer", command, ...fields });
    send();
  };
  const at = (atMs, fn) => cancels.push(clock.schedule(fn, Math.max(0, atMs - clock.now())));
  const cancelTimers = () => {
    cancels.forEach((cancel) => cancel());
    cancels = [];
  };

  const scoreNow = () => (toneAtMs === null ? null : scoreRace({ crossings, seats, rules: race.rules, toneAtMs, endedAtMs, decisions: decisionsOf(changes) }));
  const finishedPilots = () => score.pilots.filter((pilot) => pilot.finishedAtMs !== null);

  // The race scored again, then, while it is being raced, "done" for each pilot newly finished,
  // and the race ended once every pilot has.
  function rescore() {
    score = scoreNow();
    if (state !== "racing") return publish();
    const finished = finishedPilots();
    finished.filter((pilot) => !announced.has(pilot.pilotId)).forEach((pilot) => {
      announced.add(pilot.pilotId);
      sound("done", { pilotId: pilot.pilotId });
    });
    if (finished.length === score.pilots.length) endRace("all-finished");
    else publish();
  }

  // Ends the race: by the race director's End Race, the window closing, or every pilot having
  // finished. Only End Race is a rule for scoring (nothing after it counts); the others end the
  // race when nothing more could count anyway.
  function endRace(by) {
    cancelTimers();
    ended = { by, atMs: clock.now() };
    if (by === "end-race") endedAtMs = clock.now();
    if (toneAtMs !== null) toTimer("stop", {}, () => timer.stop());
    sound(by === "all-finished" ? "all-finished" : "end");
    state = "ended";
    write({ kind: "state", state, attempt, endedBy: by });
    rescore();
  }

  // When the race's window closes, which ends it; null without a time limit.
  function windowClosesAtMs() {
    const { timeLimitMs = null, windowMs = 0 } = race.rules;
    return timeLimitMs === null ? null : toneAtMs + timeLimitMs + windowMs;
  }

  // The time limit's sounds still to come and the window's close are set.
  function setLimits() {
    limitSoundsOf(race.rules, toneAtMs)
      .filter(({ atMs }) => atMs > clock.now())
      .forEach(({ atMs, sound: name }) => at(atMs, () => sound(name)));
    if (windowClosesAtMs() !== null) at(windowClosesAtMs(), () => endRace("window"));
  }

  // The tone: the race starts.
  function sounded() {
    toneAtMs = clock.now();
    sound("tone");
    toTimer("start", {}, () => timer.start());
    setLimits();
    state = "racing";
    write({ kind: "state", state, attempt, toneAtMs });
    rescore();
  }

  // A threshold to the timer for `timerSlot`, counting from now, as the timer judges a crossing
  // by the threshold in force as it passes.
  function sendThreshold(timerSlot, value) {
    toTimer("threshold", { timerSlot, value }, () => timer.setThreshold(timerSlot, value));
    thresholds[timerSlot] = [...(thresholds[timerSlot] ?? []), { atMs: clock.now(), value }];
  }

  // Stages `staged` ({ id, lineup: [{ pilotId, timerSlot, frequencyMhz, threshold }], rules,
  // countdown, ... }): its log opened, the timer given the line-up's channels and thresholds,
  // and every other timer slot taken out of use, as a timer comes up with all of them on and any
  // one left on a pilot's channel would time them too. `seated` are the pilots' seats when some have
  // been moved off the line-up's (seating.keptSeats). A race already staged but not started is
  // replaced, as when another is moved up.
  function stage(staged, seated = null) {
    if (state !== "idle" && state !== "staged") throw new Error(`A race can't be staged while one is ${state}`);
    if (!COUNTDOWNS.has(staged.countdown)) throw new Error(`There's no countdown called "${staged.countdown}"`);
    log?.close();
    race = staged;
    log = openLog(staged.id);
    attempt = 1;
    write({ kind: "race", race: staged });
    crossings = [];
    seats = (seated ?? staged.lineup).map(({ pilotId, timerSlot }) => ({ pilotId, timerSlot }));
    seats.forEach((seat) => write({ kind: "seat", ...seat }));
    thresholds = {};
    tuneToSeats();
    resetAttempt();
    setState("staged");
  }

  // Whether the race is on a timer that sets its own levels (timerSetup.levelsOf).
  const levelsAreTimers = () => race.levels?.threshold.automatic === true;

  // `timerSlot` given to a pilot flying on `frequencyMhz`, at the threshold it last had this race, or
  // else its default, unless the timer sets its own.
  function tune(timerSlot, frequencyMhz) {
    toTimer("frequency", { timerSlot, mhz: frequencyMhz }, () => timer.setFrequency(timerSlot, frequencyMhz));
    if (levelsAreTimers()) return;
    sendThreshold(timerSlot, thresholds[timerSlot]?.at(-1).value ?? usableSlots(race).find((slot) => slot.timerSlot === timerSlot).threshold);
  }

  // `timerSlot` taken out of use, with nobody on it.
  const park = (timerSlot) => toTimer("frequency", { timerSlot, mhz: null }, () => timer.setFrequency(timerSlot, null));

  const channelOf = (pilotId) => race.lineup.find((entry) => entry.pilotId === pilotId).frequencyMhz;

  // Every timer slot a pilot is on tuned for them, and every other out of use.
  function tuneToSeats() {
    for (let timerSlot = 1; timerSlot <= timer.timerSlots; timerSlot += 1) if (pilotOn(seats, timerSlot) === null) park(timerSlot);
    seats.forEach(({ pilotId, timerSlot }) => tune(timerSlot, channelOf(pilotId)));
  }

  // Moves `pilotId` onto the spare `timerSlot`, off one giving trouble, for this race and any re-run
  // of it. Only before the start: tuning the timer while drones are flying would cost a pilot laps,
  // and every crossing of an attempt is then one pilot's by its timer slot alone. The one left is
  // taken out of use (the LapRF driver parks it, so a faulty circuit stays with it).
  function seat({ pilotId, timerSlot }) {
    if (state !== "staged") throw new Error(`A pilot can be moved to another timer slot only before the start, not while a race is ${state}`);
    const was = seats.find((taken) => taken.pilotId === pilotId);
    if (!was) throw new Error(`Pilot ${pilotId} isn't in this race`);
    const spares = sparesOf(race, seats);
    if (!spares.includes(timerSlot)) throw new Error(spares.length ? `Timer slot ${timerSlot} isn't a spare: the spares are ${spares.join(", ")}` : "There's no spare timer slot: every timer slot in use has a pilot");
    seats = seats.map((taken) => (taken === was ? { pilotId, timerSlot } : taken));
    write({ kind: "seat", pilotId, timerSlot });
    park(was.timerSlot);
    tune(timerSlot, channelOf(pilotId));
    publish();
  }

  // Puts the pilots of the staged race on the channels `next`, the same race with others, has them on.
  // Only those that change are tuned, so timer slots moved to and thresholds sent stay as they are.
  // The race's channels changing calls it, not the race director, whose commands the route lists.
  function rechannel({ race: next }) {
    if (state !== "staged") throw new Error(`Channels can be changed only before the start, not while a race is ${state}`);
    const changed = next.lineup.filter((entry) => entry.frequencyMhz !== channelOf(entry.pilotId));
    race = next;
    changed.forEach(({ pilotId, frequencyMhz }) => {
      write({ kind: "channel", pilotId, frequencyMhz });
      tune(seats.find((taken) => taken.pilotId === pilotId).timerSlot, frequencyMhz);
    });
    publish();
  }

  // Picks up the race `read` from its log (raceFromLog.lastAttemptOf), which race control was
  // stopped in the middle of: the timer tuned as it was, moves and thresholds included, and the
  // race in the state it was in. One counting down is back to staged, as its tone never sounded.
  // One still racing carries on, or is over if its window closed meanwhile, at the moment it did;
  // the sounds missed are not played late.
  function resume(read) {
    if (state !== "idle") throw new Error(`A race can't be picked up while one is ${state}`);
    ({ race, seats, crossings, thresholds, attempt, toneAtMs, ended, changes } = read);
    endedAtMs = ended?.by === "end-race" ? ended.atMs : null;
    log = openLog(race.id);
    write({ kind: "resumed", state: read.state, attempt });
    const now = clock.now();
    tuneToSeats();
    if (read.state === "staged" || read.state === "armed") return setState("staged");
    score = scoreNow();
    state = read.state;
    if (state === "racing") {
      announced = new Set(finishedPilots().map((pilot) => pilot.pilotId));
      if (windowClosesAtMs() !== null && windowClosesAtMs() <= now) {
        ended = { by: "window", atMs: windowClosesAtMs() };
        state = "ended";
        log.write({ kind: "state", state, attempt, endedBy: ended.by, atMs: ended.atMs });
      } else setLimits();
    }
    return rescore();
  }

  function resetAttempt() {
    toneAtMs = null;
    endedAtMs = null;
    ended = null;
    score = null;
    announced = new Set();
    changes = [];
  }

  function start() {
    if (state !== "staged") throw new Error(`A race can be started only once staged, not while ${state}`);
    const countdown = countdownOf(race.countdown, clock.now(), random);
    setState("armed");
    countdown.sounds.forEach(({ atMs, sound: name }) => at(atMs, () => sound(name)));
    at(countdown.toneAtMs, sounded);
  }

  function end() {
    if (state !== "armed" && state !== "racing") throw new Error(`Only a race armed or racing can be ended, not one ${state}`);
    endRace("end-race");
  }

  // Runs the race again: back to staged, with nothing from the attempt ended counting (its
  // crossings are all before the next tone), each pilot on the timer slot they were on. Its lines
  // stay in the log.
  function rerun() {
    if (state !== "ended") throw new Error(`Only a race that has ended can be run again, not one ${state}`);
    attempt += 1;
    resetAttempt();
    setState("staged");
  }

  function finalise() {
    if (state !== "ended") throw new Error(`Only a race that has ended can be finalised, not one ${state}`);
    if (toneAtMs === null) throw new Error("The race was ended before the tone, so there's nothing to finalise: run it again");
    const finalised = status();
    if (clock.now() < finalised.finaliseFromMs) {
      throw new Error(finalised.lapsMayBeMissing ? "Still waiting for the timer, which may still have laps to send" : "Still waiting for passings the timer reports late");
    }
    write({ kind: "finalised" });
    log.close();
    log = null;
    race = null;
    state = "idle";
    onMessage({ kind: "finalised", status: finalised });
    publish();
  }

  // The race director's change (`ops`) or an undo, by `by`, to the race being raced or ended and
  // not yet finalised (raceChanges.js). A change finalised races need goes through their log.
  function change({ ops, undo, by = null }) {
    if (toneAtMs === null || (state !== "racing" && state !== "ended")) throw new Error(`A race can be changed once the tone has sounded, not while it is ${state}`);
    const now = clock.now();
    const inRace = {
      crossingIds: new Set(crossings.map((c) => c.id)),
      pilotIds: new Set(seats.map((s) => s.pilotId)),
      fromMs: toneAtMs,
      untilMs: Math.min(now, score.endsAtMs ?? Infinity),
    };
    const line = undo ? undoLine({ by, attempt, changes }) : changeLine({ ops, by, attempt, changes, race: inRace });
    changes = [...changes, { ...line, atMs: now }];
    write(line);
    rescore();
  }

  // The race director's threshold for one pilot's timer slot, for this race only: every race starts
  // at the default. Once the race has ended the timer has judged every crossing,
  // so there is nothing left for one to change.
  function threshold({ timerSlot, value }) {
    if (state !== "staged" && state !== "armed" && state !== "racing") throw new Error(`A threshold can be sent while a race is staged or under way, not while it is ${state}`);
    if (levelsAreTimers()) throw new Error("The timer sets its own levels, so there is no threshold to send. To set them yourself, change its levels to manual on the Timing page");
    if (pilotOn(seats, timerSlot) === null) throw new Error(`Nobody in this race is on timer slot ${timerSlot}`);
    const { lowest, highest } = thresholdRange;
    if (!Number.isInteger(value) || value < lowest || value > highest) throw new Error(`A threshold is a whole number from ${lowest} to ${highest}`);
    sendThreshold(timerSlot, value);
    publish();
  }

  const COMMANDS = { stage: (message) => stage(message.race, message.seats), seat, rechannel, start, end, "re-run": rerun, finalise, change, threshold };

  // Takes down a race staged and never started, as the running order no longer runs it next: its
  // session stopped, or another made active. Its log ends with the state going back to idle. Not a
  // race director's command, so not among COMMANDS: the running order's changes call it. A race
  // being run again has flown, and keeps its place.
  function unstage() {
    if (state !== "staged" || attempt !== 1) throw new Error(`Only a race staged and not yet run can be taken down, not one ${state === "staged" ? "being run again" : state}`);
    state = "idle";
    write({ kind: "state", state, attempt });
    log.close();
    log = null;
    race = null;
    publish();
  }

  return {
    command(message) {
      const run = COMMANDS[message.kind];
      if (!run) throw new Error(`Race control has no command "${message.kind}"`);
      run(message);
    },
    unstage,
    resume,
    close() {
      cancelTimers();
      log?.close();
      log = null;
    },
    // A driver line, logged as it came. Crossings are numbered in the order they arrive, so the
    // log gives every crossing the same id when it is read again; a repeat is logged and no more.
    line(driverLine) {
      if (!log) return;
      log.write(driverLine);
      if (driverLine.kind === "thresholds" && levelsAreTimers()) {
        thresholds = withTimersOwn(thresholds, driverLine);
        publish();
      }
      if (driverLine.kind !== "crossing" || driverLine.repeat) return;
      crossings.push({ id: crossings.length + 1, timerSlot: driverLine.timerSlot, crossedAtMs: driverLine.crossedAtMs, peak: driverLine.peak });
      if (toneAtMs !== null) rescore();
    },
    status,
  };
}

module.exports = { createRaceControl };
