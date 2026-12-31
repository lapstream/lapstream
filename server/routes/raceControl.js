"use strict";

const express = require("express");
const { ok, fail, NUMERIC_ID } = require("./shared");
const { timerKey } = require("../services/settings");
const { timersOnCourse } = require("../services/timing/timers");
const { withTimingPoints } = require("../services/timing/timingPoints");
const { MEASURE_MS } = require("../services/timing/timerSetup");
const { eventsWithTimers, takingTimersFrom } = require("../services/timing/earlierTimers");
const { refuseWhileTiming } = require("../services/settingsBox");

// The race director's buttons, and the threshold and timer slot beside each pilot on the Race
// control page. A change to the race has its own route, as it records who made it.
const COMMANDS = new Set(["stage", "start", "end", "re-run", "finalise", "threshold", "seat"]);
// How often an open stream is sent a comment, so the page can tell a quiet spell from a dead link.
const KEEP_ALIVE_MS = 15000;

// The Race control page's stream, as Server-Sent Events: a `race` event with race control's race
// now and on every change, and `signal` events with the timer's signal as it comes. Ends when
// race control stops; a conflict when it isn't the running source.
function streamOf(adapterManager) {
  return (req, res) => {
    let source;
    try {
      source = adapterManager.raceControl();
    } catch (error) {
      return fail(res, error, error.status || 409, error.code);
    }
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
    res.write(": race control\n\n");
    const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    const stop = source.listen(send, () => res.end());
    const keepAlive = setInterval(() => res.write(": keep-alive\n\n"), KEEP_ALIVE_MS);
    keepAlive.unref();
    req.on("close", () => {
      stop();
      clearInterval(keepAlive);
    });
  };
}

// The key a change to a timer's setup names it by.
function keySent(key) {
  if (typeof key !== "string" || !key) throw Object.assign(new Error("Say which timer the setup is for"), { status: 400, code: "BAD_REQUEST" });
  return key;
}

// Race control's timers on the Timing page (docs/design/race-control.md, "The timer's setup"), on
// `router`: each receiver's gain, and each timer slot's default threshold and background. The
// list reads from the settings, so the page shows each timer's setup while race control is
// stopped; the changes are routes of their own, not the settings save, which restarts the source,
// and a conflict when race control isn't running, as that is when the timer is connected.
function addTimerSetupRoutes(router, { adapterManager, raceStore, settingsBox }) {
  // `{ timers, profile, timingPoints, measureMs }`: each timer in its place on the course (timersOnCourse), the id of the
  // profile their levels are from, the ids of the track map's timing points in course order, null for no track map, and how long measuring the
  // backgrounds takes.
  router.get("/api/race-control/timers", (req, res) => {
    const { eventId, raceControlProfile, raceControlTimers, raceControlStoppedTimers } = settingsBox.current;
    const timingPoints = raceStore.timingPointIds(eventId);
    ok(res, { timers: timersOnCourse(withTimingPoints(raceControlTimers, timingPoints), settingsBox.timerSetup, raceControlStoppedTimers), profile: raceControlProfile, timingPoints, measureMs: MEASURE_MS });
  });

  // `{ key, stopped }`: that split timer stopped by itself or started again, at any time, a race included.
  // The start/finish timer can't be, as without it there are no laps (docs/design/split-timing.md,
  // decision 8). Answers with the keys of those stopped.
  router.put("/api/race-control/timers/stopped", (req, res) => {
    try {
      const { key, stopped } = req.body ?? {};
      const { raceControlTimers, raceControlStoppedTimers } = settingsBox.current;
      const at = raceControlTimers.findIndex((timer) => timerKey(timer) === key);
      if (at === -1) return fail(res, "Race control has no such timer", 404, "NO_TIMER");
      if (at === 0) throw new Error("The start/finish timer can't be stopped by itself: stop all the timers instead");
      if (typeof stopped !== "boolean") throw new Error("Say whether the timer is stopped");
      const others = raceControlStoppedTimers.filter((other) => other !== key);
      settingsBox.save({ raceControlStoppedTimers: stopped ? [...others, key] : others });
      adapterManager.setTimerStopped(key, stopped);
      ok(res, settingsBox.current.raceControlStoppedTimers);
    } catch (error) {
      fail(res, error);
    }
  });

  // The other events whose timers can be used at this one: [{ eventId, name, timers }].
  router.get("/api/race-control/timers/other-events", (req, res) => ok(res, eventsWithTimers(raceStore, settingsBox.current.eventId)));

  // `{ eventId }`: the active event is timed by that event's timers, set up as they were there but with
  // their backgrounds to measure. Answers with the settings, as their save does.
  router.post("/api/race-control/timers/from-event", (req, res) => {
    try {
      refuseWhileTiming(settingsBox.current, "its timers can't change");
      ok(res, settingsBox.save(takingTimersFrom(raceStore, Number(req.body?.eventId), settingsBox.current.raceControlTimerSetups)));
    } catch (error) {
      fail(res, error);
    }
  });

  // `{ key, timerSlots: [{ inUse, threshold }], receivers: [{ gain }] }`, the timer's key and every one
  // of each: saved, the gains sent at once. A value the timer can't take is refused as a bad request,
  // and any change while a race is counting down or racing, or to a split timer stopped by itself, as a
  // conflict.
  router.put("/api/race-control/timer", (req, res) => {
    try {
      const { key, ...edit } = req.body ?? {};
      ok(res, adapterManager.raceControl().saveTimerSetup(edit, keySent(key)));
    } catch (error) {
      fail(res, error, error.status || 400, error.code);
    }
  });

  // `{ key }`: measures the background of every timer slot of that timer over a few seconds, answering
  // once it has. Refused as a conflict, keeping the old backgrounds, when a transmitter seemed to be on,
  // too little signal came, or a race was counting down or racing.
  router.post("/api/race-control/timer/backgrounds", async (req, res) => {
    try {
      ok(res, await adapterManager.raceControl().measureBackgrounds(keySent(req.body?.key)));
    } catch (error) {
      fail(res, error, error.status || 409, error.code || "REFUSED");
    }
  });
}

