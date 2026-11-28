"use strict";

const express = require("express");
const { ok } = require("./shared");

// /api/feed — ported from legacyRoutes.js (Phase 1.2).
module.exports = function createFeedRouter(deps) {
  const { normalizedStore, SCHEMA_VERSION } = deps;
  const router = express.Router();

  router.get("/api/feed", (req, res) => {
    const payload = normalizedStore.getState() || {};
    if (!payload.schemaVersion) payload.schemaVersion = SCHEMA_VERSION;
    ok(res, payload);
  });

  return router;
};
