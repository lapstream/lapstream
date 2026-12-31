const engine = require("../services/formatEngine");
const fitting = require("../services/formatEngine/fitLineups");
const { newRaceRules } = require("../services/formatEngine/raceRules");

// The formats these tests build carry who is entered with them, as `entered`, and the changes made by hand, as
// `handChanges`, for want of an event to keep them. These are the engine's own functions, given both as the event's state would.
const enteredWith = (graph, state) => ({ ...state, ...(graph.entered && { entered: graph.entered }), ...(graph.handChanges && { handChanges: graph.handChanges }) });
const evaluateFormat = (graph, state = {}) => engine.evaluateFormat(graph, enteredWith(graph, state));
const evaluate = (graph, state = {}) => engine.evaluate(graph, enteredWith(graph, state));
const dryRun = (graph, state = {}, options = {}) => engine.dryRun(graph, enteredWith(graph, state), options);
const fitLineups = (graph, state = {}) => fitting.fitLineups(graph, enteredWith(graph, state));

// Those entered in an event with one discipline: `pilotIds`, and each one's class where they have one.
function enteredOf(pilotIds, classOf = {}) {
  return { pilotIds, disciplines: [{ key: "out", name: null, pilotIds }], classes: [...new Set(Object.values(classOf))], classOf };
}

// A draw's changes by hand: `heats` lists the pilot ids put in each line-up by its key, and `withdrawn` those taken out.
function byHand(heats, withdrawn = []) {
  const pins = Object.fromEntries(Object.entries(heats).flatMap(([key, pilotIds]) => pilotIds.map((id) => [String(id), key])));
  return { pins, withdrawn: withdrawn.map(String), sinceDealt: {}, undealt: [] };
}

// Saves a format these tests built as the event's, with its hand changes, and enters its pilots.
function saveFormat(raceStore, eventId, { entered, handChanges, ...graph }) {
  if (entered) raceStore.saveEntered(eventId, entered);
  if (handChanges) raceStore.saveHandChanges(eventId, handChanges);
  return raceStore.saveFormatVersion(eventId, graph);
}

// A format of one ranking group, run by one session: the least a race needs to count towards
// a board and be scored on rules of its own. `rules` override the group's, a qualifying
// window on the event's scoring laps by default. No entrants: the group ranks whoever flies.
function oneGroupFormat(sessionId, rules = {}) {
  return {
    version: 1,
    nodes: {
      group: {
        id: "group",
        type: "rankingGroup",
        ...newRaceRules(),
        title: "Race",
        code: "R",
        x: 0,
        y: 0,
        rankingMode: "consecutive",
        scoringLaps: null,
        raceDistance: null,
        repeats: "open",
        combine: "best",
        points: [],
        lineups: [{ label: "Race", code: "R", seats: 8 }],
        outs: [{ key: "rank", label: "Ranking", role: "flow", from: 0, to: null }],
        ins: {},
        ...rules,
      },
      board: { id: "board", type: "board", title: "Board", name: "race", x: 300, y: 0, ins: { in: [{ node: "group", out: "rank" }] } },
    },
    frames: [{ id: "session", sessionId, nodes: ["group"], running: { order: "linear", sequence: ["group"] } }],
  };
}

// Gives the session a one-group format and puts the heats in its slots, a run each, in order.
// Heats added by SQL never reach the checkered that fills a slot, so tests place them by hand.
function formatWithRaces(raceStore, eventId, sessionId, heatIds = [], rules = {}) {
  raceStore.saveFormatVersion(eventId, oneGroupFormat(sessionId, rules));
  heatIds.forEach((heatId, i) => raceStore.fillSlot(eventId, `group:${i + 1}:0`, heatId));
}

const ref = (node, out) => ({ node, out });

