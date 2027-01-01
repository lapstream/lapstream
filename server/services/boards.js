"use strict";

const { evaluate, runningOrder } = require("./formatEngine");
const { outLabel } = require("./formatEngine/edits");
const { pooledInto, roundComplete } = require("./formatEngine/evaluate");
const { rankingOfRace } = require("./formatEngine/groupRanking");
const { buildBrackets, stakesOf } = require("./bracketBoards");
const { seedingOf, seededInto } = require("./seeding");
const { teamsView } = require("./formatEngine/serialize");
const { dressBoard, consistencyOf, trapsAndStopsRow, computeConsistencySpread } = require("./raceDeltas");

// The overlays' boards, built from the event's format and published ready to render:
// `liveBoard`, the ranking the race in progress counts towards, `boards`, every board the
// format names, `brackets`, every double elimination as the bracket overlay draws it
// (bracketBoards.js), `teamBoards`, every Team standings node's teams by its name, and
// `seeding`, where each ranking seeds its pilots (seeding.js). Each board is dressed by `dressBoard` -- gaps, tone, movement, pace groups -- so a
// board reads the same whichever one an overlay picks. See docs/design/format-graph.md.
//
// The race in progress joins its group as a provisional run, so a board moves while it is
// flown. Only in a group ranked on each pilot's best window or N fastest laps: there a live
// figure can only improve a pilot, so merging it is safe. A race-result group waits for the
// flag.
//
// Races outside the format rank nothing: an event without one has no boards, and a session
// the format doesn't run has no live board.
//
// Pure: the store gathers the inputs (raceStore.getBoardInputs), the caller passes the live
// race's figures.

// The figure a group's board shows: its points, its wins, or a time.
function figureOf(combine) {
  return combine === "points" || combine === "wins" ? combine : "time";
}

// The figure a section is ranked on, as its column header. Kept to about six letters: it
// heads the timing tower's narrowest scoring column at 14px, where "RACE TIME" wraps.
function figureLabel(format, figure) {
  if (figure === "points") return "POINTS";
  if (figure === "wins") return "WINS";
  if (format && format.rankingMode === "race_result") return "TOTAL";
  if (format && format.rankingMode === "fastest_laps") return `AVG ${format.scoringLaps || 3}`;
  return `${(format && format.scoringLaps) || 3} LAP`;
}

// One pilot's row from the engine's group ranking (formatEngine/rank.js). A points group
// shows points and a wins group the races won; every other group a time: the best window
// or race, or the one race.
function entryOf(stats, standings, live) {
  const onTime = figureOf(stats.kind) === "time";
  const time = stats.kind === "best" ? stats.best : stats.time;
  const scoringMs = onTime && Number.isFinite(time) && time > 0 ? time : null;
  const totals = (standings && standings.totalsByPilot && standings.totalsByPilot[stats.p]) || {};
  return {
    pilotId: stats.p,
    achieved: onTime ? scoringMs !== null : stats.runs > 0,
    scoringMs,
    points: stats.kind === "points" ? stats.pts : null,
    wins: stats.kind === "wins" ? stats.wins : null,
    laps: stats.laps,
    bestLapMs: stats.bestLap,
    ...consistencyOf(totals, Number.isFinite(totals.laps) ? totals.laps : 0),
    // Event-wide like consistency, whatever the board ranks.
    ...trapsAndStopsRow(totals),
    inCurrentRace: Boolean(live && (live.pilotBest[stats.p] || live.pilotBestConsecutive[stats.p])),
  };
}

// What a board is called: the ranking it reads, past any reroutes, and from a class filter the classes too, as each side of
// one can have a board. Its own title while nothing is wired in.
function titleOf(graph, nodeId) {
  const node = graph.nodes[nodeId];
  const [ref] = (node.ins || {}).in || [];
  const source = ref && graph.nodes[ref.node];
  if (!source) return node.title;
  if (source.type === "reroute") return titleOf(graph, source.id);
  return source.type === "classFilter" ? `${titleOf(graph, source.id)}, ${outLabel(source, ref.out)}` : source.title;
}

