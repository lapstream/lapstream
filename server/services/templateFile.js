"use strict";

const { validateGraph } = require("./formatEngine/validate");
const { FormatError } = require("./formatError");

// A format template as a file, to send to another race director: written from a template, and read back as one.
//
// The number `lapstreamFormat` marks the file as ours and says what shape its graph is in. A file never goes through
// the database's migrations, so one that changes what a saved graph holds has to raise FILE_VERSION and make the same
// change here to a file with a lower number. A database version in its place would refuse files over changes that have
// nothing to do with formats.
const FILE_VERSION = 1;

// A built-in format is at most 30,000 characters.
const MAX_LENGTH = 2_000_000;
// Far past any event, and few enough to work out in a moment: a file asking for a billion rounds would stop the server.
const MAX_SEATS_FLOWN = 50_000;
const MAX_NUMBER = 10_000;
const MAX_PLACE = 1_000_000;

const APP_VERSION = /^\d+\.\d+\.\d+[\w.-]{0,20}$/;
const KEY = /^[A-Za-z0-9_.-]+$/;
// The fields the pages show as text, which can't show anything else.
const TEXT_FIELDS = new Set(["id", "title", "label", "name", "key", "code", "stage", "side"]);
const UNUSABLE = "There's a mistake in this file, so it can't be used.";

const isMap = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const isText = (v) => typeof v === "string" && v.trim() !== "";
const areUnique = (names) => new Set(names.map((name) => name.toLowerCase())).size === names.length;
const refusal = (message, code) => new FormatError(message, 400, code);
const notAFormat = () => refusal("This file isn't a format saved from Lapstream.", "NOT_A_FORMAT");

// What a file holds of a graph: what a template keeps, and nothing else that was in it.
function graphIn({ nodes, frames = [], turns, results, disciplines, classes }) {
  return {
    nodes,
    ...(results === undefined ? {} : { results }),
    frames: frames.map(({ id, label, nodes: held, running }) => ({ id, label, sessionId: null, nodes: held, running })),
    ...(turns === undefined ? {} : { turns }),
    ...(disciplines === undefined ? {} : { disciplines }),
    ...(classes === undefined ? {} : { classes }),
  };
}

// The file for a template. The page that saves it adds `madeWith`, as only the pages know the app's version.
const fileOf = ({ name, description, graph }) => ({ lapstreamFormat: FILE_VERSION, name, description, graph: graphIn(graph) });

// Whether every number in a node is one that can be worked with, and every text field is text.
function isPlain(value, field = null) {
  if (typeof value === "number") return Math.abs(value) <= (field === "x" || field === "y" ? MAX_PLACE : MAX_NUMBER);
  if (TEXT_FIELDS.has(field)) return value === null || typeof value === "string";
  if (value === null || typeof value !== "object") return true;
  return Object.entries(value).every(([key, inner]) => isPlain(inner, Array.isArray(value) ? null : key));
}

// How many seats a format's races have between them, each round counted.
const seatsFlown = (nodes) =>
  Object.values(nodes)
    .filter((n) => n.type === "rankingGroup")
    .reduce((sum, n) => sum + n.lineups.reduce((seats, lu) => seats + lu.seats, 0) * (Number(n.repeats) || 1), 0);

// What is wrong with the names a template has of its own, its sessions', disciplines' and classes', or null. validateGraph
// has no part in them, as an event keeps its own.
function namingProblem({ frames, disciplines = [], classes = [] }) {
  const sessions = frames.map((f) => f.label);
  if (!sessions.every(isText) || !areUnique(sessions)) return "Each session needs a name of its own.";
  if (!disciplines.every((d) => KEY.test(d.key) && isText(d.name)) || !areUnique(disciplines.map((d) => d.name)) || !areUnique(disciplines.map((d) => d.key))) {
    return "Each discipline needs a name of its own.";
  }
  return classes.every(isText) && areUnique(classes) ? null : "Each class needs a name of its own.";
}

// What is wrong with a file's graph, or null. It may throw on one that isn't built as a graph is.
function problemWith(graph) {
  const nodes = Object.values(graph.nodes);
  if (!nodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y) && isPlain(n))) return "A node has a setting that isn't what it should be.";
  const [error] = validateGraph(graph, graph.disciplines?.length ? { disciplines: graph.disciplines } : {});
  if (error) return error;
  if (seatsFlown(graph.nodes) > MAX_SEATS_FLOWN) return "It has more races than Lapstream can run.";
  return namingProblem(graph);
}

// Runs `check` on what came from a file, whose graph can be broken in ways nobody listed: whatever it throws means the file
// can't be used.
function guarded(check) {
  try {
    return check();
  } catch (error) {
    if (error instanceof FormatError) throw error;
    throw refusal(UNUSABLE, "INVALID_FORMAT");
  }
}

function parsed(text) {
  if (typeof text !== "string" || text.length > MAX_LENGTH) throw notAFormat();
  try {
    // Some editors save a mark at the start of a file, which JSON doesn't allow.
    return JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw notAFormat();
  }
}

// The template in a file's `text`: `{ name, description, graph, madeWith }`. Refused, with the reason to show, where it isn't
// one, is from a Lapstream whose formats this one can't read, or wouldn't run.
function readTemplateFile(text) {
  const file = parsed(text);
  if (!isMap(file) || !Number.isInteger(file.lapstreamFormat) || !APP_VERSION.test(file.madeWith)) throw notAFormat();
  const { lapstreamFormat, madeWith, name, description } = file;
  if (lapstreamFormat > FILE_VERSION) {
    throw refusal(`This file was made with Lapstream ${madeWith}, which is newer than yours. Update Lapstream, then import it again.`, "NEWER_FILE");
  }
  if (!isText(name) || !isMap(file.graph) || !isMap(file.graph.nodes)) throw notAFormat();
  const graph = guarded(() => {
    const held = graphIn(file.graph);
    const problem = problemWith(held);
    if (problem) throw refusal(`${UNUSABLE} ${problem}`, "INVALID_FORMAT");
    return held;
  });
  return { name: name.trim(), description: isText(description) ? description.trim() : null, graph, madeWith };
}

module.exports = { fileOf, guarded, readTemplateFile };
