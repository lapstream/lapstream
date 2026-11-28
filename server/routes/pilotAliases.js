"use strict";

const express = require("express");
const { byId, ok, fail } = require("./shared");

// /api/pilot-aliases — ported from legacyRoutes.js (Phase 1.2). No GET /:id (list-only,
// filtered by query params) — matches original behavior.
module.exports = function createPilotAliasesRouter(deps) {
  const { raceStore } = deps;
  const router = express.Router();
  router.use("/api/pilot-aliases", express.json({ limit: "20mb" }));

  // A new or corrected alias can put a name to an official result row that matched nobody
  // (see raceStore/official.js). Never fatal: the alias itself has already been saved.
  function relinkOfficial() {
    try {
      raceStore.relinkOfficialResults?.();
    } catch (error) {
      console.warn("[aliases] could not relink official results:", error.message);
    }
  }

  router
    .route("/api/pilot-aliases")
    .get((req, res) => {
      try {
        const eventId = req.query.eventId;
        const needsReview = req.query.needsReview;
        const pilotId = req.query.pilotId;
        const data = raceStore.listPilotAliases(
          eventId ? Number(eventId) : null,
          needsReview === undefined ? null : needsReview === "true" || needsReview === "1",
          pilotId ? Number(pilotId) : null
        );
        ok(res, data);
      } catch (error) {
        fail(res, error, 500, "INTERNAL_ERROR");
      }
    })
    .post((req, res) => {
      try {
        const payload = req.body || {};
        if (payload.rawName || payload.rawCode || payload.eventId !== undefined) {
          throw new Error("Only rawNickname is supported for aliases");
        }
        const data = raceStore.createPilotAlias(payload);
        relinkOfficial();
        ok(res, data);
      } catch (error) {
        fail(res, error);
      }
    });

  router
    .route("/api/pilot-aliases/:id")
    .put(
      byId("alias", (id, body) => {
        const data = raceStore.updatePilotAlias(id, body);
        relinkOfficial();
        return data;
      })
    )
    .delete(
      byId("alias", (id) => {
        raceStore.deletePilotAlias(id);
        return { success: true };
      })
    );

  return router;
};
