"use strict";

const express = require("express");
const { FormatError } = require("../services/formatError");
const { createEntrantsService } = require("../services/entrants");
const { NUMERIC_ID, ok, fail } = require("./shared");

// /api/events/:eventId/entrants -- who is entered in an event, with the disciplines they fly in and their class
// (docs/ideas/entrants.md). Read it, or change it; a change answers with the list as it now is.
module.exports = function createEntrantsRouter({ raceStore, formatService, resultsLock, syncDatabaseState }) {
  const entrantsService = createEntrantsService({ raceStore, formatService });
  const router = express.Router();
  router.use("/api/events/:eventId/entrants", express.json());

  // Answers `fn(eventId, body)` and then the event's entrants.
  const answering = (fn) => (req, res) => {
    try {
      if (!NUMERIC_ID.test(String(req.params.eventId))) throw new FormatError("Missing event id");
      const eventId = Number(req.params.eventId);
      if (!raceStore.getEvent(eventId)) throw new FormatError("Event not found", 404, "NOT_FOUND");
      fn(eventId, req.body || {});
      ok(res, entrantsService.view(eventId));
    } catch (error) {
      fail(res, error);
    }
  };

  // The class names to offer for a pilot's usual class.
  router.get("/api/class-names", (req, res) => ok(res, raceStore.listClassNames()));

  router.get("/api/events/:eventId/entrants", answering(() => {}));

  router.patch(
    "/api/events/:eventId/entrants",
    answering((eventId, body) => {
      // A pilot's class can move them between finals, so locked results hold here as for the format.
      resultsLock.guarded(eventId, () => entrantsService.change(eventId, body));
      syncDatabaseState();
    })
  );

  return router;
};
