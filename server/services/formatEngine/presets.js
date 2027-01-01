"use strict";

const fs = require("fs");
const path = require("path");

// The built-in formats to start from (docs/design/format-graph.md, "Built-in formats"). Each is
// a file in presets/ in a saved format's shape -- no pilots, each session frame naming its
// session as `label` -- so it ships with the app, can't be deleted, and builds the way a saved
// saved format does. Reshaping one to a field is the editor's job, not a form's.
//
// This list is the order the Format page offers them in; a file not named here isn't offered.
const KEYS = ["tiered-finals", "one-final", "multigp", "fai", "heads-up-knockout", "tiered-finals-teams", "class-split", "class-qualifying", "practice"];

const PRESETS = new Map(KEYS.map((key) => [key, JSON.parse(fs.readFileSync(path.join(__dirname, "presets", `${key}.json`), "utf8"))]));

// A preset by key: { name, description, graph }, or null.
function getPreset(key) {
  return PRESETS.get(key) || null;
}

// Every preset, in the order the page offers them, with its key.
function listPresets() {
  return KEYS.map((key) => ({ key, ...PRESETS.get(key) }));
}

module.exports = { getPreset, listPresets };
