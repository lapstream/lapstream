"use strict";

// The disciplines of an event's entrants (raceStore/entrants.js, getEntered). A `key` is an output of the format's
// Entrants node, so it stays as it is when the name changes.

const sameName = (a, b) => a?.toLowerCase() === b?.toLowerCase();

// Adds a discipline called `name`, flown by nobody, and answers it.
function addDiscipline(disciplines, name) {
  const taken = new Set(disciplines.map((d) => d.key));
  let i = 2;
  while (taken.has(`d${i}`)) i++;
  const added = { key: `d${i}`, name, pilotIds: [] };
  disciplines.push(added);
  return added;
}

// The wires out of a format's Entrants node.
const entrantsWires = (graph) => {
  const id = Object.values(graph.nodes).find((n) => n.type === "entrants")?.id;
  return Object.values(graph.nodes).flatMap((n) => Object.values(n.ins || {}).flat()).filter((ref) => ref.node === id);
};

module.exports = { addDiscipline, entrantsWires, sameName };