// A board's sections in one evaluation: `{ label, figure, group, items }`, where items are the
// engine's seats with a pilot, in board order. A standings board has a section per tier; a
// board fed straight by a group has one. Seats still waiting for a pilot ("A · 1st") are left
// out: there is nobody to show.
function sectionsOf(ev, boardId, graph) {
  const input = ev.info[boardId] && ev.info[boardId].input;
  const items = input ? input.items.filter((it) => it.p && it.m) : [];
  const sections = [];
  items.forEach((it) => {
    const label = it.tier ?? it.lineup ?? graph.nodes[it.m.group]?.title ?? null;
    let section = sections[sections.length - 1];
    if (!section || section.label !== label) {
      section = { label, figure: figureOf(it.m.kind), group: it.m.group, items: [] };
      sections.push(section);
    }
    section.items.push(it);
  });
  return sections;
}

// Where each pilot stood on a board, from its sections.
function placesOf(sections) {
  const places = new Map();
  let index = 0;
  sections.forEach((section) =>
    section.items.forEach((it) => {
      index += 1;
      places.set(it.p, { position: it.place || it.pos || index, stats: it.m });
    })
  );
  return places;
}

// The ranking groups whose races a node is worked out from: the ones feeding it, past any draws,
// standings and pools, but not the earlier groups that seeded those.
function groupsBehind(graph, nodeId) {
  const node = graph.nodes[nodeId];
  if (!node) return [];
  if (node.type === "rankingGroup") return [nodeId];
  return Object.values(node.ins || {}).flat().flatMap((ref) => groupsBehind(graph, ref.node));
}

// The last race that counts towards a node's ranking, `{ nameInRound, roundName }`, or null before
// the first: what an overlay says a board is "at the end of". The event's last race isn't it, as a
// final's board has had none while qualifying's last heat is still the event's. `li` is the line-up
// alone when its group ranks them one after another.
function asAtOf({ graph, state, slots }, nodeId, li = null) {
  const groups = groupsBehind(graph, nodeId);
  const counts = (slot) => groups.includes(slot.group) && (!graph.nodes[slot.group].rankByLineup || li == null || slot.li === li);
  const raced = slots.filter((slot) => state.runs[slot.id] && counts(slot));
  if (!raced.length) return null;
  const last = raced.reduce((latest, slot) => (state.runs[slot.id].seq > state.runs[latest.id].seq ? slot : latest));
  return { nameInRound: last.nameInRound, roundName: last.roundName };
}

// Dresses a board's sections against where its pilots stood before the movement heat, or
// with no movement when `before` is null. A pilot not on the board before -- one who flew
// without a seat -- held no place, so arrives with the heat like a pilot who had no figure.
// `into` is where the board's pilots are heading, from a board of one ranking (seedsOf).
function dress({ name, title, asAt = null, sections, into, before, formats, standings, live }) {
  const baselineByPilot = new Map();
  if (before) {
    sections.forEach((section) => section.items.forEach((it) => baselineByPilot.set(it.p, { position: null, achieved: false })));
    before.forEach((place, pilotId) => {
      baselineByPilot.set(pilotId, { position: place.position, achieved: entryOf(place.stats, standings, live).achieved });
    });
  }
  let index = 0;
  const parts = sections.map((section) => ({
    label: section.label,
    figure: section.figure,
    figureLabel: figureLabel(formats[section.group], section.figure),
    entries: section.items.map((it) => entryOf(it.m, standings, live)),
    positions: section.items.map((it) => {
      index += 1;
      return it.place || it.pos || index;
    }),
  }));
  return assembled({ name, title, asAt, seededInto: into }, parts, baselineByPilot);
}

// A board from its `parts`, each a section with its ranked entries and their places, measured against where its pilots stood
// before (raceDeltas.js, dressBoard). `about` is what the board says of itself.
function assembled(about, parts, baselineByPilot) {
  const dressed = parts.map(({ figure, entries, positions }) => dressBoard(entries, { figure, baselineByPilot, positions }));
  const rows = dressed.flatMap((part, i) => part.rows.map((row) => ({ ...row, section: parts[i].label })));
  return {
    ...about,
    sections: parts.map(({ label, figure, figureLabel: heading }) => ({ label, figure, figureLabel: heading })),
    rows,
    // Pace groups compare times across one field, so only a board of one field has them.
    paceClusters: parts.length === 1 ? dressed[0].clusters : [],
    consistencySpread: computeConsistencySpread(rows),
    // Whether anyone on the board has a reading, so a column stays hidden until someone
    // does: the feed can't say an event has speed traps or pit stops before the first one.
    hasTopSpeed: rows.some((row) => row.topSpeedKph !== null),
    hasPitStops: rows.some((row) => row.pitStopCount > 0),
  };
}

