const { createRaceFrameAdapter, fileSource, urlSource } = require("./adapters/raceFrameAdapter");
const { createRaceFrameReplay } = require("./adapters/raceFrameReplay");
const { makeNotConfiguredAdapter } = require("./adapters/adapterUtils");
const createRotorHazardAdapter = require("./adapters/rotorhazardAdapter");
const createMockAdapter = require("./adapters/mockAdapter");
const { createRaceControlSource } = require("./timing/raceControlSource");
const { timerFor, timerIdentity, setupOf } = require("./timing/timers");

// `baseState` returns the patches every reset starts from: what the server owns rather than
// the source, built by index.js. Without it a reset leaves the store at its defaults.
// `raceLogDir()` is the folder race control's race logs go in, and `timerSetups` keeps each
// timer's setup by name (`get(key)`, null for none yet; `save(key, setup)`), and `customThresholds` the pilots' own thresholds
// (raceControlSource.js). `stoppedTimers()` names the
// split timers stopped by themselves. Neither is among the source's options, so changing one doesn't
// restart it.
function createAdapterManager({ normalizedStore, raceStore, ws, state, raceLogDir, baseState = () => [], timerSetups = { get: () => null, save: () => {}, profileName: () => null }, customThresholds, stoppedTimers = () => [] }) {
  let current = null;
  let currentName = null;
  let currentOptions = null;
  let paused = false;
  let wsRef = ws;

  // Stops the running adapter and leaves the store as it is.
  async function stopAdapter() {
    if (current?.stop) {
      await current.stop();
    }
    current = null;
  }

  // Wipes the source's state off the store and puts back what the server owns in the same
  // change, with `patches` on top. Put back as a later update, the store was briefly empty:
  // a recording missed its first race (11 Sep 2026), flagged incidents vanished from the
  // judging queue (12 Sep), and every listener saw the empty and half-built states between.
  function resetStore(...patches) {
    normalizedStore.reset(...baseState(), ...patches);
  }

  async function stop() {
    await stopAdapter();
    currentName = null;
    currentOptions = null;
    paused = false;
    resetStore();
  }

  // One of race control's timers, `entry` as the event keeps it, as the source takes it.
  function courseTimerOf(entry) {
    const timer = { ...(entry.id && raceStore.getTimer(entry.id)), ...entry };
    const { key, ...made } = timerFor(timer);
    const savedSetup = () => setupOf(timer, timerSetups.get);
    return { key, ...made, identity: timerIdentity(timer, raceStore), setup: savedSetup(), savedSetup, onSetup: (setup) => timerSetups.save(key, setup), stopped: stoppedTimers().includes(key), timingPoint: timer.timingPoint ?? null };
  }

  async function start(type, options = {}) {
    await stopAdapter();
    currentName = type;
    currentOptions = options;
    paused = false;

    if (!type || type === "none") {
      resetStore();
      return;
    }

    // Before the adapter is made: its first tick can fire synchronously, and reads
    // event.judgingEnabled. Tagged with the source for status and feed consumers.
    resetStore({ source: { id: type, type } });

    if (type === "race-frame-file" || type === "race-frame-url") {
      current = createRaceFrameAdapter({
        source:
          type === "race-frame-file"
            ? fileSource(options.raceFramePath, options.raceFramePollMs)
            : urlSource(options.raceFrameUrl, options.raceFrameUrlPollMs),
        normalizedStore,
        raceStore,
        ws: wsRef,
        state,
      });
      current.start();
      return;
    }

    if (type === "race-frame-replay") {
      current = createRaceFrameReplay({
        replayPath: options.replayPath,
        replayPollMs: options.replayPollMs,
        normalizedStore,
        raceStore,
        ws: wsRef,
        state,
      });
      current.start();
      return;
    }

    if (type === "rotorhazard") {
      current = createRotorHazardAdapter();
      await current.start?.(options);
      return;
    }

    if (type === "mock") {
      current = createMockAdapter({
        normalizedStore,
        raceStore,
        ws: wsRef,
        state,
        options,
      });
      current.start();
      return;
    }

    if (type === "race-control") {
      const [startFinish, ...splits] = options.timers.map(courseTimerOf);
      current = createRaceControlSource({
        normalizedStore,
        raceStore,
        ws: wsRef,
        state,
        raceLogDir,
        makeTimer: startFinish.make,
        timerKey: startFinish.key,
        timerKeyInOldLogs: startFinish.keyInOldLogs,
        timerIdentity: startFinish.identity,
        timerShape: startFinish.shape,
        timerSetup: startFinish.setup,
        savedTimerSetup: startFinish.savedSetup,
        profileName: timerSetups.profileName,
        customThresholds,
        onTimerSetup: startFinish.onSetup,
        splits,
      });
      current.start();
      return;
    }

    // Placeholder for future adapters
    current = makeNotConfiguredAdapter(type, "Adapter not implemented");
    current.start?.(options);
  }

  // Runs `type` with `options`, as the settings say: started, unless it is running with them
  // already. Every settings save comes here, so a save that changes nothing about the source must
  // leave it running: race control would pick its race up again, but miss what came meanwhile.
  async function apply(type, options = {}) {
    if (current && !paused && currentName === type && JSON.stringify(options) === JSON.stringify(currentOptions)) return;
    await start(type, options);
  }

  async function pause() {
    if (paused) return;
    await stopAdapter();
    paused = true;
    normalizedStore.setStatus({ state: "paused", lastError: null });
  }

  async function resume() {
    if (!paused) return;
    if (!currentName) {
      paused = false;
      return;
    }
    const type = currentName;
    const options = currentOptions || {};
    paused = false;
    await start(type, options);
  }

  // The source running, its status, and for one reading another timing system's frames, what's
  // arriving (adapters/arrivals.js); null for any other, and while paused, as nothing is read.
  function getCurrent() {
    return {
      type: currentName,
      status: paused ? { state: "paused" } : current?.getStatus ? current.getStatus() : { state: "idle" },
      arriving: paused ? null : (current?.arriving?.() ?? null),
    };
  }

  function setWS(wsInstance) {
    wsRef = wsInstance;
  }

  // Scores the source's last frame again, for a change in the database that frame is scored
  // with (a judged race's penalty). A source that ticks on its own (the mock) picks it up on
  // its next tick and has no refresh.
  function refresh() {
    current?.refresh?.();
  }

  // The saved setups have changed under race control, as its profile has: its timers take them, or it throws why they
  // can't now, having changed none.
  function useSavedSetups() {
    if (!paused) current?.useSavedSetups?.();
  }

  // A pilot's custom threshold has changed: race control, if it is running, puts its timers on it.
  function customThresholdsChanged() {
    if (!paused) current?.customThresholdsChanged?.();
  }

  // Split timer `key` stopped by itself, or started again, if race control is running it now.
  function setTimerStopped(key, stopped) {
    if (!paused) current?.setTimerStopped?.(key, stopped);
  }

  // One of your timers has a new name, which race control shows if it is running on it.
  function timerNamed() {
    if (!paused) current?.timerNamed?.();
  }

  // The database changed (the format, the event): race control, if it is the running source,
  // stages its staged race again where that race would now be staged differently.
  function databaseChanged() {
    if (!paused) current?.databaseChanged?.();
  }

  // Race control, for its buttons and status (routes/raceControl.js): the running source, if it
  // is race control and isn't paused; otherwise an error saying so, refused as a conflict.
  function raceControl() {
    if (paused || !current?.raceControl) {
      throw Object.assign(new Error("Race control's timers aren't running: start them on the Timing page"), { status: 409, code: "NOT_RUNNING" });
    }
    return current;
  }

  return { start, apply, stop, pause, resume, getCurrent, setWS, refresh, useSavedSetups, customThresholdsChanged, setTimerStopped, timerNamed, databaseChanged, raceControl };
}

module.exports = createAdapterManager;