// One open group, run by one session, whose line-ups are drawn by hand: `lineups` lists each
// line-up's pilot ids. A finished race whose pilots are a line-up fills that line-up's next
// slot, so the replay harness's captures count as they did at their event. `rules` override
// the group's, qualifying on the event's scoring laps by default.
function handDrawnFormat(sessionId, lineups, rules = {}) {
  const keys = lineups.map((pilots, i) => `L${i + 1}`);
  const seated = (key, i) => ({ label: `Line-up ${i + 1}`, seats: lineups[i].length });
  return {
    version: 1,
    entered: enteredOf([...new Set(lineups.flat())]),
    handChanges: { draw: byHand(Object.fromEntries(keys.map((key, i) => [key, lineups[i]]))) },
    nodes: {
      entrants: { id: "entrants", type: "entrants", title: "Entrants", x: 0, y: 0, ins: {} },
      draw: {
        id: "draw",
        type: "draw",
        title: "Draw",
        x: 220,
        y: 0,
        seeding: "hand",
        lineups: keys.map((key, i) => ({ key, ...seated(key, i) })),
        ins: { in: [ref("entrants", "out")] },
      },
      group: {
        ...oneGroupFormat(sessionId, rules).nodes.group,
        lineups: keys.map((key, i) => ({ code: key, ...seated(key, i) })),
        ins: Object.fromEntries(keys.map((key, i) => [`lu${i}`, [ref("draw", key)]])),
      },
      board: { id: "board", type: "board", title: "Board", name: "race", x: 700, y: 0, ins: { in: [ref("group", "rank")] } },
    },
    frames: [{ id: "session", sessionId, nodes: ["draw", "group"], running: { order: "linear", sequence: ["group"] } }],
  };
}


// Several sessions, each running one group of its own, qualifying on consecutive laps, whose heats are drawn by hand:
// `sessions` lists each as `{ id, sessionId, heats, repeats }`, `heats` the pilot ids of each and `repeats` open by
// default. `turns` are the sets of them that take turns.
function sessionsFormat(sessions, turns = []) {
  const made = sessions.map(({ id, sessionId, heats, repeats = "open" }) => {
    const alone = handDrawnFormat(sessionId, heats, { title: id, code: id, repeats, scoringLaps: 3 });
    const { draw, group } = alone.nodes;
    const [drawId, groupId] = [`${id}-draw`, `${id}-group`];
    const ins = Object.fromEntries(Object.entries(group.ins).map(([port, refs]) => [port, refs.map(({ out }) => ref(drawId, out))]));
    return {
      nodes: { [drawId]: { ...draw, id: drawId }, [groupId]: { ...group, id: groupId, ins } },
      frame: { id, sessionId, label: id, nodes: [drawId, groupId], running: { order: "linear", sequence: [groupId] } },
      byHand: { [drawId]: alone.handChanges.draw },
    };
  });
  return {
    version: 1,
    entered: enteredOf([...new Set(sessions.flatMap(({ heats }) => heats.flat()))]),
    handChanges: Object.assign({}, ...made.map((s) => s.byHand)),
    nodes: Object.assign({ entrants: { id: "entrants", type: "entrants", title: "Entrants", x: 0, y: 0, ins: {} } }, ...made.map((s) => s.nodes)),
    frames: made.map((s) => s.frame),
    turns,
  };
}