// The places `rows` have among themselves: those level before are level still. Each has its `place` among more pilots, best first.
function placesAmong(rows) {
  const places = [];
  rows.forEach((row, i) => places.push(i > 0 && row.place === rows[i - 1].place ? places[i - 1] : i + 1));
  return places;
}

// `board` with only the pilots `isIn(pilotId)` says, as a leaderboard of its own: their places, gaps, pace groups and
// movement are among themselves. It heads for no later line-ups, as those are filled from everyone's.
function boardAmong(board, isIn) {
  const { name, title, asAt, sections } = board;
  // Which section each row is in, by where the label changes, as two sections could have the same one.
  let at = 0;
  const everyone = board.rows.map((row) => {
    if (row.section !== sections[at].label) at += 1;
    return { row, at };
  });
  const own = everyone.filter(({ row }) => isIn(row.pilotId));
  // A place is only level with another of its own section.
  const places = placesAmong(own.map((entry) => ({ place: `${entry.at}:${entry.row.position}` })));
  const before = own.flatMap(({ row }) => row.baselinePosition ?? []);
  const placeBefore = ({ baselinePosition: was }) => (was === null ? null : 1 + before.filter((place) => place < was).length);
  const moved = own.filter(({ row }) => row.placesGained !== null || row.enteredBoard);
  const baselineByPilot = new Map(moved.map(({ row }) => [row.pilotId, { position: placeBefore(row), achieved: row.placesGained !== null }]));
  const parts = sections.map((section, i) => {
    const rows = own.map((entry, j) => ({ ...entry, place: places[j] })).filter((entry) => entry.at === i);
    return { ...section, entries: rows.map(({ row }) => row), positions: rows.map(({ place }) => place) };
  });
  return assembled({ name, title, asAt, seededInto: [] }, parts.filter(({ entries }) => entries.length), baselineByPilot);
}

// The later line-ups a board's pilots are heading for (seededInto), from its sections: a board of
// one ranking's. Stacked tiers are where pilots finished, so they seed nothing.
const seedsOf = (graph, ev, sections) =>
  sections.length === 1 ? seededInto(graph, ev, sections[0].group, sections[0].items.map((it) => it.p)) : [];

// The race in progress as a run the engine can rank: each pilot's best window, N-fastest
// average and best lap so far, their lap times, and their laps.
function liveRun(live) {
  const ids = new Set([
    ...Object.keys(live.totalsByPilot || {}),
    ...Object.keys(live.pilotBestConsecutive || {}),
    ...Object.keys(live.pilotBest || {}),
  ]);
  const fastest = live.pilotFastestLaps || {};
  return {
    seq: Number.MAX_SAFE_INTEGER,
    entries: [...ids].map((pilotId) => ({
      pilotId,
      bestConsecMs: live.pilotBestConsecutive[pilotId]?.bestConsecMs ?? null,
      fastestAvgMs: fastest[pilotId]?.averageMs ?? null,
      fastestLapsMs: fastest[pilotId]?.lapsMs || [],
      bestLapMs: live.pilotBest[pilotId]?.lapMs ?? null,
      laps: live.totalsByPilot?.[pilotId]?.laps ?? 0,
      totalTimeMs: null,
      position: null,
    })),
  };
}

const NOBODY = { pilotBest: {}, pilotBestConsecutive: {}, pilotFastestLaps: {}, totalsByPilot: {} };

