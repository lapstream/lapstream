"use strict";

const { USUAL_ROUNDS, wholeField } = require("./formatViews");

// Compares a format at a smallest and a largest turnout (docs/ideas/entrants.md), each played to its end with made-up pilots.
// The two numbers are only for trying it out, so nothing keeps them.

const USUAL_TURNOUTS = { smallest: 8, largest: 24 };
// How many line-ups are named before the rest are only counted, as a bracket far too big for its pilots has dozens.
const NAMED = 4;

const listed = (names) => new Intl.ListFormat("en-GB").format(names);

// The line-ups nobody reached once every race had run, for each node of the canvas's top level that has some, as `{ node, count, text }`.
// A race that only runs if needed is left out, as it is meant to be empty.
function emptyLineups({ graph, ev }) {
  const byOwner = new Map();
  Object.values(graph.nodes)
    .filter((n) => n.type === "rankingGroup" && !n.runsIf)
    .forEach((n) => {
      const names = ev.info[n.id].lus.filter((l) => l.empty).map((l) => n.lineups[l.li].label);
      const owner = n.parent ?? n.id;
      if (names.length) byOwner.set(owner, [...(byOwner.get(owner) ?? []), ...names]);
    });
  return [...byOwner].map(([node, names]) => {
    const shown = names.length > NAMED + 1 ? [...names.slice(0, NAMED), `${names.length - NAMED} others`] : names;
    return { node, count: names.length, text: `${graph.nodes[node].title}: nobody flies in ${listed(shown)}.` };
  });
}

// How many rounds a format's open sessions are taken to run, or null with none.
const openRoundsIn = ({ nodes }) => (Object.values(nodes).some((n) => n.repeats === "open") ? USUAL_ROUNDS : null);

// The checks that fail, by what they are about: `{ code, level, node, text, more }`, `more` being how many others there are of
// the same kind on the same node, which differ only in their races.
function failures({ checks }) {
  const found = new Map();
  checks
    .filter(({ level, code }) => (level === "bad" || level === "warn") && code !== "empty")
    .forEach(({ code, level, node = null, out = null, text }) => {
      const about = [code, node, out].join("|");
      const same = found.get(about);
      if (same) same.more += 1;
      else found.set(about, { code, level, node, text, more: 0 });
    });
  return found;
}

// Splits what was found at each of two turnouts, by what it is about, into `[only the first's, only the second's, both's]`.
function split(one, other) {
  const only = (found, elsewhere) => [...found].filter(([about]) => !elsewhere.has(about)).map(([, what]) => what);
  return [only(one, other), only(other, one), [...other].filter(([about]) => one.has(about)).map(([, what]) => what)];
}

// What two turnouts make of a format: `smallest` and `largest`, each with its number of pilots (`field`), how many `races` it takes,
// whether it gets to its end (`done`), how many line-ups stay `empty`, and which (`emptyLineups`) and the `checks` that fail where that
// isn't so of the other; `both`, the same two lists for what is; and `openRounds`, how many rounds open sessions are taken
// to run, or null with none. `play(params)` plays the format forward (formatViews.js, playForward).
function compareTurnouts(query, play) {
  const [small, large] = [wholeField(query.smallest, USUAL_TURNOUTS.smallest), wholeField(query.largest, USUAL_TURNOUTS.largest)]
    .sort((a, b) => a - b)
    .map((field) => {
      const { result, dryRun } = play({ races: 0, rounds: USUAL_ROUNDS, field, then: "end" });
      const lineups = emptyLineups(result);
      const empty = lineups.reduce((sum, { count }) => sum + count, 0);
      return { about: { field, races: dryRun.races, done: dryRun.done, empty }, lineups: new Map(lineups.map((e) => [e.text, e])), failed: failures(result), graph: result.graph };
    });
  const [smallLineups, largeLineups, sameLineups] = split(small.lineups, large.lineups);
  const [smallChecks, largeChecks, sameChecks] = split(small.failed, large.failed);
  return {
    smallest: { ...small.about, emptyLineups: smallLineups, checks: smallChecks },
    largest: { ...large.about, emptyLineups: largeLineups, checks: largeChecks },
    both: { emptyLineups: sameLineups, checks: sameChecks },
    openRounds: openRoundsIn(large.graph),
  };
}

module.exports = { compareTurnouts, emptyLineups, openRoundsIn };
