"use strict";

const { FormatError } = require("./formatService");

const isMap = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const bad = (message) => new FormatError(message, 400, "BAD_ENTRANTS");

// Who is entered in an event: read it, and change it (docs/ideas/entrants.md). A change is refused where it would change a
// line-up that has raced (formatService.saveEntered).
function createEntrantsService({ raceStore, formatService }) {
  // The event's disciplines and classes, and its entrants in the order they were entered, each with the disciplines
  // they fly in, by key, and their class or null.
  function view(eventId) {
    const { pilotIds, disciplines, classes, classOf } = raceStore.getEntered(eventId);
    return {
      disciplines: disciplines.map(({ key, name }) => ({ key, name })),
      classes,
      entrants: pilotIds.map((pilotId) => ({
        pilotId,
        disciplines: disciplines.filter((d) => d.pilotIds.includes(pilotId)).map(({ key }) => key),
        class: classOf[pilotId] ?? null,
      })),
    };
  }

  // The keys an entry says its pilot flies in. It needn't say where the event has only one discipline.
  function flownIn(disciplines, wanted) {
    if (wanted === undefined && disciplines.length === 1) return [disciplines[0].key];
    if (!Array.isArray(wanted) || !wanted.length) throw bad("Say which of the event's disciplines they fly in.");
    const unknown = wanted.find((key) => !disciplines.some((d) => d.key === key));
    if (unknown !== undefined) throw bad(`The event has no discipline "${unknown}".`);
    return wanted;
  }

  // Changes who is entered, all at once or not at all: `remove` lists pilot ids to take out, `enter` pilots to add at the
  // end and `change` those entered already, each `{ pilotId, disciplines, class }`. One already entered is left as
  // they are by `enter`, as two people may add the same pilot. A class nobody has any more goes.
  function change(eventId, { enter = [], remove = [], change: changes = [] } = {}) {
    if (![enter, remove, changes].every(Array.isArray) || ![...enter, ...changes].every(isMap)) throw bad("Say who to enter, change or take out, each as a list.");
    const entered = raceStore.getEntered(eventId);
    const known = new Set(raceStore.listPilots().map((p) => p.id));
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

    remove.forEach((pilotId) => {
      if (!isIn(pilotId)) throw bad(`Pilot ${pilotId} isn't entered.`);
      entered.pilotIds = entered.pilotIds.filter((id) => id !== pilotId);
      entered.disciplines.forEach((d) => (d.pilotIds = d.pilotIds.filter((id) => id !== pilotId)));
      delete entered.classOf[pilotId];
    });
    enter.forEach((entry) => {
      if (!known.has(entry.pilotId)) throw bad(`There's no pilot ${entry.pilotId}.`);
      if (isIn(entry.pilotId)) return;
      entered.pilotIds.push(entry.pilotId);
      fliesIn(entry.pilotId, entry.disciplines);
      if (entry.class !== undefined) putInClass(entry.pilotId, entry.class);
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