// Race control's buttons and status (docs/design/race-control.md), for the race bar, the timer's
// setup, and the race director's changes to a race, live or finalised. Admin only, as no line in
// access.js opens them: they run and change races.
module.exports = function createRaceControlRouter({ raceStore, adapterManager, finishedRaces, publishStandings, settingsBox }) {
  const router = express.Router();
  router.use("/api/race-control", express.json());

  // Race control, when the race it is running is in `heatId`; null for any other race.
  function liveFor(heatId) {
    let source;
    try {
      source = adapterManager.raceControl();
    } catch {
      return null;
    }
    return source.raceControl().heatId === heatId ? source : null;
  }

  // Race control's status, with the race staged: its slot, name and seats. A conflict when race
  // control isn't the running source.
  router.get("/api/race-control", (req, res) => {
    try {
      ok(res, adapterManager.raceControl().raceControl());
    } catch (error) {
      fail(res, error);
    }
  });

  router.get("/api/race-control/stream", streamOf(adapterManager));
  addTimerSetupRoutes(router, { adapterManager, raceStore, settingsBox });

  // A command: `{ kind }`, one of stage, start, end, re-run and finalise; `{ kind: "threshold",
  // pilotId, value }`, with `split` for a split timer's, to give a pilot a custom threshold; or `{ kind: "seat", pilotId, timerSlot }`, to move a pilot onto a spare
  // timer slot. Answers with race control's race after it; one that doesn't apply now is refused as
  // a conflict, saying why.
  router.post("/api/race-control/commands", (req, res) => {
    try {
      const { kind, split, timerSlot, value, pilotId } = req.body ?? {};
      if (!COMMANDS.has(kind)) throw new Error(`Race control has no command "${kind}"`);
      const source = adapterManager.raceControl();
      source.command({ kind, split, timerSlot, value, pilotId });
      ok(res, source.raceControl());
    } catch (error) {
      fail(res, error, error.status || 409, error.code || "REFUSED");
    }
  });

  // A race race control ran: live, as race control's status gives it, or finalised, from its log.
  router.get("/api/race-control/races/:heatId", (req, res) => {
    if (!NUMERIC_ID.test(req.params.heatId)) return fail(res, "Missing race id");
    const heatId = Number(req.params.heatId);
    try {
      ok(res, liveFor(heatId)?.raceControl() ?? finishedRaces.get(heatId));
    } catch (error) {
      fail(res, error);
    }
  });

  // The signal of a race race control ran, from shortly before its last attempt's tone, read
  // from its log: `{ readings: [[atMs, level on timer slot 1, ...]], splits: [{ split, readings }] }`. The race being run's too,
  // up to now.
  router.get("/api/race-control/races/:heatId/signal", (req, res) => {
    if (!NUMERIC_ID.test(req.params.heatId)) return fail(res, "Missing race id");
    try {
      ok(res, finishedRaces.signal(Number(req.params.heatId)));
    } catch (error) {
      fail(res, error);
    }
  });

  // The race director's change to a race: `{ ops }`, or `{ undo: true }` (services/timing/
  // raceChanges.js), made by whoever is signed in. Answers with the race after it, as GET gives
  // it; a change that can't be made, or to a race whose results are locked, is refused as a
  // conflict, saying why.
  router.post("/api/race-control/races/:heatId/changes", (req, res) => {
    if (!NUMERIC_ID.test(req.params.heatId)) return fail(res, "Missing race id");
    const heatId = Number(req.params.heatId);
    const change = { ops: req.body?.ops, undo: req.body?.undo === true, by: req.signedIn?.name ?? null };
    try {
      raceStore.refuseLockedRace(heatId);
      const live = liveFor(heatId);
      if (live) {
        live.command({ kind: "change", ...change });
        return ok(res, live.raceControl());
      }
      const changed = finishedRaces.change(heatId, change);
      try {
        publishStandings?.();
      } catch {
        /* the boards refresh on the next update regardless */
      }
      ok(res, changed);
    } catch (error) {
      fail(res, error, error.status || 409, error.code || "REFUSED");
    }
  });

  return router;
};
