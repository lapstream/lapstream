"use strict";

const express = require("express");
const { NUMERIC_ID, ok, fail, getById, byId } = require("./shared");

// The answer to any lookup of a heat id that does not exist.
const heatNotFound = (res) =>
  fail(res, "Race not found", 404, "NOT_FOUND");

// /api/heats — ported from legacyRoutes.js (Phase 1.2).
module.exports = function createHeatsRouter(deps) {
  const { raceStore } = deps;
  const router = express.Router();
  router.use("/api/heats", express.json({ limit: "20mb" }));

  function listHandler(req, res) {
    try {
      const eventId = req.query.eventId;
      const sessionId = req.query.sessionId;
      const data = raceStore.listHeats(
        eventId ? Number(eventId) : null,
        sessionId ? Number(sessionId) : null
      );
      ok(res, data);
    } catch (error) {
      fail(res, error, 500, "INTERNAL_ERROR");
    }
  }

  router
    .route("/api/heats")
    .get(listHandler)
    .post((req, res) => {
      try {
        const payload = req.body || {};
        const data = raceStore.createHeat(payload);
        ok(res, data);
      } catch (error) {
        fail(res, error);
      }
    });

  // The heat's results, lap by lap, in finishing order -- the Program page's results
  // accordion. Declared before /api/heats/:id so "results" is never taken for an id.
  router.get("/api/heats/:id/results", (req, res) => {
    try {
      if (!NUMERIC_ID.test(req.params.id)) throw new Error("Missing race id");
      const data = raceStore.getHeatResults(Number(req.params.id));
      if (!data) {
        heatNotFound(res);
        return;
      }
      ok(res, data);
    } catch (error) {
      fail(res, error);
    }
  });

  // Attaches pilots to a heat that has no data for them yet -- blank rows, not laps. For
  // a heat the live feed never caught: create the heat, then add its drawn pilots here.
  router.post(
    "/api/heats/:id/pilots",
    byId("heat", (heatId, body) => raceStore.addPilotsToHeat(heatId, Array.isArray(body.pilotIds) ? body.pilotIds : []))
  );

  router
    .route("/api/heats/:id")
    .get(getById({ get: raceStore.getHeat, list: listHandler, notFound: "Race not found" }))
    .put(byId("heat", (heatId, body) => raceStore.updateHeat(heatId, body)))
    .delete(
      byId("heat", (heatId) => {
        // Deleting a heat has no audit trail otherwise -- unlike a result version, there is no
        // row left behind saying it happened. One line here is the only way a heat that
        // goes missing can later be traced to "somebody deleted it" versus anything else.
        const existing = raceStore.getHeat(heatId);
        if (existing) {
          console.warn(
            `[heats] deleting heat ${existing.id} ("${existing.label || existing.raceName || "?"}", ` +
              `${existing.roundName || "no round"}, session ${existing.sessionId}) -- ` +
              `${existing.pilotCount ?? 0} pilot(s), ${existing.lapCount ?? 0} lap(s)`
          );
        }
        raceStore.deleteHeat(heatId);
        return { success: true };
      })
    );

  return router;
};
