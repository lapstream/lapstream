"use strict";

const express = require("express");
const { ok, fail } = require("./shared");
const { createReadiness } = require("../services/readiness");

// /api/readiness: the Dashboard's lists for the active event, whether it is ready to race and what
// needs someone (services/readiness.js). Admin only, as the Dashboard is.
module.exports = function createReadinessRouter({ raceStore, normalizedStore, adapterManager, recordingService, speechFeed, lights, settingsBox }) {
  const router = express.Router();
  const readiness = createReadiness({ raceStore, normalizedStore, adapterManager, recordingService, speechFeed, lights, settings: () => settingsBox.current });

  router.get("/api/readiness", (req, res) => {
    try {
      ok(res, readiness.summary());
    } catch (error) {
      fail(res, error, 500, "INTERNAL_ERROR");
    }
  });

  return router;
};
