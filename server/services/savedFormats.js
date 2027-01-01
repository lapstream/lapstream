"use strict";

const { evaluateFormat } = require("./formatEngine");
const { fitLineups } = require("./formatEngine/fitLineups");
const { NEW_EVENT_RULES } = require("./formatEngine/raceRules");
const { inBlocks } = require("./formatEngine/turns");
const { turnsView } = require("./formatEngine/turnViews");
const { validateGraph } = require("./formatEngine/validate");
const { FormatError } = require("./formatError");
const { ONLY_DISCIPLINE, builtIn, disciplinesIn, freeName, isNameTaken, savedFormat, withoutHandDraws } = require("./formatLibrary");
const { dryRunParams, edited, evaluatedView, placeAmong, placedAsNow, playForward, sessionName, wholePositions, withFrameAt } = require("./formatViews");
const { USUAL_FIELD, enterMadeUp, unracedState } = require("./madeUpPilots");
const { fileOf, guarded, readFormatFile } = require("./formatFile");
const { compareTurnouts } = require("./turnouts");

// The library's formats (formatLibrary.js) opened on the Format page: a saved format is looked at, tried and edited
// there as an event's format is, and a built-in one looked at and tried.

// A saved format's graph as the engine takes one, with `field` made-up pilots entered and the line-ups its draws make
// for them: `{ graph, disciplines, classes, state }`. The engine leaves out a frame that has no session, so each is
// given a number to stand for one.
function entering(raceStore, format, field, seed) {
  const { disciplines = ONLY_DISCIPLINE, classes = [], ...graph } = format;
  const frames = inBlocks(graph, graph.frames || []).map((frame, i) => ({ ...frame, sessionId: i + 1 }));
  const rules = { scoringLaps: raceStore.resolveGroupFormat(null, null).scoringLaps, eventRules: NEW_EVENT_RULES, sessionNames: Object.fromEntries(frames.map((f) => [f.id, f.label])) };
  const state = unracedState(enterMadeUp(field, { disciplines, classes }), seed, rules);
  return { graph: fitLineups({ ...graph, frames }, state).graph, disciplines, classes, state };
}

// The other way round: what is saved of a format opened by `entering`.
function graphToSave({ graph, disciplines, classes }) {
  const frames = graph.frames.map((frame) => ({ ...frame, sessionId: null }));
  return { ...graph, frames, ...(disciplines === ONLY_DISCIPLINE ? {} : { disciplines }), ...(classes.length ? { classes } : {}) };
}

// Changes what an event's session has of its own, and a saved format keeps in the format: its name and its `place` in
// the running order. Answers the graph with a note of what changed, and the rest of `set`.
function withSessionFields(graph, frame, { name, place, ...rest }) {
  const notes = [];
  let { frames } = graph;
  let changed = frame;
  if (name !== undefined) {
    changed = { ...frame, label: unusedSessionName(graph, name, frame) };
    frames = frames.map((f) => (f === frame ? changed : f));
    notes.push(`Renamed ${frame.label} to ${changed.label}`);
  }
  if (place !== undefined) {
    frames = withFrameAt({ ...graph, frames }, frames, changed, placeAmong(frames, place), (f) => f.label);
    notes.push(`Moved ${changed.label} in the running order`);
  }
  return { graph: { ...graph, frames }, notes, rest };
}

// `value` as the name of a saved format's session, `frame` or a new one, refused where another has it.
function unusedSessionName(graph, value, frame = null) {
  const name = sessionName(value);
  const isTaken = graph.frames.some((f) => f !== frame && f.label.toLowerCase() === name.toLowerCase());
  if (isTaken) throw new FormatError(`The format already has a session called ${name}.`, 400, "DUPLICATE");
  return name;
}

