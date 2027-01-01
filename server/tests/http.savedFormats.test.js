const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer, callerFor } = require("./testHarness");

const server = bootServer();

// The format library's formats opened on the Format page: looked at and tried with made-up pilots, and a saved format
// edited with a version history of its own.

const call = callerFor(server);
const get = async (path, query = {}) => (await request(server).get(path).query(query)).body.data;

// A copy of a built-in format, as `edit` and its other calls see it.
async function newSavedFormat(preset) {
  const { id, savedFormats } = (await call("post", "/api/saved-formats", { preset })).body.data;
  const base = `/api/saved-formats/${id}/format`;
  const edit = (op, body) => call("post", `${base}/edits`, { op, ...body });
  return { id, base, edit, listed: savedFormats.find((t) => t.id === id), view: () => get(base) };
}

const errorOf = (res) => [res.status, res.body.error?.code];
const namesOf = (view) => view.sessions.map((s) => s.name);
const conservationOf = (view) => view.evaluation.checks.find((c) => c.code === "conservation");

test("every built-in format opens with twelve made-up pilots, plays to its end, and can't be edited", async () => {
  for (const { key, name } of await get("/api/format-presets")) {
    const base = `/api/format-presets/${key}/format`;
    const view = await get(base);
    assert.deepStrictEqual([view.about.preset, view.about.name, view.eventId, view.version], [key, name, null, null]);
    assert.deepStrictEqual([view.madeUpPilots.length, view.madeUpPilots[0]], [12, { pilotId: -1, name: "Pilot 1" }]);
    const { dryRun } = await get(`${base}/dry-run`, { then: "end", rounds: 2 });
    assert.deepStrictEqual([key, dryRun.done, dryRun.field], [key, true, 12]);
    assert.strictEqual((await call("post", `${base}/edits`, { op: "addSession", name: "More" })).status, 404);
  }
  assert.strictEqual((await call("get", "/api/format-presets/nothing/format")).status, 404);
});

test("made-up pilots are shared out between classes, and in teams", async () => {
  const split = await get("/api/format-presets/class-split/format");
  const inClass = (name) => Object.values(split.entered.classOf).filter((given) => given === name).length;
  assert.deepStrictEqual([inClass("Pro"), inClass("Sport")], [6, 6]);
  assert.match(conservationOf(split).text, /made-up pilots reach/);
  assert.strictEqual(conservationOf(await get("/api/format-presets/class-split/format/dry-run", { then: "end" })).level, "ok");

  const { evaluation, teams } = await get("/api/format-presets/tiered-finals-teams/format/dry-run", { then: "end", field: 9 });
  const { rows } = Object.values(evaluation.nodes).find((n) => n.teams).teams;
  assert.deepStrictEqual(rows.map((row) => [row.teamId, row.pilots.length]).sort(), [[-1, 3], [-2, 3], [-3, 3]]);
  assert.deepStrictEqual(teams.map((t) => t.name).sort(), ["Team 1", "Team 2", "Team 3"]);
});

test("a copy of a built-in format is a saved format to edit, each change a version to go back to", async () => {
  const own = await newSavedFormat("tiered-finals");
  const { name, description } = own.listed;
  assert.ok(name.endsWith("(copy)") && description, "keeps what the built-in says it is for");
  assert.ok((await newSavedFormat("tiered-finals")).listed.name.endsWith("(copy 2)"));

  const before = await own.view();
  const res = await own.edit("updateNode", { node: "qualifying", set: { title: "Heats" }, baseVersion: 1 });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.deepStrictEqual([res.body.data.version, res.body.data.graph.nodes.qualifying.title], [2, "Heats"]);
  assert.deepStrictEqual(errorOf(await own.edit("updateNode", { node: "qualifying", set: { title: "Late" }, baseVersion: 1 })), [409, "CONFLICT"]);

  // Where the nodes are is no version, and going back leaves them there.
  const moved = await call("put", `${own.base}/layout`, { positions: { qualifying: { x: 12.4, y: 900 } } });
  assert.strictEqual(moved.body.data.version, 2);
  const back = (await call("post", `${own.base}/versions/1/restore`, { baseVersion: 2 })).body.data;
  assert.deepStrictEqual([back.version, back.note, back.graph.nodes.qualifying.title], [3, "Went back to version 1", before.graph.nodes.qualifying.title]);
  assert.deepStrictEqual([back.graph.nodes.qualifying.x, back.graph.nodes.qualifying.y], [12, 900]);
  assert.deepStrictEqual((await get(`${own.base}/versions`)).map((v) => v.version), [3, 2, 1]);
  assert.strictEqual((await call("post", `${own.base}/versions/9/restore`, {})).status, 404);
});

