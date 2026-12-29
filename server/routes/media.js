"use strict";

const fs = require("fs");
const path = require("path");
const express = require("express");
const { fail } = require("./shared");
const { sendImage } = require("./imageFiles");

const notFound = (res) =>
  fail(res, "Not found", 404, "NOT_FOUND");

// /media/* — ported from legacyRoutes.js (Phase 1.2), the last group.
module.exports = function createMediaRouter(deps) {
  const { headshotDir, teamLogoDir, eventLogoDir, sponsorLogoDir, eventSceneDir, overlayCssDir, raceRecordingDir } = deps;
  const router = express.Router();

  router.get("/media/headshot", (req, res) => sendImage(headshotDir(), req.query.id, res));
  router.get("/media/teamLogo", (req, res) => sendImage(teamLogoDir(), req.query.id, res));
  router.get("/media/eventLogo", (req, res) => sendImage(eventLogoDir(), req.query.id, res));
  router.get("/media/sponsorLogo", (req, res) => sendImage(sponsorLogoDir(), req.query.id, res));
  router.get("/media/eventScene", (req, res) => sendImage(eventSceneDir(), req.query.id, res));

  router.get("/media/overlayCss", (req, res) => {
    const key = req.query.key;
    const sanitized = typeof key === "string" ? key.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") : "";
    if (!sanitized) {
      notFound(res);
      return;
    }
    const file = path.join(overlayCssDir(), `overlays-${sanitized}.css`);
    if (!fs.existsSync(file)) {
      notFound(res);
      return;
    }
    res.writeHead(200, {
      "Content-Type": "text/css",
      "Cache-Control": "no-cache, no-store, must-revalidate",
    });
    fs.createReadStream(file).pipe(res);
  });

  // Range-aware (needed for <video> seeking) via res.sendFile, same approach the old
  // per-incident clip route used. Recording filenames are human-composed
  // (timestamp + sanitized event/heat text, see raceRecording.js's buildFileName) rather
  // than a bare numeric id, so ":fileName" is validated against the same character set the
  // sanitizer restricts filenames to -- no "." or "/" can appear other than the trailing
  // ".mp4", so there's no path-traversal surface from event/heat names.
  router.get("/media/race-recordings/:eventId/:fileName", (req, res, next) => {
    const eventId = Number(req.params.eventId);
    const fileNameOk = /^[A-Za-z0-9_-]+\.mp4$/.test(req.params.fileName);
    if (!/^\d+$/.test(req.params.eventId) || !Number.isFinite(eventId) || !fileNameOk) {
      notFound(res);
      return;
    }
    const dir = raceRecordingDir(eventId);
    const file = path.join(dir, req.params.fileName);
    if (!fs.existsSync(file)) {
      notFound(res);
      return;
    }
    // Named within `root`, as sendFile answers 404 for a full path with a dot-folder in it, and the
    // packaged app's data is in ~/.config on Linux.
    res.sendFile(req.params.fileName, { root: dir }, (err) => {
      if (err && !res.headersSent) next(err);
    });
  });

  return router;
};
