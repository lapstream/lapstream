"use strict";

const { BRACKET_NAMES, IRONMAN_BRACKETS, SINGLE_BRACKETS } = require("./brackets");
const { groupBehind } = require("./evaluate");
const { raceRuleErrors } = require("./raceRules");

const TYPES = new Set(["entrants", "draw", "rankingGroup", "standings", "points", "pooled", "teamStandings", "classFilter", "board", "reroute", "switch", "nodeGroup", "groupInput", "groupOutput"]);
// How a Pooled ranking combines the runs it pools: the ranking group's ways that need no race of
// their own to decide them.
const POOLED_COMBINES = new Set(["best", "points"]);
// How Team standings score a team: the sum of its pilots' places, or points per place.
const TEAM_SCORING = new Set(["places", "points"]);
// The nodes an overlay finds by name: a board, and team standings, which publish a team board.
const NAMED = new Set(["board", "teamStandings"]);
const SEEDINGS = new Set(["hand", "inorder", "snake", "bracket", "random", "seeds"]);
// How a draw's line-ups fill (deal.js); none set is as its seeding always has.
const FILLS = new Set(["top", "even"]);
// The nodes that only exist inside a node group.
const INNER_ONLY = new Set(["groupInput", "groupOutput"]);
const RANKING_MODES = new Set(["consecutive", "fastest_laps", "race_result"]);
// How a group's races are judged; none set is off. See docs/design/judging-penalties.md.
const JUDGING_MODES = new Set(["advisory", "judged"]);
const COMBINES = new Set(["best", "points", "position", "wins"]);
// How a Standings node places pilots knocked out at the same stage; see standings() in evaluate.js.
const RULES = new Set(["tie", "seed", "position"]);
// What a bracket race's output means for its pilots: read by the bracket graphics, and it colours the wire.
const ROLES = new Set(["flow", "through", "drop", "out"]);
// Slot keys join ids with ":" and wires are keyed "node|out", so ids must avoid both.
const ID = /^[A-Za-z0-9_.-]+$/;
// What a session can hold: what it runs, and a draw, which sits with the group it feeds on the
// canvas. Anything else in its box would look as if the session did something with it.
const IN_SESSION = new Set(["rankingGroup", "nodeGroup", "draw"]);
const SINGLE_INPUT = new Set(["draw", "board", "teamStandings", "classFilter", "reroute", "switch", "nodeGroup"]);

// Whether an input takes one wire, so that a new one replaces the old. A Standings node reads one
// qualifying ranking, though each of its tiers can take several.
const takesOneWire = (n, inKey) => SINGLE_INPUT.has(n.type) || inKey === "qualifying";

// A node's list setting, or none when it is missing or malformed: checkNode says which.
const listOf = (v) => (Array.isArray(v) ? v : []);

// The output keys a node offers, which is what a wire may name. An Entrants node's are the event's `disciplines`.
function outputKeys(n, disciplines) {
  switch (n.type) {
    case "entrants":
      return disciplines.map(({ key }) => key);
    case "reroute":
    case "standings":
    case "points":
    case "pooled":
    case "switch":
      return ["out"];
    case "draw":
      return listOf(n.lineups).map((lu) => lu?.key).concat(["rest"]);
    case "rankingGroup":
      return listOf(n.outs).map((o) => o?.key);
    case "groupInput":
      return ["seeds"];
    case "classFilter":
      return ["match", "rest"];
    case "nodeGroup":
      return ["places", "rest"];
    default:
      return [];
  }
}

// The input keys a node takes.
function inputKeys(n) {
  switch (n.type) {
    case "draw":
    case "board":
    case "teamStandings":
    case "classFilter":
    case "reroute":
    case "nodeGroup":
      return ["in"];
    case "groupOutput":
      return ["places", "rest"];
    case "rankingGroup":
      return listOf(n.lineups).map((lu, i) => `lu${i}`);
    case "standings":
      return listOf(n.tiers).map((tier, i) => `t${i}`).concat(["qualifying"]);
    case "points":
    case "pooled":
      return listOf(n.rankings).map((ranking, i) => `r${i}`);
    case "switch":
      return ["a", "b"];
    default:
      return [];
  }
}