// The British Championships shape: a qualifying draw into one open qualifying group, then a
// finals seeding into tiered finals scored on points, stacked into the event result.
// `hand` pre-fills the qualifying heats ({ H1: [pilotIds] }); leave it out for a random draw.
// Finals race smallest first (D C B A) unless `sequence` says otherwise.
function championship({
  entrants = [],
  qualifyingSessionId,
  finalsSessionId,
  heats = 5,
  seatsPerHeat = 6,
  hand = null,
  qualifying = {},
  finals = {},
} = {}) {
  const names = finals.names || ["A", "B", "C", "D"];
  const finalSeats = finals.seats || 6;
  const nodes = {};
  const add = (n) => {
    nodes[n.id] = { ins: {}, ...n };
  };
  const heatKeys = [...Array(heats).keys()].map((i) => `H${i + 1}`);
  const finalIds = names.map((name) => `final-${name}`);

  add({ id: "entrants", type: "entrants", title: "Entrants", x: 0, y: 110 });
  add({
    id: "qualifying-draw",
    type: "draw",
    title: "Qualifying draw",
    x: 220,
    y: 40,
    seeding: hand ? "hand" : "random",
    lineups: heatKeys.map((key, i) => ({ key, label: `Heat ${i + 1}`, seats: seatsPerHeat })),
    ins: { in: [ref("entrants", "out")] },
  });
  add({
    id: "qualifying",
    type: "rankingGroup",
    ...newRaceRules(),
    title: "Qualifying",
    code: "Q",
    x: 470,
    y: 0,
    rankingMode: qualifying.rankingMode || "consecutive",
    raceDistance: qualifying.raceDistance ?? null,
    scoringLaps: qualifying.scoringLaps ?? null,
    repeats: "open",
    combine: "best",
    points: [],
    lineups: heatKeys.map((key, i) => ({ label: `Heat ${i + 1}`, code: key, seats: seatsPerHeat })),
    outs: [{ key: "rank", label: "Ranking", role: "flow", from: 0, to: null }],
    ins: Object.fromEntries(heatKeys.map((key, i) => [`lu${i}`, [ref("qualifying-draw", key)]])),
  });
  add({ id: "qualifying-board", type: "board", title: "Qualifying board", name: "qualifying", x: 790, y: 470, ins: { in: [ref("qualifying", "rank")] } });
  add({
    id: "finals-seeding",
    type: "draw",
    title: "Finals seeding",
    x: 790,
    y: 50,
    seeding: "inorder",
    lineups: names.map((name) => ({ key: name, label: `${name} Final`, seats: finalSeats })),
    ins: { in: [ref("qualifying", "rank")] },
  });
  names.forEach((name, i) =>
    add({
      id: `final-${name}`,
      type: "rankingGroup",
      ...newRaceRules(),
      title: `${name} Final`,
      code: name,
      x: 1070,
      y: i * 214,
      rankingMode: finals.rankingMode || "race_result",
      raceDistance: finals.raceDistance ?? 3,
      scoringLaps: null,
      repeats: finals.repeats || 3,
      combine: "points",
      points: finals.points || [10, 7, 5, 3, 1, 0],
      lineups: [{ label: `${name} Final`, code: name, seats: finalSeats }],
      outs: [{ key: "rank", label: "Ranking", role: "flow", from: 0, to: null }],
      ins: { lu0: [ref("finals-seeding", name)] },
    })
  );
  // Withdrawn pilots leave the seeding by "rest"; the last tier places them below every final.
  add({
    id: "event-result",
    type: "standings",
    title: "Event result",
    x: 1370,
    y: 250,
    rule: "tie",
    tiers: names.map((name) => ({ label: `${name} Final`, elim: false })).concat([{ label: "Not in a final", elim: false }]),
    ins: Object.assign(
      Object.fromEntries(finalIds.map((id, i) => [`t${i}`, [ref(id, "rank")]])),
      { [`t${names.length}`]: [ref("finals-seeding", "rest")] }
    ),
  });
  add({ id: "event-result-board", type: "board", title: "Event result board", name: "event-result", x: 1630, y: 250, ins: { in: [ref("event-result", "out")] } });

  return {
    version: 1,
    entered: enteredOf([...entrants]),
    handChanges: hand ? { "qualifying-draw": byHand(hand) } : {},
    nodes,
    results: ["event-result"],
    frames: [
      { id: "qualifying", sessionId: qualifyingSessionId ?? null, nodes: ["qualifying-draw", "qualifying"], running: { order: "linear", sequence: ["qualifying"] } },
      {
        id: "finals",
        sessionId: finalsSessionId ?? null,
        nodes: finalIds,
        running: { order: "interleave", sequence: (finals.sequence || [...names].reverse()).map((name) => `final-${name}`) },
      },
    ],
  };
}

