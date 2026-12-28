"use strict";

const { transaction } = require("../db/db");
const { PILOTS, TEAMS } = require("./demoRoster");
const { seededRandom, drawLapMs, drawHoleshotMs } = require("./raceDraws");
const { resolvedRaceOf } = require("./timing/resolvedRace");

// The demo a first run starts from (the Dashboard's "Try the demo"): an event of its own, made
// active, with twelve made-up pilots in four teams qualifying into one final. Qualifying's first
// round comes already raced, so the boards have results to show, and race control on the virtual
// LapRF runs the rest (routes/demo.js), so a race can start with no hardware.
//
// The pilots and teams stay after the demo. They are found by name, so a second demo races the
// same twelve rather than adding twelve more.

const PRESET = "one-final";
// IMD6, a channel for each of the preset's six seats: picked on the event, so its settings show
// what a filled-in event looks like.
const CHANNELS_MHZ = [5658, 5695, 5760, 5800, 5880, 5917];
// Each pilot flies this many laps of a qualifying heat: one more than the three scored.
const LAPS_FLOWN = 4;
// The preset leaves its final to run until everyone has flown their laps, and a made-up pilot can miss a pass, so it would
// go on until someone pressed End Race. The slowest have started their third lap by this.
const FINAL_LIMIT_SECONDS = 120;
// The same seed every demo, so the demo's results are the same each time.
const SEED = 20261127;
// The first round's heats started this far apart, the last one this long ago.
const HEAT_GAP_MS = 8 * 60000;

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

// A pilot's passes of the line: their own start some way after the tone, then a lap at their pace
// each time round.
function passesOf(random, paceMs, toneAtMs) {
  let atMs = toneAtMs + drawHoleshotMs(random);
  const passes = [{ atMs: Math.round(atMs) }];
  for (let lap = 0; lap < LAPS_FLOWN; lap += 1) {
    atMs += drawLapMs(random, paceMs);
    passes.push({ atMs: Math.round(atMs) });
  }
  return passes;
}

// Races qualifying's first round, one heat a line-up, as race control would record them: each
// staged in turn, its heat started at the tone and its finish recorded into its slot.
function raceFirstRound(raceStore, eventId, paceById) {
  const sessionId = raceStore.resolveActiveSessionId(eventId);
  const random = seededRandom(SEED);
  const heats = raceStore.getFormat(eventId).graph.nodes.qualifying.lineups.length;
  for (let i = 0; i < heats; i += 1) {
    const next = raceStore.getRaceToStage(sessionId);
    if (!next) return;
    const { slotKey, nameInRound, roundNumber, heatInRound, group, seats } = next;
    const { startType } = raceStore.resolveGroupFormat(eventId, group);
    const toneAtMs = Date.now() - (heats - i) * HEAT_GAP_MS;
    const heat = raceStore.startControlledRun({ sessionId, slotKey, seats, roundNumber, heatInRound, className: null, startedAtMs: toneAtMs, raceLog: null });
    const staged = {
      slotKey,
      sessionId,
      roundNumber,
      heatInRound,
      label: nameInRound,
      className: null,
      startType,
      seats: seats.map(({ pilotId }) => {
        const pilot = raceStore.getPilot(pilotId);
        return { pilotId, callsign: pilot.nickname, name: pilot.name, number: pilot.code };
      }),
    };
    const pilots = seats.map(({ pilotId }) => ({ pilotId, passes: passesOf(random, paceById.get(pilotId), toneAtMs) }));
    raceStore.recordRaceFinish(resolvedRaceOf({ staged, status: { state: "ended", toneAtMs, score: { pilots } }, heatId: heat.id }));
  }
}

// Makes the demo event, and returns it with its pilots' and teams' ids in roster order. One
// transaction: a step refused leaves nothing behind.
function createDemoEvent({ raceStore, formatService }) {
  return transaction(() => {
    const event = raceStore.createEvent({ name: "Demo event", isActive: true });
    raceStore.updateEvent(event.id, { channelsMhz: CHANNELS_MHZ });
    const teams = ensureTeams(raceStore);
    const entrants = ensurePilots(raceStore, teams);
    formatService.createFromTemplate(event.id, { preset: PRESET, params: { entrants } });
    formatService.editStructure(event.id, { op: "updateNode", node: "finals", set: { timeLimitSeconds: FINAL_LIMIT_SECONDS } });
    raceFirstRound(raceStore, event.id, new Map(entrants.map((id, i) => [id, PILOTS[i].paceMs])));
    return { event: raceStore.getEvent(event.id), pilotIds: entrants, teamIds: teams.map((team) => team.id) };
  })();
}

module.exports = { createDemoEvent };
