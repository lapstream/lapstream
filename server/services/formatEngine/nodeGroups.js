"use strict";

const { bracketDefinition } = require("./brackets");
const { ordinal } = require("./groupRanking");
const { newRaceRules, raceRulesOf } = require("./raceRules");

// A node group is a sub-graph built from a few settings (docs/design/format-graph.md). Its
// nodes are stored in the graph like any other, each with `parent` naming the group, so the
// engine, slots, locks and boards treat its races as ordinary ranking groups. Inside, a Group
// Input passes on what is wired into the group, and a Group Output's inputs are the group's
// outputs. The nodes are rebuilt whenever the settings change, and can't be edited one by one
// unless the group is ungrouped.
//
// The one kind so far is a bracket:
// { bracket, doubleElimination, smallFinal, raceDistance, final, reset, ironman, rule, judging },
// and the race rules every race of it takes (raceRules.js).

// The settings a new bracket starts with. Every bracket's races have four pilots or fewer.
const NEW_BRACKET = { bracket: "fai16", doubleElimination: true, smallFinal: false, raceDistance: 3, final: "single", reset: false, ironman: false, rule: "seed", ...newRaceRules(4) };

// "2@7" -> { place: 2, race: 7 }; "s16" -> { seed: 16 }.
function seatOf(text) {
  if (text.startsWith("s")) return { seed: Number(text.slice(1)) };
  const [place, race] = text.split("@").map(Number);
  return { place, race };
}

// "races 9 and 10", "races 17 to 20", "race 13", or with `names` for them all, "Semi 1 and Semi 2".
function raceList(numbers, names = {}) {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  if (sorted.every((n) => names[n])) {
    const titles = sorted.map((n) => names[n].title);
    return titles.length === 1 ? titles[0] : `${titles.slice(0, -1).join(", ")} and ${titles[titles.length - 1]}`;
  }
  if (sorted.length === 1) return `race ${sorted[0]}`;
  const consecutive = sorted.every((n, i) => i === 0 || n === sorted[i - 1] + 1);
  if (consecutive && sorted.length > 2) return `races ${sorted[0]} to ${sorted[sorted.length - 1]}`;
  return `races ${sorted.slice(0, -1).join(", ")} and ${sorted[sorted.length - 1]}`;
}

// How deep each race sits: 1 for the first round, else one more than the races that feed it.
function depths(races) {
  const byNumber = new Map(races.map((r) => [r[0], r]));
  const depth = new Map();
  const of = (number) => {
    if (depth.has(number)) return depth.get(number);
    const feeders = byNumber.get(number)[3].map(seatOf).filter((s) => s.race).map((s) => of(s.race));
    const d = 1 + Math.max(0, ...feeders);
    depth.set(number, d);
    return d;
  };
  races.forEach((r) => of(r[0]));
  return depth;
}

