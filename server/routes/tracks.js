"use strict";

const express = require("express");
const { copyImage, decodeImageData, removeImages, sendImage, storeImage } = require("./imageFiles");
const { byId, fail, ok } = require("./shared");
const { refusal } = require("../services/raceStore/namedTable");

// What the Track page reads, by the track's id (`trackView`) and by an event's (`eventsTrack`, null where it uses none).
function trackViews(raceStore) {
  // Its name, its course (server/shared/trackLine.mjs) with the `points` of the line it makes, the drawing area's aspect,
  // its real size (null until someone gives it), and whether a layout image is stored. With them the ids of the timing
  // points races have been timed at, the events that use it or have flown it (raceStore's trackEvents), and the name Save
  // as starts from.
  const viewOf = (track) => {
    const { timingPoints: _, layoutExt, ...rest } = track;
    return { ...rest, layout: Boolean(layoutExt), timedPoints: raceStore.timedPointIds(track.id), events: raceStore.trackEvents(track.id), nextName: raceStore.freeTrackName(track.name) };
  };
  const trackOf = (id) => {
    const track = raceStore.getTrack(id);
    if (!track) throw refusal("That track doesn't exist.", 404, "NOT_FOUND");
    return track;
  };
  const trackView = (id) => viewOf(trackOf(id));
  const eventsTrack = (eventId) => {
    if (!raceStore.getEvent(eventId)) throw refusal("Event not found", 404, "NOT_FOUND");
    const track = raceStore.getEventTrack(eventId);
    return track && viewOf(track);
  };
  return { trackOf, trackView, eventsTrack };
}

// /api/tracks: every track (docs/design/track-page.md, 18), and /api/events/:id/track the one an event uses. The active
// event's is on the feed as `event.track`, so a change to it republishes the event. Admin only: no line in access.js.
module.exports = function createTracksRouter({ raceStore, trackLibrary, syncEventState, layoutImageDir }) {
  const router = express.Router();
  router.use("/api/tracks", express.json({ limit: "20mb" }));

  // Republishes the active event, whose track the overlays draw, when that is one of `events`.
  const republish = (events) => {
    const active = events.find(({ isActive }) => isActive);
    if (active) syncEventState(raceStore.getEvent(active.id));
  };

  const { trackOf, trackView, eventsTrack } = trackViews(raceStore);

  router
    .route("/api/tracks")
    .get(async (req, res) => {
      try {
        ok(res, await trackLibrary.list());
      } catch (error) {
        fail(res, error, 500, "INTERNAL_ERROR");
      }
    })
    // A new track: `{ name, course, obstacles, loneTimingPoints, aspect, size }`, for the events whose ids are in
    // `useAt` to use from now on. `imageData` is its layout image, or else it has a copy of the one on the track `from`.
    .post((req, res) => {
      try {
        const { name, from = null, imageData, useAt = [], ...drawing } = req.body ?? {};
        if (!Array.isArray(useAt)) throw new Error("useAt is a list of events");
        const image = imageData && decodeImageData(imageData);
        const layoutExt = image ? image.ext : from && trackOf(from).layoutExt;
        const id = raceStore.createTrack(name, drawing, { layoutExt, useAt });
        if (image) storeImage(layoutImageDir(), id, image.ext, image.buffer);
        else if (layoutExt) copyImage(layoutImageDir(), from, id);
        const view = trackView(id);
        republish(view.events);
        ok(res, view);
      } catch (error) {
        fail(res, error);
      }
    });

  router
    .route("/api/tracks/:id")
    .get(byId("track", trackView))
    // Saves over the track, for every event with it. Without `imageData` it keeps its layout image.
    .put(
      byId("track", (id, { imageData, ...drawing }) => {
        const image = imageData && decodeImageData(imageData);
        raceStore.saveTrack(id, drawing, { layoutExt: image?.ext });
        if (image) storeImage(layoutImageDir(), id, image.ext, image.buffer);
        const view = trackView(id);
        republish(view.events.filter(({ usesIt }) => usesIt));
        return view;
      })
    )
    .delete(
      byId("track", (id) => {
        raceStore.deleteTrack(id);
        removeImages(layoutImageDir(), id);
        return { id };
      })
    );

  router.put(
    "/api/tracks/:id/name",
    byId("track", (id, { name }) => {
      raceStore.renameTrack(id, name);
      return { id };
    })
  );

  router.get("/api/tracks/:id/layout", (req, res) => sendImage(layoutImageDir(), req.params.id, res));

  router.use("/api/events/:id/track", express.json());
  router
    .route("/api/events/:id/track")
    .get(byId("event", eventsTrack))
    // `{ trackId }`: the event uses that track from now on.
    .put(
      byId("event", (id, { trackId }) => {
        raceStore.useTrack(id, Number(trackId));
        const view = eventsTrack(id);
        republish(view.events.filter((event) => event.id === id));
        return view;
      })
    );

  return router;
};
