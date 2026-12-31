"use strict";

const express = require("express");
const { ok, fail } = require("./shared");
const { SOURCES, SOURCE_SETTINGS, newTimerEntry, timerEntry, timerKey } = require("../services/settings");
const { refuseWhileTiming } = require("../services/settingsBox");
const { checkCaptureArgs } = require("../services/captureArgs");
const { sameTimerTwice } = require("../services/timing/timers");
const { withTimingPoints } = require("../services/timing/timingPoints");

// One of the timers a save sends, with its name, type and address: the virtual LapRF, one of `yourTimers` by id, or a
// new one, with no id until the save adds it to them.
function timerSent(sent, yourTimers) {
  const entry = timerEntry(sent);
  if (entry?.type === "virtual") return entry;
  const timer = entry ? yourTimers.find(({ id }) => id === entry.id) : newTimerEntry(sent);
  if (!timer) throw new Error(entry ? "That timer isn't in your list of timers" : "Invalid race control timer");
  if (!entry && !timer.address) throw new Error("Give the timer's address");
  return { ...timer, ...entry };
}

// The timers a save sends, in course order, or the `current` ones when it sends none. Refused: one of no known
// type, and the same one twice.
function timersOf(sent, current, yourTimers) {
  if (sent === undefined) return current;
  if (!Array.isArray(sent)) throw new Error("raceControlTimers must be a list");
  const timers = sent.map((entry) => timerSent(entry, yourTimers));
  const twice = sameTimerTwice(timers);
  if (twice) throw new Error(twice);
  return timers;
}

// Why race control can't start on `timers`, or null. Only the made-up pilots a virtual start/finish timer
// brings fly past a virtual split timer.
function timersCannotStart(timers) {
  if (!timers.length) return "Choose race control's timer before starting it";
  // Only a settings file from an early version can have left one without.
  const unplaced = timers.find((timer) => timer.type !== "virtual" && !timer.address);
  if (unplaced) return `Give the address of ${unplaced.name} before starting it`;
  // An address can have been changed while another event was active.
  const twice = sameTimerTwice(timers);
  if (twice) return twice;
  if (timers[0].type !== "virtual" && timers.some((timer) => timer.type === "virtual")) return "A virtual split timer only works with a virtual timer on the start/finish line, as nobody real flies past it";
  return null;
}

// Why `next` can't start as it is, or null: each source needs what it reads from, and race control a
// timer to run on.
function cannotStart(next) {
  if (!next.sourceEnabled) return null;
  switch (next.source) {
    case "none":
      return "Choose how the races are timed before starting";
    case "race-control":
      return timersCannotStart(next.raceControlTimers);
    case "race-frame-file":
      return next.raceFramePath ? null : "Give the race frame file's path before starting it";
    case "race-frame-url":
      return next.raceFrameUrl ? null : "Give the race frame's URL before starting it";
    case "race-frame-replay":
      return next.replayPath ? null : "Give the replay file's path before starting it";
    default:
      return null;
  }
}

// A setting as text, to tell whether a save changes it: a file edited by hand may hold "1000" where
// a save keeps 1000, and a list of timers is compared by what is in it.
const asText = (value) => (typeof value === "object" ? JSON.stringify(value) : String(value));

// The Timing page sends which event it was showing, so a save from one left open while another event was
// made active doesn't give that event the first one's timers.
function refuseOtherEvent(sent, current) {
  if (sent === undefined || sent === current) return;
  throw Object.assign(new Error("Another event has been made active since this page was read. This is its timing now: check it, and try again"), { status: 409, code: "EVENT_CHANGED" });
}