const positiveInt = (v) => Number.isInteger(v) && v > 0;
const duplicates = (list) => list.filter((x, i) => list.indexOf(x) !== i);
const pilotList = (v) => Array.isArray(v) && v.every(positiveInt);
const isMap = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
// JSON object keys are always strings, so a pin's pilot id is the key's digits.
const PIN_KEY = /^[1-9]\d*$/;

// A board or team standings needs the name an overlay finds it by.
function checkName(n, { where, errors }) {
  if (typeof n.name !== "string" || !n.name.trim()) errors.push(`${where} needs a name for the overlays to use.`);
}

// What a node of each type must have to evaluate, one check per type: each pushes onto `errors`
// what is wrong, naming the node by `where`. Pilot ids are the database's integers. A type with
// nothing of its own to check has no entry.
const CHECKS = {
  // Who is entered belongs to the event, so a format naming anyone was made before that.
  entrants(n, { where, errors }) {
    if ("pilots" in n || "classes" in n) errors.push(`${where} names pilots, which belong to the event and not to its format.`);
  },

  classFilter(n, { where, errors }) {
    if (!Array.isArray(n.classes) || n.classes.some((c) => typeof c !== "string" || !c.trim()) || duplicates(n.classes).length) {
      errors.push(`${where} needs a list of class names.`);
    }
  },

  nodeGroup(n, { where, errors, nodes }) {
    if (!Object.prototype.hasOwnProperty.call(BRACKET_NAMES, n.bracket)) errors.push(`${where} has an unknown bracket "${n.bracket}".`);
    if (typeof n.doubleElimination !== "boolean" || typeof n.smallFinal !== "boolean") errors.push(`${where} needs to say whether it is double elimination and has a small final.`);
    if (n.doubleElimination === false && !SINGLE_BRACKETS.includes(n.bracket)) errors.push(`${where}: the rule book for this bracket (${BRACKET_NAMES[n.bracket] || n.bracket}) has only double elimination.`);
    if (n.smallFinal && n.doubleElimination) errors.push(`${where}: a small final is for single elimination; double elimination places everyone from its losers' side.`);
    if (!positiveInt(n.raceDistance)) errors.push(`${where} needs a race distance.`);
    if (!["single", "untilWon"].includes(n.final)) errors.push(`${where} has an unknown kind of final "${n.final}".`);
    if (n.reset && !(String(n.bracket).startsWith("headsUp") && n.doubleElimination && n.final === "single")) errors.push(`${where}: a grand-final reset is for a heads-up double elimination with a single final.`);
    if (n.ironman && !(IRONMAN_BRACKETS.includes(n.bracket) && n.final === "untilWon")) errors.push(`${where}: Ironman is MultiGP's clause for Chase the Ace, so it needs a MultiGP bracket with a first-to-two-wins final.`);
    if (!RULES.has(n.rule)) errors.push(`${where} has an unknown knockout places rule "${n.rule}".`);
    if (n.judging != null && !JUDGING_MODES.has(n.judging)) errors.push(`${where} has an unknown judging mode "${n.judging}".`);
    errors.push(...raceRuleErrors(n, where));
    if (nodes) {
      const inner = Object.values(nodes).filter((m) => m && m.parent === n.id);
      if (inner.filter((m) => m.type === "groupInput").length !== 1 || inner.filter((m) => m.type === "groupOutput").length !== 1) {
        errors.push(`${where} needs one Group Input and one Group Output inside it.`);
      }
    }
  },

  draw(n, { where, errors }) {
    if (n.seeding === "seeds" && Array.isArray(n.lineups)) {
      const seeds = n.lineups.flatMap((lu) => lu.seeds || []);
      if (n.lineups.some((lu) => !Array.isArray(lu.seeds) || !lu.seeds.every(positiveInt) || lu.seeds.length > lu.seats)) {
        errors.push(`${where}: each line-up needs its seeds, no more than its seats.`);
      } else if (duplicates(seeds).length) errors.push(`${where} seats a seed twice.`);
    }
    if (!SEEDINGS.has(n.seeding)) errors.push(`${where} has an unknown seeding "${n.seeding}".`);
    if (n.fill != null && !FILLS.has(n.fill)) errors.push(`${where} has an unknown way of filling its line-ups "${n.fill}".`);
    if (n.enoughForAll != null && typeof n.enoughForAll !== "boolean") errors.push(`${where} needs a yes or no for making enough line-ups for everyone.`);
    const keys = Array.isArray(n.lineups) ? n.lineups.map((lu) => lu.key) : [];
    if (!keys.length) errors.push(`${where} needs at least one line-up.`);
    else {
      if (n.lineups.some((lu) => !lu.key || lu.key === "rest" || !positiveInt(lu.seats))) errors.push(`${where} has a line-up without a key or seats.`);
      if (duplicates(keys).length) errors.push(`${where} has two line-ups with the same key.`);
      if (n.seeding === "bracket" && new Set(n.lineups.map((lu) => lu.seats)).size > 1) errors.push(`${where}: bracket seeding needs every race to have the same seats.`);
    }
    // A hand draw or pin naming a line-up that has gone is left over from an edit, not ignored.
    if (n.hand != null && (!isMap(n.hand) || Object.entries(n.hand).some(([key, list]) => !keys.includes(key) || !pilotList(list)))) {
      errors.push(`${where} has a malformed hand draw.`);
    }
    if (n.pins != null && (!isMap(n.pins) || Object.entries(n.pins).some(([p, key]) => !PIN_KEY.test(p) || !keys.includes(key)))) {
      errors.push(`${where} has malformed hand edits.`);
    }
    const isSeat = (seat) => seat === null || (Number.isInteger(seat) && seat >= 0) || keys.includes(seat);
    const isKept = ([p, kept]) => PIN_KEY.test(p) && isMap(kept) && isSeat(kept.seat) && (kept.placedAt === null || !Number.isNaN(Date.parse(kept.placedAt)));
    if (n.sinceDealt != null && (!isMap(n.sinceDealt) || !Object.entries(n.sinceDealt).every(isKept))) {
      errors.push(`${where} has a malformed list of pilots changed since they were dealt.`);
    }
    if (n.withdrawn != null && !pilotList(n.withdrawn)) errors.push(`${where} has a malformed withdrawn list.`);
  },

  rankingGroup(n, { where, errors, nodes }) {
    if (!RANKING_MODES.has(n.rankingMode)) errors.push(`${where} has an unknown ranking mode "${n.rankingMode}".`);
    if (n.judging != null && !JUDGING_MODES.has(n.judging)) errors.push(`${where} has an unknown judging mode "${n.judging}".`);
    errors.push(...raceRuleErrors(n, where));
    if (!COMBINES.has(n.combine)) errors.push(`${where} has an unknown way of combining rounds "${n.combine}".`);
    if (n.repeats !== "open" && n.repeats !== "untilWon" && !positiveInt(n.repeats)) errors.push(`${where} needs repeats to be a number, "open" or "untilWon".`);
    if (n.combine === "position" && n.repeats !== 1) errors.push(`${where}: a single race only works for a single round.`);
    if ((n.combine === "wins") !== (n.repeats === "untilWon")) errors.push(`${where}: running until someone has won goes with ranking on wins, and only with it.`);
    if (n.combine === "wins" && !positiveInt(n.wins)) errors.push(`${where} needs the number of wins that decides it.`);
    if (n.winNeedsDistance && !positiveInt(n.raceDistance)) errors.push(`${where}: a win that needs the race finished needs a race distance.`);
    if ([n.rankByLineup, n.lastLineupFirst].some((v) => v != null && typeof v !== "boolean")) errors.push(`${where} needs a yes or no for how its line-ups are ranked and flown.`);
    if (n.stage != null && typeof n.stage !== "string") errors.push(`${where} has a stage name that isn't text.`);
    if (n.runsIf != null) {
      const decider = isMap(n.runsIf) && nodes && Object.prototype.hasOwnProperty.call(nodes, n.runsIf.winnerOf) ? nodes[n.runsIf.winnerOf] : null;
      const from = isMap(n.runsIf) && isMap(n.runsIf.cameFrom) && nodes && Object.prototype.hasOwnProperty.call(nodes, n.runsIf.cameFrom.node) ? nodes[n.runsIf.cameFrom.node] : null;
      if (!decider || decider.type !== "rankingGroup" || decider.id === n.id) errors.push(`${where} only runs if another race's winner came from somewhere, but names no such race.`);
      else if (!from || !outputKeys(from).includes(n.runsIf.cameFrom.out)) errors.push(`${where} only runs if the winner came from an output that doesn't exist.`);
    }
    if (n.ironman != null) {
      const has = (id) => nodes && Object.prototype.hasOwnProperty.call(nodes, id);
      const seeding = isMap(n.ironman) && has(n.ironman.seedFrom) ? nodes[n.ironman.seedFrom] : null;
      const races = isMap(n.ironman) && Array.isArray(n.ironman.races) ? n.ironman.races : null;
      if (n.combine !== "wins") errors.push(`${where}: Ironman is for a final run until someone has won.`);
      else if (!seeding || seeding.type !== "draw") errors.push(`${where}: Ironman takes the top qualifier from a node that isn't a draw.`);
      else if (!races || races.some((id) => !has(id) || nodes[id].type !== "rankingGroup")) errors.push(`${where}: Ironman names a bracket race that doesn't exist.`);
    }
    if (n.raceDistance != null && !positiveInt(n.raceDistance)) errors.push(`${where} has a race distance that isn't a whole number of laps.`);
    if (n.rankingMode === "race_result" && n.raceDistance == null) errors.push(`${where}: a race result needs a race distance.`);
    if (n.rankingMode !== "race_result" && positiveInt(n.raceDistance) && positiveInt(n.scoringLaps) && n.raceDistance < n.scoringLaps) {
      errors.push(`${where}: a race of ${n.raceDistance} laps can't count ${n.scoringLaps}.`);
    }
    if (n.scoringLaps != null && !positiveInt(n.scoringLaps)) errors.push(`${where} has scoring laps that aren't a whole number.`);
    if (!Array.isArray(n.points) || n.points.some((p) => !Number.isFinite(p))) errors.push(`${where} has a malformed points scale.`);
    if (!Array.isArray(n.lineups) || !n.lineups.length) errors.push(`${where} needs at least one line-up.`);
    else if (n.lineups.some((lu) => !positiveInt(lu.seats))) errors.push(`${where} has a line-up without seats.`);
    if (!Array.isArray(n.outs) || !n.outs.length) errors.push(`${where} needs at least one output.`);
    else {
      if (duplicates(n.outs.map((o) => o.key)).length) errors.push(`${where} has two outputs with the same key.`);
      n.outs.forEach((o) => {
        const from = o.from || 0;
        if (!Number.isInteger(from) || from < 0 || (o.to != null && (!Number.isInteger(o.to) || o.to <= from))) {
          errors.push(`${where}: output "${o.label || o.key}" needs places that run from one to a later one.`);
        }
        if (o.role != null && !ROLES.has(o.role)) errors.push(`${where}: output "${o.label || o.key}" has an unknown role "${o.role}".`);
      });
    }
  },

  standings(n, { where, errors }) {
    if (!Array.isArray(n.tiers) || !n.tiers.length) errors.push(`${where} needs at least one tier.`);
    if (!RULES.has(n.rule)) errors.push(`${where} has an unknown knockout places rule "${n.rule}".`);
  },

  points(n, { where, errors }) {
    if (!Array.isArray(n.rankings) || !n.rankings.length) errors.push(`${where} needs at least one ranking.`);
    else if (n.rankings.some((ranking) => !isMap(ranking) || !Array.isArray(ranking.points) || ranking.points.some((p) => !Number.isFinite(p)))) {
      errors.push(`${where} has a ranking whose points aren't a list of numbers.`);
    }
  },

  pooled(n, { where, errors, nodes }) {
    if (!Array.isArray(n.rankings) || !n.rankings.length) errors.push(`${where} needs at least one ranking.`);
    if (!POOLED_COMBINES.has(n.combine)) errors.push(`${where} has an unknown way of combining rounds "${n.combine}".`);
    if (!Array.isArray(n.points) || n.points.some((p) => !Number.isFinite(p))) errors.push(`${where} has a malformed points scale.`);
    // It pools races, so what comes in has to be a group's ranking, not places made elsewhere.
    const fromElsewhere = listOf(n.rankings).some((ranking, ri) => ((n.ins || {})[`r${ri}`] || []).some((r) => r && nodes && !groupBehind(nodes, r.node)));
    if (fromElsewhere) errors.push(`${where} only pools the rankings of ranking groups.`);
  },

  board: checkName,

  teamStandings(n, ctx) {
    const { where, errors } = ctx;
    checkName(n, ctx);
    if (!TEAM_SCORING.has(n.scoring)) errors.push(`${where} has an unknown way of scoring a team "${n.scoring}".`);
    if (n.counting != null && !positiveInt(n.counting)) errors.push(`${where} needs the number of pilots who count to be a whole number.`);
    if (!Array.isArray(n.points) || n.points.some((p) => !Number.isFinite(p))) errors.push(`${where} has a malformed points scale.`);
  },

  switch(n, { where, errors, nodes }) {
    const decider = nodes && Object.prototype.hasOwnProperty.call(nodes, n.decidedBy) ? nodes[n.decidedBy] : null;
    if (!decider || decider.type !== "rankingGroup" || !decider.runsIf) errors.push(`${where} needs a race that only runs if needed to decide between its inputs.`);
  },
};

