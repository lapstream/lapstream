"use strict";

const express = require("express");
const { createImageUploadHandler } = require("./imageFiles");
const { byId, ok, fail } = require("./shared");

// /api/pilots — ported from legacyRoutes.js (Phase 1.2). Original behavior preserved:
// there is no GET /api/pilots/:id (single-pilot get) — only the list endpoint exists.
module.exports = function createPilotsRouter(deps) {
  const { raceStore, headshotDir } = deps;
  const router = express.Router();
  router.use("/api/pilots", express.json({ limit: "20mb" }));

  router.post(
    "/api/pilots/:id/headshot",
    createImageUploadHandler({
      kind: "pilot",
      dir: headshotDir,
      exists: (id) => Boolean(raceStore.getPilot(id)),
    })
  );

  router
    .route("/api/pilots")
    .get((req, res) => {
      try {
        const data = raceStore.listPilots();
        ok(res, data);
      } catch (error) {
        fail(res, error, 500, "INTERNAL_ERROR");
      }
    })
    .post((req, res) => {
      try {
        const created = raceStore.createPilot(req.body || {});
        ok(res, created);
      } catch (error) {
        fail(res, error);
      }
    });

  router
    .route("/api/pilots/:id")
    .put(byId("pilot", (id, body) => raceStore.updatePilot(id, body)))
    .delete(byId("pilot", (id) => ({ success: raceStore.deletePilot(id) })));

  return router;
};
