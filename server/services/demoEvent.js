"use strict";

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { transaction } = require("../db/db");
const { PILOTS, TEAMS } = require("./demoRoster");
const { createEntrantsService } = require("./entrants");
const { raceIdOf } = require("./timing/raceControlSource");
const { raceFromLog, statusOf } = require("./timing/raceFromLog");
const { readRaceLog } = require("./timing/raceLog");
const { resolvedRaceOf, stagedFrom } = require("./timing/resolvedRace");

// The demo a first run starts from (the Dashboard's "Try the demo"): an event of its own, made
// active, with twelve made-up pilots in four teams qualifying into one final. Qualifying's first
// round comes already raced, so it opens on an event part-way through, with results and past races to look at, and race control
// on the virtual LapRF runs the rest (routes/demo.js), so a race can start with no hardware.
//
// The pilots and teams stay after the demo. They are found by name, so a second demo races the
// same twelve rather than adding twelve more.

const PRESET = "one-final";
// IMD6, a channel for each of the preset's six seats: picked on the event, so its settings show
// what a filled-in event looks like.
const CHANNELS_MHZ = [5658, 5695, 5760, 5800, 5880, 5917];
// The preset leaves its final to run until everyone has flown their laps, and a made-up pilot can miss a pass, so it would
// go on until someone pressed End Race. The slowest have started their third lap by this.
const FINAL_LIMIT_SECONDS = 120;
// The first round's race logs, a heat each: a demo's own, run by race control at normal speed on the virtual LapRF
// (docs/design/race-log.md, "The demo's recorded races").
const DEMO_RACES = path.join(__dirname, "../assets/demo-races");
const FIRST_ROUND = ["heat-1.ndjson.gz", "heat-2.ndjson.gz"];
// Everything in them that says when.
const TIMES = new Set(["atMs", "toneAtMs", "crossedAtMs"]);
// They were finalised this far apart, the last one this long ago. Longer than either took from being staged.
const HEAT_GAP_MS = 5 * 60000;

// Each team by name, made the first time.
function ensureTeams(raceStore) {
  return TEAMS.map(({ name, color }) => raceStore.ensureTeam(name, color));
}

// Each made-up pilot's id, in roster order, on their team.
function ensurePilots(raceStore, teams) {
  const known = new Map(raceStore.listPilots().map((pilot) => [pilot.name, pilot.id]));
  return PILOTS.map(({ callsign, team }, i) => {
    const name = `Demo pilot ${i + 1}`;
    const teamId = teams[team].id;
    const id = known.get(name);
    if (id == null) return raceStore.createPilot({ name, nickname: callsign, teamId }).id;
    raceStore.updatePilot(id, { nickname: callsign, teamId });
    return id;
  });
}

// A recorded race's log, `file`, as this demo's: its pilots by `pilotIds`, in session `sessionId`, and every time moved so that
// it was finalised at `finalisedAtMs`. In the recording a pilot's id is their place in the roster, from 1.
function recordedRace(file, { pilotIds, sessionId, finalisedAtMs }) {
  const texts = zlib.gunzipSync(fs.readFileSync(path.join(DEMO_RACES, file))).toString("utf8").trimEnd().split("\n");
  const laterMs = finalisedAtMs - JSON.parse(texts.at(-1)).atMs;
  const ours = (key, value) => {
    if (key === "pilotId") return pilotIds[value - 1];
    if (key === "sessionId") return sessionId;
    return TIMES.has(key) && value !== null ? value + laterMs : value;
  };
  const lines = texts.map((text) => JSON.parse(text, ours));
  const { race, atMs } = lines.find((line) => line.kind === "race");
  race.id = raceIdOf(atMs, race.slotKey);
  return { race, lines };
}

// Puts qualifying's first round in the event as race control left it: each race's log in `raceLogDir()`, and its result, read
// from the log, in its slot.
function addFirstRound({ raceStore, raceLogDir }, eventId, pilotIds) {
  const sessionId = raceStore.resolveActiveSessionId(eventId);
  FIRST_ROUND.forEach((file, idx) => {
    const finalisedAtMs = Date.now() - (FIRST_ROUND.length - idx) * HEAT_GAP_MS;
    const { race, lines } = recordedRace(file, { pilotIds, sessionId, finalisedAtMs });
    const raceLog = `${race.id}.ndjson`;
    const logFile = path.join(raceLogDir(), raceLog);
    fs.writeFileSync(logFile, lines.map((line) => `${JSON.stringify(line)}\n`).join(""));
    const read = raceFromLog(readRaceLog(logFile, { signal: false }).lines);
    const { slotKey, roundNumber, heatInRound, lineup } = race;
    const heat = raceStore.startControlledRun({ sessionId, slotKey, seats: lineup, roundNumber, heatInRound, className: null, startedAtMs: read.toneAtMs, raceLog });
    raceStore.recordRaceFinish(resolvedRaceOf({ staged: stagedFrom(read.race, raceStore.getPilot), status: statusOf(read), heatId: heat.id }));
  });
}

// Makes the demo event, and returns it with its pilots' and teams' ids in roster order. One
// transaction: a step refused leaves nothing behind but the first round's race logs, which go in `raceLogDir()`.
function createDemoEvent({ raceStore, formatService, raceLogDir }) {
  return transaction(() => {
    const event = raceStore.createEvent({ name: "Demo event", isActive: true });
    raceStore.updateEvent(event.id, { channelsMhz: CHANNELS_MHZ });
    const teams = ensureTeams(raceStore);
    const entrants = ensurePilots(raceStore, teams);
    createEntrantsService({ raceStore, formatService }).change(event.id, { enter: entrants.map((pilotId) => ({ pilotId })) });
    formatService.createFromTemplate(event.id, { preset: PRESET });
    formatService.editStructure(event.id, { op: "updateNode", node: "finals", set: { timeLimitSeconds: FINAL_LIMIT_SECONDS } });
    addFirstRound({ raceStore, raceLogDir }, event.id, entrants);
    return { event: raceStore.getEvent(event.id), pilotIds: entrants, teamIds: teams.map((team) => team.id) };
  })();
}

module.exports = { createDemoEvent };
