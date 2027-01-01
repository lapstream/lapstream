"use strict";

const path = require("path");
const { manualClock, pace } = require("../clock");
const { createRaceIngest } = require("../raceIngest");
const { createRaceControl } = require("./raceControl");
const { createSplitTimers } = require("./splitTimers");
const { timerFor, VIRTUAL_SETUP } = require("./timers");
const { calledAlways } = require("./timerIdentity");
const { linesOf, openRaceLog } = require("./raceLog");
const { resolvedRaceOf, stagedFrom } = require("./resolvedRace");
const { racePageOf } = require("./racePage");
const { checksOf } = require("./raceChecks");
const { createCourseTimer } = require("./courseTimer");
const { noRaceToStage } = require("./noRaceToStage");
const { unfinishedRace } = require("./unfinishedRace");
const { createRaceSounds } = require("./raceSounds");
const { allSeenOf, createPadWatch } = require("./padWatch");
const { LAPRF_SHAPE, levelsOf } = require("./timerSetup");
const { keptFrom, slotOf } = require("./customThresholds");
const { keptSeats, seatsOfRace, withLevelsOnSlots } = require("./seating");
const { rulesOf } = require("./scoringRules");
const { placeSplits } = require("./timingPoints");

// How often the signal goes to the Race control pages listening: five batches a second keeps the
// lanes moving smoothly at a quarter of the messages.
const SIGNAL_BATCH_MS = 200;
// How often the clients hear that race control is there while nothing changes, as a timing
// feed's poll tells them: a staged race can wait minutes for its start.
const HEARTBEAT_MS = 1000;

// A staged race's staging, without its id, which is new each time: for telling whether staging it
// again would change anything.
const stagingOf = ({ id: _id, ...staging }) => JSON.stringify(staging);

const conflict = (message) => Object.assign(new Error(message), { status: 409, code: "REFUSED" });

// A race log's file name: when it was staged and its slot, which has ":" in it, as a file name
// can't on Windows.
const raceIdOf = (atMs, slotKey) => `${new Date(atMs).toISOString().replace(/[:.]/g, "-")}_${slotKey.replace(/:/g, "_")}`;

