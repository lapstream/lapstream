"use strict";

const path = require("path");
const { manualClock, pace } = require("../clock");
const { createRaceIngest } = require("../raceIngest");
const { createRaceControl } = require("./raceControl");
const { virtualLaprf, VIRTUAL_SETUP } = require("./timers");
const { openRaceLog } = require("./raceLog");
const { resolvedRaceOf, stagedFrom } = require("./resolvedRace");
const { racePageOf } = require("./racePage");
const { checksOf } = require("./raceChecks");
const { createTimerHealth } = require("./timerHealth");
const { noRaceToStage } = require("./noRaceToStage");
const { unfinishedRace } = require("./unfinishedRace");
const { createRaceSounds } = require("./raceSounds");
const { allSeenOf, createPadWatch } = require("./padWatch");
const { LAPRF_SHAPE, MEASURE_MS, editedSetup, inUseTimerSlots, levelsOf, measuredBackgrounds, receiverOf, setsOwnLevels, thresholdsOf, withBackgrounds } = require("./timerSetup");
const { keptSeats, seatsOfRace } = require("./seating");
const { rulesOf } = require("./scoringRules");

// How often the signal goes to the Race control pages listening: five batches a second keeps the
// lanes moving smoothly at a quarter of the messages.
const SIGNAL_BATCH_MS = 200;
// How often the clients hear that race control is there while nothing changes, as a timing
// feed's poll tells them: a staged race can wait minutes for its start.
const HEARTBEAT_MS = 1000;

// A staged race's staging, without its id, which is new each time: for telling whether staging it
// again would change anything.
const stagingOf = ({ id: _id, ...staging }) => JSON.stringify(staging);

// A race log's file name: when it was staged and its slot, which has ":" in it, as a file name
// can't on Windows.
const raceIdOf = (atMs, slotKey) => `${new Date(atMs).toISOString().replace(/[:.]/g, "-")}_${slotKey.replace(/:/g, "_")}`;

