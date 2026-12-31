"use strict";

const { runningOrder } = require("./schedule");
const { activeWith, framesWaitedOn, toldApart, turnsOf } = require("./turns");

// Sessions taking turns as the pages show them: what each race is called beside another session's, and what can be ticked to
// take turns with what. `names` are the sessions', by frame.

// How much of an order its example spells out: rounds, or races where they swap at each.
const EXAMPLE = { round: 4, race: 6 };

const lowerFirst = (text) => text.charAt(0).toLowerCase() + text.slice(1);

// The races of sessions taking turns, by slot id, each with its `turn`, the `row` it is in ("Pro R1", or "R1" for all of
// them where they swap race by race) and its own `label` there ("H1", "Pro H1").
function turnLabels(graph, slots, names) {
  const labels = new Map();
  (graph.turns || []).forEach(({ sessions, by }) => {
    const { parts } = toldApart(sessions.map((id) => names[id]));
    const whose = (sl) => parts[sessions.indexOf(sl.frame)];
    const inSet = slots.filter((sl) => sessions.includes(sl.frame));
    const rounds = new Map();
    inSet.forEach((sl) => rounds.set(sl.turn, new Set([...(rounds.get(sl.turn) || []), sl.label])));
    inSet.forEach((sl) => {
      const round = graph.nodes[sl.group].stage ? lowerFirst(sl.label) : sl.label;
      const said = by === "round" ? { row: `${whose(sl)} ${round}`, label: sl.code } : { row: [...rounds.get(sl.turn)].join(" / "), label: `${whose(sl)} ${sl.code}` };
      labels.set(sl.id, { turn: sl.turn, ...said });
    });
  });
  return labels;
}

// The start of the order that a set of sessions makes, in words: `{ steps, goesOn }`. It shows open rounds come round again,
// and races only as far as the end of the first round, as the next one's have the same names.
function exampleOf(graph, ev, state, names, { sessions, by }) {
  const slots = runningOrder(graph, ev, { ...state, runs: {}, stops: {} }, { reach: () => 2 }).slots.filter((sl) => sessions.includes(sl.frame));
  const labels = turnLabels(graph, slots, names);
  const told = by === "race" ? slots.filter((sl) => sl.turn === 1) : slots;
  const steps = [...new Set(told.map((sl) => labels.get(sl.id)[by === "round" ? "row" : "label"]))];
  return { steps: steps.slice(0, EXAMPLE[by]), goesOn: steps.length > EXAMPLE[by] || told.length < slots.length || slots.some((sl) => sl.open) };
}

// Every other session, in running order, as one that `frame`'s could take turns with: whether it does (`isOn`), and `why` it
// can't, null when it can.
function choicesFor(graph, frame, names, waited) {
  const own = activeWith(graph, frame.id);
  return graph.frames.filter((f) => f !== frame).map(({ id }) => {
    const theirs = turnsOf(graph, id);
    const waitsFor = own.find((mine) => waited.get(id).has(mine));
    let why = null;
    if (own.includes(id)) why = null;
    else if (theirs) why = `takes turns with ${names[theirs.sessions.find((other) => other !== id)]}`;
    else if (waitsFor) why = `waits for ${names[waitsFor]}`;
    else if (own.some((mine) => waited.get(mine).has(id))) why = "has to finish first";
    return { session: id, name: names[id], isOn: own.includes(id), why };
  });
}

// What a session's panel says of taking turns, by frame: `turns`, null for one on its own, else how they swap (`by`), all
// of the sessions in their order (`sessions`) and an `example` of it; and its `turnChoices` (choicesFor).
function turnsView(graph, ev, state) {
  const names = state.sessionNames;
  const waited = new Map(graph.frames.map((frame) => [frame.id, framesWaitedOn(graph, frame)]));
  return new Map(
    graph.frames.map((frame) => {
      const set = turnsOf(graph, frame.id);
      const sessions = graph.frames.filter((f) => set?.sessions.includes(f.id)).map((f) => f.id);
      const turns = set && { by: set.by, sessions, example: exampleOf(graph, ev, state, names, set) };
      return [frame.id, { turns, turnChoices: choicesFor(graph, frame, names, waited) }];
    })
  );
}

module.exports = { turnLabels, turnsView };
