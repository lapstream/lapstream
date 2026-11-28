"use strict";

const express = require("express");
const { createImageUploadHandler } = require("./imageFiles");
const { getById, byId, ok, fail } = require("./shared");

// /api/teams — ported from legacyRoutes.js (Phase 1.2).
module.exports = function createTeamsRouter(deps) {
  const { raceStore, teamLogoDir } = deps;
  const router = express.Router();
  router.use("/api/teams", express.json({ limit: "20mb" }));

  router.post(
    "/api/teams/:id/logo",
    createImageUploadHandler({
      kind: "team",
      dir: teamLogoDir,
      exists: (id) => Boolean(raceStore.getTeam(id)),
      onSaved: (id, ext) => raceStore.updateTeam(id, { logoExt: ext }),
    })
  );

  function listHandler(req, res) {
    try {
      const data = raceStore.listTeams();
      ok(res, data);
    } catch (error) {
      fail(res, error, 500, "INTERNAL_ERROR");
    }
  }

  router
    .route("/api/teams")
    .get(listHandler)
    .post((req, res) => {
      try {
        const created = raceStore.createTeam(req.body || {});
        ok(res, created);
      } catch (error) {
        fail(res, error, 500, "INTERNAL_ERROR");
      }
    });

  router
    .route("/api/teams/:id")
    .get(getById({ get: raceStore.getTeam, list: listHandler, notFound: "Team not found" }))
    .put(byId("team", (id, body) => raceStore.updateTeam(id, body)));

  return router;
};
