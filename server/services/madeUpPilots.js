"use strict";

// Made-up pilots, for trying a format before anyone is entered, or one that belongs to no event: "Pilot 1" onwards, on
// negative ids so that none can be a real pilot's. Their teams are the same.

// How many are entered where nobody says.
const USUAL_FIELD = 12;
const PER_TEAM = 3;

const madeUpIds = (ids) => ids.filter((id) => id < 0);

// Those among some pilots' ids, each with a name.
const namesOfMadeUp = (pilotIds) => madeUpIds(pilotIds).map((pilotId) => ({ pilotId, name: `Pilot ${-pilotId}` }));

// The same for teams, as raceStore.teamIdentities gives real ones.
const madeUpTeams = (teamIds) => madeUpIds(teamIds).map((teamId) => ({ teamId, name: `Team ${-teamId}`, color: null, logoExt: null }));

// `field` of them as those entered in an event with these disciplines and classes. Each is in every discipline, as nothing
// says how a field would split between them, and they take the classes in turn, so that every class has races. One class
// alone is a saved format's from before they were all saved with it, and the rest have none.
function enterMadeUp(field, { disciplines, classes }) {
  const pilotIds = Array.from({ length: field }, (_, i) => -(i + 1));
  const turns = classes.length === 1 ? [...classes, null] : classes;
  const given = pilotIds.map((id, i) => [id, turns[i % turns.length]]).filter(([, name]) => name);
  return { pilotIds, disciplines: disciplines.map(({ key, name }) => ({ key, name, pilotIds })), classes, classOf: Object.fromEntries(given) };
}

// The engine's state for a format that nobody has raced, with `entered` in it, all of them made up. `rules` are the
// `scoringLaps` and `eventRules` its races go by, and its `sessionNames`, by frame.
function unracedState(entered, seed, rules) {
  const teams = Math.ceil(entered.pilotIds.length / PER_TEAM);
  const teamOf = Object.fromEntries(entered.pilotIds.map((id, i) => [id, -((i % teams) + 1)]));
  return { entered, runs: {}, locks: {}, acks: {}, handChanges: {}, stops: {}, pinned: null, unslotted: [], seed, teamOf, ...rules };
}

module.exports = { USUAL_FIELD, enterMadeUp, madeUpTeams, namesOfMadeUp, unracedState };
