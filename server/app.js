"use strict";

const express = require("express");
const { createAccessGate } = require("./routes/access");
const setBrowserHeaders = require("./browserHeaders");

// Builds the Express app. `deps` carries everything the still-being-migrated legacy
// handler needs (see legacyRoutes.js); router modules ported in later steps are mounted
// here too, above the legacy fallback, and removed from legacyRoutes.js in the same change.
module.exports = function createApp(deps) {
  const app = express();

  // The pages' server passes /api on from this computer, saying who asked (server/staticServer.js), which
  // makes `req.ip` that device. Only this computer is believed about it.
  app.set("trust proxy", "loopback");

  // No CORS: the pages call the API on their own origin, which passes /api through
  // (server/staticServer.js, Vite's proxy), so no other site's page may read the API's
  // answers or send it JSON.
  //
  // Each router applies express.json({ limit: "20mb" }) itself, scoped to its own
  // path(s), rather than one global instance here — kept from the Phase 1 strangler-fig
  // period (where a global parser would've consumed the body stream before the
  // not-yet-ported legacy handler's own manual req.on("data"/"end") read could run) and
  // left as-is now that legacyRoutes.js is gone, since it already works and is no less
  // correct than a single global instance.

  setBrowserHeaders(app);

  // Ahead of the routes, so each one below answers only a caller whose sign-in reaches it.
  app.use(createAccessGate(deps));
  app.use(require("./routes/auth")(deps));
  app.use(require("./routes/health")(deps));
  app.use(require("./routes/feed")(deps));
  app.use(require("./routes/settings")(deps));
  app.use(require("./routes/sessions")(deps));
  app.use(require("./routes/heats")(deps));
  app.use(require("./routes/formats")(deps));
  app.use(require("./routes/formatTemplates")(deps));
  app.use(require("./routes/entrants")(deps));
  app.use(require("./routes/raceResults")(deps));
  app.use(require("./routes/events")(deps));
  app.use(require("./routes/demo")(deps));
  app.use(require("./routes/tracks")(deps));
  app.use(require("./routes/savedTracks")(deps));
  app.use(require("./routes/lights")(deps));
  app.use(require("./routes/branding")(deps));
  app.use(require("./routes/teams")(deps));
  app.use(require("./routes/pilots")(deps));
  app.use(require("./routes/categories")(deps));
  app.use(require("./routes/pilotAliases")(deps));
  app.use(require("./routes/judging")(deps));
  app.use(require("./routes/penalties")(deps));
  app.use(require("./routes/recordings")(deps));
  app.use(require("./routes/media")(deps));
  app.use(require("./routes/speech")(deps));
  app.use(require("./routes/raceControl")(deps));
  app.use(require("./routes/yourTimers")(deps));
  app.use(require("./routes/timerProfiles")(deps));
  app.use(require("./routes/customThresholds")(deps));
  app.use(require("./routes/scoringAgain")(deps));
  app.use(require("./routes/readiness")(deps));
  app.use(require("./routes/eventProgress")(deps));
  app.use(require("./routes/latestRelease")());
  app.use(require("./routes/appLog")());

  // Catch-all 404 — the original hand-rolled server had no equivalent, so unmatched
  // requests would hang until the client gave up; this fixes that.
  app.use((req, res) => {
    res.status(404).json({ data: null, error: { message: "Not found", code: "NOT_FOUND" } });
  });

  // Final error handler — catches anything a route handler throws/rejects that it didn't
  // already catch itself, in the same { data, error } envelope shape used everywhere else.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    res.status(500).json({ data: null, error: { message: err?.message || "Internal error", code: "INTERNAL_ERROR" } });
  });

  return app;
};
