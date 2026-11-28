const test = require("node:test");
const assert = require("node:assert");
const { scratchStore } = require("./testHarness");
const { applyEdit } = require("../services/formatEngine/edits");
const { validateGraph } = require("../services/formatEngine/validate");
const { oneGroupFormat, formatWithRaces } = require("./formatFixture");

// Judging is set on a format group (docs/design/judging-penalties.md): off unless a group says
// advisory or judged. A bracket's races are judged as the bracket is, and an event is judged
// when any race of its format is.

const { raceStore } = scratchStore("judging-modes-");

test("a group's judging mode is advisory, judged or none", () => {
  assert.deepStrictEqual(validateGraph(oneGroupFormat(1, { judging: "judged" }), { sessionIds: [1] }), []);
  assert.deepStrictEqual(validateGraph(oneGroupFormat(1), { sessionIds: [1] }), [], "none set is off");
  assert.match(
    validateGraph(oneGroupFormat(1, { judging: "sometimes" }), { sessionIds: [1] }).join(" "),
    /unknown judging mode "sometimes"/
  );
});

test("a bracket's races are judged as the bracket is", () => {
  const empty = {
    nodes: { entrants: { id: "entrants", type: "entrants", pilots: [...Array(16).keys()].map((i) => i + 1), ins: {} } },
    frames: [{ id: "bracket", sessionId: 1, nodes: [], running: { order: "linear", sequence: [] } }],
  };
  const graph = [
    { op: "addNode", type: "nodeGroup", session: "bracket" },
    { op: "updateNode", node: "bracket", set: { judging: "judged" } },
  ].reduce((g, edit) => applyEdit(g, edit).graph, empty);
  const races = Object.values(graph.nodes).filter((n) => n.type === "rankingGroup");
  assert.ok(races.length > 0);
  assert.deepStrictEqual([...new Set(races.map((n) => n.judging))], ["judged"]);
});

test("the race on the feed carries its group's mode, and the event is judged when any race is", () => {
  const event = raceStore.createEvent({ name: "Judged Event", isActive: true });
  const session = raceStore.getActiveSession(event.id);
  const listed = () => raceStore.listEvents().find((e) => e.id === event.id);
  assert.strictEqual(raceStore.getStandings(event.id, session.id).judging, "off", "no format, no judging");
  assert.strictEqual(listed().judgingEnabled, false);

  formatWithRaces(raceStore, event.id, session.id, [], { judging: "advisory" });
  assert.strictEqual(raceStore.getStandings(event.id, session.id).judging, "advisory");
  assert.strictEqual(raceStore.eventUsesJudging(event.id), true);
  assert.strictEqual(listed().judgingEnabled, true);
});