// Twenty-three entrants hand-drawn into the championship's five qualifying heats, so tests
// know who races whom.
const DRAWN_ENTRANTS = [...Array(23).keys()].map((i) => i + 1);
const DRAWN_HEATS = { H1: [1, 2, 3, 4, 5], H2: [6, 7, 8, 9, 10], H3: [11, 12, 13, 14, 15], H4: [16, 17, 18, 19], H5: [20, 21, 22, 23] };

// Round one of the championship's qualifying, as `state.runs`: the drawn heats, lower ids faster.
function drawnRoundOne() {
  const runs = {};
  Object.values(DRAWN_HEATS).forEach((pilots, li) => {
    runs[`qualifying:1:${li}`] = {
      seq: li + 1,
      entries: pilots.map((id, i) => ({ pilotId: id, position: i + 1, laps: 3, bestConsecMs: 100000 + id * 100, bestLapMs: 33000 + id * 30, totalTimeMs: 100000 + id * 100 })),
    };
  });
  return runs;
}

// A race-result run from a finishing order, a second apart.
const raceRun = (order, seq) => ({
  seq,
  entries: order.map((id, i) => ({ pilotId: id, position: i + 1, laps: 3, totalTimeMs: 150000 + i * 1000, bestLapMs: 45000 })),
});

// The championship as `eventId`'s format, in sessions named Qualifying (the event's own first
// session, renamed) and Finals, for a test to save through the format's save route, its pilots entered.
function championshipFor(raceStore, eventId, params = {}) {
  const [first] = raceStore.listSessions(eventId);
  const qualifyingSessionId = first ? raceStore.updateSession(first.id, { name: "Qualifying" }).id : raceStore.createSession(eventId, { name: "Qualifying" }).id;
  const finalsSessionId = raceStore.createSession(eventId, { name: "Finals" }).id;
  const { entered, handChanges, ...graph } = championship({ ...params, qualifyingSessionId, finalsSessionId });
  raceStore.saveEntered(eventId, entered);
  raceStore.saveHandChanges(eventId, handChanges);
  return graph;
}

// A format of one bracket node group in one session, built by the engine's own edits: `pilotIds`
// are its entrants and `settings` the group's (bracket, final, reset...).
function bracketGraph(pilotIds, settings, sessionId = 1) {
  const { applyEdit } = require("../services/formatEngine/edits");
  const empty = {
    entered: enteredOf(pilotIds),
    nodes: { entrants: { id: "entrants", type: "entrants", title: "Entrants", ins: {}, x: 0, y: 0 } },
    frames: [{ id: "bracket", sessionId, nodes: [], running: { order: "linear", sequence: [] } }],
  };
  return [
    { op: "addNode", type: "nodeGroup", session: "bracket" },
    { op: "updateNode", node: "bracket", set: settings },
    { op: "connect", from: { node: "entrants", out: "out" }, to: { node: "bracket", in: "in" } },
  ].reduce((g, edit) => applyEdit(g, edit).graph, empty);
}

// Each group scored as its settings say, as the store would resolve them.
const formatsOf = (graph) =>
  Object.fromEntries(
    Object.values(graph.nodes)
      .filter((n) => n.type === "rankingGroup")
      .map((n) => [n.id, { rankingMode: n.rankingMode, raceDistance: n.raceDistance, scoringLaps: n.scoringLaps ?? 3 }])
  );

// The format, its state and its running order, as raceStore.getBoardInputs hands them to the boards.
const boardFormat = (graph, state) => ({ graph, state: enteredWith(graph, state), slots: evaluateFormat(graph, state).order.slots });

module.exports = { byHand, evaluateFormat, evaluate, dryRun, fitLineups, enteredOf, saveFormat, sessionsFormat, boardFormat, formatsOf, bracketGraph, oneGroupFormat, handDrawnFormat, formatWithRaces, championship, championshipFor, DRAWN_ENTRANTS, DRAWN_HEATS, drawnRoundOne, raceRun };
