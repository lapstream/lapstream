"use strict";

const { categoryPlaces } = require("./categoryBoards");
const { dryRun, evaluateFormat } = require("./formatEngine");
const { MAX_RACES } = require("./formatEngine/dryRun");
const { serializeEvaluation } = require("./formatEngine/serialize");
const { BRACKET_NAMES, IRONMAN_BRACKETS, SINGLE_BRACKETS } = require("./formatEngine/brackets");
const { applyEdit, EditError } = require("./formatEngine/edits");
const { blocksOf, framesWaitedOn } = require("./formatEngine/turns");
const { FormatError } = require("./formatError");
const { madeUpTeams, namesOfMadeUp } = require("./madeUpPilots");
const { scoringFigure } = require("./raceRanking");

// What the Format page reads and does the same way whether the format is an event's (formatService.js) or a saved format
// (savedFormats.js).

// The most made-up pilots a dry run enters.
const MAX_FIELD = 256;
// How many rounds open sessions run in a dry run where nobody says.
const USUAL_ROUNDS = 3;

// The part of the page's view that any evaluation has. `brackets` are the brackets a node group can be built as, for its
// settings (`ironmanBrackets` the ones that offer Ironman, `singleBrackets` the ones that can be single elimination),
// `teams` the entrants' teams, for team standings to name, `categories` each category's places in the rankings (none where
// nobody real is entered), and `madeUpPilots` the names of those entered who aren't real.
function evaluatedView(raceStore, result) {
  const { version, note, createdAt } = result.format;
  const { entered, teamOf } = result.state;
  const teamIds = [...new Set(Object.values(teamOf || {}))];
  const evaluation = serializeEvaluation(result.graph, result);
  const isReal = entered.pilotIds.some((id) => id > 0);
  return {
    version,
    note,
    savedAt: createdAt,
    graph: result.graph,
    entered,
    madeUpPilots: namesOfMadeUp(entered.pilotIds),
    evaluation,
    categories: isReal ? categoryPlaces(raceStore.listCategories(), evaluation.nodes) : [],
    brackets: Object.entries(BRACKET_NAMES),
    ironmanBrackets: IRONMAN_BRACKETS,
    singleBrackets: SINGLE_BRACKETS,
    teams: [...raceStore.teamIdentities(teamIds.filter((id) => id > 0)), ...madeUpTeams(teamIds)],
  };
}

// A whole number from a query string within [min, max], or `fallback` when it is missing.
function wholeParam(value, fallback, min, max, what) {
  if (value == null || value === "") return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new FormatError(`${what} has to be a whole number from ${min} to ${max}.`, 400, "BAD_DRY_RUN");
  return n;
}

// A number of made-up pilots from a query string.
const wholeField = (value, fallback) => wholeParam(value, fallback, 1, MAX_FIELD, "The field size");

// What a dry run's query asks for: how many `races` to play, then on to the end of the round or the format (`then`), how
// many `rounds` open sessions run, and the `field`, a number of made-up pilots, or null.
function dryRunParams({ races, rounds, field, then = null }) {
  if (then && !["round", "end"].includes(then)) throw new FormatError('A dry run carries on to the "round" or the "end".', 400, "BAD_DRY_RUN");
  return {
    races: wholeParam(races, 0, 0, MAX_RACES, "The number of races"),
    rounds: wholeParam(rounds, USUAL_ROUNDS, 1, 50, "Open rounds"),
    field: wholeField(field, null),
    then,
  };
}

