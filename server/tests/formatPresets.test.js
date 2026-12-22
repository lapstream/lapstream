const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const { evaluateFormat, dryRun } = require("../services/formatEngine");
const { fitLineups } = require("../services/formatEngine/fitLineups");
const { listPresets } = require("../services/formatEngine/presets");
const { validateGraph } = require("../services/formatEngine/validate");
const { framesWaitedOn } = require("../services/formatEngine/schedule");
const { formatsOf } = require("./formatFixture");

// The built-in formats are files, not code, so nothing else would notice one going stale when
// the graph changes shape. Each is built as an event would build it -- stand-ins entered, a
// session for each frame, line-ups made for everyone -- and played to the end with made-up results.

// A field that fills each preset's heats or bracket.
const FIELDS = { "tiered-finals": 36, "one-final": 36, multigp: 24, fai: 32, "heads-up-knockout": 16, "tiered-finals-teams": 36, "class-split": 36, practice: 8 };

function asEvent(preset) {
  const graph = JSON.parse(JSON.stringify(preset.graph));
  const entrants = graph.nodes.entrants;
  entrants.pilots = [...Array(FIELDS[preset.key]).keys()].map((i) => i + 1);
  // Every third pilot races Spec, the rest are Open.
  if (preset.key === "class-split") entrants.classes = Object.fromEntries(entrants.pilots.filter((p) => p % 3 === 0).map((p) => [String(p), "Spec"]));
  graph.frames.forEach((f, i) => {
    f.sessionId = i + 1;
    delete f.label;
  });
  return fitLineups(graph).graph;
}

test("every preset with qualifying makes heats for everyone, and tiered finals a final for everyone, the A Final last", () => {
  const presets = listPresets();
  presets.forEach(({ key, graph }) => {
    if (graph.nodes["qualifying-draw"]) assert.ok(graph.nodes["qualifying-draw"].enoughForAll, key);
  });
  const { finals, "finals-seeding": seeding } = asEvent(presets.find((p) => p.key === "tiered-finals")).nodes;
  assert.deepStrictEqual([seeding.lineups.length, finals.lineups.at(-1).label], [6, "F Final"]);
  assert.ok(finals.rankByLineup && finals.lastLineupFirst);
});

test("every preset file is offered, and every one offered has a name and a description", () => {
  const offered = listPresets();
  const files = fs.readdirSync(path.join(__dirname, "../services/formatEngine/presets")).map((f) => path.basename(f, ".json"));
  assert.deepStrictEqual(offered.map((p) => p.key).sort(), files.sort());
  offered.forEach((p) => assert.ok(p.name && p.description, p.key));
  offered.forEach((p) => assert.ok(p.graph.frames.every((f) => f.label && f.sessionId == null), `${p.key} names its sessions`));
});

test("every preset builds a sound format that places each entrant once when played to the end", () => {
  listPresets().forEach((preset) => {
    const graph = asEvent(preset);
    assert.deepStrictEqual(validateGraph(graph, { sessionIds: graph.frames.map((f) => f.sessionId) }), [], preset.key);
    const sim = dryRun(graph, {}, { formats: formatsOf(graph), then: "end", rounds: 3, seed: 7 });
    assert.ok(sim.done, `${preset.key} plays to the end`);
    const { ev, checks } = evaluateFormat(graph, sim.state);
    const bad = checks.filter((c) => c.level === "bad");
    assert.deepStrictEqual(bad, [], preset.key);
    const placed = ev.out({ node: graph.sink, out: "out" }).items.map((it) => it.p);
    assert.deepStrictEqual([...placed].sort((a, b) => a - b), graph.nodes.entrants.pilots.map(String).sort((a, b) => a - b), `${preset.key} places everyone once`);
  });
});

test("dry run: each Finish the round plays one round, and a bracket's stages are a round each", () => {
  const graph = asEvent(listPresets().find((p) => p.key === "multigp"));
  const formats = formatsOf(graph);
  const presses = [];
  let races = 0;
  for (let press = 0; press < 40; press++) {
    const sim = dryRun(graph, {}, { formats, races, then: "round", rounds: 2, seed: 7 });
    const { order } = evaluateFormat(graph, sim.state);
    const nameOf = (id) => order.slots.find((s) => s.id === id).roundName;
    const played = Object.keys(sim.results).slice(races);
    assert.strictEqual(new Set(played.map(nameOf)).size, 1, `press ${press + 1} plays one round`);
    assert.strictEqual(sim.lastRace, played[played.length - 1]);
    presses.push(nameOf(played[0]));
    races = sim.races;
    if (sim.done) {
      assert.strictEqual(sim.nextRound, null);
      break;
    }
    assert.strictEqual(sim.nextRound, nameOf(order.next.id), "names the round the next press plays");
  }
  assert.deepStrictEqual(presses.slice(0, 4), ["Round 1", "Round 2", "Winners round 1", "Losers round 1"]);
  assert.ok(presses.length > 6, "the bracket takes several presses, not one");
});

test("a bracket's session waits for qualifying through the bracket's own input, and qualifying waits for nothing", () => {
  const graph = asEvent(listPresets().find((p) => p.key === "multigp"));
  const frame = (id) => graph.frames.find((f) => f.id === id);
  assert.deepStrictEqual([...framesWaitedOn(graph, frame("brackets"))], ["qualifying"]);
  assert.deepStrictEqual([...framesWaitedOn(graph, frame("qualifying"))], []);
});
