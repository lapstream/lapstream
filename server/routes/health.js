"use strict";

const express = require("express");
const { ok, fail } = require("./shared");
const { atLeast } = require("../services/auth");
const { networkAddresses } = require("../services/serverComputer");

// /healthz, /api/status, /api/network-addresses, /api/ffmpeg/devices — ported from legacyRoutes.js (Phase 1.2).
module.exports = function createHealthRouter(deps) {
  const { adapterManager, recordingService, settingsBox, detectFfmpegDevices, SCHEMA_VERSION, START_TIME, WSPORT } = deps;
  const router = express.Router();

  router.get("/healthz", (req, res) => {
    res.status(200).json({ ok: true, uptimeMs: Date.now() - START_TIME });
  });

  // Open, as the overlays read the port and whether timing runs. What names this computer's files, a race
  // feed's address (which may hold a key), or the pilots a feed sent goes only to an admin.
  router.get("/api/status", (req, res) => {
    const isAdmin = atLeast(req.signedIn?.level, "admin");
    const current = adapterManager.getCurrent();
    const adapter = isAdmin ? current : { type: current.type, status: { ...current.status, lastError: null } };
    const recording = recordingService.getStatus();
    const sourceEnabled = settingsBox.current.sourceEnabled !== false;
    const sourcePaused = settingsBox.current.sourcePaused === true;
    const sourceSettings = (() => {
      switch (settingsBox.current.source) {
        case "race-frame-file":
          return { raceFramePath: settingsBox.current.raceFramePath, raceFramePollMs: settingsBox.current.raceFramePollMs };
        case "race-frame-url":
          return { raceFrameUrl: settingsBox.current.raceFrameUrl, raceFrameUrlPollMs: settingsBox.current.raceFrameUrlPollMs };
        case "race-frame-replay":
          return { replayPath: settingsBox.current.replayPath, replayPollMs: settingsBox.current.replayPollMs };
        case "mock":
          return {
            mockUpdateMs: settingsBox.current.mockUpdateMs,
            mockSplitCount: settingsBox.current.mockSplitCount,
            mockRaceLaps: settingsBox.current.mockRaceLaps,
            mockSeed: settingsBox.current.mockSeed,
          };
        case "race-control":
          return {
            raceControlTimers: settingsBox.current.raceControlTimers,
          };
        default:
          return {};
      }
    })();
    res.status(200).json({
      data: {
        adapter,
        schemaVersion: SCHEMA_VERSION,
        connection: { wsPort: WSPORT, sourceEnabled, sourcePaused },
        config: { configuredSource: settingsBox.current.source, ...(isAdmin ? { sourceSettings } : {}) },
        recording: isAdmin ? recording : { ...recording, error: null },
        uptimeMs: Date.now() - START_TIME,
      },
      error: null,
    });
  });

  // For the Broadcast page to say where another computer finds the overlays' index.
  router.get("/api/network-addresses", (req, res) => ok(res, networkAddresses()));

  router
    .route("/api/ffmpeg/devices")
    .post((req, res) => {
      // Detection runs ffmpeg, and races are only recorded at judging events.
      if (!recordingService.getStatus().judgingEvent) {
        res.status(409).json({
          data: null,
          error: { message: "The active event has judging off, so no races are recorded", code: "CONFLICT" },
        });
        return;
      }
      (async () => {
        try {
          // Never a path from the request: it would run any program on this computer.
          const data = await detectFfmpegDevices(settingsBox.current.recordingFfmpegPath);
          ok(res, data);
        } catch (error) {
          fail(res, error);
        }
      })();
    })
    .all((req, res) => {
      fail(res, "Method not allowed", 405, "METHOD_NOT_ALLOWED");
    });

  return router;
};
