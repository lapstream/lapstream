"use strict";

const fs = require("fs");
const path = require("path");
const express = require("express");
const { createDemoEvent } = require("../services/demoEvent");
const { PILOTS, TEAMS, headshotFile } = require("../services/demoRoster");
const { pngSize, removeImages } = require("./imageFiles");
const { ok, fail } = require("./shared");
const { refuseWhileTiming } = require("../services/settingsBox");

// The demo's images, drawn by e2e/renderDemoImages.js: the event's logo (Lapstream's), its
// sponsors' and teams' (with logos.json naming the event's and sponsors' files), its pilots'
// headshots, and its track's layout, which track.json's course is drawn over.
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

// Gives event `eventId` the demo's track: its layout image and the course drawn over it.
function giveDemoTrack({ raceStore, trackLayoutDir }, eventId) {
  const { file, aspect, size, course, obstacles } = JSON.parse(fs.readFileSync(path.join(DEMO_TRACK, "track.json"), "utf8"));
  const ext = path.extname(file).slice(1);
  storeImage(trackLayoutDir(), eventId, ext, fs.readFileSync(path.join(DEMO_TRACK, file)));
  raceStore.setEventTrackLayout(eventId, ext, aspect);
  raceStore.saveEventTrack(eventId, { course, obstacles, loneTimingPoints: [], aspect, size });
}

// POST /api/demo: the Dashboard's "Try the demo". Makes the demo event (services/demoEvent.js) with its
// images, then starts race control on the virtual LapRF, which stages the demo's next race. The timer is
// the demo event's own, so no other event's is replaced. Refused (409 SOURCE_RUNNING) while a source
// runs or is paused. Admin only: no line in access.js.
module.exports = function createDemoRouter(deps) {
  const { raceStore, formatService, raceLogDir, syncDatabaseState, settingsBox, applySettings } = deps;
  const router = express.Router();

  router.post("/api/demo", async (req, res) => {
    try {
      refuseWhileTiming(settingsBox.current, "the demo can't start");
      const { event, pilotIds, teamIds } = createDemoEvent({ raceStore, formatService, raceLogDir });
      giveDemoLogos(deps, event.id);
      giveDemoFaces(deps, { pilotIds, teamIds });
      giveDemoTrack(deps, event.id);
      syncDatabaseState();
      settingsBox.save({ source: "race-control", raceControlTimers: [{ type: "virtual" }], sourceEnabled: true, sourcePaused: false });
      await applySettings();
      ok(res, event);
    } catch (error) {
      fail(res, error);
    }
  });

  return router;
};

module.exports.giveDemoLogos = giveDemoLogos;
