"use strict";

// The format engine: a pure function of a format graph plus the race record. Nothing here
// reads the database or the feed; callers pass runs, locks and stops in, and publish what
// comes out. See docs/design/format-graph.md.

const { evaluate, NOBODY } = require("./evaluate");
const { runningOrder, slotForRace, isLineupOf } = require("./schedule");
const { computeChecks } = require("./checks");
const { resolveRaceRules } = require("./raceRules");
const { channelsOf } = require("./channels");
const { rankRuns } = require("./rank");
const { deal, bracketOrder } = require("./deal");
const { dryRun } = require("./dryRun");

// Evaluates the graph, orders the races, works out the rules race control runs them by and the
// channels their pilots fly on, and checks the result in one pass.
function evaluateFormat(graph, state = {}) {
  const ev = evaluate(graph, state);
  const order = runningOrder(graph, ev, state);
  const raceRules = resolveRaceRules(graph, state.eventRules);
  const channels = channelsOf(graph, ev, order, raceRules, state);
  const checks = computeChecks(graph, ev, order, { ...state, raceRules });
  return { ev, order, raceRules, channels, checks };
}

module.exports = { NOBODY, evaluateFormat, evaluate, runningOrder, slotForRace, isLineupOf, rankRuns, deal, bracketOrder, dryRun };
