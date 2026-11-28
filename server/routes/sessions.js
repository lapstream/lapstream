"use strict";

const express = require("express");
const { getById, byId, ok, fail } = require("./shared");

// /api/sessions — ported from legacyRoutes.js (Phase 1.2).
module.exports = function createSessionsRouter(deps) {
  // Every write here can change the active session, or its running order, which race control
  // stages from and the overlays' title block, standings and next heat read: syncDatabaseState
  // tells them all, race control included.
  const { raceStore, syncDatabaseState } = deps;
  const router = express.Router();
  router.use("/api/sessions", express.json({ limit: "20mb" }));

  function listHandler(req, res) {
    try {
      const eventId = req.query.eventId;
      const data = raceStore.listSessions(eventId ? Number(eventId) : null);
      ok(res, data);
    } catch (error) {
      fail(res, error, 500, "INTERNAL_ERROR");
    }
  }

  router
    .route("/api/sessions")
    .get(listHandler)
    .post((req, res) => {
      try {
        const payload = req.body || {};
        const data = raceStore.createSession(payload.eventId, payload);
        syncDatabaseState();
        ok(res, data);
      } catch (error) {
        fail(res, error);
      }
    });

  // Make a session the active one for its event (deactivating the event's others),
  // mirroring POST /api/events/:id/activate.
  router.post(
    "/api/sessions/:id/activate",
    byId("session", (id) => {
      const data = raceStore.setActiveSession(id);
      syncDatabaseState();
      return data;
    })
  );

  // Express 5's path-to-regexp no longer supports inline per-param regex constraints
  // (e.g. the old Express-4-style ":id(\\d+)"), so numeric-ness is validated by hand here
  // instead, replicating the original /^\/api\/sessions\/(\d+)$/ match exactly: GET with a
  // non-numeric id falls through to the list (original behavior); PUT/DELETE with a
  // non-numeric id throws "Missing session id" (400).
  router
    .route("/api/sessions/:id")
    .get(getById({ get: raceStore.getSession, list: listHandler, notFound: "Session not found" }))
    .put(
      byId("session", (id, body) => {
        const data = raceStore.updateSession(id, body);
        syncDatabaseState();
        return data;
      })
    )
    .delete(
      byId("session", (id) => {
        raceStore.deleteSession(id);
        syncDatabaseState();
        return { success: true };
      })
    );

  return router;
};
