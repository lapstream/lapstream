"use strict";

const express = require("express");
const { createImageUploadHandler } = require("./imageFiles");
const { byId, ok, fail } = require("./shared");

// /api/pilots — ported from legacyRoutes.js (Phase 1.2). Original behavior preserved:
// there is no GET /api/pilots/:id (single-pilot get) — only the list endpoint exists.
module.exports = function createPilotsRouter(deps) {
  const { raceStore, headshotDir, syncDatabaseState } = deps;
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

  // Saves a pilot, and with `categories` in the body, which of those they are in (savePilotIn).
  function savePilot({ categories, ...pilot }, save) {
    if (categories === undefined) return save(pilot);
    if (!Array.isArray(categories) || !categories.every((category) => Number.isInteger(category) || typeof category === "string")) {
      throw new Error("categories is a list of ids, and of names to make");
    }
    const saved = raceStore.savePilotIn(categories, () => save(pilot));
    syncDatabaseState();
    return saved;
  }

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
        const created = savePilot(req.body || {}, raceStore.createPilot);
        ok(res, created);
      } catch (error) {
        fail(res, error);
      }
    });

  router
    .route("/api/pilots/:id")
    .put(byId("pilot", (id, body) => savePilot(body, (pilot) => raceStore.updatePilot(id, pilot) ?? raceStore.getPilot(id))))
    .delete(byId("pilot", (id) => ({ success: raceStore.deletePilot(id) })));

  return router;
};
