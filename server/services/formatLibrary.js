"use strict";

const { getPreset, listPresets } = require("./formatEngine/presets");
const { entrantsWires } = require("./disciplines");
const { FormatError } = require("./formatError");
const { namesFor } = require("./formatMatch");
const { byLastRace } = require("./raceStore/utils");

// The format library: what an event's format can start from, the user's saved formats, the built-in formats and other
// events' formats.
//
// A saved format belongs to no event. Its graph has `disciplines` and `classes` of its own where it separates them, and
// each of its session frames has the session's name as `label` and no `sessionId`. A built-in format has the same
// shape.

const clone = (value) => JSON.parse(JSON.stringify(value));
const ONLY_DISCIPLINE = [{ key: "out", name: null }];

// A copy of a format with no draw by hand, for pilots nobody has placed: a random one in its place.
function withoutHandDraws(graph) {
  const bare = clone(graph);
  Object.values(bare.nodes)
    .filter((n) => n.type === "draw" && n.seeding === "hand")
    .forEach((n) => (n.seeding = "random"));
  return bare;
}

// A saved format by its id.
function savedFormat(raceStore, id) {
  const format = raceStore.getSavedFormat(Number(id));
  if (!format) throw new FormatError("That saved format doesn't exist.", 404, "NOT_FOUND");
  return format;
}

// A built-in format by its key.
function builtIn(key) {
  const preset = getPreset(String(key));
  if (!preset) throw new FormatError(`There's no built-in format called "${key}".`, 404, "NOT_FOUND");
  return preset;
}

// Those of a saved format's own names that its races still use, as editing it can take out the last race of a
// discipline.
const namesInUse = ({ disciplines = ONLY_DISCIPLINE, classes = [], ...graph }) => ({ ...graph, ...namesFor(graph, { disciplines, classes }) });

// An event's format as one that belongs to no event: without its hand draws, and with the names of its sessions in
// place of them.
function leavingEvent(raceStore, eventId) {
  const current = raceStore.getFormat(eventId);
  if (!current) throw new FormatError("This event has no format yet.", 404, "NO_FORMAT");
  const names = new Map(raceStore.listSessions(eventId).map((s) => [s.id, s.name]));
  const { seed, ...graph } = withoutHandDraws(current.graph);
  const frames = (graph.frames || []).map((frame) => ({ ...frame, label: names.get(Number(frame.sessionId)) ?? frame.id, sessionId: null }));
  return { ...graph, frames, ...namesFor(graph, raceStore.getEntered(eventId)) };
}

// The format an event's is to be built from: a built-in one (`preset`, its key), a saved one (`savedFormatId`) or the
// one another event has now (`eventId`). Answers its `graph`, a `note` for the version, and its `origin`
// (raceStore/formats.js, saveFormatVersion).
function formatFrom(raceStore, { preset = null, savedFormatId = null, eventId = null }) {
  if (savedFormatId !== null) {
    const { id, name, graph } = savedFormat(raceStore, savedFormatId);
    return { graph: namesInUse(graph), note: `Built from the saved format ${name}`, origin: { savedFormatId: id } };
  }
  if (eventId !== null) {
    const graph = leavingEvent(raceStore, Number(eventId));
    return { graph, note: `Built from ${raceStore.getEvent(Number(eventId)).name}'s format`, origin: raceStore.getFormat(Number(eventId)) };
  }
  if (preset === null) throw new FormatError("Say which format to start from.", 400, "BAD_REQUEST");
  const { name, graph } = builtIn(preset);
  return { graph: clone(graph), note: `Built from ${name}`, origin: { preset: String(preset) } };
}

// How many disciplines a format that belongs to no event has races for.
const disciplinesIn = (graph) => namesInUse(graph).disciplines?.length ?? 1;

// Whether a saved format has a name already, whatever its capitals.
const isNameTaken = (raceStore, name) => raceStore.listSavedFormats().some((t) => t.name.toLowerCase() === name.toLowerCase());

