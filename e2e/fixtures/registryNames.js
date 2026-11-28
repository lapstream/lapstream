// Every widget name in the overlay registry, read out of registry.js rather than repeated in
// a spec, so a widget added to the registry is covered without anyone remembering to add it.
// The registry is a flat lookup table by design (see its own comment), which is what makes
// parsing it safe.
const fs = require("node:fs");
const path = require("node:path");

const REGISTRY = path.resolve(__dirname, "../../frontend/components/overlays/registry.js");

function registryNames() {
  const src = fs.readFileSync(REGISTRY, "utf8");
  const body = src.slice(src.indexOf("OVERLAY_WIDGETS = {"), src.indexOf("\n};"));
  // Keys are either bare identifiers (`battle:`) or quoted (`"timing-tower":`), always at
  // one level of indentation. Nested props sit deeper, so the anchor keeps them out.
  return [...body.matchAll(/^ {2}"?([a-z][a-z0-9-]*)"?:\s*\{/gm)].map((m) => m[1]);
}

module.exports = { registryNames };
