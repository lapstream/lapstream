// What a look is allowed to hold (server/shared/looks.mjs): checked by the store, which saves an event's.

const { EFFECTS, LEADER_WAYS, MOMENTS } = require("../shared/looks.mjs");

const MAX_NAME = 60;
const COLOUR = /^#[0-9a-f]{6}$/i;

function normalizeRule(moment, { effect, colour, to, speed } = {}) {
  if (!Object.hasOwn(EFFECTS, effect)) throw new Error(`What the lights do for ${moment} is one of ${Object.keys(EFFECTS).join(", ")}`);
  if (![colour, to].every((value) => typeof value === "string" && COLOUR.test(value))) throw new Error("Each colour is written as #rrggbb");
  if (!Number.isInteger(speed) || speed < 0 || speed > 100) throw new Error("A speed is a whole number, 0 to 100");
  return { effect, colour: colour.toLowerCase(), to: to.toLowerCase(), speed };
}

// A look with a rule for every moment, or throws saying what is wrong.
function normalizeLook({ name, moments, leader } = {}) {
  const trimmed = typeof name === "string" ? name.trim() : "";
  if (!trimmed || trimmed.length > MAX_NAME) throw new Error(`A look has a name of up to ${MAX_NAME} characters`);
  if (!LEADER_WAYS.includes(leader)) throw new Error(`What the lights do when a pilot leads is one of ${LEADER_WAYS.join(", ")}`);
  return { name: trimmed, moments: Object.fromEntries(MOMENTS.map((moment) => [moment, normalizeRule(moment, moments?.[moment])])), leader };
}

module.exports = { normalizeLook };
