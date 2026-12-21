"use strict";

const fs = require("fs");
const path = require("path");
const express = require("express");
const { createDemoEvent } = require("../services/demoEvent");
const { PILOTS, TEAMS, headshotFile } = require("../services/demoRoster");
const { pngSize, removeImages } = require("./imageFiles");
const { ok, fail } = require("./shared");
const { timerInWords } = require("../services/settings");

// The demo's images, drawn by e2e/renderDemoImages.js: the event's logo (Lapstream's), its
// sponsors' and teams' (with logos.json naming the event's and sponsors' files), its pilots'
// headshots, and its track's layout, which track.json traces.
const ASSETS = path.join(__dirname, "../assets");
const DEMO_LOGOS = path.join(ASSETS, "demo-logos");
const DEMO_HEADSHOTS = path.join(ASSETS, "demo-headshots");
const DEMO_TRACK = path.join(ASSETS, "demo-track");

// Writes `bytes` as id's image of type `ext` in `dir`, as an upload would.
function storeImage(dir, id, ext, bytes) {
  removeImages(dir, id, ext);
  fs.writeFileSync(path.join(dir, `${id}.${ext}`), bytes);
}

// Gives event `eventId` the demo's logo and sponsors, stored as an upload would be.
function giveDemoLogos({ raceStore, eventLogoDir, sponsorLogoDir }, eventId) {
  const { logo, sponsors } = JSON.parse(fs.readFileSync(path.join(DEMO_LOGOS, "logos.json"), "utf8"));
  const png = (file) => fs.readFileSync(path.join(DEMO_LOGOS, file));
  const logoPng = png(logo.file);
  raceStore.setEventLogo(eventId, pngSize(logoPng));
  fs.writeFileSync(path.join(eventLogoDir(), `${eventId}.png`), logoPng);
  sponsors.forEach(({ file, name }) => {
    const sponsorPng = png(file);
    const sponsor = raceStore.createSponsor(eventId, { name, ...pngSize(sponsorPng) });
    fs.writeFileSync(path.join(sponsorLogoDir(), `${sponsor.id}.png`), sponsorPng);
  });
}

// Gives the demo's pilots their headshots and its teams their logos, by roster order.
function giveDemoFaces({ raceStore, headshotDir, teamLogoDir }, { pilotIds, teamIds }) {
  pilotIds.forEach((id, i) => storeImage(headshotDir(), id, "png", fs.readFileSync(path.join(DEMO_HEADSHOTS, headshotFile(PILOTS[i].callsign)))));
  teamIds.forEach((id, i) => {
    storeImage(teamLogoDir(), id, "png", fs.readFileSync(path.join(DEMO_LOGOS, TEAMS[i].logo)));
    raceStore.updateTeam(id, { logoExt: "png" });
  });
}

// Gives event `eventId` the demo's track: its layout image and the racing line traced over it.
function giveDemoTrack({ raceStore, trackLayoutDir }, eventId) {
  const { file, aspect, points } = JSON.parse(fs.readFileSync(path.join(DEMO_TRACK, "track.json"), "utf8"));
  const ext = path.extname(file).slice(1);
  storeImage(trackLayoutDir(), eventId, ext, fs.readFileSync(path.join(DEMO_TRACK, file)));
  raceStore.setEventTrackLayout(eventId, ext, aspect);
  raceStore.saveEventTrack(eventId, { points, sectorTimers: [], aspect });
}

// The timing other than race control, in words for the sentence timingSwitch makes.
const SWITCHED_FROM = {
  "race-frame-file": "race frames from a file",
  "race-frame-url": "race frames from a URL",
  "race-frame-replay": "a replay of a recorded event",
  mock: "the mock race",
  rotorhazard: "RotorHazard",
};

// What the demo changes of the timing chosen in `current`, which it never does unasked
// (docs/design/timing-page.md, decision 9): null when it replaces no choice (nothing chosen, race
// control with no timer, or on the virtual LapRF already), else the sentence the admin agrees to.
function timingSwitch(current) {
  const [timer] = current.raceControlTimers;
  if (current.source === "none") return null;
  if (current.source === "race-control" && (!timer || timer.type === "virtual")) return null;
  if (current.source === "race-control") return `This switches the timing from ${timerInWords(timer)} to the virtual LapRF`;
  return `This switches the timing from ${SWITCHED_FROM[current.source] || current.source} to race control on the virtual LapRF`;
}

// What the demo would do to the timing in `current`: `refused`, why it can't now (a source running
// or paused, which nothing changes, as any change to it is refused), and `switches`, the sentence
// for a choice it would replace; each null when it doesn't apply.
function demoTiming(current) {
  if (!current.sourceEnabled) return { refused: null, switches: timingSwitch(current) };
  return { refused: `The timing source is ${current.sourcePaused ? "paused" : "running"}, so the demo can't switch it: stop it first`, switches: null };
}

// GET /api/demo: what the demo would do to the timing now, for the Dashboard to ask first. POST
// /api/demo: the Dashboard's "Try the demo". Makes the demo event (services/demoEvent.js) with its
// images, then starts race control on the virtual LapRF, which stages the demo's next race.
// Refused (409 SOURCE_RUNNING) while the GET says so, and (409 SWITCHES_TIMING) when it would replace
// a timing choice, until the body says `switchTiming`. Each timer's setup stays kept under it, for
// switching back. Admin only: no line in access.js.
module.exports = function createDemoRouter(deps) {
  const { raceStore, formatService, syncDatabaseState, settingsBox, writeSettings, applySettings } = deps;
  const router = express.Router();

  router.get("/api/demo", (req, res) => ok(res, demoTiming(settingsBox.current)));

  router.post("/api/demo", express.json(), async (req, res) => {
    try {
      const { refused, switches } = demoTiming(settingsBox.current);
      if (refused) throw Object.assign(new Error(refused), { status: 409, code: "SOURCE_RUNNING" });
      if (switches && req.body?.switchTiming !== true) throw Object.assign(new Error(switches), { status: 409, code: "SWITCHES_TIMING" });
      const { event, pilotIds, teamIds } = createDemoEvent({ raceStore, formatService });
      giveDemoLogos(deps, event.id);
      giveDemoFaces(deps, { pilotIds, teamIds });
      giveDemoTrack(deps, event.id);
      syncDatabaseState();
      const next = { ...settingsBox.current, source: "race-control", raceControlTimers: [{ type: "virtual" }], sourceEnabled: true, sourcePaused: false };
      writeSettings(next);
      await applySettings(next);
      ok(res, event);
    } catch (error) {
      fail(res, error);
    }
  });

  return router;
};

module.exports.giveDemoLogos = giveDemoLogos;
