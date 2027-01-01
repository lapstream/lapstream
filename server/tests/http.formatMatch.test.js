const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer, callerFor, makePilots } = require("./testHarness");

const server = bootServer();
const raceStore = require("../services/raceStore");

// Matching the disciplines and classes a saved format names to those of the event it is used for
// (docs/ideas/entrants.md, "Starting from a saved format").

const call = callerFor(server);

// An event with the disciplines and classes named, and two pilots flying in the first of them.
async function newEvent(prefix, { disciplines = [null], classes = [] } = {}) {
  const eventId = (await call("post", "/api/events", { name: `${prefix} event` })).body.data.id;
  const pilotIds = (await makePilots(server, [`${prefix}1`, `${prefix}2`])).map((pilot) => pilot.id);
  raceStore.saveEntered(eventId, {
    pilotIds,
    disciplines: disciplines.map((name, i) => ({ key: i ? `d${i + 1}` : "out", name, pilotIds: i ? [] : pilotIds })),
    classes,
    classOf: {},
  });
  const path = `/api/events/${eventId}/format/build`;
  const asks = async (source) => (await request(server).get(path).query(source)).body.data;
  const build = (source, answers) => call("post", path, { ...source, answers });
  return { eventId, asks, build, base: `/api/events/${eventId}`, entered: () => raceStore.getEntered(eventId) };
}

const namesOf = ({ disciplines }) => disciplines.map((d) => d.name);
const valuesOf = (question) => question.options.map((o) => o.value);
const nodesOf = (res) => Object.values(res.body.data.graph.nodes);
const filterIn = (res) => nodesOf(res).find((n) => n.type === "classFilter").classes;
// What the event's Entrants node feeds, by the output it leaves from.
const fedBy = (res) => nodesOf(res).flatMap((n) => Object.values(n.ins).flat().filter((ref) => ref.node === "entrants").map((ref) => [n.id, ref.out]));

const SPLIT = { preset: "class-split" };

test("an Open event takes a saved format's classes, and one with the same classes is asked nothing", async () => {
  const open = await newEvent("OPN");
  const asked = await open.asks(SPLIT);
  assert.deepStrictEqual(asked.questions, []);
  assert.match(asked.notes[0], /split into Pro and Sport/);
  const built = await open.build(SPLIT);
  assert.strictEqual(built.status, 200, JSON.stringify(built.body));
  assert.deepStrictEqual(open.entered().classes, ["Pro", "Sport"]);

  const same = await newEvent("SAM", { classes: ["Sport", "PRO"] });
  assert.deepStrictEqual(await same.asks(SPLIT), { questions: [], notes: [], replaces: null });
  assert.deepStrictEqual(filterIn(await same.build(SPLIT)), ["PRO"], "by the event's own spelling");
  assert.deepStrictEqual(same.entered().classes, ["Sport", "PRO"]);
});

test("a class the saved format doesn't have goes with the one chosen for it", async () => {
  const event = await newEvent("ELT", { classes: ["Elite", "Pro", "Sport", "Rookie"] });
  const { questions, notes } = await event.asks(SPLIT);
  assert.match(notes[0], /separate races for Elite and Rookie/);
  assert.deepStrictEqual(questions.map((q) => [q.id, valuesOf(q)]), [["class:Elite", ["Pro", "Sport"]], ["class:Rookie", ["Pro", "Sport"]]]);

  for (const answers of [undefined, { "class:Elite": "Pro" }, { "class:Elite": "Pro", "class:Rookie": "Novice" }]) {
    const refused = await event.build(SPLIT, answers);
    assert.deepStrictEqual([refused.status, refused.body.error.code], [400, "UNANSWERED"]);
  }
  assert.strictEqual((await call("get", `${event.base}/format`)).status, 404, "nothing is built until all are answered");
  assert.deepStrictEqual(filterIn(await event.build(SPLIT, { "class:Elite": "Pro", "class:Rookie": "Sport" })), ["Elite", "Pro"]);
});

test("a saved format for one discipline goes to the one chosen, or to the event's only one", async () => {
  const PRACTICE = { preset: "practice" };
  const several = await newEvent("SEV", { disciplines: ["Tinywhoop", "5-inch"] });
  const { questions } = await several.asks(PRACTICE);
  assert.deepStrictEqual(questions.map((q) => [q.id, valuesOf(q)]), [["discipline", ["out", "d2"]]]);
  assert.strictEqual((await several.build(PRACTICE)).body.error.code, "UNANSWERED");
  const outs = fedBy(await several.build(PRACTICE, { discipline: "d2" })).map(([, out]) => out);
  assert.deepStrictEqual([...new Set(outs)], ["d2"]);

  const one = await newEvent("ONE");
  assert.deepStrictEqual(await one.asks(PRACTICE), { questions: [], notes: [], replaces: null });
});

