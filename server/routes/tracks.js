"use strict";

const express = require("express");
const { copyImage, createImageUploadHandler, sameImage, sendImage } = require("./imageFiles");
const { byId, fail, getById } = require("./shared");
const { normalizeTrackAspect } = require("../services/trackShape");

// /api/events/:id/track: an event's track, drawn on its Track page (docs/design/track-page.md). The active event's track is on the feed as
// `event.track`, so a change to it republishes the event.
module.exports = function createTracksRouter(deps) {
  const { raceStore, syncEventState, trackLayoutDir, savedTrackLayoutDir } = deps;
  const router = express.Router();
  router.use("/api/events/:id/track", express.json({ limit: "20mb" }));

  // Republishes the event when it is the active one, whose track the overlay draws.
  const republish = (id) => {
    if (id === raceStore.resolveEventId()) syncEventState(raceStore.getEvent(id));
  };

  // The saved track this one was last saved as or copied from, `{ id, name, changed }`, `changed` since then, or null.
  const savedAs = (id) => {
    const saved = raceStore.savedTrackOf(id);
    return saved && { id: saved.id, name: saved.name, changed: !saved.same || !sameImage(trackLayoutDir(), id, savedTrackLayoutDir(), saved.id) };
  };

  // What the Track page edits: the course (server/shared/trackLine.mjs), the drawing area's aspect (null until
  // a layout or a first save sets it) and its real size (null until someone gives it), whether a layout image is
  // stored, the ids of the timing points races have been timed at, and the saved track it is kept as. With them the
  // `points` of the line it makes.
  const trackView = (id) => {
    if (!raceStore.getEvent(id)) return null;
    const track = raceStore.getEventTrack(id);
    return {
      course: track?.course || [],
      obstacles: track?.obstacles || [],
      loneTimingPoints: track?.loneTimingPoints || [],
      points: track?.points || [],
      aspect: track?.aspect ?? null,
      size: track?.size ?? null,
      layout: Boolean(track?.layoutExt),
      timedPoints: raceStore.timedPointIds(id),
      savedAs: savedAs(id),
    };
  };

  router
    .route("/api/events/:id/track")
    .get(getById({ get: trackView, list: (req, res) => fail(res, "Missing event id"), notFound: "Event not found" }))
    .put(
      byId("event", (id, body) => {
        raceStore.saveEventTrack(id, body);
        republish(id);
        return trackView(id);
      })
    );

  const uploadLayout = createImageUploadHandler({
    kind: "event",
    dir: trackLayoutDir,
    exists: (id) => Boolean(raceStore.getEvent(id)),
    onSaved: (id, ext, body) => {
      raceStore.setEventTrackLayout(id, ext, body.aspect);
      republish(id);
    },
  });

  router
    .route("/api/events/:id/track/layout")
    .get((req, res) => sendImage(trackLayoutDir(), req.params.id, res))
    // `{ imageData, aspect }`: the aspect is checked before the file is written, so a bad one
    // leaves the stored layout as it was.
    .post((req, res) => {
      try {
        normalizeTrackAspect(req.body?.aspect);
      } catch (error) {
        fail(res, error);
        return;
      }
      uploadLayout(req, res);
    });

  // `{ savedTrackId }` or `{ eventId }`: the event's track becomes a copy of that saved one, or of that event's, its
  // layout image too.
  router.post(
    "/api/events/:id/track/copy",
    byId("event", (id, body) => {
      const [savedTrackId, from] = [Number(body.savedTrackId), Number(body.eventId)];
      if (!savedTrackId && !from) throw new Error("Say which track to copy.");
      if (from === id) throw new Error("That is this event's own track.");
      raceStore.copyTrack(id, { savedTrackId, from });
      copyImage(savedTrackId ? savedTrackLayoutDir() : trackLayoutDir(), savedTrackId || from, id, trackLayoutDir());
      republish(id);
      return trackView(id);
    })
  );

  return router;
};
