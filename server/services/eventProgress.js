"use strict";

const { counted } = require("./words");

// How far the active event's format has got, for the Dashboard (docs/plans/dashboard-and-
// navigation.md, "The Dashboard, second version"): whether racing has started, each session's
// running order as rows of races, the races run and the laps flown. An open session holds only
// the rounds so far and the next, so nothing here counts races still to come or estimates a time.

// A slot's state in the running order (formatEngine/schedule.js) as the Dashboard draws it; null
// for a race that won't run (after a stop, or not needed).
const RACE_STATES = { done: "run", next: "next", "if-needed": "maybe", skipped: "skipped", ready: "todo", wait: "todo" };

// A session's shape in words, never a total for an open one: "6 races a round, until it is
// stopped", or a fixed session's races, with those that only run if needed, and a final run until
// someone has won (`untilWon`), whose later rounds aren't known yet.
function shapeOf(races, { open, stop, untilWon }) {
  if (open) {
    const perRound = races.filter((r) => r.round === 1).length;
    return stop ? `${counted(perRound, "race")} a round, stopped after round ${stop.round}` : `${counted(perRound, "race")} a round, until it is stopped`;
  }
  const maybe = races.filter((r) => r.state === "maybe").length;
  const sure = counted(races.length - maybe, "race");
  if (untilWon) return `${sure} or more: the final runs until someone has won`;
  return maybe ? `${sure}, and up to ${maybe} more if needed` : sure;
}

// One session frame of the running order: its name, shape, races run, whether it is done, on now
// or to come, and its races in rows, one per round (or per stage of a bracket). `graph` is the
// format, for a group run until someone has won.
function sessionOf(slots, name, stop, graph) {
  const races = slots
    .map((sl) => ({ round: sl.round, row: sl.roundName || sl.label, code: sl.code, state: RACE_STATES[sl.state] || null }))
    .filter((r) => r.state);
  const open = slots.length > 0 && slots.every((sl) => sl.open);
  const rows = [];
  races.forEach((race) => {
    let row = rows.find((r) => r.label === race.row);
    if (!row) rows.push((row = { label: race.row, races: [] }));
    row.races.push({ code: race.code, state: race.state });
  });
  const run = races.filter((r) => r.state === "run").length;
  const left = races.some((r) => r.state !== "run");
  const state = !left && run ? "done" : races.some((r) => r.state === "next") || run ? "now" : "todo";
  const untilWon = state !== "done" && slots.some((sl) => graph.nodes[sl.group]?.repeats === "untilWon");
  return { name, open, shape: shapeOf(races, { open, stop, untilWon }), run, state, rows };
}

// Builds the summary from the store of races and the live state (for the laps flown).
function createEventProgress({ raceStore, normalizedStore }) {
  // The progress of the active event; racing starts once any race of its format has run.
  function summary() {
    const eventId = raceStore.resolveEventId(null);
    const evaluation = eventId ? raceStore.evaluateEventFormat(eventId) : null;
    if (!evaluation) return { phase: "setup", sessions: [], racesRun: 0, lapsFlown: 0 };
    const names = new Map(raceStore.listSessions(eventId).map((s) => [String(s.id), s.name]));
    const stops = evaluation.state.stops || {};
    const sessions = (evaluation.graph.frames || [])
      .filter((f) => f.sessionId != null && names.has(String(f.sessionId)))
      .map((f) => sessionOf(evaluation.order.slots.filter((sl) => sl.frame === f.id), names.get(String(f.sessionId)), stops[f.id] || null, evaluation.graph));
    const racesRun = sessions.reduce((n, s) => n + s.run, 0);
    const totals = normalizedStore.getState()?.standings?.totalsByPilot || {};
    const lapsFlown = Object.values(totals).reduce((n, t) => n + (t.laps || 0), 0);
    return { phase: racesRun > 0 ? "racing" : "setup", sessions, racesRun, lapsFlown };
  }

  return { summary };
}

module.exports = { createEventProgress };
