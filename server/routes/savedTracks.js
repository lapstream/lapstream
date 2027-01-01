"use strict";

const express = require("express");
const { copyImage, removeImages } = require("./imageFiles");
const { NUMERIC_ID, byId, fail, ok } = require("./shared");

// /api/tracks lists every track, and /api/saved-tracks changes those saved by name (docs/design/track-page.md, 10). An
// event takes a copy of either at /api/events/:id/track/copy. Admin only: no line in access.js.
module.exports = function createSavedTracksRouter({ raceStore, trackLibrary, trackLayoutDir, savedTrackLayoutDir }) {
  const router = express.Router();
  router.use("/api/saved-tracks", express.json());

  router.get("/api/tracks", async (req, res) => {
    try {
      ok(res, await trackLibrary.list());
    } catch (error) {
      fail(res, error, 500, "INTERNAL_ERROR");
    }
  });

  // `{ eventId, name, replace }` saves that event's track.
  router.post("/api/saved-tracks", (req, res) => {
    try {
      const { eventId, name, replace } = req.body || {};
      if (!NUMERIC_ID.test(String(eventId))) throw new Error("Say which event's track to save.");
      const id = raceStore.saveTrackAs(Number(eventId), name, { replace: replace === true });
      copyImage(trackLayoutDir(), Number(eventId), id, savedTrackLayoutDir());
      ok(res, { id });
    } catch (error) {
      fail(res, error);
    }
  });

  router
    .route("/api/saved-tracks/:id")
    .put(
      byId("saved track", (id, { name }) => {
        raceStore.renameSavedTrack(id, name);
        return { id };
      })
    )
    .delete(
      byId("saved track", (id) => {
        raceStore.deleteSavedTrack(id);
        removeImages(savedTrackLayoutDir(), id);
        return { id };
      })
    );

  return router;
};
