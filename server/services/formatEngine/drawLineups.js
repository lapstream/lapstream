"use strict";

const { groupFilledBy } = require("./evaluate");

// Adding and removing a draw's line-ups, with the wires, hand edits and group line-ups that go with
// them: shared by the structural edits (edits.js) and the draws that make their own (fitLineups.js).

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

// The first prefix-and-number key not taken, counting up from `start`: H5, H6...
function freeKey(prefix, taken, start) {
  let i = Math.max(1, start);
  while (taken.has(`${prefix}${i}`)) i++;
  return `${prefix}${i}`;
}

// The name that carries on from `name`, or null when it ends in no number and has no letter standing
// alone: "Heat 4" after "Heat 3", "Sport C Final" after "Sport B Final", and so for codes, H4, C and SC.
// Names in `taken` are passed over.
function nextName(name, taken) {
  const numbered = /^(.*?)(\d+)$/.exec(name || "");
  if (numbered) return freeKey(numbered[1], taken, Number(numbered[2]) + 1);
  const lettered = /^(.* |[A-Z])?([A-Z])( .*)?$/.exec(name || "");
  if (!lettered) return null;
  const [, before = "", letter, after = ""] = lettered;
  const names = [...LETTERS.slice(LETTERS.indexOf(letter) + 1)].map((l) => before + l + after);
  return names.find((next) => !taken.has(next)) || null;
}

// What a new line-up at the end of `lineups` is called: `field` ("label", "code", or a draw's "key")
// carrying on from the last, else numbered as a heat.
function nextLineup(lineups, field, heat) {
  const taken = new Set(lineups.map((lu) => lu[field]));
  return nextName(lineups[lineups.length - 1]?.[field], taken) || freeKey(heat, taken, lineups.length + 1);
}

// Removes the wires leaving one output of a node, or all of its outputs when `outKey` is null.
function dropWiresFrom(graph, nodeId, outKey) {
  Object.values(graph.nodes).forEach((n) => {
    Object.keys(n.ins || {}).forEach((key) => {
      n.ins[key] = n.ins[key].filter((r) => !(r.node === nodeId && (outKey == null || r.out === outKey)));
      if (!n.ins[key].length) delete n.ins[key];
    });
  });
}

// Inputs keyed by position ("lu2", "t3") move up one past a removed line-up, tier or ranking. Any other
// input, such as a qualifying ranking, stays as it is.
function closeGap(n, prefix, index) {
  const ins = {};
  Object.entries(n.ins || {}).forEach(([key, refs]) => {
    const i = /^\D+\d+$/.test(key) ? Number(key.slice(prefix.length)) : -1;
    if (i < index) ins[key] = refs;
    else if (i > index) ins[`${prefix}${i - 1}`] = refs;
  });
  n.ins = ins;
}

// Removes a group's line-up and closes the gap: its line-ups are numbered by position, so the
// ones after it move up.
function dropGroupLineup(group, index) {
  group.lineups = group.lineups.filter((x, i) => i !== index);
  closeGap(group, "lu", index);
}

// Adds a line-up at the end of a draw, sized and named after the one before it, and to the group it
// fills heat for heat, wired. Answers the line-up and that group, or null for none.
function addDrawLineup(graph, draw) {
  const filled = groupFilledBy(graph, draw);
  const { lineups } = draw;
  const item = { key: nextLineup(lineups, "key", "H"), label: nextLineup(lineups, "label", "Heat "), seats: lineups[lineups.length - 1]?.seats || 6 };
  draw.lineups = lineups.concat([item]);
  if (filled) {
    filled.ins[`lu${filled.lineups.length}`] = [{ node: draw.id, out: item.key }];
    filled.lineups = filled.lineups.concat([{ label: item.label, code: nextLineup(filled.lineups, "code", "H"), seats: item.seats }]);
  }
  return { item, filled };
}

// Removes a draw's line-up with the wires and hand edits that named it, and from the group it fills
// heat for heat. Answers that group, or null for none.
function dropDrawLineup(graph, draw, index) {
  const filled = groupFilledBy(graph, draw);
  const { key } = draw.lineups[index];
  draw.lineups = draw.lineups.filter((x, i) => i !== index);
  dropWiresFrom(graph, draw.id, key);
  if (draw.hand) delete draw.hand[key];
  draw.pins = Object.fromEntries(Object.entries(draw.pins || {}).filter(([, to]) => to !== key));
  Object.values(draw.sinceDealt || {}).forEach((kept) => {
    if (kept.seat === key) kept.seat = null;
  });
  if (filled) dropGroupLineup(filled, index);
  return filled;
}

module.exports = { LETTERS, freeKey, nextLineup, dropWiresFrom, closeGap, dropGroupLineup, addDrawLineup, dropDrawLineup };
