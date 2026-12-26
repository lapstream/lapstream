"use strict";

const fs = require("fs");
const path = require("path");
const express = require("express");
const { copyImage, removeImages } = require("./imageFiles");
const { copyBrandingImages, removeBrandingImages } = require("./branding");
const { getById, byId, ok, fail } = require("./shared");
const { refuseWhileTiming } = require("../services/settingsBox");

// /api/events (+ /api/events/:id/overlay-css) — ported from legacyRoutes.js (Phase 1.2).
// Route registration order matters: the exact "/api/events/active" path is registered
// before the generic "/api/events/:id" route so it wins precedence, matching the original
// code's explicit "check /active first" branch order.
module.exports = function createEventsRouter(deps) {
  const { raceStore, resultsLock, scoringAgain, syncDatabaseState, settingsBox, overlayCssDir, trackLayoutDir } = deps;
  const router = express.Router();

  // --- /api/events/:id/overlay-css --------------------------------------------------
  router.all("/api/events/:id/overlay-css", express.json({ limit: "20mb" }), (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) {
      res.status(400).json({ error: "Invalid event id" });
      return;
    }

    if (req.method === "GET") {
      const dir = overlayCssDir();
      const file = path.join(dir, `overlays-${id}.css`);
      let css = "";
      if (fs.existsSync(file)) {
        try {
          css = fs.readFileSync(file, "utf8");
        } catch (err) {
          res.status(500).json({ error: "Failed to read override CSS" });
          return;
        }
      }
      ok(res, { css });
      return;
    }

    if (req.method === "PUT") {
      try {
        const payload = req.body || {};
        const css = typeof payload.css === "string" ? payload.css : "";
        const dir = overlayCssDir();
        const file = path.join(dir, `overlays-${id}.css`);
        if (css.trim().length === 0) {
          if (fs.existsSync(file)) fs.unlinkSync(file);
        } else {
          fs.writeFileSync(file, css, "utf8");
        }
        ok(res, { saved: true });
      } catch (error) {
        res.status(400).json({ error: error.message || "Failed to save CSS" });
      }
      return;
    }

    res.status(405).json({ error: "Method not allowed" });
  });

  // --- /api/events -------------------------------------------------------------------
  router.use("/api/events", express.json({ limit: "20mb" }));

  // Which event is active stays as it is while the timing runs or is paused: each event keeps its own
  // timers, and the source files its races under the active one.
  function keepActiveEvent(changes) {
    if (changes) refuseWhileTiming(settingsBox.current, "the active event can't change");
  }

  function listHandler(req, res) {
    try {
      const data = raceStore.listEvents();
      ok(res, data);
    } catch (error) {
      fail(res, error, 500, "INTERNAL_ERROR");
    }
  }

  router.get("/api/events/active", (req, res) => {
    try {
      const data = raceStore.getActiveEvent();
      ok(res, data);
    } catch (error) {
      fail(res, error, 500, "INTERNAL_ERROR");
    }
  });

  router
    .route("/api/events")
    .get(listHandler)
    .post((req, res) => {
      try {
        const payload = req.body || {};
        keepActiveEvent(payload.isActive === true);
        const data = raceStore.createEvent(payload);
        if (data?.isActive) syncDatabaseState();
        ok(res, data);
      } catch (error) {
        fail(res, error);
      }
    });

  router.post(
    "/api/events/:id/activate",
    byId("event", (id) => {
      keepActiveEvent(id !== raceStore.resolveEventId());
      const data = raceStore.setActiveEvent(id);
      if (data) syncDatabaseState();
      return data;
    })
  );

  // A copy of the event to set up another like it (raceStore.duplicateEvent), with its overlay
  // CSS, track layout image, logo and sponsors' logos.
  router.post(
    "/api/events/:id/duplicate",
    byId("event", (id) => {
      const copy = raceStore.duplicateEvent(id);
      const css = path.join(overlayCssDir(), `overlays-${id}.css`);
      if (fs.existsSync(css)) fs.copyFileSync(css, path.join(overlayCssDir(), `overlays-${copy.id}.css`));
      copyImage(trackLayoutDir(), id, copy.id);
      copyBrandingImages(deps, id, copy.id);
      return copy;
    })
  );

  router
    .route("/api/events/:id")
    .get(getById({ get: raceStore.getEvent, list: listHandler, notFound: "Event not found" }))
    .put(
      byId("event", (id, body) => {
        keepActiveEvent(typeof body.isActive === "boolean" && body.isActive !== (id === raceStore.resolveEventId()));
        // `rulesChanged` as a change to the format answers it, and refused as one is where results are
        // locked (routes/formats.js).
        const { answer: data, groups } = resultsLock.guarded(id, () => scoringAgain.watching(id, () => raceStore.updateEvent(id, body)));
        if (data?.isActive) syncDatabaseState();
        return data && { ...data, rulesChanged: groups };
      })
    )
    .delete(
      byId("event", (id) => {
        // The running source files its races under the active event, and race control holds one
        // of its races staged or under way, which would be left writing to rows that are gone.
        const active = Boolean(raceStore.getEvent(id)?.isActive);
        if (active) refuseWhileTiming(settingsBox.current, "the active event can't be deleted");
        const sponsors = raceStore.listSponsors(id);
        raceStore.deleteEvent(id);
        // Its track map's, logo's and sponsors' rows go with the event (a cascade); their files are
        // ours to remove.
        removeImages(trackLayoutDir(), id);
        removeBrandingImages(deps, id, sponsors);
        // No event is active now, which the overlays and the race bar show.
        if (active) syncDatabaseState();
        return { success: true };
      })
    );

  // An event's whole commentary log, oldest first, each line with the moment's values so a wrong
  // call can be traced. Admin only: no line in access.js.
  router.get(
    "/api/events/:id/commentary",
    byId("event", (id) => {
      if (!raceStore.getEvent(id)) throw new Error("Event not found");
      return raceStore.listCommentaryLines(id);
    })
  );

  return router;
};