// One group's whole ranking as a board, dressed against the same group in `before` (null when
// there is no movement to measure). The live board is this for the group the race in progress
// counts towards, not a board node's slice -- or for the Pooled ranking that group's races are
// pooled into, so qualifying split across sessions shows every round. A Pooled ranking reads
// as a group here: it has a title, a way of combining runs and a ranking. In a group whose line-ups are
// ranked one after another, it is only the ranking of the race's own line-up, `li`.
function groupBoard(graph, { groupId, li }, now, before, context) {
  const { title } = rankingOfRace(graph, now, groupId, li);
  const sections = (ev) => [
    {
      label: title,
      figure: figureOf(graph.nodes[groupId].combine),
      group: groupId,
      items: (rankingOfRace(graph, ev, groupId, li).ranking || []).map((m, i) => ({ p: m.p, m, pos: i + 1 })),
    },
  ];
  const shown = sections(now);
  return dress({ ...context, name: null, title, sections: shown, into: seedsOf(graph, now, shown), before: before && placesOf(sections(before)) });
}

// The boards of an event's format; see buildBoards.
function formatBoards(inputs, standings, live) {
  const { graph, state, liveSlot, liveGroupId, liveLineup, movementSlot, liveRaceSlotted, formats } = inputs;

  const group = liveSlot ? graph.nodes[liveSlot.group] : null;
  const flowing = live && group && !liveRaceSlotted && group.rankingMode !== "race_result" && group.combine === "best";
  const runs = flowing ? { ...state.runs, [liveSlot.id]: liveRun(live) } : state.runs;
  const now = evaluate(graph, { ...state, runs });
  // Movement is measured on a race: the movement heat's slot, or the race in progress joined
  // live. With neither, nobody has moved, which is not the same as holding station.
  const settled = { ...state.runs };
  if (movementSlot) delete settled[movementSlot];
  const before = movementSlot || flowing ? evaluate(graph, { ...state, runs: settled }) : null;

  const context = { formats, standings, live: live || NOBODY };
  const boards = {};
  Object.values(graph.nodes)
    .filter((n) => n.type === "board")
    .forEach((n) => {
      const sections = sectionsOf(now, n.id, graph);
      boards[n.name] = dress({
        ...context,
        name: n.name,
        title: titleOf(graph, n.id),
        asAt: asAtOf(inputs, n.id),
        sections,
        into: seedsOf(graph, now, sections),
        before: before && placesOf(sectionsOf(before, n.id, graph)),
      });
    });
  const shownId = liveGroupId && (pooledInto(graph, liveGroupId)?.id ?? liveGroupId);
  const liveBoard = shownId ? groupBoard(graph, { groupId: shownId, li: liveLineup }, now, before, { ...context, asAt: asAtOf(inputs, shownId, liveLineup) }) : null;
  // The running order is only worked out again for a format with a bracket to draw.
  const bracketed = Object.values(graph.nodes).some((n) => n.type === "nodeGroup");
  const brackets = bracketed ? buildBrackets(graph, now, runningOrder(graph, now, { ...state, runs }), inputs.pilots) : [];
  // From the races as recorded: with the race in progress joined, the last qualifying heat
  // would complete qualifying when it went green.
  const seeding = seedingOf(graph, flowing ? evaluate(graph, state) : now);
  const throughPlaces = liveSlot ? throughPlacesOf(graph, liveSlot.group) : null;
  return { liveBoard, boards, brackets, teamBoards: teamBoardsOf(inputs, now), seeding, throughPlaces };
}

// How many of a race's top places go through, when the places below them go another way; null
// for a race with no such cut (outside a bracket, a final, every place going the same way).
function throughPlacesOf(graph, raceId) {
  const places = stakesOf(graph, raceId)?.places;
  if (!places || places.length < 2 || places[0].outcome !== "through") return null;
  return places[0].places[places[0].places.length - 1];
}

// Every Team standings node's teams, keyed by its name: each team's place, total and pilots,
// with the team's name and colour, for the team standings overlays.
function teamBoardsOf(inputs, ev) {
  const { graph, teams = [] } = inputs;
  const byId = new Map(teams.map((t) => [t.teamId, t]));
  const teamBoards = {};
  Object.values(graph.nodes)
    .filter((n) => n.type === "teamStandings" && ev.info[n.id])
    .forEach((n) => {
      const view = teamsView(ev.info[n.id]);
      teamBoards[n.name] = {
        name: n.name,
        title: n.title,
        asAt: asAtOf(inputs, n.id),
        scoring: n.scoring,
        counting: n.counting ?? null,
        status: view.status,
        rows: view.rows.map((row) => {
          const team = byId.get(row.teamId) || {};
          return { ...row, name: team.name || `Team ${row.teamId}`, color: team.color || null, logoExt: team.logoExt || null };
        }),
      };
    });
  return teamBoards;
}