test("a saved format for two disciplines pairs them by name, asks about the rest, and gives an event with one both", async () => {
  // Practice for one discipline, and a line-up of its own for the other.
  const source = await newEvent("SRC", { disciplines: ["Tinywhoop", "5-inch"] });
  await source.build({ preset: "practice" }, { discipline: "out" });
  await call("post", `${source.base}/format/edits`, { op: "addNode", type: "draw", x: 0, y: 400 });
  const added = await call("get", `${source.base}/format`);
  const draw = nodesOf(added).filter((n) => n.type === "draw").at(-1).id;
  await call("post", `${source.base}/format/edits`, { op: "connect", from: { node: "entrants", out: "d2" }, to: { node: draw, in: "in" } });
  const saved = await call("post", "/api/saved-formats", { eventId: source.eventId, name: "Both kinds" });
  const both = { savedFormatId: saved.body.data.id };
  const outOf = (res) => fedBy(res).find(([id]) => id === draw)[1];

  const only = await newEvent("ONL");
  assert.match((await only.asks(both)).notes[0], /Tinywhoop and 5-inch.*Everyone entered so far will be in Tinywhoop/);
  assert.strictEqual((await only.build(both)).status, 200);
  assert.deepStrictEqual(namesOf(only.entered()), ["Tinywhoop", "5-inch"]);

  const other = await newEvent("OTH", { disciplines: ["5-INCH", "Whoop"] });
  const { questions } = await other.asks(both);
  assert.deepStrictEqual(questions.map((q) => [q.id, valuesOf(q)]), [["discipline:Tinywhoop", ["d2", "add"]]]);
  assert.strictEqual(outOf(await other.build(both, { "discipline:Tinywhoop": "d2" })), "out");
  assert.deepStrictEqual(namesOf(other.entered()), ["5-INCH", "Whoop"]);

  const neither = await newEvent("NEI", { disciplines: ["Wings", "Whoop"] });
  const twice = await neither.build(both, { "discipline:Tinywhoop": "d2", "discipline:5-inch": "d2" });
  assert.match(twice.body.error.message, /can't be the same one/);
  assert.strictEqual(outOf(await neither.build(both, { "discipline:Tinywhoop": "d2", "discipline:5-inch": "add" })), "d3");
  assert.deepStrictEqual(namesOf(neither.entered()), ["Wings", "Whoop", "5-inch"]);
});

test("a saved format keeps the classes of the event it is saved from only where it separates them", async () => {
  const split = await newEvent("KEP", { classes: ["Elite", "Pro", "Sport"] });
  await split.build(SPLIT, { "class:Elite": "Pro" });
  const together = await newEvent("TOG", { classes: ["Elite", "Pro"] });
  await together.build({ preset: "practice" });
  const keeps = async (eventId, name) => raceStore.getSavedFormat((await call("post", "/api/saved-formats", { eventId, name })).body.data.id).graph.classes;
  assert.deepStrictEqual(await keeps(split.eventId, "Three classes"), ["Elite", "Pro", "Sport"]);
  assert.strictEqual(await keeps(together.eventId, "No classes"), undefined);
});

// What an event's format has of each thing two disciplines could share a name for.
const labelsOf = ({ graph, sessions }) => ({
  sessions: graph.frames.map((f) => sessions.find((s) => s.frame === f.id).name),
  boards: Object.values(graph.nodes).filter((n) => n.type === "board").map((n) => n.name),
  codes: Object.values(graph.nodes).filter((n) => n.type === "rankingGroup" && !n.parent).map((n) => n.code),
  results: graph.results.map((id) => graph.nodes[id].title),
});

test("a second discipline starts from a format of its own, beside the first's races", async () => {
  const event = await newEvent("TWO", { disciplines: ["Tinywhoop", "Toothpick"] });
  const { pilotIds } = event.entered();
  raceStore.saveEntered(event.eventId, { ...event.entered(), disciplines: event.entered().disciplines.map((d) => ({ ...d, pilotIds })) });
  const first = await event.build({ preset: "one-final" }, { discipline: "out" });
  const before = first.body.data;
  assert.deepStrictEqual(labelsOf(before), {
    sessions: ["Tinywhoop Qualifying", "Tinywhoop Finals"],
    boards: ["tinywhoop-qualifying", "tinywhoop-result"],
    codes: ["TIQ", "TIF"],
    results: ["Tinywhoop result"],
  });
  const entrantsView = (view) => view.evaluation.nodes.entrants;
  assert.deepStrictEqual(entrantsView(before).unstarted, ["d2"]);

  const source = { preset: "one-final", discipline: "d2" };
  assert.deepStrictEqual(await event.asks(source), { questions: [], notes: [], replaces: null });
  const second = await event.build(source);
  assert.strictEqual(second.status, 200, JSON.stringify(second.body));
  const { graph, evaluation, edit, note } = second.body.data;
  const added = labelsOf(second.body.data);
  assert.deepStrictEqual(added.sessions.slice(2), ["Toothpick Qualifying", "Toothpick Finals"]);
  assert.deepStrictEqual(added.boards.slice(2), ["toothpick-qualifying", "toothpick-result"]);
  assert.deepStrictEqual(added.codes.slice(2), ["TOQ", "TOF"]);
  assert.deepStrictEqual(added.results, ["Tinywhoop result", "Toothpick result"]);
  assert.match(note, /^Toothpick: built from/);
  assert.deepStrictEqual(Object.fromEntries(Object.keys(before.graph.nodes).map((id) => [id, graph.nodes[id]])), before.graph.nodes, "the first's are as they were");
  const bottom = Math.max(...Object.values(before.graph.nodes).map((n) => n.y));
  assert.ok(edit.nodeIds.every((id) => graph.nodes[id].y > bottom), "below them");
  assert.deepStrictEqual(evaluation.nodes.entrants.unstarted, []);
  assert.deepStrictEqual(evaluation.checks.filter((c) => c.code === "conservation").map((c) => c.level), ["ok", "ok"]);

  const again = await event.build(source);
  assert.deepStrictEqual([again.status, again.body.error.code], [400, "HAS_RACES"]);
});

test("a bracket added for a second discipline is wired within itself, whatever its final is decided by", async () => {
  // A final only one side can win early, and one run again where the other side's pilot wins it.
  for (const [preset, set] of [["multigp", { final: "untilWon", ironman: true }], ["heads-up-knockout", { reset: true }]]) {
    const event = await newEvent(preset.slice(0, 3).toUpperCase());
    await event.build({ preset });
    await call("post", `${event.base}/format/edits`, { op: "updateNode", node: "bracket", set });
    const savedFormatId = (await call("post", "/api/saved-formats", { eventId: event.eventId, name: preset })).body.data.id;
    assert.strictEqual((await event.build({ savedFormatId, discipline: "d2" })).status, 404, "the event has no such discipline yet");
    await call("patch", `${event.base}/entrants`, { disciplines: { rename: [{ key: "out", name: "5-inch" }], add: [{ name: "Tinywhoop" }] } });

    const { graph, evaluation } = (await event.build({ savedFormatId, discipline: "d2" })).body.data;
    assert.deepStrictEqual(graph.results.map((id) => graph.nodes[id].title), ["5-inch result", "Tinywhoop result"], "the first is only its own now");
    assert.deepStrictEqual(evaluation.checks.filter((c) => c.level === "bad"), []);
    const inside = (id) => Object.values(graph.nodes).filter((n) => n.parent === id);
    const renamed = JSON.stringify(inside("bracket")).replaceAll('"bracket.', '"bracket-2.').replaceAll('"parent":"bracket"', '"parent":"bracket-2"');
    assert.deepStrictEqual(inside("bracket-2"), JSON.parse(renamed), "the same bracket under its own ids");
  }
});

test("a saved format for several disciplines can't be one's own", async () => {
  const event = await newEvent("NOT", { disciplines: ["Tinywhoop", "5-inch"] });
  await event.build({ preset: "practice" }, { discipline: "out" });
  await event.build({ preset: "practice", discipline: "d2" });
  const savedFormatId = (await call("post", "/api/saved-formats", { eventId: event.eventId, name: "Two practices" })).body.data.id;
  const other = await newEvent("NOU", { disciplines: ["Wings", "Whoop"] });
  await other.build({ preset: "practice" }, { discipline: "out" });
  assert.strictEqual((await other.build({ savedFormatId, discipline: "d2" })).body.error.code, "SEVERAL_DISCIPLINES");
});
