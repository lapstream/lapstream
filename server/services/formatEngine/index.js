"use strict";

// The format engine: a pure function of a format graph plus the race record. Nothing here
// reads the database or the feed; callers pass runs, locks and stops in, and publish what
// comes out. See docs/design/format-graph.md.

const { evaluate } = require("./evaluate");
const { runningOrder, slotForRace, isLineupOf } = require("./schedule");
const { computeChecks } = require("./checks");
const { resolveRaceRules } = require("./raceRules");
const { channelsOf } = require("./channels");
const { rankRuns } = require("./rank");
const { deal, bracketOrder } = require("./deal");
const { dryRun } = require("./dryRun");

// Every pilot the Entrants nodes name, once.
function entrantIds(graph) {
  const ids = new Set();
  Object.values(graph.nodes || {}).forEach((n) => {
    if (n.type === "entrants") (n.pilots || []).forEach((id) => ids.add(String(id)));
  });
  return [...ids];
}

// Evaluates the graph, orders the races, works out the rules race control runs them by and the
// channels their pilots fly on, and checks the result in one pass.
function evaluateFormat(graph, state = {}) {
  const ev = evaluate(graph, state);
  const order = runningOrder(graph, ev, state);
  const raceRules = resolveRaceRules(graph, state.eventRules);
  const channels = channelsOf(graph, ev, order, raceRules, state);
  const checks = computeChecks(graph, ev, order, entrantIds(graph).length, { ...state, raceRules });
  return { ev, order, raceRules, channels, checks };
}

module.exports = { entrantIds, evaluateFormat, evaluate, runningOrder, slotForRace, isLineupOf, rankRuns, deal, bracketOrder, dryRun };
