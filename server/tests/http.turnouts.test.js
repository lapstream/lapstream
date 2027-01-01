const test = require("node:test");
const assert = require("node:assert");
const { bootServer, callerFor } = require("./testHarness");

const server = bootServer();

// A format compared at a smallest and a largest turnout, each played to its end with made-up pilots.

const call = callerFor(server);
const get = async (path) => (await call("get", path)).body.data;
const builtIn = (key, query = "") => get(`/api/format-presets/${key}/format/turnouts${query}`);
const codes = (checks) => checks.map((c) => c.code);

test("a bracket too big for the smallest turnout has line-ups nobody flies in there, and none at the largest", async () => {
  const { smallest, largest, both } = await builtIn("multigp", "?smallest=8&largest=24");
  assert.deepStrictEqual([smallest.field, largest.field, smallest.done, largest.done], [8, 24, true, true]);
  assert.ok(smallest.races < largest.races);
  assert.deepStrictEqual([smallest.emptyLineups.map((e) => [e.node, e.count]), largest.emptyLineups], [[["bracket", smallest.empty]], []]);
  assert.ok(smallest.empty > 0 && largest.empty === 0);
  // What is wrong at either size is said once, and not under each.
  assert.ok(both.checks.length > 0);
  const about = (c) => `${c.code} ${c.node}`;
  assert.ok([...smallest.checks, ...largest.checks].every((c) => !both.checks.map(about).includes(about(c))));
});

test("line-ups that stay empty at both are said once, and counted at each", async () => {
  const { smallest, largest, both } = await builtIn("multigp", "?smallest=8&largest=8");
  assert.strictEqual(both.emptyLineups[0].count, smallest.empty);
  assert.deepStrictEqual([smallest.emptyLineups, largest.emptyLineups, largest.empty], [[], [], smallest.empty]);
});

test("the races it takes are what a dry run of that many pilots plays", async () => {
  const { smallest, largest, openRounds } = await builtIn("tiered-finals", "?smallest=10&largest=30");
  for (const { field, races } of [smallest, largest]) {
    assert.strictEqual((await get(`/api/format-presets/tiered-finals/format/dry-run?then=end&field=${field}`)).dryRun.races, races);
  }
  assert.strictEqual(openRounds, 3);
});

test("a check that fails at one of them is listed there alone", async () => {
  const { smallest, largest, both } = await builtIn("practice", "?smallest=6&largest=20");
  assert.deepStrictEqual([codes(smallest.checks), codes(both.checks)], [[], []]);
  assert.deepStrictEqual(codes(largest.checks).sort(), ["conservation", "leak"]);
});

test("the smaller number is the smallest, whichever way round they are given, and each is a possible field", async () => {
  const { smallest, largest } = await builtIn("practice", "?smallest=9&largest=4");
  assert.deepStrictEqual([smallest.field, largest.field], [4, 9]);
  assert.strictEqual((await call("get", "/api/format-presets/practice/format/turnouts?largest=257")).status, 400);
});

test("an event's format and a saved format are compared alike, and nothing is saved", async () => {
  const eventId = (await call("post", "/api/events", { name: "Nobody yet" })).body.data.id;
  const base = `/api/events/${eventId}/format`;
  assert.strictEqual((await call("get", `${base}/turnouts`)).status, 404);
  await call("post", `${base}/build`, { preset: "one-final" });
  const before = await get(base);
  const savedFormatId = (await call("post", "/api/saved-formats", { preset: "one-final" })).body.data.id;
  const expected = await builtIn("one-final");
  assert.deepStrictEqual(await get(`${base}/turnouts`), expected);
  assert.deepStrictEqual(await get(`/api/saved-formats/${savedFormatId}/format/turnouts`), expected);
  assert.deepStrictEqual(await get(base), before);
});