// Direct timing as a source (docs/design/race-control.md): race control running the active
// session's races from its running order, on the timer `makeTimer` makes (timers.js; the virtual
// LapRF behind the LapRF driver unless given) and kept under `timerKey` (timers.timerFor; `timerKeyInOldLogs` is what older race logs call it), which timer it
// is known by `timerIdentity` (timerIdentity.js), set up
// as `timerSetup` says, a setup of `timerShape` (timerSetup.js), which `savedTimerSetup()` reads again, from the
// profile called `profileName()`, which has `customThresholds` ({ list(), each { pilotId, ofDefault, on }; save(pilotId,
// custom), null for none }), and handing each race to the race
// ingest as the source's resolved race. While a race runs, every change is recorded and published
// as a timing feed's is; Finalise records its result and fills its slot, and the next race is
// staged. Race control and the timer run on one clock, moved with real time, unless a test gives
// one. Race logs go in the folder `raceLogDir()` names, and each change to the timer's setup goes
// to `onTimerSetup(setup)` to be saved. That timer is the one on the start/finish line; `splits` are the
// split timers after it, in course order (splitTimers.js), each with the same of its own and the timing
// point it was put at.
// eslint-disable-next-line max-lines-per-function -- a closure over the staged race; its steps are functions of their own
function createRaceControlSource({ normalizedStore, raceStore, ws, state, raceLogDir, clock: given, random = Math.random, makeTimer = timerFor({ type: "virtual" }).make, timerKey = "virtual", timerKeyInOldLogs = timerKey, timerIdentity = calledAlways("Virtual LapRF"), timerShape = LAPRF_SHAPE, timerSetup = VIRTUAL_SETUP, savedTimerSetup = () => timerSetup, onTimerSetup = () => {}, profileName = () => null, customThresholds = { list: () => [], save() {} }, splits: splitsGiven = [] }) {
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
  let splitReadings = [];
  const emit = (event, data) => listeners.forEach((listener) => listener.send(event, data));
  const sounds = createRaceSounds({ pilotOf: raceStore.getPilot, startMs: clock.now() });
  // Whether each pilot is seen on the pads.
  const pads = createPadWatch(timerShape);

  // What a change to a timer's setup must fit in with (courseTimer.js). A race counting down or racing
  // has its timer slots timing pilots: gain changes only between races (docs/design/race-control.md,
  // "The timer's setup"). One staged and not yet run is staged again, and one being re-run takes the new levels.
  const raceForSetup = {
    refuseWhileFlying(what = "change the timer's settings or measure its backgrounds") {
      const { state: now } = control.status();
      if (now === "armed" || now === "racing") throw conflict(`You can't ${what} while a race is counting down or being flown`);
    },
    refuseUntilFinalised() {
      if (race && !unraced()) throw conflict("Finalise the race before changing who sets the timer's levels");
    },
    stageAgain: () => (unraced() ? stageNext() : levelsChanged()),
  };
  // The timer, and the made-up pilots a made-up one times, whom each race staged brings onto its
  // channels and each tone sends flying. The timer speaks as soon as it is made, before race
  // control is; nothing is staged to log those first lines in anyway.
  const startFinish = createCourseTimer({
    clock,
    random,
    make: makeTimer,
    key: timerKey,
    identity: timerIdentity,
    shape: timerShape,
    setup: timerSetup,
    onSetup: onTimerSetup,
    onHealth: () => republish(),
    race: raceForSetup,
    onLine(driverLine) {
      control?.line(driverLine);
      if (driverLine.kind !== "signal") return;
      pads.signal(driverLine.levels);
      if (listeners.size) readings.push([driverLine.atMs, ...driverLine.levels]);
    },
  });
  const { timer, pilots, health } = startFinish;
  const splits = createSplitTimers({
    clock,
    random,
    given: splitsGiven.map((split, idx) => ({ ...split, make: (options) => split.make({ ...options, watched: pilots?.atSplit(idx + 1, splitsGiven.length) }) })),
    race: raceForSetup,
    onChange: () => republish(),
    onSignal: (split, { atMs, levels }) => listeners.size && splitReadings.push({ split, reading: [atMs, ...levels] }),
  });

  // Whether each seat's pilot is seen on their channel (padWatch.js), by timer slot, while a race
  // is staged or counting down, at an event that checks the pads; null otherwise.
  const seenOf = (status) => (race?.checkPads && (status.state === "staged" || status.state === "armed") ? pads.seen(seatsOfRace(race, status.seats)) : null);
  // Who is seen is looked at with each batch of signal, and published when it changes.
  let seenWas = null;
  let cancelBatch = null;
  const sendSignal = () => {
    const splitsSent = splitsGiven.map((_, idx) => ({ split: idx + 1, readings: splitReadings.filter(({ split }) => split === idx + 1).map(({ reading }) => reading) }));
    if (readings.length || splitReadings.length) emit("signal", { readings, splits: splitsSent });
    readings = [];
    splitReadings = [];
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
  // page's link names it by, its name, the timer that answered in its place if another did (`other`), its health (timerHealth.js), whether it wasn't timing for any of the
  // race (`stoppedTiming`), and the passings since the race was staged.
  const timerOf = (status) => ({
    key: timerKey,
    name: timerIdentity.name(),
    other: timerIdentity.other(),
    ...health.status(),
    stoppedTiming: status.timerStoppedTiming,
    passings: status.crossings.length,
  });

  // Race control as the race bar on every admin page shows it (`raceControl` in the store, which
  // feedView.js keeps off the overlays' feed): its state, the tone and the end, when Finalise can
  // be pressed and whether laps may be missing then (lateLaps.js), the race staged with its seats, the checks waiting (not marked fine), whether every
  // pilot is seen before the start, the timer, the split timers (splitTimers.js), its latest sounds, and with nothing staged, why.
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
      checks: checks.map(({ key, level, kind, pilotId, split }) => ({ key, level, kind, pilotId, split })),
      allSeen: allSeenOf(seen),
      timer: timerOf(status),
      splits: splits.timers(),
      sounds: sounds.list(),
      problem,
      nextSession,
    };
  }

  // The race at `status` as the Race control page shows it (racePage.js), with the race last
  // finalised and the one after this (upNextOf).
  const pageOf = (status) => ({
    ...racePageOf({ status, race: race && withCustoms(race), name: race?.name, pilotOf: raceStore.getPilot, heatId, seen: seenOf(status), quietTimerSlots: health.status().quietTimerSlots }),
    previous,
    problem,
    upNext: upNextOf(),
  });

  // The race after the one staged, its session (where that takes turns) and each seat named as our records name them now, for the
  // pilots who come to ask their channel (raceStore.getRaceAfter). Null with nothing staged.
  function upNextOf() {
    const after = race && raceStore.getRaceAfter(race.sessionId, race.slotKey);
    if (!after) return null;
    const seats = after.seats.map((seat) => {
      const pilot = seat.pilotId ? raceStore.getPilot(seat.pilotId) : null;
      return { ...seat, callsign: pilot?.nickname || null, name: pilot?.name || null };
    });
    const { sessionId, ...named } = after;
    return { ...named, sessionName: sessionId && raceStore.getSession(sessionId).name, seats };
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
    splits,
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
  // default threshold, with its gain and background, which the race log keeps for working out
  // thresholds later; and the timer slots in use with no seat, the race's spares, with the same. An
  // empty seat keeps its number, so its timer slot is a spare. Throws when a pilot has no channel, or
  // no timer slot in use.
  function seatingOf(next) {
    const inUse = startFinish.timerSlotsInUse();
    const named = next.group.title || next.group.id;
    const lineup = next.seats.map(({ seatIndex, pilotId, frequencyMhz }) => {
      if (frequencyMhz === null) throw new Error(`${named} has fewer channels than pilots: add one on the Events page, or on the Format page if it has channels of its own`);
      const slot = inUse[seatIndex];
      if (slot === undefined) throw new Error(`${named}'s seat ${seatIndex + 1} has no timer slot: only ${inUse.length} of the timer's are in use. Put another in use on the Timing page's timer setup`);
      return { pilotId, frequencyMhz, ...slot };
    });
    return { lineup, spares: inUse.filter(({ timerSlot }) => !lineup.some((entry) => entry.timerSlot === timerSlot)) };
  }

  // `given` with the custom thresholds its pilots have now, in seat order.
  function withCustoms(given) {
    const all = customThresholds.list();
    return { ...given, customThresholds: given.lineup.flatMap(({ pilotId }) => all.filter((custom) => custom.pilotId === pilotId)) };
  }

  // Each split timer's part in a race seated `seats` at event `eventId`, with the timing point it stands
  // at, which says what stretch of the track each sector is.
  function splitsFor(eventId, seats) {
    const points = placeSplits(splitsGiven.map(({ timingPoint = null }) => timingPoint), raceStore.timingPointIds(eventId) ?? []);
    return splits.staged(seats).map((part, idx) => ({ ...part, timingPoint: points[idx] }));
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
    return withCustoms({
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
      timerName: timerIdentity.name(),
      profile: profileName(),
      levels: levelsOf(timerShape, startFinish.setup()),
      splits: splitsFor(event.id, next.seats),
    });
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
    const unfinished = unfinishedRace({ raceStore, raceLogDir, timerKeys: [timerKey, timerKeyInOldLogs] });
    if (!unfinished) return stageNext();
    const { read, lines } = unfinished;
    ({ race, toneAtMs } = read);
    staged = stagedFrom(race, raceStore.getPilot);
    raceLog = `${race.id}.ndjson`;
    heatId = unfinished.heatId;
    timer.recall(linesOf(lines));
    health.recall(linesOf(lines));
    splits.recall(lines);
    control.resume(read);
    const channels = race.lineup.map((entry) => entry.frequencyMhz);
    if (control.status().state === "racing") pilots?.rejoin(channels, race.rules.laps);
    else pilots?.stage(channels, race.rules.laps);
    levelsChanged();
  }

  // Whether a race is staged and hasn't run: one whose tone has sounded is being re-run, and is
  // the same race, so it keeps what it was staged with but for its channels and levels, or a new heat would leave the first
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

  // `given`, a race staged already, on the levels its timers are set up with now.
  const atLevelsNow = (given) => ({
    ...withLevelsOnSlots(given, startFinish.timerSlotsInUse()),
    profile: profileName(),
    ...(given.splits && { splits: splits.atLevelsNow(given.splits) }),
  });

  // The custom thresholds or the timers' setup have changed, or a race that had ended is staged again: every timer takes the levels
  // there are now, unless the race is over, when they are the next one's, or a re-run's.
  function levelsChanged() {
    if (!race) return;
    if (control.status().state === "ended") return publish(control.status());
    race = withCustoms(control.status().state === "staged" ? atLevelsNow(race) : race);
    control.command({ kind: "retune", race });
  }

  // The race director's threshold for a pilot, `value` on the start/finish timer, or split timer `split`: kept as their custom
  // threshold, for every timer and the races after this one, or taken away where it is the default.
  function sendThreshold({ split = 0, pilotId, value }) {
    const at = race && slotOf(race, control.status().seats, pilotId, split);
    if (!at) throw new Error("That pilot isn't on that timer in this race");
    if (at.levels.automatic) throw new Error("The timer sets its own levels, so there is no threshold to send. To set them yourself, change its levels to manual on the Timing page");
    customThresholds.save(pilotId, keptFrom(value, at.slot, at.levels));
    levelsChanged();
  }

  // A command from the race director ({ kind }: stage, start, end, re-run, finalise, threshold
  // with its `pilotId` and `value` (and `split`, for a split timer's), seat with its `pilotId` and `timerSlot`, or change with its
  // `ops` or `undo` and who made it, `by`). Finalising moves on to the next race. Throws on one that
  // doesn't apply now, saying why.
  function command(message) {
    if (message.kind === "stage") return stageNext();
    if (message.kind === "threshold") return sendThreshold(message);
    control.command(message);
    if (message.kind === "finalise") stageNext();
    if (message.kind === "re-run") levelsChanged();
  }

  // A Race control page listening: sent the race now and on every change (`race`), and the
  // signal as it comes (`signal`, { readings: [[atMs, level on timer slot 1, ...]], splits: [{ split, readings }] }), batched.
  // `end()` is called when the source stops. Returns a function that stops the listening.
  function listen(send, end) {
    const listener = { send, end };
    listeners.add(listener);
    send("race", raceControl());
    return () => listeners.delete(listener);
  }

  // Puts every timer, a stopped one too, on the setup now saved for it, as the event's profile has changed: all of them or, throwing
  // why, none. A race staged and not yet run is staged again on them.
  function useSavedSetups() {
    raceForSetup.refuseWhileFlying("change the profile");
    const changes = [{ ...startFinish, savedSetup: savedTimerSetup }, ...splits.devices()].map((device) => ({ device, was: device.setup(), next: device.savedSetup() }));
    if (changes.some(({ device }) => device.measuring())) throw conflict("Wait until the backgrounds have been measured before you change the profile");
    if (changes.some(({ was, next }) => was.levelsSetBy !== next.levelsSetBy)) raceForSetup.refuseUntilFinalised();
    changes.forEach(({ device, next }) => device.swapSetup(next));
    try {
      raceForSetup.stageAgain();
    } catch (error) {
      changes.forEach(({ device, was }) => device.swapSetup(was));
      throw conflict(error.message);
    }
    changes.forEach(({ device, was }) => device.sendChanges(was));
  }

  function stop() {
    pacing?.stop();
    cancelBatch?.();
    cancelHeartbeat?.();
    startFinish.close();
    splits.close();
    control.close();
    ingest.stop();
    listeners.forEach((listener) => listener.end());
    listeners.clear();
  }

  // Race control's status as the Race control page shows it: the race staged with its seats, its
  // heat once the tone has sounded, each pilot's result, and the race last finalised.
  const raceControl = () => pageOf(control.status());

  // The timer kept under `key`, for its setup.
  const timerCalled = (key) => (key === timerKey ? startFinish : splits.connected(key));

  return {
    start: begin,
    stop,
    command,
    listen,
    raceControl,
    databaseChanged,
    flying,
    getStatus: ingest.getStatus,
    // Each timer's setup by the key it is kept under, the start/finish timer's unless one is given.
    timerSetup: (key = timerKey) => timerCalled(key).timerSetup(),
    saveTimerSetup: (edit, key = timerKey) => timerCalled(key).saveSetup(edit),
    measureBackgrounds: (key = timerKey) => timerCalled(key).measureBackgrounds(),
    useSavedSetups,
    customThresholdsChanged: levelsChanged,
    setTimerStopped: splits.setStopped,
    // A timer has a new name, which is looked up each time it is shown.
    timerNamed: () => republish(),
  };
}

module.exports = { createRaceControlSource, raceIdOf };