// Builds every board. `inputs` are the store's (null for an event without a format) and `live`
// the race in progress's figures (null between races). Runs on every feed tick, so a format
// that trips the engine shows no boards and is reported once rather than stopping the feed.
let lastFault = null;
const NO_BOARDS = { liveBoard: null, boards: {}, brackets: [], teamBoards: {}, seeding: [], throughPlaces: null };
function buildBoards({ inputs = null, standings = null, live = null }) {
  if (!inputs) return NO_BOARDS;
  try {
    return formatBoards(inputs, standings, live);
  } catch (error) {
    if (error.message !== lastFault) console.warn("[boards] could not build the boards:", error.message);
    lastFault = error.message;
    return NO_BOARDS;
  }
}

// A group's board measured against the same group without the races in `slots`: where they
// left each pilot, and how many places they moved them. `at` is groupBoard's. Rows carry no consistency figures:
// nothing that reads these boards shows them.
function boardWithout({ graph, state, formats }, at, slots) {
  const settled = { ...state.runs };
  slots.forEach((slot) => delete settled[slot]);
  return groupBoard(graph, at, evaluate(graph, state), evaluate(graph, { ...state, runs: settled }), {
    formats,
    standings: null,
    live: NOBODY,
  });
}

// The slots whose races count towards the same ranking as the race in `slot`: its group's, or only
// its line-up's when the group ranks its line-ups one after another.
function countedWith(graph, runs, slot) {
  const [groupId, , li] = slot.split(":");
  return Object.keys(runs).filter((key) => {
    const [otherGroup, , otherLi] = key.split(":");
    return otherGroup === groupId && (!graph.nodes[groupId].rankByLineup || otherLi === li);
  });
}

// Whether a race's board is that race alone (a bracket race; a final's first run), which its
// result already tells.
const onlyRace = ({ graph, state, movementSlot }) => countedWith(graph, state.runs, movementSlot).length < 2;

// The board of the group a finished race counted towards, measured without it. `inputs` are the
// store's with the race as the movement heat; null when the race fills no slot, or is the only
// race on its board ("P1 NEW" after a bracket race says nothing).
function raceBoard(inputs) {
  if (!inputs || !inputs.movementSlot) return null;
  if (onlyRace(inputs)) return null;
  const [groupId, , li] = inputs.movementSlot.split(":");
  return boardWithout(inputs, { groupId, li: Number(li) }, [inputs.movementSlot]);
}

// The board at the end of the round a finished race completed: `{ round, title, rows: [{
// pilotId, position, placesGained, enteredBoard }] }`, its group measured against itself
// before the round, so the movement is the round's. Null when the race fills no slot, its round
// still has races to run, or the board is that one race (onlyRace). `inputs` as for raceBoard.
function roundBoard(inputs) {
  if (!inputs || !inputs.movementSlot) return null;
  const { graph, state, movementSlot } = inputs;
  const [groupId, round, li] = movementSlot.split(":");
  const group = graph.nodes[groupId];
  const { lus } = evaluate(graph, state).info[groupId];
  // The race is a whole round of a line-up ranked on its own.
  if (!group.rankByLineup && !roundComplete(group, Number(round), state.runs, lus)) return null;
  if (onlyRace(inputs)) return null;
  const ofRound = countedWith(graph, state.runs, movementSlot).filter((key) => key.split(":")[1] === round);
  const board = boardWithout(inputs, { groupId, li: Number(li) }, ofRound);
  return {
    round: Number(round),
    title: board.title,
    rows: board.rows.map((row) => ({
      pilotId: String(row.pilotId),
      position: row.position,
      placesGained: row.placesGained,
      enteredBoard: row.enteredBoard,
    })),
  };
}

module.exports = { boardAmong, placesAmong, buildBoards, raceBoard, roundBoard };
