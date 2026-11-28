"use strict";

const express = require("express");
const { ok, fail, byId } = require("./shared");

// Penalties (docs/design/judging-penalties.md): each event's list to pick from, and the
// penalties decided in a race. Upholding a flag with one is POST /api/judging/flags/:id/penalty,
// beside the flags.
module.exports = function createPenaltiesRouter(deps) {
  const { raceStore, syncJudgingQueue, broadcastNormalized, republishScores } = deps;
  const router = express.Router();
  router.use(["/api/events", "/api/penalty-types", "/api/penalties"], express.json({ limit: "20mb" }));

  // A penalty changing reopens or closes its flag, which the head judge's queue and the
  // overlays' under-review marker show, and changes a judged race's figures.
  const republish = () => {
    syncJudgingQueue(raceStore.resolveEventId());
    broadcastNormalized();
    republishScores?.();
  };

  router
    .route("/api/events/:id/penalty-types")
    .get(byId("event", (eventId) => raceStore.listPenaltyTypes(eventId)))
    .post(byId("event", (eventId, body) => raceStore.createPenaltyType(eventId, body)));

  router
    .route("/api/penalty-types/:id")
    .put(byId("penalty", (id, body) => raceStore.updatePenaltyType(id, body)))
    .delete(byId("penalty", (id) => raceStore.deletePenaltyType(id)));

  // A race's penalties, withdrawn ones included.
  router.get("/api/penalties", (req, res) => {
    try {
      const heatId = Number(req.query.heatId);
      if (!Number.isInteger(heatId)) throw new Error("Say which race: ?heatId=");
      ok(res, raceStore.listPenalties(heatId));
    } catch (error) {
      fail(res, error);
    }
  });

  router.post(
    "/api/penalties/:id/withdraw",
    byId("penalty", (id) => {
      const data = raceStore.withdrawPenalty(id);
      republish();
      return data;
    })
  );

  router.post(
    "/api/penalties/:id/entered",
    byId("penalty", (id, body) => raceStore.setPenaltyEntered(id, body.entered !== false))
  );

  return router;
};
