"use strict";

const express = require("express");
const { NUMERIC_ID, ok, fail } = require("./shared");

// A result typed in by hand, as official-result entries. Body:
// { results: [{ pilotId, laps: [seconds | null, ...], didNotStart? }] } in finishing order,
// where a null lap is a credited lap with no time.
function typedEntries(body) {
  const rows = Array.isArray(body.results) ? body.results : null;
  if (!rows) throw new Error("results must be a list");
  return rows.map((row, idx) => {
    if (!row?.pilotId) throw new Error(`Row ${idx + 1} has no pilot`);
    const laps = Array.isArray(row.laps) ? row.laps : [];
    laps.forEach((lap) => {
      if (lap !== null && !(Number.isFinite(Number(lap)) && Number(lap) > 0)) {
        throw new Error(`Row ${idx + 1} has a lap time that is not a positive number: ${lap}`);
      }
    });
    return {
      pilotId: Number(row.pilotId),
      position: idx + 1,
      didNotStart: row.didNotStart === true,
      laps: laps.map((lap, lapIdx) => ({ lapNumber: lapIdx + 1, lapTime: lap === null ? null : Number(lap) })),
    };
  });
}

// The other way: what a race shows now (raceStore currentEntries) as the body PUT takes, so
// a result typed in from it changes only what was edited, credited laps included. Pilots are in
// the order the source placed them. A row matched to nobody is left out, since a typed-in
// result names only pilots of ours; the version it came from keeps it.
function typedCopy(entries) {
  const place = (entry) => entry.position ?? Number.MAX_SAFE_INTEGER;
  return {
    results: entries
      .filter((entry) => entry.pilotId)
      .sort((a, b) => place(a) - place(b))
      .map((entry) => ({
        pilotId: entry.pilotId,
        laps: entry.laps.map((lap) => lap.lapTime ?? null),
        didNotStart: Boolean(entry.didNotStart),
      })),
  };
}

// /api/heats/:id/result -- a race's saved result (raceStore/official.js): typed in, put back on
// the timing feed, a pilot marked as not starting, an earlier version restored. Every change
// saves a new version, so what the race had before stays in its history.
module.exports = function createRaceResultsRouter(deps) {
  const { raceStore, publishStandings } = deps;
  const router = express.Router();
  const base = "/api/heats/:id/result";
  router.use(base, express.json({ limit: "20mb" }));

  // The race in the URL.
  function raceFrom(req) {
    if (!NUMERIC_ID.test(String(req.params.id))) throw new Error("Missing race id");
    const heatId = Number(req.params.id);
    if (!raceStore.getHeat(heatId)) throw Object.assign(new Error("Race not found"), { status: 404, code: "NOT_FOUND" });
    return heatId;
  }

  // A change to the race's result, with the boards republished after it.
  const change = (act) => (req, res) => {
    try {
      const data = act(raceFrom(req), req.body || {});
      try {
        publishStandings?.();
      } catch {
        /* the board refreshes on the next tick regardless */
      }
      ok(res, data);
    } catch (error) {
      fail(res, error);
    }
  };

  // The copy a typed-in result starts from.
  router.get(`${base}/copy`, (req, res) => {
    try {
      ok(res, typedCopy(raceStore.currentEntries(raceFrom(req))));
    } catch (error) {
      fail(res, error);
    }
  });

  router.put(
    base,
    change((heatId, body) => raceStore.saveResultVersion(heatId, { source: "manual", entries: typedEntries(body) }))
  );
  // Score the race from its feed record again.
  router.post(`${base}/use-feed`, change((heatId) => raceStore.useTimingFeed(heatId)));
  // Mark a pilot as not starting, or not. Body: { pilotId, didNotStart }.
  router.post(
    `${base}/dns`,
    change((heatId, body) => raceStore.setDidNotStart(heatId, Number(body.pilotId), body.didNotStart !== false))
  );
  // Make an earlier version current again. Body: { versionId }.
  router.post(
    `${base}/restore`,
    change((heatId, body) => raceStore.restoreResultVersion(heatId, Number(body.versionId)))
  );

  return router;
};