test("a saved format's sessions are part of it: added, renamed and moved, each a version", async () => {
  const own = await newSavedFormat("tiered-finals");
  const added = (await own.edit("addSession", { name: " Practice " })).body.data;
  assert.deepStrictEqual(namesOf(added), ["Qualifying", "Finals", "Practice"]);
  const session = added.edit.frameId;
  const set = (values) => own.edit("updateSession", { session, set: values });
  const renamed = await set({ name: "Warm-up" });
  assert.deepStrictEqual([namesOf(renamed.body.data)[2], renamed.body.data.note], ["Warm-up", "Renamed Practice to Warm-up"]);
  assert.deepStrictEqual(namesOf((await set({ place: 1 })).body.data), ["Warm-up", "Qualifying", "Finals"]);
  assert.strictEqual((await own.view()).version, 4);

  assert.deepStrictEqual(errorOf(await set({ name: "finals" })), [400, "DUPLICATE"]);
  assert.deepStrictEqual(errorOf(await set({ place: 4 })), [400, "BAD_VALUE"]);
  assert.deepStrictEqual(errorOf(await set({ raceType: "team" })), [400, "BAD_VALUE"]);
  assert.deepStrictEqual(errorOf(await own.edit("addSession", { name: "QUALIFYING" })), [400, "DUPLICATE"]);
  assert.deepStrictEqual(errorOf(await own.edit("updateSession", { session: "finals", set: { place: 1 } })), [422, "WAITS"]);
});

test("an edited saved format builds an event's format, and editing it again leaves that format alone", async () => {
  const own = await newSavedFormat("tiered-finals");
  await own.edit("updateSession", { session: "qualifying", set: { name: "Saturday" } });
  const eventId = (await call("post", "/api/events", { name: "Built from an edited one" })).body.data.id;
  const base = `/api/events/${eventId}/format`;
  const built = (await call("post", `${base}/build`, { savedFormatId: own.id })).body.data;
  assert.deepStrictEqual(namesOf(built), ["Saturday", "Finals"]);
  assert.ok(built.graph.frames.every((f) => !("label" in f)));
  await own.edit("updateSession", { session: "qualifying", set: { name: "Sunday" } });
  assert.deepStrictEqual(namesOf(await get(base)), ["Saturday", "Finals"]);

  // Saving over it adds to its history and keeps what it says it is for.
  const saved = (await call("post", "/api/saved-formats", { eventId, name: own.listed.name, replace: true })).body.data;
  assert.strictEqual(saved.id, own.id);
  assert.strictEqual(saved.savedFormats.find((t) => t.id === own.id).description, own.listed.description);
  const now = await own.view();
  assert.deepStrictEqual([now.version, now.note, namesOf(now)], [4, "Saved from Built from an edited one", ["Saturday", "Finals"]]);
});

test("a saved format with its last race for a discipline taken out is for the one that is left", async () => {
  const eventId = (await call("post", "/api/events", { name: "Two disciplines" })).body.data.id;
  const build = (id, source) => call("post", `/api/events/${id}/format/build`, source);
  await call("patch", `/api/events/${eventId}/entrants`, { disciplines: { rename: [{ key: "out", name: "5-inch" }], add: [{ name: "Tinywhoop" }] } });
  const { disciplines } = await get(`/api/events/${eventId}/entrants`);
  assert.strictEqual((await build(eventId, { preset: "practice", answers: { discipline: disciplines[0].key } })).status, 200);
  assert.strictEqual((await build(eventId, { preset: "one-final", discipline: disciplines[1].key })).status, 200);
  const { id, savedFormats } = (await call("post", "/api/saved-formats", { eventId, name: "Both" })).body.data;
  assert.strictEqual(savedFormats.find((t) => t.id === id).disciplines, 2);

  const base = `/api/saved-formats/${id}/format`;
  const { graph } = await get(base);
  const first = Object.values(graph.nodes).find((n) => n.ins?.in?.some((ref) => ref.out === "out" && graph.nodes[ref.node].type === "entrants"));
  assert.strictEqual((await call("post", `${base}/edits`, { op: "removeNode", node: first.id })).status, 200);
  assert.strictEqual((await get("/api/saved-formats")).find((t) => t.id === id).disciplines, 1);
  const other = (await call("post", "/api/events", { name: "One discipline" })).body.data.id;
  const built = await build(other, { savedFormatId: id });
  assert.strictEqual(built.status, 200, JSON.stringify(built.body));
  assert.deepStrictEqual((await get(`/api/events/${other}/entrants`)).disciplines.map((d) => d.name), [null]);
});

test("a saved format's name and description change without a version", async () => {
  const { id, view } = await newSavedFormat("practice");
  const change = (body) => call("put", `/api/saved-formats/${id}`, body);
  const listed = (res) => res.body.data.savedFormats.find((t) => t.id === id);
  const described = listed(await change({ description: "  Tuesdays, under 20 pilots.  " }));
  assert.strictEqual(described.description, "Tuesdays, under 20 pilots.");
  assert.strictEqual(listed(await change({ name: "Club night" })).description, "Tuesdays, under 20 pilots.");
  assert.strictEqual(listed(await change({ description: " " })).description, null);
  assert.deepStrictEqual(errorOf(await change({ description: 7 })), [400, "BAD_VALUE"]);
  const { version, about } = await view();
  assert.deepStrictEqual([version, about.name], [1, "Club night"]);
  await call("delete", `/api/saved-formats/${id}`);
  assert.strictEqual((await call("get", `/api/saved-formats/${id}/format`)).status, 404);
});
