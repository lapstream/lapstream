"use strict";

const express = require("express");
const { NUMERIC_ID, ok, fail } = require("./shared");

// /api/heats: a race's results. The routes that act on a race in the format (its slot, Not a
// race, the places it can go) are the format's (formats.js), and its saved result's
// (raceResults.js).
module.exports = function createHeatsRouter(deps) {
  const { raceStore } = deps;
  const router = express.Router();
  router.use("/api/heats", express.json({ limit: "20mb" }));

  // The race's results, lap by lap, in finishing order, and what the race is called: Race
  // control's results for a race that ran, and Judging's decision panel.
  router.get("/api/heats/:id/results", (req, res) => {
    try {
      if (!NUMERIC_ID.test(req.params.id)) throw new Error("Missing race id");
      const data = raceStore.getHeatResults(Number(req.params.id));
      if (!data) {
        fail(res, "Race not found", 404, "NOT_FOUND");
        return;
      }
      ok(res, { ...data, heat: { ...data.heat, name: raceStore.nameOfRace(data.heat.id).name } });
    } catch (error) {
      fail(res, error);
    }
  });

  return router;
};
