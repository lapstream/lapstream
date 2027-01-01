const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { bootServer, callerFor } = require("./testHarness");

const server = bootServer();

// Saved formats as files, to send to another race director: written, looked at, and saved in a library that may have
// the name already. A file comes from somebody else, so it is checked before anything is made of it.

const call = callerFor(server);
const errorOf = (res) => [res.status, res.body.error?.code];
const list = async () => (await call("get", "/api/formats")).body.data;
const listed = async (id) => (await list()).find(({ savedFormatId }) => savedFormatId === id);

const copyOf = async (preset) => (await call("post", "/api/saved-formats", { preset })).body.data.id;
const saved = async (id) => ({ ...(await call("get", `/api/saved-formats/${id}/file`)).body.data, madeWith: "0.6.1" });
const look = (file) => call("post", "/api/saved-formats/file", { file: typeof file === "string" ? file : JSON.stringify(file) });
const add = (file, how = {}) => call("post", "/api/saved-formats", { file: JSON.stringify(file), ...how });

// A file with a change made to it by hand.
async function changed(change, preset = "tiered-finals") {
  const file = await saved(await copyOf(preset));
  change(file);
  return file;
}

test("every built-in format comes back from a file as it was", async () => {
  for (const { preset: key } of (await list()).filter(({ preset }) => preset)) {
    const file = await saved(await copyOf(key));
    const added = await add({ ...file, name: `From a file: ${key}` });
    assert.strictEqual(added.status, 200, JSON.stringify(added.body.error));
    const again = await saved(added.body.data.id);
    assert.deepStrictEqual([again.graph, again.description], [file.graph, file.description]);
  }
});

// The file was saved when FILE_VERSION was 1, and every later version has to be able to read (services/formatFile.js).
test("a file from the first version that had them can still be read", async () => {
  const res = await look(fs.readFileSync(path.join(__dirname, "fixtures", "format-file-1.json"), "utf8"));
  assert.strictEqual(res.status, 200, JSON.stringify(res.body.error));
  const { name, madeWith, view, disciplines } = res.body.data;
  assert.deepStrictEqual([name, madeWith, view.sessions.map((s) => s.name), disciplines], ["Two disciplines", "0.6.1", ["5-inch Practice", "Tinywhoop Qualifying", "Tinywhoop Brackets"], 2]);
});

test("a saved format's sessions can take turns, which it keeps in a file and in what is copied from it", async () => {
  const id = await copyOf("class-split");
  const frames = (await call("get", `/api/saved-formats/${id}/format`)).body.data.graph.frames.map((f) => f.id);
  const [finals, added] = [frames.at(-1), (await call("post", `/api/saved-formats/${id}/format/edits`, { op: "addSession", name: "Open Finals" })).body.data.edit.frameId];
  const edit = { op: "setTurns", session: added, others: [finals], by: "race" };
  const set = await call("post", `/api/saved-formats/${id}/format/edits`, edit);
  assert.strictEqual(set.status, 200, JSON.stringify(set.body.error));
  const turns = [{ sessions: [finals, added], by: "race" }];
  const file = await saved(id);
  assert.deepStrictEqual(file.graph.turns, turns);
  const again = (await add(file, { keepBoth: true })).body.data.id;
  assert.deepStrictEqual((await saved(again)).graph.turns, turns);
});

test("a file is looked at without saving it, and says when its name is taken", async () => {
  const file = await saved(await copyOf("class-split"));
  const before = await list();
  const taken = (await look({ ...file, name: file.name.toUpperCase() })).body.data;
  assert.deepStrictEqual([taken.isTaken, taken.madeWith, taken.view.madeUpPilots.length], [true, "0.6.1", 12]);
  assert.strictEqual((await look({ ...file, name: "Nobody has this" })).body.data.isTaken, false);
  // As an editor may save it.
  assert.strictEqual((await look(`\uFEFF${JSON.stringify(file)}`)).status, 200);
  assert.deepStrictEqual(await list(), before);
});

