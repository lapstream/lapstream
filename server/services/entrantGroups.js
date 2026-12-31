"use strict";

const { FormatError } = require("./formatError");
const { addDiscipline, sameName } = require("./disciplines");

// What an event's entrants are grouped by, its disciplines and its classes, and the changes to them that PATCH
// /api/events/:id/entrants takes (docs/ideas/entrants.md). Each changes `entered` (raceStore/entrants.js, getEntered).

const isMap = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const bad = (message) => new FormatError(message, 400, "BAD_ENTRANTS");

// A change to the event's `what`, its three lists each there to go through.
function asked(change, what) {
  const { rename = [], add = [], remove = [] } = isMap(change) ? change : { rename: null };
  if (![rename, add, remove].every(Array.isArray) || ![...rename, ...add].every(isMap)) throw bad(`Say which ${what} to add, rename or remove, each as a list.`);
  return { rename, add, remove };
}

function nameGiven(name, what) {
  if (typeof name !== "string" || !name.trim()) throw bad(`A ${what} needs a name.`);
  return name.trim();
}

// Refuses `names` where one is blank or two are the same.
function checkNames(names, what) {
  names.forEach((name, i) => {
    nameGiven(name, what);
    if (names.slice(0, i).some((other) => sameName(other, name))) throw bad(`There's already a ${what} called ${name}.`);
  });
}

// An only discipline is what everyone flies, and has no name.
// Changes `entered`'s disciplines: `rename` takes `{ key, name }` and `add` `{ name }`, with the `key`, `place` and
// `pilotIds` of one to be put back as it was; `remove` takes keys, and whoever flies in no other goes with it.
function changeDisciplines(entered, change) {
  const { rename, add, remove } = asked(change, "disciplines");
  const named = (key) => {
    const found = entered.disciplines.find((d) => d.key === key);
    if (!found) throw bad(`The event has no discipline "${key}".`);
    return found;
  };
  rename.forEach(({ key, name }) => (named(key).name = nameGiven(name, "discipline")));
  add.forEach(({ name, key, place, pilotIds = [] }) => {
    const added = addDiscipline(entered.disciplines, nameGiven(name, "discipline"));
    if (key !== undefined) {
      if (!/^(out|d\d+)$/.test(key) || entered.disciplines.some((d) => d !== added && d.key === key)) throw bad(`A discipline can't go back as "${key}".`);
      added.key = key;
    }
    added.pilotIds = pilotIds.filter((id) => entered.pilotIds.includes(id));
    if (Number.isInteger(place)) entered.disciplines.splice(place, 0, entered.disciplines.pop());
  });
  remove.forEach((key) => {
    const gone = named(key);
    entered.disciplines = entered.disciplines.filter((d) => d !== gone);
  });
  if (!entered.disciplines.length) throw bad("An event has at least one discipline.");
  if (entered.disciplines.length === 1) entered.disciplines[0].name = null;
  else checkNames(entered.disciplines.map((d) => d.name), "discipline");
}

// Changes `entered`'s classes: `rename` takes `{ name, to }`, `add` `{ name }`, with the `place` and `pilotIds` of one to
// be put back as it was, and `remove` names, whose pilots are left without a class. With none, the event is Open to
// everyone. Answers the new name of each one renamed, by its old name.
function changeClasses(entered, change) {
  const { rename, add, remove } = asked(change, "classes");
  const placeOf = (name) => {
    const place = entered.classes.indexOf(name);
    if (place < 0) throw bad(`The event has no class "${name}".`);
    return place;
  };
  const places = rename.map(({ name }) => placeOf(name));
  const renamed = new Map(rename.map(({ name, to }) => [name, nameGiven(to, "class")]));
  places.forEach((place, i) => (entered.classes[place] = renamed.get(rename[i].name)));
  const classOf = Object.entries(entered.classOf).map(([pilotId, name]) => [pilotId, renamed.get(name) ?? name]);
  add.forEach(({ name, place = entered.classes.length, pilotIds = [] }) => {
    const added = nameGiven(name, "class");
    entered.classes.splice(place, 0, added);
    classOf.push(...pilotIds.filter((id) => entered.pilotIds.includes(id)).map((pilotId) => [pilotId, added]));
  });
  checkNames(entered.classes, "class");
  remove.forEach((name) => entered.classes.splice(placeOf(name), 1));
  if (entered.classes.length === 1 && (add.length || remove.length)) throw bad("An event is split into two classes or more. For everyone to race together, go back to Open.");
  entered.classOf = Object.fromEntries(classOf.filter(([, name]) => entered.classes.includes(name)));
  return renamed;
}

// Puts each of `pilotIds` who has no class in the one they usually fly in, where it is one of `names`, which are the
// event's. `usualClassOf(pilotId)` is a pilot's, or null. One given already stays, as it may have been chosen for this event.
function giveUsualClasses(entered, pilotIds, usualClassOf, names = entered.classes) {
  pilotIds
    .filter((id) => !entered.classOf[id])
    .forEach((id) => {
      const usual = usualClassOf(id);
      const its = usual && names.find((name) => sameName(name, usual));
      if (its) entered.classOf[id] = its;
    });
}

module.exports = { bad, changeClasses, changeDisciplines, giveUsualClasses, isMap };
