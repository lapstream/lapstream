const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer, callerFor, makePilots } = require("./testHarness");

const server = bootServer();
const raceStore = require("../services/raceStore");

// Matching the disciplines and classes a template names to those of the event it is loaded for (docs/ideas/entrants.md,
// "Starting from a template").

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
  const path = `/api/events/${eventId}/format/template`;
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

test("an Open event takes a template's classes, and one with the same classes is asked nothing", async () => {
  const open = await newEvent("OPN");
  const asked = await open.asks(SPLIT);
  assert.deepStrictEqual(asked.questions, []);
  assert.match(asked.notes[0], /split into Pro and Sport/);
  const built = await open.build(SPLIT);
  assert.strictEqual(built.status, 200, JSON.stringify(built.body));
  assert.deepStrictEqual(open.entered().classes, ["Pro", "Sport"]);

  const same = await newEvent("SAM", { classes: ["Sport", "PRO"] });
  assert.deepStrictEqual(await same.asks(SPLIT), { questions: [], notes: [] });
  assert.deepStrictEqual(filterIn(await same.build(SPLIT)), ["PRO"], "by the event's own spelling");
  assert.deepStrictEqual(same.entered().classes, ["Sport", "PRO"]);
});

test("a class the template doesn't have goes with the one chosen for it", async () => {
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

test("a template for one discipline goes to the one chosen, or to the event's only one", async () => {
  const PRACTICE = { preset: "practice" };
  const several = await newEvent("SEV", { disciplines: ["Tinywhoop", "5-inch"] });
  const { questions } = await several.asks(PRACTICE);
  assert.deepStrictEqual(questions.map((q) => [q.id, valuesOf(q)]), [["discipline", ["out", "d2"]]]);
  assert.strictEqual((await several.build(PRACTICE)).body.error.code, "UNANSWERED");
  const outs = fedBy(await several.build(PRACTICE, { discipline: "d2" })).map(([, out]) => out);
  assert.deepStrictEqual([...new Set(outs)], ["d2"]);

  const one = await newEvent("ONE");
  assert.deepStrictEqual(await one.asks(PRACTICE), { questions: [], notes: [] });
});

test("a template for two disciplines pairs them by name, asks about the rest, and gives an event with one both", async () => {
  // Practice for one discipline, and a line-up of its own for the other.
  const source = await newEvent("SRC", { disciplines: ["Tinywhoop", "5-inch"] });
  await source.build({ preset: "practice" }, { discipline: "out" });
  await call("post", `${source.base}/format/edits`, { op: "addNode", type: "draw", x: 0, y: 400 });
  const added = await call("get", `${source.base}/format`);
  const draw = nodesOf(added).filter((n) => n.type === "draw").at(-1).id;
  await call("post", `${source.base}/format/edits`, { op: "connect", from: { node: "entrants", out: "d2" }, to: { node: draw, in: "in" } });
  const saved = await call("post", "/api/format-templates", { eventId: source.eventId, name: "Both kinds" });
  const template = { templateId: saved.body.data.id };
  const outOf = (res) => fedBy(res).find(([id]) => id === draw)[1];

  const only = await newEvent("ONL");
  assert.match((await only.asks(template)).notes[0], /Tinywhoop and 5-inch.*Everyone entered so far will be in Tinywhoop/);
  assert.strictEqual((await only.build(template)).status, 200);
  assert.deepStrictEqual(namesOf(only.entered()), ["Tinywhoop", "5-inch"]);

  const other = await newEvent("OTH", { disciplines: ["5-INCH", "Whoop"] });
  const { questions } = await other.asks(template);
  assert.deepStrictEqual(questions.map((q) => [q.id, valuesOf(q)]), [["discipline:Tinywhoop", ["d2", "add"]]]);
  assert.strictEqual(outOf(await other.build(template, { "discipline:Tinywhoop": "d2" })), "out");
  assert.deepStrictEqual(namesOf(other.entered()), ["5-INCH", "Whoop"]);

  const neither = await newEvent("NEI", { disciplines: ["Wings", "Whoop"] });
  const twice = await neither.build(template, { "discipline:Tinywhoop": "d2", "discipline:5-inch": "d2" });
  assert.match(twice.body.error.message, /can't be the same one/);
  assert.strictEqual(outOf(await neither.build(template, { "discipline:Tinywhoop": "d2", "discipline:5-inch": "add" })), "d3");
  assert.deepStrictEqual(namesOf(neither.entered()), ["Wings", "Whoop", "5-inch"]);
});

test("a template keeps the classes of the event it is saved from only where it separates them", async () => {
  const split = await newEvent("KEP", { classes: ["Elite", "Pro", "Sport"] });
  await split.build(SPLIT, { "class:Elite": "Pro" });
  const together = await newEvent("TOG", { classes: ["Elite", "Pro"] });
  await together.build({ preset: "practice" });
  const keeps = async (eventId, name) => raceStore.getFormatTemplate((await call("post", "/api/format-templates", { eventId, name })).body.data.id).graph.classes;
  assert.deepStrictEqual(await keeps(split.eventId, "Three classes"), ["Elite", "Pro", "Sport"]);
  assert.strictEqual(await keeps(together.eventId, "No classes"), undefined);
});
