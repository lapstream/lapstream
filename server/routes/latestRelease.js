"use strict";

const express = require("express");
const { ok } = require("./shared");
const { realClock } = require("../services/clock");
const { createLatestRelease } = require("../services/latestRelease");

// GET /api/latest-release: Lapstream's latest release on GitHub, or null while it isn't known, for the pages to
// say when it is newer than they are. Admin only: no line in access.js, as only an admin can install it.
module.exports = function createLatestReleaseRouter() {
  const router = express.Router();
  const latestRelease = createLatestRelease({ clock: realClock });
  router.get("/api/latest-release", async (req, res) => ok(res, await latestRelease.read()));
  return router;
};
