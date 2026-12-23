"use strict";

const express = require("express");
const { ok, fail, NUMERIC_ID } = require("./shared");

const listed = (text) => String(text).split(",").filter(Boolean);

// /api/events/:id/scoring-again: flown races scored again with their groups' rules as they are now
// (docs/design/scoring-again.md). Admin only, as no line in access.js opens it: it changes results.
module.exports = function createScoringAgainRouter({ raceStore, scoringAgain, syncDatabaseState }) {
  const router = express.Router();
  router.use("/api/events/:id/scoring-again", express.json());

  // Answers `work(eventId, req)` for an event there is.
  const forEvent = (work) => async (req, res) => {
    try {
      if (!NUMERIC_ID.test(req.params.id)) throw new Error("Missing event id");
      const eventId = Number(req.params.id);
      if (!raceStore.getEvent(eventId)) throw Object.assign(new Error("Event not found"), { status: 404, code: "NOT_FOUND" });
      ok(res, await work(eventId, req));
    } catch (error) {
      fail(res, error);
    }
  };

  // What it would change (scoringAgain.preview), for the races of `groups`, group ids with commas
  // between; the places that move, with only the `races` given scored again. Changes nothing.
  router.get(
    "/api/events/:id/scoring-again",
    forEvent((eventId, { query }) => scoringAgain.preview(eventId, listed(query.groups ?? ""), query.races === undefined ? null : listed(query.races).map(Number)))
  );

  // Whether one race would come out differently (scoringAgain.raceDiffers), for its own page.
  router.get(
    "/api/events/:id/scoring-again/:heatId",
    forEvent((eventId, { params }) => scoringAgain.raceDiffers(eventId, Number(params.heatId)))
  );

  // `{ races: [heatId] }` scored again, each a change of its own with an undo.
  router.post(
    "/api/events/:id/scoring-again",
    forEvent(async (eventId, { body, signedIn }) => {
      const races = body?.races;
      if (!Array.isArray(races) || !races.length || !races.every(Number.isInteger)) throw new Error("Say which races to score again.");
      const answer = await scoringAgain.score(eventId, races, signedIn?.name ?? null);
      // The boards, and any later race whose line-up follows these.
      syncDatabaseState();
      return answer;
    })
  );

  return router;
};