// A format played forward from `state` with made-up results: `result`, the evaluation of where that leaves it, and `dryRun`,
// how far it got, with each made-up race's results. `rulesOf(group)` is a ranking group's scoring. The made-up results are one
// fixed set, so a format can be compared before and after an edit.
function playForward(graph, state, { races, rounds, field, then }, rulesOf) {
  const groups = Object.values(graph.nodes).filter((n) => n.type === "rankingGroup");
  const formats = Object.fromEntries(groups.map((n) => [n.id, rulesOf(n)]));
  const sim = dryRun(graph, state, { formats, races, then, rounds });
  const entryView = (slot) => (e) => ({
    pilotId: e.pilotId,
    position: e.position,
    laps: e.laps,
    timeMs: e.totalTimeMs,
    scoreMs: scoringFigure(formats[slot.split(":")[0]] || {}, e),
  });
  const results = Object.fromEntries(Object.entries(sim.results).map(([slot, entries]) => [slot, entries.map(entryView(slot))]));
  return {
    result: { graph, state: sim.state, ...evaluateFormat(graph, sim.state) },
    dryRun: { races: sim.races, lastRace: sim.lastRace, nextRound: sim.nextRound, done: sim.done, rounds, field, results },
  };
}

// A copy of `graph` with one structural edit made (formatEngine/edits.js), as applyEdit answers it.
function edited(graph, edit, context) {
  try {
    return applyEdit(graph, edit, context);
  } catch (error) {
    if (error instanceof EditError) throw new FormatError(error.message, error.code === "NOT_FOUND" ? 404 : 400, error.code);
    throw error;
  }
}

// The canvas's `positions`, { nodeId: { x, y } }, as whole numbers.
function wholePositions(positions) {
  const isPlace = (p) => Number.isFinite(p?.x) && Number.isFinite(p?.y);
  const moved = Object.entries(positions ?? {});
  if (!moved.length || Array.isArray(positions)) throw new FormatError("Say which nodes moved, and where to.", 400, "BAD_POSITION");
  if (!moved.every(([, p]) => isPlace(p))) throw new FormatError("A node's place needs an x and a y.", 400, "BAD_POSITION");
  return Object.fromEntries(moved.map(([id, p]) => [id, { x: Math.round(p.x), y: Math.round(p.y) }]));
}

// `graph` with its nodes where the canvas has them now, in `current`, for going back to an old version: positions aren't
// versioned.
function placedAsNow(graph, current) {
  const nodes = Object.fromEntries(
    Object.entries(graph.nodes).map(([id, n]) => {
      const now = current?.nodes[id];
      return [id, now ? { ...n, x: now.x, y: now.y } : n];
    })
  );
  return { ...graph, nodes };
}

// `value` as a session's name.
function sessionName(value) {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name) throw new FormatError("A session needs a name.", 400, "BAD_VALUE");
  return name;
}

// Where among some sessions `place`, counted from 1, is.
function placeAmong(frames, place) {
  const at = Number(place) - 1;
  if (!Number.isInteger(at) || at < 0 || at >= frames.length) throw new FormatError(`A session's place is from 1 to ${frames.length}.`, 400, "BAD_VALUE");
  return at;
}

// The session `frames` with `frame` moved to `to`. Sessions taking turns stay together: one moves among its own, or takes
// the rest along past another. Refused where one would run before another it waits for
// (framesWaitedOn), where the running order would stop. `nameOf(frame)` is its session's name.
function withFrameAt(graph, frames, frame, to, nameOf) {
  const blocks = blocksOf(graph, frames).map((block) => block.frames);
  const [own, there] = [frame, frames[to]].map((f) => blocks.find((block) => block.includes(f)));
  const list = own === there ? own : blocks;
  const [moving, at] = own === there ? [frame, own.indexOf(frames[to])] : [own, blocks.indexOf(there)];
  list.splice(list.indexOf(moving), 1);
  list.splice(at, 0, moving);
  const order = blocks.flat();
  order.forEach((earlier, i) => {
    const waited = framesWaitedOn(graph, earlier);
    const later = order.slice(i + 1).find((f) => waited.has(f.id));
    if (later) throw new FormatError(`${nameOf(earlier)} waits for ${nameOf(later)}'s results, so it can't run before it.`, 422, "WAITS");
  });
  return order;
}

module.exports = { USUAL_ROUNDS, dryRunParams, edited, evaluatedView, placeAmong, placedAsNow, playForward, sessionName, wholeField, wholePositions, withFrameAt };
