"use strict";

const express = require("express");
const { byId } = require("./shared");

// /api/sessions: making a session the active one. Sessions are made, named and taken out on the
// Format page, through the format's edits (formatService.js).
module.exports = function createSessionsRouter(deps) {
  // Activating changes the active session, and its running order, which race control stages from
  // and the overlays' title block, standings and next heat read: syncDatabaseState tells them all,
  // race control included.
  const { raceStore, syncDatabaseState } = deps;
  const router = express.Router();
  router.use("/api/sessions", express.json({ limit: "20mb" }));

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

  return router;
};