// One edit of a saved format's opened graph, as formatEngine/edits.js answers it.
function editedFormat({ graph, disciplines }, edit) {
  const context = { disciplines, sessionNames: Object.fromEntries(graph.frames.map((f) => [f.id, f.label])) };
  if (edit.op === "addSession") {
    const name = unusedSessionName(graph, edit.name);
    const result = edited(graph, { ...edit, name, sessionId: graph.frames.length + 1 }, context);
    result.graph.frames.find((f) => f.id === result.frameId).label = name;
    return result;
  }
  const frame = edit.op === "updateSession" ? graph.frames.find((f) => f.id === edit.session) : null;
  if (!frame || !edit.set) return edited(graph, edit, context);
  if ("raceType" in edit.set) throw new FormatError("A saved format doesn't keep a session's race type. Choose it in the event.", 400, "BAD_VALUE");
  const { graph: named, notes, rest } = withSessionFields(graph, frame, edit.set);
  if (!Object.keys(rest).length && notes.length) return { graph: named, note: notes.join(". ") };
  const result = edited(named, { ...edit, set: rest }, context);
  return { ...result, note: [...notes, result.note].join(". ") };
}

// Refuses a format whose wires go round in a circle.
function refuseLoop(graph, state) {
  if (evaluateFormat(graph, state).ev.errors.length) throw new FormatError("That would make a loop: pilots would feed back into a race they came from.", 422, "LOOP");
}

// The page's view of one, or of a dry run of it, shaped as an event's is (formatService.js, viewOf), with nothing in it that
// only an event has.
function viewOf(raceStore, { about, format }, result) {
  const turns = turnsView(result.graph, result.ev, result.state);
  return {
    ...evaluatedView(raceStore, { ...result, format }),
    about,
    eventId: null,
    ownTiming: false,
    undo: null,
    sessions: result.graph.frames.map((f) => ({
      frame: f.id,
      sessionId: f.sessionId,
      name: f.label,
      raceType: null,
      active: false,
      stop: result.state.stops[f.id] || null,
      resultsLocked: null,
      resultsLockable: false,
      stoppable: false,
      ...turns.get(f.id),
      pinned: null,
    })),
    slotRaces: {},
    leftovers: [],
    notRaces: [],
    feedGap: null,
  };
}