// The nodes inside a bracket, keyed by id, and its races in running order. Ids
// are the group's id and a local name ("de.R5"), so a rebuild with the same bracket gives
// the same ids and the races keep their slots.
function buildBracket(group) {
  const double = group.doubleElimination;
  const def = bracketDefinition(group.bracket, { doubleElimination: double, smallFinal: group.smallFinal });
  const id = (local) => `${group.id}.${local}`;
  const raceId = (number) => id(`R${number}`);
  const nodes = {};
  const add = (local, fields) => {
    nodes[id(local)] = { id: id(local), parent: group.id, ins: {}, ...fields };
  };
  const lastRound = { W: 0, L: 0 };
  def.races.forEach(([, lane, round]) => {
    lastRound[lane] = Math.max(lastRound[lane], round);
  });
  const stageOf = (lane, round) => {
    if (!double) return round === lastRound.W ? "Semi-final" : `Round ${round}`;
    const side = lane === "W" ? "Winners" : "Losers";
    return round === lastRound[lane] ? `${side} final` : `${side} round ${round}`;
  };
  const names = def.names || {};
  const titleOf = (number) => (names[number] ? names[number].title : `Race ${number}`);
  const codeOf = (number) => (names[number] ? names[number].code : `R${number}`);
  // Where a place that doesn't go through goes: down to the losers' side or the small final,
  // else out.
  const toSmallFinal = new Set((def.smallFinal || []).map((text) => seatOf(text).race));
  const missRole = (number, lane) => {
    if (double) return lane === "W" ? "drop" : "out";
    return toSmallFinal.has(number) ? "drop" : "out";
  };
  const refOf = (text) => {
    const seat = seatOf(text);
    return { node: raceId(seat.race), out: `p${seat.place}` };
  };
  // Layout: races in columns by depth, the winners' side above the losers'.
  const depth = depths(def.races);
  const rowHeight = def.perRace === 4 ? 250 : 170;
  const columns = {};
  def.races.forEach(([number, lane]) => {
    const key = `${lane}${depth.get(number)}`;
    (columns[key] = columns[key] || []).push(number);
  });
  const tallestWinners = Math.max(...Object.entries(columns).filter(([k]) => k.startsWith("W")).map(([, list]) => list.length));
  const losersTop = tallestWinners * rowHeight + 80;
  const maxDepth = Math.max(...depth.values());
  const columnX = (d) => 440 + (d - 1) * 250;

  // What every race in the bracket is: one race to the group's race distance, placed as it
  // finished, judged and run by race control as the bracket says.
  const race = () => ({
    type: "rankingGroup",
    rankingMode: "race_result",
    raceDistance: group.raceDistance,
    scoringLaps: null,
    judging: group.judging ?? null,
    ...raceRulesOf(group),
    points: [],
  });
  // A final's one output, its whole result in order.
  const ranked = () => [{ key: "rank", label: "Result", role: "flow", from: 0, to: null }];

  add("in", { type: "groupInput", title: "Group input", x: 0, y: 0 });
  add("seeding", {
    type: "draw",
    title: "Bracket seeding",
    x: 190,
    y: 0,
    seeding: "seeds",
    lineups: def.races
      .filter(([, , , seats]) => seats.every((s) => s.startsWith("s")))
      .map(([number, , , seats]) => ({ key: `R${number}`, label: `Race ${number}`, seats: def.perRace, seeds: seats.map((s) => seatOf(s).seed) })),
    hand: {},
    pins: {},
    withdrawn: [],
    ins: { in: [{ node: id("in"), out: "seeds" }] },
  });

  def.races.forEach(([number, lane, round, seats]) => {
    const column = columns[`${lane}${depth.get(number)}`];
    const firstRound = seats.every((s) => s.startsWith("s"));
    add(`R${number}`, {
      ...race(),
      title: titleOf(number),
      code: codeOf(number),
      stage: stageOf(lane, round),
      // Which side of the bracket it is on, for anything that draws the bracket.
      side: lane === "W" ? "winners" : "losers",
      repeats: 1,
      combine: "position",
      lineups: [{ label: titleOf(number), code: codeOf(number), seats: def.perRace }],
      // One output per place, because each place goes somewhere of its own.
      outs: [...Array(def.perRace).keys()].map((i) => ({
        key: `p${i + 1}`,
        label: ordinal(i + 1),
        role: i < def.perRace / 2 ? "through" : missRole(number, lane),
        from: i,
        to: i + 1,
      })),
      ins: { lu0: firstRound ? [{ node: id("seeding"), out: `R${number}` }] : seats.map(refOf) },
      x: columnX(depth.get(number)),
      y: (lane === "W" ? 0 : losersTop) + column.indexOf(number) * rowHeight,
    });
  });

  const finalX = columnX(maxDepth + 1);
  const finalY = Math.round(losersTop / 2);
  const finalSeats = def.final.map(refOf);
  const headsUp = Boolean(def.headsUp);
  // A heads-up double elimination's final is between the two sides' winners.
  const grand = headsUp && double;
  const finalLocal = grand ? "GF" : "final";
  const onWins = group.final === "untilWon";
  add(finalLocal, {
    ...race(),
    title: grand ? "Grand final" : "Final",
    code: grand ? "GF" : "F",
    side: "final",
    stage: grand ? "Grand final" : "Final",
    repeats: onWins ? "untilWon" : 1,
    combine: onWins ? "wins" : "position",
    ...(onWins ? { wins: 2, winNeedsDistance: def.winNeedsDistance } : {}),
    // Whose record the Ironman clause reads: the seeding names the top qualifier, the races
    // are the ones they have to win to get here.
    ...(onWins && group.ironman ? { ironman: { seedFrom: id("seeding"), races: def.races.map(([number]) => raceId(number)) } } : {}),
    lineups: [{ label: grand ? "Grand final" : "Final", code: grand ? "GF" : "F", seats: finalSeats.length }],
    outs: ranked(),
    ins: { lu0: finalSeats },
    x: finalX,
    y: finalY,
  });
  let result = { node: id(finalLocal), out: "rank" };
  const order = headsUp
    ? def.races
        .map((r) => r[0])
        .sort((a, b) => depth.get(a) - depth.get(b) || (byLane(def, a) === byLane(def, b) ? a - b : byLane(def, a) === "W" ? -1 : 1))
    : def.races.map((r) => r[0]);
  const sequence = order.map(raceId);
  // The small final runs before the final, its places below the final's.
  if (def.smallFinal) {
    add("SF", {
      ...race(),
      title: "Small final",
      code: "SF",
      side: "small-final",
      stage: "Small final",
      repeats: 1,
      combine: "position",
      lineups: [{ label: "Small final", code: "SF", seats: def.smallFinal.length }],
      outs: ranked(),
      ins: { lu0: def.smallFinal.map(refOf) },
      x: finalX,
      y: finalY + 250,
    });
    sequence.push(id("SF"));
  }
  sequence.push(id(finalLocal));
  if (grand && group.reset) {
    add("GF2", {
      ...nodes[id("GF")],
      id: id("GF2"),
      title: "Grand final reset",
      code: "GF2",
      stage: "Grand final reset",
      lineups: [{ label: "Grand final reset", code: "GF2", seats: 2 }],
      // Needed only if the pilot from the losers' side won the grand final.
      runsIf: { winnerOf: id("GF"), cameFrom: refOf(def.final[1]) },
      y: finalY + 200,
    });
    add("result", {
      type: "switch",
      title: "Grand final result",
      decidedBy: id("GF2"),
      ins: { a: [{ node: id("GF2"), out: "rank" }], b: [{ node: id("GF"), out: "rank" }] },
      x: finalX + 260,
      y: finalY,
    });
    result = { node: id("result"), out: "out" };
    sequence.push(id("GF2"));
  }

  const stageOfRace = new Map(def.races.map(([number, lane, round]) => [number, stageOf(lane, round)]));
  const tiers = def.places.map((seats) => {
    const parsed = seats.map(seatOf);
    if (headsUp) return { label: `Out in ${stageOfRace.get(parsed[0].race).toLowerCase()}`, elim: seats.length > 1 };
    const places = [...new Set(parsed.map((s) => s.place))].sort((a, b) => a - b).map(ordinal);
    const label = `${places.length > 1 ? `${places.slice(0, -1).join(", ")} and ${places[places.length - 1]}` : places[0]} in ${raceList(parsed.map((s) => s.race), names)}`;
    return { label: label.charAt(0).toUpperCase() + label.slice(1), elim: seats.length > 1 };
  });
  // The finals' results come first, each a tier of its own, then the rule book's table.
  const finals = [[{ label: grand ? "Grand final" : "Final", elim: false }, [result]]];
  if (def.smallFinal) finals.push([{ label: "Small final", elim: false }, [{ node: id("SF"), out: "rank" }]]);
  const standingsX = finalX + (grand && group.reset ? 520 : 280);
  add("places", {
    type: "standings",
    title: "Bracket places",
    rule: group.rule,
    tiers: [...finals.map(([tier]) => tier), ...tiers],
    ins: {
      ...Object.fromEntries([...finals.map(([, ins]) => ins), ...def.places.map((seats) => seats.map(refOf))].map((ins, i) => [`t${i}`, ins])),
      qualifying: [{ node: id("in"), out: "seeds" }],
    },
    x: standingsX,
    y: finalY,
  });
  add("out", {
    type: "groupOutput",
    title: "Group output",
    ins: { places: [{ node: id("places"), out: "out" }], rest: [{ node: id("seeding"), out: "rest" }] },
    x: standingsX + 280,
    y: finalY,
  });
  return { nodes, sequence };
}

