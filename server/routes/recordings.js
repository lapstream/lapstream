"use strict";

const express = require("express");
const { ok, fail } = require("./shared");

function parseQueryNumber(value) {
  if (value === undefined || value === null || value === "") return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

// /api/recordings — list per-race recordings for the active event, for the head-judge
// "Incident Review" player and any future standalone recordings list.
module.exports = function createRecordingsRouter(deps) {
  const { raceStore } = deps;
  const router = express.Router();

  router.get("/api/recordings", (req, res) => {
    const filters = {};
    const eventId = parseQueryNumber(req.query.eventId);
    const sessionId = parseQueryNumber(req.query.sessionId);
    if (eventId !== null) filters.eventId = eventId;
    if (sessionId !== null) filters.sessionId = sessionId;
    const data = raceStore.listRecordings(filters);
    ok(res, data);
  });

  router.get("/api/recordings/:id", (req, res) => {
    const id = /^\d+$/.test(req.params.id) ? Number(req.params.id) : null;
    const data = id ? raceStore.getRecording(id) : null;
    if (!data) {
      fail(res, "Not found", 404, "NOT_FOUND");
      return;
    }
    ok(res, data);
  });

  return router;
};