test("a taken name is refused until the user keeps both or replaces theirs", async () => {
  const id = await copyOf("one-final");
  const file = { ...(await saved(id)), description: "Somebody else's." };
  assert.deepStrictEqual(errorOf(await add(file)), [400, "DUPLICATE"]);
  const both = (await add(file, { keepBoth: true })).body.data;
  const third = (await add(file, { keepBoth: true })).body.data;
  assert.deepStrictEqual([both.name, third.name, (await listed(third.id)).name], [`${file.name} (2)`, `${file.name} (3)`, `${file.name} (3)`]);

  const replaced = (await add(file, { replace: true })).body.data;
  assert.strictEqual(replaced.id, id);
  assert.strictEqual((await listed(id)).description, "Somebody else's.");
  const versions = (await call("get", `/api/saved-formats/${id}/format/versions`)).body.data;
  assert.deepStrictEqual(versions.map((v) => v.note), ["Imported from a file", "Copied from the built-in format"]);
});

test("a file from a newer Lapstream, or that isn't a format, is refused with the reason", async () => {
  const newer = await look(await changed((file) => Object.assign(file, { lapstreamFormat: file.lapstreamFormat + 1, madeWith: "9.0.0" })));
  assert.deepStrictEqual(errorOf(newer), [400, "NEWER_FILE"]);
  assert.match(newer.body.error.message, /made with Lapstream 9\.0\.0/);
  for (const text of ["", "not JSON", "null", "[]", "{}", '{"lapstreamFormat":1,"madeWith":"0.6.1","name":"Empty"}']) {
    assert.deepStrictEqual([text, ...errorOf(await look(text))], [text, 400, "NOT_A_FORMAT"]);
  }
  assert.deepStrictEqual(errorOf(await call("post", "/api/saved-formats/file", {})), [400, "NOT_A_FORMAT"]);
});

test("a file that would break a page or stop the server is refused, and nothing is saved", async () => {
  const before = (await list()).length;
  const qualifying = (change) => (file) => change(file.graph.nodes.qualifying, file.graph);
  const broken = {
    "a title that isn't text": qualifying((n) => (n.title = { text: "Heats" })),
    "a line-up that is nothing": qualifying((n) => (n.lineups = [null])),
    "a billion rounds": qualifying((n) => (n.repeats = 1e9)),
    "a thousand seats a thousand times over": qualifying((n) => Object.assign(n, { repeats: 1000, lineups: n.lineups.map((lu) => ({ ...lu, seats: 1000 })) })),
    "nowhere on the canvas": qualifying((n) => delete n.x),
    "a session that is nothing": (file) => file.graph.frames.push(null),
    "two sessions of one name": (file) => file.graph.frames.forEach((f) => (f.label = "Day 1")),
    "disciplines that aren't a list": (file) => (file.graph.disciplines = "all"),
    "pilots": (file) => (Object.values(file.graph.nodes).find((n) => n.type === "entrants").pilots = [1, 2]),
    "a node named for what every object has": (file) => (file.graph.nodes = JSON.parse('{"__proto__":{"id":"__proto__","type":"draw","x":0,"y":0}}')),
  };
  for (const [what, change] of Object.entries(broken)) {
    const file = await changed(change);
    assert.deepStrictEqual([what, ...errorOf(await look(file))], [what, 400, "INVALID_FORMAT"]);
    assert.deepStrictEqual([what, ...errorOf(await add({ ...file, name: what }))], [what, 400, "INVALID_FORMAT"]);
  }
  const loop = await changed(({ graph }) => {
    const [draw, group] = ["draw", "rankingGroup"].map((type) => Object.values(graph.nodes).find((n) => n.type === type));
    draw.ins = { in: [{ node: group.id, out: group.outs[0].key }] };
  });
  assert.deepStrictEqual(errorOf(await look(loop)), [422, "LOOP"]);
  assert.strictEqual((await list()).length, before + Object.keys(broken).length + 1, "only the copies the files were made from");
});