// Which side of the bracket a race is on.
function byLane(def, number) {
  return def.races.find((r) => r[0] === number)[1];
}

// The nodes inside a node group, by id.
const innerIds = (graph, groupId) => Object.keys(graph.nodes).filter((id) => graph.nodes[id].parent === groupId);

// Rebuilds a group's nodes from its settings, in place. Its races stay in (or join) the
// session frame its races were in, in their running order; anything else in that frame keeps
// its place in the order.
function rebuildGroup(graph, group, frameId = undefined) {
  const old = innerIds(graph, group.id);
  const frames = graph.frames || [];
  const frame = frameId !== undefined ? frames.find((f) => f.id === frameId) || null : frames.find((f) => (f.nodes || []).some((m) => old.includes(m))) || null;
  old.forEach((id) => delete graph.nodes[id]);
  frames.forEach((f) => {
    f.nodes = (f.nodes || []).filter((m) => !old.includes(m));
    if (f.running && Array.isArray(f.running.sequence)) f.running.sequence = f.running.sequence.filter((m) => !old.includes(m));
  });
  const built = buildBracket(group);
  Object.assign(graph.nodes, built.nodes);
  if (frame) {
    frame.nodes = (frame.nodes || []).concat(built.sequence);
    frame.running = frame.running || { order: "linear" };
    if (!frame.running.sequence) frame.running.sequence = (frame.nodes || []).filter((m) => graph.nodes[m] && graph.nodes[m].type === "rankingGroup" && !built.sequence.includes(m));
    frame.running.sequence = frame.running.sequence.concat(built.sequence);
  }
  return built;
}

// The first bracket whose races `sequence` splits up or runs out of its chart's order, or null.
// A bracket's races run as one block in its own order: a stage moved ahead of the races that
// feed it would wait for pilots who can't be known, and stop the session with nothing to say
// why (TODO.md).
function misorderedBracket(graph, sequence) {
  const groups = [...new Set(sequence.map((id) => graph.nodes[id]?.parent))].map((id) => graph.nodes[id]).filter((g) => g?.type === "nodeGroup");
  const ofGroup = (group) => (id) => graph.nodes[id]?.parent === group.id;
  return (
    groups.find((group) => {
      const mine = sequence.filter(ofGroup(group));
      const first = sequence.indexOf(mine[0]);
      const together = sequence.slice(first, first + mine.length).every(ofGroup(group));
      const chart = buildBracket(group).sequence.filter((id) => mine.includes(id));
      return !together || chart.join() !== mine.join();
    }) || null
  );
}

module.exports = { NEW_BRACKET, rebuildGroup, innerIds, misorderedBracket };