// A web page can't say which program records the races, nor have it do more than read a capture device
// (docs/design/judging-system.md, "What a web page may tell ffmpeg"). What the settings file already holds is left
// alone, as only someone at this computer can have put it there.
function refuseUnsafeRecording(payload, current) {
  const { recordingFfmpegPath: ffmpegPath, recordingInputArgs: inputArgs } = payload;
  if (ffmpegPath !== undefined && ffmpegPath !== current.recordingFfmpegPath) {
    throw new Error("The ffmpeg path can't be changed from a web page. Close Lapstream and change recordingFfmpegPath in its config.json");
  }
  if (inputArgs !== undefined && inputArgs !== current.recordingInputArgs) checkCaptureArgs(inputArgs);
}

// /api/settings, the settings in force: this computer's and the active event's timing (settingsBox.js);
// /api/overlay-order — ported from legacyRoutes.js (Phase 1.2).
module.exports = function createSettingsRouter(deps) {
  const {
    raceStore,
    settingsBox,
    normalizeFrequencyOrder,
    normalizeVideoSlots,
    frequencyOrderFromSlots,
    applySettings,
  } = deps;
  const router = express.Router();
  // Scoped to these two exact paths — router.use() with no path would run for every
  // request passing through this router (including ones it doesn't handle), consuming
  // the body stream before the still-not-yet-ported legacy handler gets a chance to read
  // it itself. See app.js for the same hazard at the whole-app level.
  router.use(["/api/settings", "/api/overlay-order"], express.json({ limit: "20mb" }));

  router
    .route("/api/settings")
    .get((req, res) => {
      ok(res, settingsBox.current);
    })
    .post((req, res) => {
      (async () => {
        try {
          const payload = req.body || {};
          refuseOtherEvent(payload.eventId, settingsBox.current.eventId);
          refuseUnsafeRecording(payload, settingsBox.current);
          const source = payload.source || settingsBox.current.source;
          const textOr = (key) => (typeof payload[key] === "string" ? payload[key].trim() : settingsBox.current[key]);
          const numberOr = (key) =>
            payload[key] !== undefined && !Number.isNaN(Number(payload[key])) ? Number(payload[key]) : settingsBox.current[key];
          const nextRaceFramePath = textOr("raceFramePath");
          const nextRaceFrameUrl = textOr("raceFrameUrl");
          const nextReplayPath = textOr("replayPath");
          const nextMockUpdateMs =
            payload.mockUpdateMs !== undefined && !Number.isNaN(Number(payload.mockUpdateMs))
              ? Number(payload.mockUpdateMs)
              : settingsBox.current.mockUpdateMs;
          const nextMockSplitCount =
            payload.mockSplitCount !== undefined && !Number.isNaN(Number(payload.mockSplitCount))
              ? Number(payload.mockSplitCount)
              : settingsBox.current.mockSplitCount;
          const nextMockRaceLaps =
            payload.mockRaceLaps !== undefined && !Number.isNaN(Number(payload.mockRaceLaps))
              ? Number(payload.mockRaceLaps)
              : settingsBox.current.mockRaceLaps;
          const nextSourcePaused =
            payload.sourcePaused === undefined ? settingsBox.current.sourcePaused : Boolean(payload.sourcePaused);
          const rawSeed = payload.mockSeed;
          const nextMockSeed =
            rawSeed === undefined
              ? settingsBox.current.mockSeed
              : rawSeed === ""
              ? "random"
              : isNaN(Number(rawSeed))
              ? rawSeed
              : Number(rawSeed);
          const nextSourceEnabled =
            payload.sourceEnabled === undefined ? settingsBox.current.sourceEnabled : Boolean(payload.sourceEnabled);
          const normalizedSourcePaused = nextSourceEnabled ? nextSourcePaused : false;
          const nextRecordingEnabled =
            payload.recordingEnabled === undefined
              ? settingsBox.current.recordingEnabled
              : Boolean(payload.recordingEnabled);
          const nextRecordingInputArgs = payload.recordingInputArgs ?? settingsBox.current.recordingInputArgs;
          const nextRecordingPostRollSeconds =
            payload.recordingPostRollSeconds !== undefined && !Number.isNaN(Number(payload.recordingPostRollSeconds))
              ? Number(payload.recordingPostRollSeconds)
              : settingsBox.current.recordingPostRollSeconds;
          const nextRecordingEncoder = payload.recordingEncoder ?? settingsBox.current.recordingEncoder;
          const nextOverlayFrequencyOrder = normalizeFrequencyOrder(
            payload.overlayFrequencyOrder ?? settingsBox.current.overlayFrequencyOrder
          );

          if (!SOURCES.includes(source)) {
            throw new Error("Invalid source");
          }
          // Which point each split timer stands at is settled while the timing is stopped, so a map changed
          // later doesn't move them.
          const timersNow = timersOf(payload.raceControlTimers, settingsBox.current.raceControlTimers, raceStore.listTimers());
          const nextRaceControlTimers = settingsBox.current.sourceEnabled ? timersNow : withTimingPoints(timersNow, raceStore.timingPointIds(settingsBox.current.eventId));

          // A split timer stopped by itself stays so while it is one of them.
          const splitKeys = nextRaceControlTimers.slice(1).map(timerKey);
          const next = {
            raceControlStoppedTimers: settingsBox.current.raceControlStoppedTimers.filter((key) => splitKeys.includes(key)),
            sourceEnabled: nextSourceEnabled,
            sourcePaused: normalizedSourcePaused,
            source,
            raceFramePath: nextRaceFramePath,
            raceFramePollMs: numberOr("raceFramePollMs"),
            raceFrameUrl: nextRaceFrameUrl,
            raceFrameUrlPollMs: numberOr("raceFrameUrlPollMs"),
            replayPath: nextReplayPath,
            replayPollMs: numberOr("replayPollMs"),
            mockUpdateMs: nextMockUpdateMs,
            mockSplitCount: nextMockSplitCount,
            mockRaceLaps: nextMockRaceLaps,
            mockSeed: nextMockSeed,
            raceControlTimers: nextRaceControlTimers,
            recordingEnabled: nextRecordingEnabled,
            recordingInputArgs: nextRecordingInputArgs,
            recordingEncoder: nextRecordingEncoder,
            recordingPostRollSeconds: nextRecordingPostRollSeconds,
            overlayFrequencyOrder: nextOverlayFrequencyOrder,
          };
          // The page sends all its fields with Pause and Stop, so only a changed value is refused.
          const changed = SOURCE_SETTINGS.filter((key) => asText(next[key]) !== asText(settingsBox.current[key]));
          if (changed.length) refuseWhileTiming(settingsBox.current, "its settings can't change");
          const refusal = cannotStart(next);
          if (refusal) throw new Error(refusal);

          settingsBox.save(next);
          await applySettings();

          ok(res, settingsBox.current);
        } catch (error) {
          fail(res, error);
        }
      })();
    });

  router
    .route("/api/overlay-order")
    .get((req, res) => {
      ok(res, {
        overlayFrequencyOrder: settingsBox.current.overlayFrequencyOrder || [],
        overlayVideoSlots: normalizeVideoSlots(settingsBox.current.overlayVideoSlots),
      });
    })
    .post((req, res) => {
      try {
        const payload = req.body || {};
        // Slots are the editor's input now and the order is derived from them. An
        // order-only payload is still accepted, and leaves the slots as they were.
        const overlayVideoSlots =
          payload.overlayVideoSlots !== undefined
            ? normalizeVideoSlots(payload.overlayVideoSlots)
            : normalizeVideoSlots(settingsBox.current.overlayVideoSlots);
        const overlayFrequencyOrder =
          payload.overlayVideoSlots !== undefined
            ? frequencyOrderFromSlots(overlayVideoSlots)
            : normalizeFrequencyOrder(payload.overlayFrequencyOrder);
        settingsBox.save({ overlayFrequencyOrder, overlayVideoSlots });
        ok(res, { overlayFrequencyOrder, overlayVideoSlots });
      } catch (error) {
        fail(res, error);
      }
    });

  return router;
};
