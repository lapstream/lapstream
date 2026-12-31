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

module.exports = { addDiscipline, sameName };