// Direct timing as a source (docs/design/race-control.md): race control running the active
// session's races from its running order, on the timer `makeTimer` makes (timers.js; the virtual
// LapRF behind the LapRF driver unless given) and kept under `timerKey` (timers.timerFor), set up
// as `timerSetup` says, a setup of `timerShape` (timerSetup.js), and handing each race to the race
// ingest as the source's resolved race. While a race runs, every change is recorded and published
// as a timing feed's is; Finalise records its result and fills its slot, and the next race is
// staged. Race control and the timer run on one clock, moved with real time, unless a test gives
// one. Race logs go in the folder `raceLogDir()` names, and each change to the timer's setup goes
// to `onTimerSetup(setup)` to be saved.
// eslint-disable-next-line max-lines-per-function -- a closure over the staged race; its steps are functions of their own
function createRaceControlSource({ normalizedStore, raceStore, ws, state, raceLogDir, clock: given, random = Math.random, makeTimer = virtualLaprf, timerKey = "virtual", timerShape = LAPRF_SHAPE, timerSetup = VIRTUAL_SETUP, onTimerSetup = () => {} }) {
  const clock = given ?? manualClock(Date.now());
  const pacing = given ? null : pace(clock);
  const ingest = createRaceIngest({ normalizedStore, raceStore, ws, state });
  // The race staged, as race control was given it and as the resolved race shows it, its log's
  // file name, and its heat once its first tone has sounded. The race last finalised, which the
  // Race control page links back to once the next is staged.
  let race = null;
  let staged = null;
  let raceLog = null;
  let heatId = null;
  let toneAtMs = null;
  let previous = null;
  let control = null;
  // Why nothing is staged, when nothing is, and the session to set active to go on, if that's it.
  let problem = null;
  let nextSession = null;
  // The Race control pages listening ({ send(event, data), end() }), and the signal readings not
  // yet sent them.
  const listeners = new Set();
  let readings = [];
  const emit = (event, data) => listeners.forEach((listener) => listener.send(event, data));
  // The timer's health, for the race bar's pill, and whether each pilot is seen on the pads.
  const health = createTimerHealth({ clock, onChange: () => republish() });
  const sounds = createRaceSounds({ pilotOf: raceStore.getPilot, startMs: clock.now() });
  const pads = createPadWatch(timerShape);
  // The timer's setup as it stands, and "Measure backgrounds" while it reads ({ readings, cancel,
  // reject }).
  let setup = timerSetup;
  let measuring = null;
  // The timer, and the made-up pilots a made-up one times, whom each race staged brings onto its
  // channels and each tone sends flying. The timer speaks as soon as it is made, before race
  // control is; nothing is staged to log those first lines in anyway.
  const { timer, pilots } = makeTimer({
    clock,
    random,
    onLine(line) {
      health.line(line);
      control?.line(line);
      if (line.kind !== "signal") return;
      pads.signal(line.levels);
      measuring?.readings.push(line.levels);
      if (listeners.size) readings.push([line.atMs, ...line.levels]);
    },
  });
  setup.receivers.forEach(({ gain }, idx) => timer.setGain(idx + 1, gain));
  // A timer whose `exit` follows `enter` (FPVGate's, RotorHazard's and NaeTime's) has it before any threshold is sent.
  if (setup.exitBelowPercent !== undefined) timer.setExitBelow(setup.exitBelowPercent);
  if (setup.levelsSetBy !== undefined) timer.setLevelsSetBy(setup.levelsSetBy);

  // Whether each seat's pilot is seen on their channel (padWatch.js), by timer slot, while a race
  // is staged or counting down, at an event that checks the pads; null otherwise.
  const seenOf = (status) => (race?.checkPads && (status.state === "staged" || status.state === "armed") ? pads.seen(seatsOfRace(race, status.seats)) : null);
  // Who is seen is looked at with each batch of signal, and published when it changes.
  let seenWas = null;
  let cancelBatch = null;
  const sendSignal = () => {
    if (readings.length) emit("signal", { readings });
    readings = [];
    const seen = control && JSON.stringify([...(seenOf(control.status()) ?? [])]);
    if (seen !== seenWas) {
      seenWas = seen;
      republish();
    }
    cancelBatch = clock.schedule(sendSignal, SIGNAL_BATCH_MS);
  };
  cancelBatch = clock.schedule(sendSignal, SIGNAL_BATCH_MS);
  // Only with a race staged: with none, the status says why, and a heartbeat would clear it.
  let cancelHeartbeat = null;
  const heartbeat = () => {
    if (race) ingest.heartbeat({ isActive: true, ageMs: 0, lastUpdate: clock.now() });
    cancelHeartbeat = clock.schedule(heartbeat, HEARTBEAT_MS);
  };
  cancelHeartbeat = clock.schedule(heartbeat, HEARTBEAT_MS);

  // The timer as the race bar's pill shows it: the key its setup is kept under, which the Timing
  // page's link names it by, its health (timerHealth.js), whether it wasn't timing for any of the
  // race (`stoppedTiming`), the passings since the race was staged, and the timer slot each pilot is
  // on, with its channel, background and threshold.
  const timerOf = (status) => ({
    key: timerKey,
    name: timer.name,
    ...health.status(),
    stoppedTiming: status.timerStoppedTiming,
    passings: status.crossings.length,
    setsOwnLevels: setsOwnLevels(setup),
    timerSlots: race
      ? seatsOfRace(race, status.seats).map(({ timerSlot, frequencyMhz, background }) => ({ timerSlot, frequencyMhz, background, threshold: status.thresholds[timerSlot]?.at(-1)?.value ?? null }))
      : [],
  });

  // Race control as the race bar on every admin page shows it (`raceControl` in the store, which
  // feedView.js keeps off the overlays' feed): its state, the tone and the end, when Finalise can
  // be pressed and whether laps may be missing then (lateLaps.js), the race staged with its seats, the checks waiting (not marked fine), whether every
  // pilot is seen before the start, the timer, its latest sounds, and with nothing staged, why.
  function barOf(status) {
    const seen = seenOf(status);
    const checks = race ? checksOf({ status, race, seen, quietTimerSlots: health.status().quietTimerSlots }).filter((check) => !check.fine) : [];
    const seating = race && seatsOfRace(race, status.seats);
    const seats = staged?.seats.map(({ pilotId, frequencyMhz, callsign, name }, idx) => ({ pilotId, timerSlot: seating[idx].timerSlot, frequencyMhz, callsign, name }));
    return {
      state: status.state,
      attempt: status.attempt,
      toneAtMs: status.toneAtMs,
      ended: status.ended,
      finaliseFromMs: status.finaliseFromMs,
      lapsMayBeMissing: status.lapsMayBeMissing,
      heatId,
      race: race && { slotKey: race.slotKey, name: race.name, roundNumber: race.roundNumber, rulesNode: race.rulesNode, countdown: race.countdown, seats },
      checks: checks.map(({ key, level, kind, pilotId }) => ({ key, level, kind, pilotId })),
      allSeen: allSeenOf(seen),
      timer: timerOf(status),
      sounds: sounds.list(),
      problem,
      nextSession,
    };
  }

  // The race at `status` as the Race control page shows it (racePage.js), with the race last
  // finalised and the one after this (upNextOf).
  const pageOf = (status) => ({
    ...racePageOf({ status, race, name: race?.name, pilotOf: raceStore.getPilot, heatId, seen: seenOf(status), quietTimerSlots: health.status().quietTimerSlots }),
    previous,
    problem,
    upNext: upNextOf(),
  });

  // The race after the one staged, each seat named as our records name its pilot now, for the
  // pilots who come to ask their channel (raceStore.getRaceAfter). Null with nothing staged.
  function upNextOf() {
    const after = race && raceStore.getRaceAfter(race.sessionId, race.slotKey);
    if (!after) return null;
    const seats = after.seats.map((seat) => {
      const pilot = seat.pilotId ? raceStore.getPilot(seat.pilotId) : null;
      return { ...seat, callsign: pilot?.nickname || null, name: pilot?.name || null };
    });
    return { ...after, seats };
  }

  // The race as it stands, recorded and sent to every client and every Race control page;
  // `finishing` records its result.
  function publish(status, { finishing = false } = {}) {
    normalizedStore.setState({ raceControl: barOf(status) });
    const resolved = staged ? resolvedRaceOf({ staged, status, heatId }) : null;
    ingest.race(resolved, { finishing, lastUpdateMs: clock.now(), isActive: true, adapterMeta: {} });
    ingest.publish({ ageMs: 0, isActive: true });
    if (listeners.size) emit("race", pageOf(status));
  }

  // The race bar again, when something only it and the page show has changed: the timer's
  // health, or who is seen on the pads. With nothing staged there is no race to publish.
  function republish() {
    if (!control) return;
    if (race) return publish(control.status());
    normalizedStore.setState({ raceControl: barOf(control.status()) });
    ws.broadcast({ status: { ageMs: null, isActive: false }, normalized: normalizedStore.getState() });
  }

  // Each tone (the first, and a re-run's) starts the race's heat row: made at the first, started
  // again at a re-run's.
  function statusChanged(status) {
    if (status.state === "racing" && status.toneAtMs !== toneAtMs) {
      toneAtMs = status.toneAtMs;
      heatId = raceStore.startControlledRun({ heatId, ...staged, startedAtMs: toneAtMs, raceLog }).id;
    }
    publish(status);
  }

  // Each sound goes on the race bar, for the tab with the sound on to play; the made-up pilots hear
  // the tone.
  control = createRaceControl({
    clock,
    timer,
    thresholdRange: thresholdsOf(timerShape),
    timerHearing: health.hearing,
    random,
    openLog: (id) => openRaceLog(path.join(raceLogDir(), `${id}.ndjson`)),
    // The idle between a race finalised and the next staged isn't shown: the finished race stays
    // up until then.
    onMessage(message) {
      if (message.kind === "sound") {
        if (message.sound === "tone") pilots?.fly();
        sounds.heard(message, clock.now());
        republish();
      }
      if (message.kind === "status" && staged && message.status.state !== "idle") statusChanged(message.status);
      if (message.kind === "finalised") {
        publish(message.status, { finishing: true });
        previous = { heatId, name: race.name };
      }
    },
  });

  // The line-up of `next` (raceStore.getRaceToStage): seat n on the nth timer slot in use (one set
  // aside on the Timing page is skipped), on the channel its pilot is given, at the timer slot's
  // default threshold, with its gain and background as the timer's setup has them (null where the
  // timer's own, or not known), which the race log keeps for working out thresholds later; and the
  // timer slots in use with no seat, the race's spares, with the same. An empty seat keeps its
  // number, so its timer slot is a spare. Throws when a pilot has no channel, or no timer slot in
  // use. A timer slot's gain is its receiver's.
  function seatingOf(next) {
    const gainOf = (timerSlot) => setup.receivers[receiverOf(setup, timerSlot) - 1].gain ?? null;
    const inUse = inUseTimerSlots(setup);
    const named = next.group.title || next.group.id;
    const lineup = next.seats.map(({ seatIndex, pilotId, frequencyMhz }) => {
      if (frequencyMhz === null) throw new Error(`${named} has fewer channels than pilots: add one on the Events page, or on the Format page if it has channels of its own`);
      const timerSlot = inUse[seatIndex];
      if (timerSlot === undefined) throw new Error(`${named}'s seat ${seatIndex + 1} has no timer slot: only ${inUse.length} of the timer's are in use. Put another in use on the Timing page's timer setup`);
      const { threshold, background } = setup.timerSlots[timerSlot - 1];
      return { pilotId, timerSlot, frequencyMhz, threshold, gain: gainOf(timerSlot), background };
    });
    const spares = inUse
      .filter((timerSlot) => !lineup.some((entry) => entry.timerSlot === timerSlot))
      .map((timerSlot) => ({ timerSlot, threshold: setup.timerSlots[timerSlot - 1].threshold, gain: gainOf(timerSlot), background: setup.timerSlots[timerSlot - 1].background }));
    return { lineup, spares };
  }

  // The active session's next race in the running order as the store has it, with its event and
  // session; `next` is null when there's none, or it has nobody in it.
  function upcoming() {
    const event = raceStore.getActiveEvent();
    const sessionId = event?.id ? raceStore.resolveActiveSessionId(event.id) : null;
    const next = sessionId ? raceStore.getRaceToStage(sessionId) : null;
    return { event, sessionId, next: next?.seats.length ? next : null };
  }

  // The running order's next race in the active session, as race control is given it. Throws
  // saying why there's none to stage, with `none` (noRaceToStage.js) when there is simply none.
  function nextRace() {
    const { event, sessionId, next } = upcoming();
    if (!event) throw new Error("No event is active, so there's no race to stage: make one on the Events page.");
    if (!next) {
      const none = noRaceToStage(raceStore, event.id);
      throw Object.assign(new Error(none.why), { none });
    }
    const format = raceStore.resolveGroupFormat(event.id, next.group);
    const { slotKey, name, nameInRound, roundNumber, heatInRound, raceRules, rulesNode } = next;
    // Everything a change after the race needs to score and record it again goes in the log, and
    // what the Race control page shows of it, its timer's levels included. `label` is what race
    // control sends the overlays as a timing system would, the line-up's own name beside its
    // round; `name` what pages call it.
    return {
      id: raceIdOf(clock.now(), slotKey),
      slotKey,
      sessionId,
      roundNumber,
      heatInRound,
      name,
      label: nameInRound,
      rulesNode,
      startType: format.startType,
      ...seatingOf(next),
      rules: rulesOf(raceRules, format.raceDistance),
      countdown: raceRules.countdown,
      checkPads: Boolean(event.checkPads),
      // The timer it is run on, as its log can only be carried on with the same one.
      timer: timerKey,
      levels: levelsOf(timerShape, setup),
    };
  }

  // Nothing staged, and why, from the error `nextRace` or staging it gave. Having no race to run
  // isn't a fault, so the source is only idle. The last race stays up, as it would until the next
  // was staged.
  function nothingStaged({ message: why, none = null }) {
    race = null;
    staged = null;
    heatId = null;
    toneAtMs = null;
    problem = why;
    nextSession = none?.nextSession ?? null;
    normalizedStore.setState({ raceControl: barOf(control.status()) });
    ingest.setStatus({ state: none ? "idle" : "error", lastUpdateMs: clock.now(), lastError: none ? null : why });
    ws.broadcast({ status: { ageMs: null, isActive: false }, normalized: normalizedStore.getState() });
    if (listeners.size) emit("race", pageOf(control.status()));
  }

  // Stages the running order's next race in the active session. An idle race control that can't
  // says why on the race bar; one with a race staged refuses, keeping it, as it does with a race
  // under way.
  function stageNext() {
    const refused = (error) => {
      if (control.status().state !== "idle") throw error;
      nothingStaged(error);
    };
    let next;
    try {
      next = nextRace();
    } catch (error) {
      return refused(error);
    }
    const was = { race, staged, raceLog, heatId, toneAtMs, problem, nextSession };
    const seats = race?.slotKey === next.slotKey && unraced() ? keptSeats({ race, seats: control.status().seats }, next) : undefined;
    race = next;
    staged = stagedFrom(next, raceStore.getPilot);
    raceLog = `${next.id}.ndjson`;
    heatId = null;
    toneAtMs = null;
    problem = null;
    nextSession = null;
    // The signal on the pads was the last race's channels'.
    pads.clear();
    health.newRace();
    try {
      control.command({ kind: "stage", race: next, seats });
    } catch (error) {
      ({ race, staged, raceLog, heatId, toneAtMs, problem, nextSession } = was);
      return refused(error);
    }
    pilots?.stage(
      next.lineup.map((entry) => entry.frequencyMhz),
      next.rules?.laps
    );
  }

  // As the source starts: the race it was stopped in the middle of, if there is one, and otherwise
  // the next to stage. What the timer did and what we knew of it come from the race's log, so the
  // passings missed meanwhile are asked for, and laps that can't be had are said to be missing.
  function begin() {
    const unfinished = unfinishedRace({ raceStore, raceLogDir, timerKey });
    if (!unfinished) return stageNext();
    const { read, lines } = unfinished;
    ({ race, toneAtMs } = read);
    staged = stagedFrom(race, raceStore.getPilot);
    raceLog = `${race.id}.ndjson`;
    heatId = unfinished.heatId;
    timer.recall(lines);
    health.recall(lines);
    control.resume(read);
    const channels = race.lineup.map((entry) => entry.frequencyMhz);
    if (control.status().state === "racing") pilots?.rejoin(channels, race.rules.laps);
    else pilots?.stage(channels, race.rules.laps);
  }

  // Whether a race is staged and hasn't run: one whose tone has sounded is being re-run, and is
  // the same race, so it keeps what it was staged with, or a new heat would leave the first
  // attempt's behind.
  const unraced = () => control.status().state === "staged" && heatId === null;

  // `staged` again with each pilot on the channel `mhzOf(pilotId)` gives, if any.
  const onChannels = (from, mhzOf) => ({ ...from, lineup: from.lineup.map((entry) => ({ ...entry, frequencyMhz: mhzOf(entry.pilotId) ?? entry.frequencyMhz })) });

  // The staged race with other channels for its pilots, and nothing else changed. The signal on the
  // pads was the old ones'.
  function rechannel(next) {
    if (stagingOf(next) === stagingOf(race)) return;
    race = next;
    staged = stagedFrom(next, raceStore.getPilot);
    pads.clear();
    pilots?.stage(next.lineup.map((entry) => entry.frequencyMhz), next.rules.laps);
    control.command({ kind: "rechannel", race: next });
  }

  // The race under way, counting down, racing, or over and not finalised, as { eventId, slotKey }, or null.
  function flying() {
    if (!race || !["armed", "racing", "ended"].includes(control.status().state)) return null;
    return { eventId: raceStore.getSession(race.sessionId)?.eventId ?? null, slotKey: race.slotKey };
  }

  // The format, the event or the sessions changed. A race staged and not yet run that the running
  // order no longer runs next (its session stopped, another made active, a race moved up) comes
  // down, and the next is staged in its place, or the race bar says why none can be. One still
  // next is staged again if it would now be staged differently (its rules, countdown, line-up,
  // channels or pads check), so a change on the Format page counts from its start; one that can't
  // be staged now stays as it was. When only its channels change, it stays staged and is put on them.
  // One being re-run changes only for a channel given by hand. With nothing staged, as there was
  // nothing to stage, a change that makes a race next (the next session set active) stages it, and
  // any other brings why there's none up to date.
  function databaseChanged() {
    if (!control) return;
    if (race === null && control.status().state === "idle") {
      stageNext();
      return;
    }
    if (control.status().state !== "staged") return;
    if (!unraced()) {
      const given = raceStore.channelsGivenIn(raceStore.getSession(race.sessionId)?.eventId, race.slotKey);
      rechannel(onChannels(race, (pilotId) => given[pilotId]));
      return;
    }
    if (upcoming().next?.slotKey !== race.slotKey) {
      control.unstage();
      stageNext();
      return;
    }
    try {
      const next = nextRace();
      const mhzOf = (pilotId) => next.lineup.find((entry) => entry.pilotId === pilotId)?.frequencyMhz;
      const channelled = onChannels(race, mhzOf);
      if (stagingOf(next) === stagingOf(channelled)) rechannel(channelled);
      else stageNext();
    } catch {
      // As above: the race staged stays.
    }
  }

  // A command from the race director ({ kind }: stage, start, end, re-run, finalise, threshold
  // with its `timerSlot` and `value`, seat with its `pilotId` and `timerSlot`, or change with its
  // `ops` or `undo` and who made it, `by`). Finalising moves on to the next race. Throws on one that
  // doesn't apply now, saying why.
  function command(message) {
    if (message.kind === "stage") return stageNext();
    control.command(message);
    if (message.kind === "finalise") stageNext();
  }

  // The timer's setup as the Timing page shows it: the timer's name, each receiver's gain, each
  // timer slot's default threshold and background with when it was measured, what is set for the
  // whole timer, whether the backgrounds are being measured, and how long that takes.
  const timerSetupOf = () => ({ name: timer.name, ...setup, measuring: measuring !== null, measureMs: MEASURE_MS });

  // Refuses a change to the timer's setup while a race is counting down or racing, as its timer
  // slots are timing pilots: gain changes only between races (docs/design/race-control.md, "The
  // timer's setup").
  function betweenRaces() {
    const { state: now } = control.status();
    if (now === "armed" || now === "racing") throw Object.assign(new Error("The timer's setup can't change while a race is counting down or racing"), { status: 409, code: "REFUSED" });
  }

  // The new setup, saved, and a race staged but not yet run staged again, so it starts at it. One
  // the staged race can't be staged on (a seat left with no timer slot in use) is refused, keeping
  // the old: between races it is taken, and the race bar says why the next can't be staged.
  function adopt(next) {
    const was = setup;
    setup = next;
    if (unraced()) {
      try {
        stageNext();
      } catch (error) {
        setup = was;
        throw Object.assign(error, { status: 409, code: "REFUSED" });
      }
    }
    onTimerSetup(setup);
  }

  // The Timing page's `edit` to the setup ({ timerSlots: [{ inUse, threshold }], receivers: [{
  // gain }] }, timerSetup.js): a changed gain or `exit` percentage, or who sets the levels, goes to the
  // timer at once, and the rest is each race's from the next staged. Throws on a value the timer can't
  // take, on one the staged race can't be staged on, or while a race is counting down or racing; and on
  // a change of who sets the levels until a race flown is finalised, as it is drawn, and would be run
  // again, with the levels it was staged with.
  function saveTimerSetup(edit) {
    betweenRaces();
    const was = setup;
    const next = editedSetup(setup, edit, timerShape);
    if (next.levelsSetBy !== was.levelsSetBy && race && !unraced()) {
      throw Object.assign(new Error("Finalise the race before changing who sets the timer's levels"), { status: 409, code: "REFUSED" });
    }
    adopt(next);
    setup.receivers.forEach(({ gain }, idx) => gain !== was.receivers[idx].gain && timer.setGain(idx + 1, gain));
    if (setup.exitBelowPercent !== was.exitBelowPercent) timer.setExitBelow(setup.exitBelowPercent);
    if (setup.levelsSetBy !== was.levelsSetBy) timer.setLevelsSetBy(setup.levelsSetBy);
    return timerSetupOf();
  }

  // Reads every timer slot for MEASURE_MS and keeps each one's middle reading as its background
  // (timerSetup.js). Resolves with the setup; rejects, keeping the old backgrounds, when a
  // transmitter seemed to be on, too little signal came, a race started meanwhile, or race
  // control stopped. Refused while a race is counting down or racing, or while measuring.
  function measureBackgrounds() {
    betweenRaces();
    if (measuring) throw Object.assign(new Error("The backgrounds are being measured already"), { status: 409, code: "REFUSED" });
    return new Promise((resolve, reject) => {
      const finish = () => {
        const { readings } = measuring;
        measuring = null;
        try {
          betweenRaces();
          adopt(withBackgrounds(setup, measuredBackgrounds(readings, timerShape), clock.now()));
          resolve(timerSetupOf());
        } catch (error) {
          reject(error);
        }
      };
      measuring = { readings: [], reject, cancel: clock.schedule(finish, MEASURE_MS) };
    });
  }

  // A Race control page listening: sent the race now and on every change (`race`), and the
  // signal as it comes (`signal`, { readings: [[atMs, level on timer slot 1, ...]] }), batched.
  // `end()` is called when the source stops. Returns a function that stops the listening.
  function listen(send, end) {
    const listener = { send, end };
    listeners.add(listener);
    send("race", raceControl());
    return () => listeners.delete(listener);
  }

  function stop() {
    pacing?.stop();
    cancelBatch?.();
    cancelHeartbeat?.();
    measuring?.cancel();
    measuring?.reject(Object.assign(new Error("Race control stopped while measuring the backgrounds"), { status: 409, code: "NOT_RUNNING" }));
    measuring = null;
    health.stop();
    pilots?.close();
    timer.close();
    control.close();
    ingest.stop();
    listeners.forEach((listener) => listener.end());
    listeners.clear();
  }

  // Race control's status as the Race control page shows it: the race staged with its seats, its
  // heat once the tone has sounded, each pilot's result, and the race last finalised.
  const raceControl = () => pageOf(control.status());

  return { start: begin, stop, command, listen, raceControl, databaseChanged, flying, getStatus: ingest.getStatus, timerSetup: timerSetupOf, saveTimerSetup, measureBackgrounds };
}

module.exports = { createRaceControlSource };
