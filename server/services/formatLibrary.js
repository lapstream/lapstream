"use strict";

const { getPreset, listPresets } = require("./formatEngine/presets");
const { FormatError } = require("./formatError");
const { namesFor } = require("./templateMatch");

// The format library: what an event's format can start from, the user's saved templates and the built-in formats.
//
// A template belongs to no event. Its graph has `disciplines` and `classes` of its own where it separates them, and each
// of its session frames has the session's name as `label` and no `sessionId`. A built-in format has the same shape.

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

// A saved template by its id.
function savedTemplate(raceStore, id) {
  const template = raceStore.getFormatTemplate(Number(id));
  if (!template) throw new FormatError("That template doesn't exist.", 404, "NOT_FOUND");
  return template;
}

// A built-in format by its key.
function builtIn(key) {
  const preset = getPreset(String(key));
  if (!preset) throw new FormatError(`There's no built-in format called "${key}".`, 404, "NOT_FOUND");
  return preset;
}

// Those of a template's own names that its races still use, as editing it can take out the last race of a discipline.
const namesInUse = ({ disciplines = ONLY_DISCIPLINE, classes = [], ...graph }) => ({ ...graph, ...namesFor(graph, { disciplines, classes }) });

// What an event's format can start from: a built-in one (`preset`, its key) or a saved template (`templateId`).
function templateFrom(raceStore, { preset = null, templateId = null }) {
  if (templateId !== null) {
    const { name, graph } = savedTemplate(raceStore, templateId);
    return { graph: namesInUse(graph), note: `Built from the template ${name}` };
  }
  if (preset === null) throw new FormatError("Say which format to start from.", 400, "BAD_REQUEST");
  const { name, graph } = builtIn(preset);
  return { graph: clone(graph), note: `Built from ${name}` };
}

// What the library says about a template's graph: the sessions it makes and how many disciplines it has.
const summaryOf = (graph) => ({
  sessions: (graph.frames || []).map((f) => f.label).filter(Boolean),
  disciplines: namesInUse(graph).disciplines?.length ?? 1,
});

// Whether a template has a name already, whatever its capitals.
const isNameTaken = (raceStore, name) => raceStore.listFormatTemplates().some((t) => t.name.toLowerCase() === name.toLowerCase());

// The first of `nameOf(1)`, `nameOf(2)` and so on that no template has.
function freeName(raceStore, nameOf) {
  let i = 1;
  while (isNameTaken(raceStore, nameOf(i))) i++;
  return nameOf(i);
}

function createFormatLibrary({ raceStore }) {
  // Saves an event's format as a template for any event to start from, without its hand draws and with the names of its
  // sessions in place of them. With `replace` it is the next version of a template that has the name already.
  function saveFrom(eventId, name, { replace = false } = {}) {
    const current = raceStore.getFormat(eventId);
    if (!current) throw new FormatError("This event has no format yet.", 404, "NO_FORMAT");
    const names = new Map(raceStore.listSessions(eventId).map((s) => [s.id, s.name]));
    const { seed, ...graph } = withoutHandDraws(current.graph);
    const frames = (graph.frames || []).map((frame) => ({ ...frame, label: names.get(Number(frame.sessionId)) ?? frame.id, sessionId: null }));
    const template = { ...graph, frames, ...namesFor(graph, raceStore.getEntered(eventId)) };
    return raceStore.saveFormatTemplate(name, template, { replace, note: `Saved from ${raceStore.getEvent(eventId).name}` });
  }

  // Saves a copy of a built-in format, to be changed, and answers its id.
  function copyBuiltIn(key) {
    const { name, description, graph } = builtIn(key);
    const copy = freeName(raceStore, (i) => (i === 1 ? `${name} (copy)` : `${name} (copy ${i})`));
    return raceStore.saveFormatTemplate(copy, graph, { note: "Copied from the built-in format", description });
  }

  // The saved templates as the library lists them.
  const listSaved = () => raceStore.listFormatTemplates().map(({ id, name, description, graph }) => ({ id, name, description, ...summaryOf(graph) }));

  // The built-in formats as the library lists them, in their own order.
  const listBuiltIns = () => listPresets().map(({ key, name, description, graph }) => ({ key, name, description, ...summaryOf(graph) }));

  return { saveFrom, copyBuiltIn, listSaved, listBuiltIns };
}

module.exports = { ONLY_DISCIPLINE, builtIn, createFormatLibrary, freeName, isNameTaken, savedTemplate, summaryOf, templateFrom, withoutHandDraws };
