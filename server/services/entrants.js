"use strict";

const { FormatError } = require("./formatService");
const { addDiscipline, sameName } = require("./disciplines");

const isMap = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const bad = (message) => new FormatError(message, 400, "BAD_ENTRANTS");

// Moves a pilot just entered up to `place` in the event's list, and in each of their disciplines to before the first of its
// pilots who comes after them there.
function putBack(entered, pilotId, place) {
  if (!Number.isInteger(place) || place < 0) throw bad("A place in the list is a whole number from 0.");
  entered.pilotIds.pop();
  entered.pilotIds.splice(place, 0, pilotId);
  const after = new Set(entered.pilotIds.slice(place + 1));
  entered.disciplines.forEach((d) => {
    if (d.pilotIds.at(-1) !== pilotId) return;
    d.pilotIds.pop();
    const at = d.pilotIds.findIndex((id) => after.has(id));
    d.pilotIds.splice(at < 0 ? d.pilotIds.length : at, 0, pilotId);
  });
}

// Changes `entered`'s disciplines: `rename` takes `{ key, name }` and `add` `{ name }`, with the `key`, `place` and
// `pilotIds` of one to be put back as it was; `remove` takes keys, and whoever flies in no other goes with it.
function changeDisciplines(entered, { rename = [], add = [], remove = [] }) {
  if (![rename, add, remove].every(Array.isArray) || ![...rename, ...add].every(isMap)) throw bad("Say which disciplines to add, rename or remove, each as a list.");
  const named = (key) => {
    const found = entered.disciplines.find((d) => d.key === key);
    if (!found) throw bad(`The event has no discipline "${key}".`);
    return found;
  };
  rename.forEach(({ key, name }) => (named(key).name = nameGiven(name)));
  add.forEach(({ name, key, place, pilotIds = [] }) => {
    const added = addDiscipline(entered.disciplines, nameGiven(name));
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
  checkNames(entered.disciplines);
}

const nameGiven = (name) => {
  if (typeof name !== "string" || !name.trim()) throw bad("A discipline needs a name.");
  return name.trim();
};

// Several disciplines each need a name of their own. An only one is what everyone flies, and has none.
function checkNames(disciplines) {
  if (disciplines.length === 1) {
    disciplines[0].name = null;
    return;
  }
  disciplines.forEach((d, i) => {
    nameGiven(d.name);
    if (disciplines.slice(0, i).some((other) => sameName(other.name, d.name))) throw bad(`There's already a discipline called ${d.name}.`);
  });
}

// The keys an entry says its pilot flies in. It needn't say where the event has only one discipline.
function flownIn(disciplines, wanted) {
  if (wanted === undefined && disciplines.length === 1) return [disciplines[0].key];
  if (!Array.isArray(wanted) || !wanted.length) throw bad("Say which of the event's disciplines they fly in.");
  const unknown = wanted.find((key) => !disciplines.some((d) => d.key === key));
  if (unknown !== undefined) throw bad(`The event has no discipline "${unknown}".`);
  return wanted;
}

// Who is entered in an event: read it, and change it (docs/ideas/entrants.md). A change is refused where it would change a
// line-up that has raced (formatService.saveEntered).
function createEntrantsService({ raceStore, formatService }) {
  // The event's disciplines and classes, and its entrants in the order they were entered, each with the disciplines
  // they fly in, by key, their class or null, whether they have raced, and so can't be taken out, and whether they came too
  // late to be dealt into a line-up and are still to be put in one.
  function view(eventId) {
    const raced = formatService.racedPilotIds(eventId);
    const toPlace = formatService.pilotsToPlace(eventId);
    const { pilotIds, disciplines, classes, classOf } = raceStore.getEntered(eventId);
    return {
      disciplines: disciplines.map(({ key, name }) => ({ key, name })),
      classes,
      entrants: pilotIds.map((pilotId) => ({
        pilotId,
        disciplines: disciplines.filter((d) => d.pilotIds.includes(pilotId)).map(({ key }) => key),
        class: classOf[pilotId] ?? null,
        raced: raced.has(pilotId),
        toPlace: toPlace.has(pilotId),
      })),
    };
  }

  // The pilot called `name`, or a new one, for entering somebody not on the Roster yet.
  function pilotCalled(name) {
    if (typeof name !== "string" || !name.trim()) throw bad("A new pilot needs a name.");
    const wanted = name.trim().toLowerCase();
    const known = raceStore.listPilots().find((p) => [p.nickname, p.name].some((own) => own?.toLowerCase() === wanted));
    return (known ?? raceStore.createPilot({ name })).id;
  }

  // Changes who is entered, all at once or not at all: `remove` lists pilot ids to take out, `enter` pilots to add and
  // `change` those entered already, each `{ pilotId, disciplines, class }`. One to enter may have a `name` in place of an
  // id (pilotCalled), and a `place` in the list, from 0, to go back in where they were taken out of; the rest go at the end.
  // One already entered is left as they are by `enter`, as two people may add the same pilot. A class nobody has any
  // more goes. `disciplines` changes those (changeDisciplines), before anyone is entered in them.
  const change = (eventId, body) => raceStore.keptTogether(() => changeEntrants(eventId, body));
  function changeEntrants(eventId, { enter = [], remove = [], change: changes = [], disciplines = {} } = {}) {
    if (![enter, remove, changes].every(Array.isArray) || ![...enter, ...changes].every(isMap)) throw bad("Say who to enter, change or take out, each as a list.");
    const entered = raceStore.getEntered(eventId);
    const raced = formatService.racedPilotIds(eventId);
    const isIn = (id) => entered.pilotIds.includes(id);

    const fliesIn = (pilotId, wanted) => {
      const keys = flownIn(entered.disciplines, wanted);
      entered.disciplines.forEach((d) => {
        if (!keys.includes(d.key)) d.pilotIds = d.pilotIds.filter((id) => id !== pilotId);
        else if (!d.pilotIds.includes(pilotId)) d.pilotIds.push(pilotId);
      });
    };
    const putInClass = (pilotId, name) => {
      if (name !== null && (typeof name !== "string" || !name.trim())) throw bad("A class needs a name.");
      if (name === null) delete entered.classOf[pilotId];
      else entered.classOf[pilotId] = name.trim();
    };

    const takeOut = (pilotId) => {
      if (raced.has(pilotId)) throw new FormatError("A pilot who has raced can't be taken out of the event. On the Format page, you can withdraw them from line-ups that haven't raced.", 422, "RACED");
      entered.pilotIds = entered.pilotIds.filter((id) => id !== pilotId);
      entered.disciplines.forEach((d) => (d.pilotIds = d.pilotIds.filter((id) => id !== pilotId)));
      delete entered.classOf[pilotId];
    };
    if (!isMap(disciplines)) throw bad("Say which disciplines to add, rename or remove.");
    changeDisciplines(entered, disciplines);
    if (disciplines.remove?.length) entered.pilotIds.filter((id) => !entered.disciplines.some((d) => d.pilotIds.includes(id))).forEach(takeOut);
    remove.forEach((pilotId) => {
      if (!isIn(pilotId)) throw bad(`Pilot ${pilotId} isn't entered.`);
      takeOut(pilotId);
    });
    enter.forEach((entry) => {
      const pilotId = entry.pilotId ?? pilotCalled(entry.name);
      if (!raceStore.getPilot(pilotId)) throw bad(`There's no pilot ${pilotId}.`);
      if (isIn(pilotId)) return;
      entered.pilotIds.push(pilotId);
      fliesIn(pilotId, entry.disciplines);
      if (entry.place !== undefined) putBack(entered, pilotId, entry.place);
      if (entry.class !== undefined) putInClass(pilotId, entry.class);
    });
    changes.forEach((entry) => {
      if (!isIn(entry.pilotId)) throw bad(`Pilot ${entry.pilotId} isn't entered.`);
      if (entry.disciplines !== undefined) fliesIn(entry.pilotId, entry.disciplines);
      if (entry.class !== undefined) putInClass(entry.pilotId, entry.class);
    });

    const given = Object.values(entered.classOf);
    entered.classes = [...new Set([...entered.classes, ...given])].filter((name) => given.includes(name));
    formatService.saveEntered(eventId, entered);
  }

  return { view, change };
}

module.exports = { createEntrantsService };