// What the admin API does with a format opened from the library, as formatService.js does with an event's.
function createSavedFormatService({ raceStore }) {
  // The saved format `id`, or the built-in format `preset`, opened with `field` made-up pilots, with `about`, what it
  // is.
  function opened({ id = null, preset = null }, field = USUAL_FIELD) {
    const { name, description = null, graph, version = null, note = null, savedAt = null } = preset === null ? savedFormat(raceStore, id) : builtIn(preset);
    const about = { id, preset, name, description };
    return { about, format: { version, note, createdAt: savedAt }, ...entering(raceStore, graph, field, `library:${preset ?? id}`) };
  }

  function view(source) {
    const open = opened(source);
    return viewOf(raceStore, open, { graph: open.graph, state: open.state, ...evaluateFormat(open.graph, open.state) });
  }

  // One played forward with made-up results, for `field` made-up pilots, or the usual number.
  function dryRunView(source, query) {
    const params = { ...dryRunParams(query), field: dryRunParams(query).field ?? USUAL_FIELD };
    const { open, result, dryRun } = played(source, params);
    return { ...viewOf(raceStore, open, result), dryRun };
  }

  const playOpened = (open, params) => playForward(withoutHandDraws(open.graph), open.state, params, (group) => raceStore.resolveGroupFormat(null, group));

  function played(source, params) {
    const open = opened(source, params.field);
    return { open, ...playOpened(open, params) };
  }

  // One, or what is in a `file`, for raceCounts.js to count its races: `play(params)` plays it from its start, and
  // `about` is the same until that could come out differently.
  function toPlay({ file = null, ...source }) {
    if (file !== null) {
      const { graph } = readFormatFile(file);
      return { about: JSON.stringify(graph), play: (params) => guarded(() => playOpened(entering(raceStore, graph, params.field, "library:file"), params)) };
    }
    const { graph } = source.preset == null ? savedFormat(raceStore, source.id) : builtIn(source.preset);
    return { about: JSON.stringify(graph), play: (params) => played(source, params) };
  }

  // One compared at two turnouts.
  const turnoutsView = (source, query) => compareTurnouts(query, (params) => played(source, params));

  // Saves a saved format's next version, once it is checked as an event's format is (formatService.js, saveGraph).
  function saveVersion(id, open, { baseVersion = null, note }) {
    const { graph, disciplines, state } = open;
    const errors = validateGraph(graph, { sessionIds: graph.frames.map((f) => f.sessionId), disciplines });
    if (errors.length) throw new FormatError(errors.join(" "), 400, "INVALID_FORMAT");
    refuseLoop(graph, state);
    const fitted = fitLineups(graph, state);
    return raceStore.addSavedFormatVersion(id, graphToSave({ ...open, graph: fitted.graph }), { baseVersion, note: [note, ...fitted.notes].join(". ") });
  }

  // A structural edit, as formatService.js's editStructure, and answering the same.
  function edit(id, asked) {
    const open = opened({ id });
    const { graph, note, nodeId = null, nodeIds = null, frameId = null } = editedFormat(open, asked);
    return { version: saveVersion(id, { ...open, graph }, { baseVersion: asked.baseVersion, note }), nodeId, nodeIds, frameId };
  }

  // Goes back to an old version by saving it again as the newest.
  function restoreVersion(id, version, baseVersion) {
    const now = savedFormat(raceStore, id);
    const old = raceStore.getSavedFormatVersion(id, Number(version));
    if (!old) throw new FormatError("That version doesn't exist.", 404, "NOT_FOUND");
    const open = entering(raceStore, placedAsNow(old.graph, now.graph), USUAL_FIELD, `library:${id}`);
    return saveVersion(id, open, { baseVersion, note: `Went back to version ${old.version}` });
  }

  // Moves nodes on the canvas. Not a version.
  function moveNodes(id, positions) {
    savedFormat(raceStore, id);
    raceStore.moveSavedFormatNodes(id, wholePositions(positions));
  }

  // The format in a file, opened as a saved one is, which is also the last check that it can be.
  function openedFile(text) {
    const file = readFormatFile(text);
    return guarded(() => {
      const { graph, state } = entering(raceStore, file.graph, USUAL_FIELD, "library:file");
      refuseLoop(graph, state);
      const about = { id: null, preset: null, name: file.name, description: file.description };
      const format = { version: null, note: null, createdAt: null };
      return { file, view: viewOf(raceStore, { about, format }, { graph, state, ...evaluateFormat(graph, state) }) };
    });
  }

  // What a file holds, for the user to look at before it is saved: `isTaken` is whether a saved format has its name
  // already.
  function lookAtFile(text) {
    const { file, view: opening } = openedFile(text);
    const { name, description, madeWith, graph } = file;
    return { name, description, madeWith, disciplines: disciplinesIn(graph), isTaken: isNameTaken(raceStore, name), view: opening };
  }

  // Saves the format in a file and answers its id. Where another has its name it is refused, unless `replace` makes it
  // that one's next version or `keepBoth` gives it a name of its own.
  function importFile(text, { replace = false, keepBoth = false } = {}) {
    const { name, description, graph } = openedFile(text).file;
    const under = keepBoth ? freeName(raceStore, (i) => (i === 1 ? name : `${name} (${i})`)) : name;
    return raceStore.saveFormatAs(under, graph, { replace, note: "Imported from a file", description });
  }

  const exportFile = (id) => fileOf(savedFormat(raceStore, id));

  return { view, dryRunView, turnoutsView, toPlay, edit, restoreVersion, moveNodes, lookAtFile, importFile, exportFile };
}

module.exports = { createSavedFormatService };
