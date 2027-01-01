const test = require("node:test");
const assert = require("node:assert");
const { bootServer, callerFor, readerFor } = require("./testHarness");

const server = bootServer();

// How many races a format makes for a number of pilots, which the All formats page says of every one.

const call = callerFor(server);
const get = readerFor(server);
const ask = (source) => call("get", `/api/formats/races?${new URLSearchParams(source)}`);
const count = async (source) => (await ask(source)).body.data;
const turnouts = (path, smallest, largest = smallest) => get(`${path}/turnouts?smallest=${smallest}&largest=${largest}`);
const savedCopy = async (preset) => (await call("post", "/api/saved-formats", { preset })).body.data.id;

// What a file of a built-in format comes to, with a `change` made to its graph.
async function countFile(pilots, preset, change = () => {}) {
  const file = { ...(await get(`/api/saved-formats/${await savedCopy(preset)}/file`)), madeWith: "0.7.0" };
  change(file.graph);
  const { status, body } = await call("post", "/api/saved-formats/file/races", { file: JSON.stringify(file), pilots });
  assert.strictEqual(status, 200, JSON.stringify(body.error));
  return body.data;
}

test("each kind of format, and what is in a file, has the races its own page's check says", async () => {
  const savedFormatId = await savedCopy("fai");
  const eventId = (await call("post", "/api/events", { name: "Nobody yet" })).body.data.id;
  await call("post", `/api/events/${eventId}/format/build`, { preset: "tiered-finals" });
  for (const pilots of [10, 30]) {
    const { smallest: bracket, openRounds } = await turnouts(`/api/saved-formats/${savedFormatId}/format`, pilots);
    const { smallest: finals } = await turnouts(`/api/events/${eventId}/format`, pilots);
    const counted = await count({ pilots, savedFormatId });
    assert.deepStrictEqual([counted.pilots, counted.races, counted.done, counted.openRounds], [pilots, bracket.races, true, openRounds]);
    assert.deepStrictEqual(await count({ pilots, preset: "fai" }), counted);
    assert.deepStrictEqual(await countFile(pilots, "fai"), counted);
    const { races, openSessions } = await count({ pilots, eventId });
    assert.deepStrictEqual([races, openSessions], [finals.races, ["Qualifying"]]);
  }
});

test("too few pilots are told the fewest that leave no line-up empty, and enough are told nothing", async () => {
  const { needs, room } = await count({ pilots: 3, preset: "multigp" });
  assert.ok(needs > 3);
  assert.strictEqual(room, null);
  const { smallest: oneShort, largest: enough } = await turnouts("/api/format-presets/multigp/format", needs - 1, needs);
  assert.ok(oneShort.empty > 0 && enough.empty === 0);
  assert.strictEqual((await count({ pilots: needs - 1, preset: "multigp" })).needs, needs);
  assert.strictEqual((await count({ pilots: needs, preset: "multigp" })).needs, null);
});

test("too many pilots are told how many there is room for, and as many as that are told nothing", async () => {
  assert.strictEqual((await count({ pilots: 24, preset: "heads-up-knockout" })).room, 16);
  assert.strictEqual((await count({ pilots: 16, preset: "heads-up-knockout" })).room, null);
  assert.strictEqual((await count({ pilots: 60, preset: "tiered-finals" })).room, null);
});

test("one line-up flown over and over is one race, until there are heats enough for everyone", async () => {
  const { isOneRace, needs, room } = await count({ pilots: 6, preset: "practice" });
  assert.deepStrictEqual([isOneRace, needs, room], [true, null, null]);
  const inHeats = await countFile(24, "practice", ({ nodes }) => (nodes["practice-draw"].enoughForAll = true));
  assert.deepStrictEqual([inHeats.isOneRace, inHeats.room], [false, null]);
});

test("pilots left out for their class are not put down to a want of room", async () => {
  const { races, room } = await countFile(10, "practice", (graph) => {
    const draw = graph.nodes["practice-draw"];
    graph.nodes.pros = { id: "pros", type: "classFilter", title: "Pro only", classes: ["Pro"], x: 110, y: 40, ins: draw.ins };
    draw.ins = { in: [{ node: "pros", out: "match" }] };
    graph.classes = ["Pro"];
  });
  assert.ok(races > 0);
  assert.strictEqual(room, null);
});

test("a format is counted again once it is changed", async () => {
  const savedFormatId = await savedCopy("heads-up-knockout");
  assert.strictEqual((await count({ pilots: 12, savedFormatId })).races > 1, true);
  const { graph } = await get(`/api/saved-formats/${savedFormatId}/format`);
  const bracket = Object.values(graph.nodes).find((n) => n.type === "nodeGroup").id;
  const edit = await call("post", `/api/saved-formats/${savedFormatId}/format/edits`, { op: "removeNode", node: bracket });
  assert.strictEqual(edit.status, 200, JSON.stringify(edit.body.error));
  const { races, done, needs, room } = await count({ pilots: 12, savedFormatId });
  assert.deepStrictEqual([races, done, needs, room], [0, true, null, null]);
});

test("a format that isn't there, or a number that can't be entered, is refused", async () => {
  const refused = async (source) => {
    const { status, body } = await ask(source);
    return [status, body.error.code];
  };
  const eventId = (await call("post", "/api/events", { name: "No format yet" })).body.data.id;
  assert.deepStrictEqual(await refused({ pilots: 12 }), [400, "BAD_REQUEST"]);
  assert.deepStrictEqual(await refused({ pilots: 12, preset: "nothing" }), [404, "NOT_FOUND"]);
  assert.deepStrictEqual(await refused({ pilots: 12, savedFormatId: 999 }), [404, "NOT_FOUND"]);
  assert.deepStrictEqual(await refused({ pilots: 12, eventId }), [404, "NO_FORMAT"]);
  assert.strictEqual((await refused({ pilots: 257, preset: "practice" }))[0], 400);
});
