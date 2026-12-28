"use strict";

const express = require("express");
const { copyImage, removeImages } = require("./imageFiles");
const { NUMERIC_ID, byId, fail, ok } = require("./shared");

// /api/saved-tracks: the tracks saved by name, for any event to take a copy of (docs/design/track-page.md, 10),
// which it does at /api/events/:id/track/saved. Admin only: no line in access.js.
module.exports = function createSavedTracksRouter({ raceStore, trackLayoutDir, savedTrackLayoutDir }) {
  const router = express.Router();
  router.use("/api/saved-tracks", express.json());

  // Each change answers with the list as it now stands.
  const tracks = () => ({ tracks: raceStore.listSavedTracks() });

  router
    .route("/api/saved-tracks")
    .get((req, res) => ok(res, raceStore.listSavedTracks()))
    // `{ eventId, name, replace }` saves that event's track.
    .post((req, res) => {
      try {
        const { eventId, name, replace } = req.body || {};
        if (!NUMERIC_ID.test(String(eventId))) throw new Error("Say which event's track to save.");
        const id = raceStore.saveTrackAs(Number(eventId), name, { replace: replace === true });
        copyImage(trackLayoutDir(), Number(eventId), id, savedTrackLayoutDir());
        ok(res, { id, ...tracks() });
      } catch (error) {
        fail(res, error);
      }
    });

  router
    .route("/api/saved-tracks/:id")
    .put(
      byId("saved track", (id, { name }) => {
        raceStore.renameSavedTrack(id, name);
        return tracks();
      })
    )
    .delete(
      byId("saved track", (id) => {
        raceStore.deleteSavedTrack(id);
        removeImages(savedTrackLayoutDir(), id);
        return tracks();
      })
    );

  return router;
};