// The settings a node must have to evaluate: somewhere it can sit, then what its type needs.
function checkNode(n, where, errors, nodes) {
  if (n.parent != null && (!nodes || !Object.prototype.hasOwnProperty.call(nodes, n.parent) || nodes[n.parent].type !== "nodeGroup")) {
    errors.push(`${where} is inside a group that doesn't exist.`);
  }
  if (INNER_ONLY.has(n.type) && n.parent == null) errors.push(`${where} only belongs inside a node group.`);
  if (CHECKS[n.type]) CHECKS[n.type](n, { where, errors, nodes });
}

const areResults = (results, nodes) => Array.isArray(results) && !duplicates(results).length && results.every((id) => nodes[id]?.type === "standings");

// Problems that would stop a format evaluating as intended; empty when it is sound.
// `sessionIds` are the event's sessions and `disciplines` its disciplines.
function validateGraph(graph, { sessionIds = [], disciplines = [{ key: "out" }] } = {}) {
  if (!graph || typeof graph !== "object" || !graph.nodes || typeof graph.nodes !== "object" || Array.isArray(graph.nodes)) {
    return ["The format has no nodes."];
  }
  const errors = [];
  const nodes = graph.nodes;
  Object.entries(nodes).forEach(([key, n]) => {
    const where = `Node "${key}"`;
    if (!n || typeof n !== "object") {
      errors.push(`${where} is not an object.`);
      return;
    }
    if (n.id !== key) errors.push(`${where} has a different id inside it.`);
    if (!ID.test(key)) errors.push(`${where}: ids may only use letters, digits, dots, dashes and underscores.`);
    if (!TYPES.has(n.type)) {
      errors.push(`${where} has an unknown type "${n.type}".`);
      return;
    }
    checkNode(n, where, errors, nodes);
    const allowed = inputKeys(n);
    Object.entries(n.ins || {}).forEach(([inKey, refs]) => {
      if (!allowed.includes(inKey)) errors.push(`${where} has an input "${inKey}" it doesn't take.`);
      if (!Array.isArray(refs)) {
        errors.push(`${where} has a malformed input "${inKey}".`);
        return;
      }
      if (takesOneWire(n, inKey) && refs.length > 1) errors.push(`${where} takes one wire into "${inKey}".`);
      refs.forEach((r) => {
        const source = r && nodes[r.node];
        if (!source) errors.push(`${where} is wired to a node that doesn't exist.`);
        else if (!outputKeys(source, disciplines).includes(r.out)) errors.push(`${where} is wired to "${r.out}", which ${source.title || source.id} doesn't have.`);
        // A wire crosses a group's edge only through its Group Input and Group Output.
        else if ((source.parent || null) !== (n.parent || null)) errors.push(`${where} is wired across the edge of a node group.`);
      });
    });
  });
  if (Object.values(nodes).filter((n) => n?.type === "entrants").length > 1) errors.push("A format has one Entrants node, with an output for each discipline.");
  const frameIds = [];
  const sessionOf = new Map();
  (graph.frames || []).forEach((f) => {
    if (!f || !f.id) {
      errors.push("A frame has no id.");
      return;
    }
    frameIds.push(f.id);
    const members = f.nodes || [];
    members.filter((id) => !nodes[id]).forEach((id) => errors.push(`Frame "${f.id}" holds "${id}", which doesn't exist.`));
    members.filter((id) => nodes[id] && !IN_SESSION.has(nodes[id].type)).forEach((id) => errors.push(`Frame "${f.id}" holds "${id}", which can't be in a session.`));
    if (f.sessionId == null) return;
    if (!sessionIds.map(Number).includes(Number(f.sessionId))) errors.push(`Frame "${f.id}" names a session this event doesn't have.`);
    members.forEach((id) => {
      if (sessionOf.has(id)) errors.push(`"${id}" is in two sessions.`);
      sessionOf.set(id, f.id);
    });
    const running = f.running || {};
    if (running.order && !["linear", "interleave"].includes(running.order)) errors.push(`Frame "${f.id}" has an unknown running order "${running.order}".`);
    (running.sequence || []).filter((id) => !members.includes(id)).forEach((id) => errors.push(`Frame "${f.id}" runs "${id}", which isn't in it.`));
    if (duplicates(running.sequence || []).length) errors.push(`Frame "${f.id}" runs a group twice.`);
    const groups = members.map((id) => nodes[id]).filter((n) => n && n.type === "rankingGroup");
    // A group left out of the sequence would sit in the session and never run.
    if (running.sequence) groups.filter((g) => !running.sequence.includes(g.id)).forEach((g) => errors.push(`Frame "${f.id}" holds "${g.id}" but never runs it.`));
    const open = groups.filter((g) => g.repeats === "open");
    if (open.length && open.length !== groups.length) errors.push(`Session "${f.id}" mixes open rounds with a set number of repeats.`);
  });
  if (duplicates(frameIds).length) errors.push("Two frames share an id.");
  // Overlays pick a board by name, so two of the same name would be a coin toss. Team boards
  // share the names, so a name means one thing.
  const boardNames = Object.values(nodes).filter((n) => n && NAMED.has(n.type) && typeof n.name === "string").map((n) => n.name.trim());
  [...new Set(duplicates(boardNames))].forEach((name) => errors.push(`Two boards are called "${name}".`));
  if (!areResults(graph.results ?? [], nodes)) errors.push("The event results have to be a list of Standings nodes, each once.");
  return errors;
}

module.exports = { validateGraph, outputKeys, inputKeys, takesOneWire, IN_SESSION };
