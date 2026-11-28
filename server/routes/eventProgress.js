"use strict";

const express = require("express");
const { ok, fail } = require("./shared");
const { createEventProgress } = require("../services/eventProgress");

// /api/event-progress: how far the active event's format has got, for the Dashboard
// (services/eventProgress.js). Admin only, as the Dashboard is.
module.exports = function createEventProgressRouter({ raceStore, normalizedStore }) {
  const router = express.Router();
  const progress = createEventProgress({ raceStore, normalizedStore });

  router.get("/api/event-progress", (req, res) => {
    try {
      ok(res, progress.summary());
    } catch (error) {
      fail(res, error, 500, "INTERNAL_ERROR");
    }
  });

  return router;
};