// The first of `nameOf(1)`, `nameOf(2)` and so on that no saved format has.
function freeName(raceStore, nameOf) {
  let i = 1;
  while (isNameTaken(raceStore, nameOf(i))) i++;
  return nameOf(i);
}

// Splits the events (raceStore.listEventFormats) into those with a format as it was built, by what it was built from,
// and those with one of their own, by what made it their own. One whose saved format has been deleted is its own too,
// the same as the others that used it.
function byFormat(events, savedFormats) {
  const isSaved = new Set(savedFormats.map(({ id }) => id));
  const used = new Map();
  const own = new Map();
  const add = (groups, key, event) => groups.set(key, [...(groups.get(key) ?? []), event]);
  [...events].sort(byLastRace).forEach((event) => {
    if (event.changedIn !== null) add(own, `version:${event.changedIn}`, event);
    else if (event.preset !== null) add(used, event.preset, event);
    else if (isSaved.has(event.savedFormatId)) add(used, event.savedFormatId, event);
    else add(own, `deleted:${event.savedFormatId}`, event);
  });
  return { used, own: [...own.values()] };
}

// Formats by when an event last raced one, the latest first, and otherwise as they were.
const byLastUse = (a, b) => (b.events[0]?.lastRaceAt ?? "").localeCompare(a.events[0]?.lastRaceAt ?? "");

const eventsIn = (events = []) => events.map(({ id, name, location, lastRaceAt }) => ({ id, name, location, lastRaceAt }));

function createFormatLibrary({ raceStore }) {
  // Saves an event's format by name for any event to start from, which the event's own then counts as. With `replace`
  // it is the next version of a saved format that has the name already.
  const saveFrom = (eventId, name, { replace = false } = {}) =>
    raceStore.keptTogether(() => {
      const id = raceStore.saveFormatAs(name, leavingEvent(raceStore, eventId), { replace, note: `Saved from ${raceStore.getEvent(eventId).name}` });
      raceStore.keepFormatSavedAs(eventId, id);
      return id;
    });

  // Saves a copy of a built-in format, to be changed, and answers its id.
  function copyBuiltIn(key) {
    const { name, description, graph } = builtIn(key);
    const copy = freeName(raceStore, (i) => (i === 1 ? `${name} (copy)` : `${name} (copy ${i})`));
    return raceStore.saveFormatAs(copy, graph, { note: "Copied from the built-in format", description });
  }

  // Every format there is, for the All formats page: the saved ones (`savedFormatId`), by when they were last used and
  // then by name; the built-in ones (`preset`), in their own order; and those only events have, by when they last
  // raced, which have no `name` and say what they were `startedFrom`, or null where nothing does or it is gone. Each
  // has its `description`, how many `disciplines` it has races for, and the `events` that used it and haven't changed
  // it, `{ id, name, location, lastRaceAt }`, the latest raced first.
  function list() {
    const savedFormats = raceStore.listSavedFormats();
    const { used, own } = byFormat(raceStore.listEventFormats(), savedFormats);
    const nameOf = ({ savedFormatId, preset }) => (preset ? getPreset(preset)?.name : savedFormats.find(({ id }) => id === savedFormatId)?.name) ?? null;
    const named = ({ name, description, graph }, source, events) => ({ savedFormatId: null, preset: null, ...source, name, description, disciplines: disciplinesIn(graph), startedFrom: null, events: eventsIn(events) });
    return [
      ...savedFormats.map((format) => named(format, { savedFormatId: format.id }, used.get(format.id))).sort(byLastUse),
      ...listPresets().map((format) => named(format, { preset: format.key }, used.get(format.key))),
      ...own.map((events) => ({
        savedFormatId: null,
        preset: null,
        name: null,
        description: null,
        disciplines: new Set(entrantsWires(raceStore.getFormat(events[0].id).graph).map(({ out }) => out)).size,
        startedFrom: nameOf(events[0]),
        events: eventsIn(events),
      })),
    ];
  }

  return { saveFrom, copyBuiltIn, list };
}

module.exports = { ONLY_DISCIPLINE, builtIn, createFormatLibrary, disciplinesIn, freeName, isNameTaken, savedFormat, formatFrom, withoutHandDraws };
