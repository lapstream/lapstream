const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer } = require("./testHarness");

const server = bootServer();
const { run, query } = require("../db/db");
const raceStore = require("../services/raceStore");
const { championshipFor } = require("./formatFixture");

// The format graph over HTTP: building one from a built-in format, versioned saves and the checks
// on them, hand edits to line-ups, locking, stop, pin and late changes. Races are seeded
// straight into the database and put in slots by hand, because nothing fills slots from the
// live feed yet.

const TEMPLATE = { heats: 2, seatsPerHeat: 6, finals: { names: ["A", "B"], seats: 6, repeats: 2 } };

async function createEvent(name) {
  const res = await request(server).post("/api/events").send({ name });
  return res.body.data.id;
}

async function createPilots(prefix, count) {
  const ids = [];
  for (let i = 1; i <= count; i++) {
    const res = await request(server).post("/api/pilots").send({ name: `${prefix}${i}`, code: `${prefix}${i}` });
    ids.push(res.body.data.id);
  }
  return ids;
}

async function call(method, path, body = {}) {
  return request(server)[method](path).send(body);
}

// Enters `pilotIds` in an event and builds its format from a template.
async function buildFrom(eventId, pilotIds, template) {
  const res = await call("patch", `/api/events/${eventId}/entrants`, { enter: pilotIds.map((pilotId) => ({ pilotId })) });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  return call("post", `/api/events/${eventId}/format/template`, template);
}

async function buildChampionship(name, codePrefix) {
  const eventId = await createEvent(name);
  const pilots = await createPilots(codePrefix, 12);
  const graph = championshipFor(raceStore, eventId, { ...TEMPLATE, entrants: pilots });
  const res = await call("put", `/api/events/${eventId}/format`, { graph, note: "Built from the championship template" });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  return { eventId, pilots, view: res.body.data };
}

let heatNumber = 1000;
// A race with three laps per pilot; `lapFor(pilotId)` sets each pilot's lap time in seconds.
function seedRace(eventId, sessionId, pilotIds, lapFor) {
  const heatId = Number(
    run("INSERT INTO heats (eventId, sessionId, heatNumber, label) VALUES (@eventId, @sessionId, @heatNumber, 'seeded')", {
      eventId,
      sessionId,
      heatNumber: heatNumber++,
    }).lastInsertRowid
  );
  pilotIds.forEach((pilotId) => {
    [1, 2, 3].forEach((lapNumber) =>
      run("INSERT INTO laps (pilotId, heatId, lapTime, lapNumber) VALUES (@pilotId, @heatId, @lapTime, @lapNumber)", {
        pilotId,
        heatId,
        lapTime: lapFor(pilotId),
        lapNumber,
      })
    );
  });
  return heatId;
}

// Runs round 1 of qualifying with each pilot's pace set by their place in `pilots`, so
// qualifying ranks them in that order.
function runQualifyingRound(eventId, view, pilots) {
  const sessionId = view.graph.frames.find((f) => f.id === "qualifying").sessionId;
  view.evaluation.nodes.qualifying.lineups.forEach((lineup, li) => {
    const seated = lineup.seats.map((s) => s.pilotId);
    const heatId = seedRace(eventId, sessionId, seated, (id) => 30 + pilots.indexOf(id) * 0.1);
    raceStore.fillSlot(eventId, `qualifying:1:${li}`, heatId);
  });
}

// Locks a group's line-ups as their first races starting does.
function lockLineups(eventId, groupId) {
  const result = raceStore.evaluateEventFormat(eventId);
  result.graph.nodes[groupId].lineups.forEach((_, li) => raceStore.lockAtStart(eventId, `${groupId}:1:${li}`, raceStore.seatsToLock(result, groupId, li)));
}

const seatsOf = (view, nodeId) => view.evaluation.nodes[nodeId].lineups[0].seats;
const idsIn = (view, nodeId) => seatsOf(view, nodeId).map((s) => s.pilotId);

test("a built-in format builds with its sessions, the entrants and a running order", async () => {
  const presets = (await call("get", "/api/format-presets")).body.data;
  assert.deepStrictEqual(presets.map((p) => p.key), ["tiered-finals", "one-final", "multigp", "fai", "heads-up-knockout", "tiered-finals-teams", "class-split", "class-qualifying", "practice"]);
  assert.deepStrictEqual([presets[0].sessions, presets[0].disciplines], [["Qualifying", "Finals"], 1]);

  const eventId = await createEvent("Format Preset Event");
  const pilots = await createPilots("PRE", 12);
  const res = await buildFrom(eventId, pilots, { preset: "tiered-finals" });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  const view = res.body.data;
  assert.deepStrictEqual(view.entered.pilotIds, pilots);
  // The event's own first session is renamed rather than left empty beside the new ones.
  assert.deepStrictEqual(raceStore.listSessions(eventId).map((s) => s.name), ["Qualifying", "Finals"]);
  assert.strictEqual(view.evaluation.nodes.finals.state, "waiting");
  assert.deepStrictEqual(["qualifying", "finals"].map((id) => view.graph.nodes[id].lineups.length), [2, 2], "enough for the twelve");
  assert.strictEqual(view.evaluation.runningOrder.next, "qualifying:1:0");
  assert.ok(view.evaluation.checks.some((c) => c.code === "conservation" && c.level === "ok"));

  const versions = await call("get", `/api/events/${eventId}/format/versions`);
  assert.deepStrictEqual(versions.body.data.map((v) => [v.version, v.note]), [[1, "Built from Qualifying into tiered finals"]]);

  const missing = await call("post", `/api/events/${eventId}/format/template`, { preset: "no-such-format" });
  assert.strictEqual(missing.status, 404);
  const neither = await call("post", `/api/events/${eventId}/format/template`, {});
  assert.strictEqual(neither.status, 400);
});

test("the practice seats its pilots in the order entered and runs its one heat again and again", async () => {
  const eventId = await createEvent("Practice Event");
  const pilots = await createPilots("PRA", 2);
  const res = await buildFrom(eventId, pilots, { preset: "practice" });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.deepStrictEqual(idsIn(res.body.data, "practice"), pilots);
  assert.deepStrictEqual(seatsOf(res.body.data, "practice").map((s) => s.frequencyMhz), [5658, 5695], "seat n on the group's nth channel");
  assert.strictEqual(res.body.data.ownTiming, false, "nothing chosen yet to time the races, so no channel is known to be flown");
  await call("post", `/api/events/${eventId}/activate`);
  await call("post", "/api/settings", { source: "race-control" });
  const own = await call("get", `/api/events/${eventId}/format`);
  assert.strictEqual(own.body.data.ownTiming, true, "race control times the races, so the page shows the channels");
  assert.ok(!res.body.data.evaluation.checks.some((c) => c.code === "back-to-back" && c.level === "warn"));
});

test("saves are versioned and refused when stale, malformed or looping", async () => {
  const { eventId, view } = await buildChampionship("Format Save Event", "SAV");
  const graph = JSON.parse(JSON.stringify(view.graph));

  const stale = await call("put", `/api/events/${eventId}/format`, { graph, baseVersion: 0 });
  assert.strictEqual(stale.status, 409);
  assert.strictEqual(stale.body.error.code, "CONFLICT");

  const broken = JSON.parse(JSON.stringify(graph));
  broken.nodes.mystery = { id: "mystery", type: "teleporter" };
  const invalid = await call("put", `/api/events/${eventId}/format`, { graph: broken, baseVersion: 1 });
  assert.strictEqual(invalid.status, 400);
  assert.match(invalid.body.error.message, /unknown type "teleporter"/);

  const looping = JSON.parse(JSON.stringify(graph));
  looping.nodes["finals-seeding"].ins.in = [{ node: "final-A", out: "rank" }];
  const loop = await call("put", `/api/events/${eventId}/format`, { graph: looping, baseVersion: 1 });
  assert.strictEqual(loop.status, 422);
  assert.strictEqual(loop.body.error.code, "LOOP");

  graph.nodes["final-A"].points = [12, 9, 7, 5, 3, 1];
  const saved = await call("put", `/api/events/${eventId}/format`, { graph, baseVersion: 1, note: "Longer points scale" });
  assert.strictEqual(saved.status, 200, JSON.stringify(saved.body));
  assert.strictEqual(saved.body.data.version, 2);

  const back = await call("post", `/api/events/${eventId}/format/versions/1/restore`, { baseVersion: 2 });
  assert.strictEqual(back.body.data.version, 3);
  assert.strictEqual(back.body.data.note, "Went back to version 1");
  assert.deepStrictEqual(back.body.data.graph.nodes["final-A"].points, [10, 7, 5, 3, 1, 0]);
});

test("hand edits stick when the ranking changes, and are no version of the format", async () => {
  const { eventId, pilots, view } = await buildChampionship("Format Edit Event", "EDT");
  runQualifyingRound(eventId, view, pilots);
  let current = (await call("get", `/api/events/${eventId}/format`)).body.data;
  assert.deepStrictEqual(idsIn(current, "final-A"), pilots.slice(0, 6));
  assert.strictEqual(seatsOf(current, "final-A")[0].state, "prov");

  const moved = await call("post", `/api/events/${eventId}/format/nodes/finals-seeding/lineups`, { action: "move", pilotId: pilots[8], to: "A" });
  assert.strictEqual(moved.status, 200, JSON.stringify(moved.body));
  current = moved.body.data;
  assert.match(current.undo.note, /^Moved .* to A Final$/);
  assert.ok(seatsOf(current, "final-A").find((s) => s.pilotId === pilots[8]).hand);
  assert.ok(!idsIn(current, "final-A").includes(pilots[5]));

  const withdrawn = await call("post", `/api/events/${eventId}/format/nodes/finals-seeding/lineups`, { action: "withdraw", pilotId: pilots[0] });
  current = withdrawn.body.data;
  const rest = current.evaluation.nodes["finals-seeding"].outputs.rest.seats;
  assert.deepStrictEqual(rest.map((s) => [s.pilotId, s.withdrawn]), [[pilots[0], true]]);
  assert.ok(current.evaluation.checks.some((c) => c.code === "conservation" && c.level === "ok"));

  const cleared = await call("post", `/api/events/${eventId}/format/nodes/finals-seeding/lineups`, { action: "clear" });
  assert.deepStrictEqual(idsIn(cleared.body.data, "final-A"), pilots.slice(0, 6));
  assert.strictEqual(cleared.body.data.version, 1);
});

test("Undo steps back through the changes made by hand, one at a time", async () => {
  const { eventId, pilots, view } = await buildChampionship("Format Undo Event", "UND");
  runQualifyingRound(eventId, view, pilots);
  const base = `/api/events/${eventId}/format`;
  const seeding = `${base}/nodes/finals-seeding/lineups`;
  const undo = (step) => call("post", `${base}/lineups/undo`, { step });
  const finals = (data) => ["final-A", "final-B"].map((id) => idsIn(data, id));
  const [dealt, moved, swapped] = [
    (await call("get", base)).body.data,
    (await call("post", seeding, { action: "move", pilotId: pilots[8], to: "A" })).body.data,
    (await call("post", seeding, { action: "swap", pilotId: pilots[0], withPilotId: pilots[9] })).body.data,
  ];
  assert.strictEqual(dealt.undo, null);
  const cleared = (await call("post", seeding, { action: "clear" })).body.data;
  assert.deepStrictEqual(finals(cleared), finals(dealt));

  const stale = await undo(moved.undo.id);
  assert.deepStrictEqual([stale.status, stale.body.error.code], [409, "CONFLICT"], "only the last change is undone");
  let res = await undo(cleared.undo.id);
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.deepStrictEqual(finals(res.body.data), finals(swapped), "Clear hand changes is one step");
  res = await undo(swapped.undo.id);
  assert.deepStrictEqual(finals(res.body.data), finals(moved));
  res = await undo(moved.undo.id);
  assert.deepStrictEqual([finals(res.body.data), res.body.data.undo], [finals(dealt), null]);
});

test("Undo can't change a line-up that has raced", async () => {
  const { eventId, pilots, view } = await buildChampionship("Format Undo Raced Event", "UNR");
  runQualifyingRound(eventId, view, pilots);
  const base = `/api/events/${eventId}/format`;
  const moved = (await call("post", `${base}/nodes/finals-seeding/lineups`, { action: "move", pilotId: pilots[8], to: "A" })).body.data;
  const results = idsIn(moved, "final-A").map((pilotId) => ({ pilotId, laps: [30, 30, 30] }));
  await call("post", `${base}/frames/qualifying/stop`, { mode: "now" });
  assert.strictEqual((await call("post", `${base}/slots/final-A:1:0/races`, { results })).status, 200);
  const res = await call("post", `${base}/lineups/undo`, { step: moved.undo.id });
  assert.deepStrictEqual([res.status, res.body.error.code], [422, "RACED"]);
  assert.strictEqual((await call("get", base)).body.data.undo.id, moved.undo.id, "it is still there to undo if the race is taken out");
});

test("going back a version leaves the changes made by hand, but for those to a line-up it doesn't have", async () => {
  const { eventId, pilots } = await buildChampionship("Format Hand Versions Event", "HVE");
  const base = `/api/events/${eventId}/format`;
  const added = (await call("post", `${base}/edits`, { op: "addItem", node: "qualifying-draw", list: "lineups" })).body.data;
  const heats = added.graph.nodes["qualifying-draw"].lineups;
  const move = (pilotId, to) => call("post", `${base}/nodes/qualifying-draw/lineups`, { action: "move", pilotId, to });
  await move(pilots[0], heats[1].key);
  await move(pilots[1], heats.at(-1).key);
  const back = (await call("post", `${base}/versions/1/restore`)).body.data;
  assert.strictEqual(back.note, "Went back to version 1. That also cleared 1 hand change");
  const handPlaced = back.evaluation.nodes.qualifying.lineups.map((lineup) => lineup.seats.filter((seat) => seat.hand).map((seat) => seat.pilotId));
  assert.deepStrictEqual(handPlaced, heats.slice(0, -1).map((heat, i) => (i === 1 ? [pilots[0]] : [])));
});

test("locking, stop and pin steer the running order, and a raced line-up can't be edited", async () => {
  const { eventId, pilots, view } = await buildChampionship("Format Live Event", "LIV");
  runQualifyingRound(eventId, view, pilots);

  const lock = () => call("post", `/api/events/${eventId}/format/frames/qualifying/lock`);
  let res = await lock();
  assert.deepStrictEqual([res.status, res.body.error.code], [409, "NOT_FINISHED"]);

  res = await call("post", `/api/events/${eventId}/format/frames/qualifying/stop`, { mode: "round" });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.deepStrictEqual(res.body.data.stopped, { round: 1 });
  assert.strictEqual(res.body.data.evaluation.nodes.qualifying.state, "done");
  assert.strictEqual(res.body.data.evaluation.runningOrder.next, "final-B:1:0");
  const sessionOf = (data, frame) => data.sessions.find((s) => s.frame === frame);
  assert.deepStrictEqual(sessionOf(res.body.data, "qualifying").stop, { round: 1, mode: "round" });
  assert.strictEqual(sessionOf(res.body.data, "qualifying").stoppable, true);
  assert.strictEqual(sessionOf(res.body.data, "finals").stoppable, false, "finals run a fixed number of races");

  res = await lock();
  assert.deepStrictEqual(res.body.data.lockResult, { session: "Qualifying", lineups: 2 });
  assert.ok(res.body.data.evaluation.nodes["final-A"].lineups[0].locked);

  // Locked but not raced: a hand edit still goes through and the lock follows it.
  res = await call("post", `/api/events/${eventId}/format/nodes/finals-seeding/lineups`, { action: "swap", pilotId: pilots[5], withPilotId: pilots[6] });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.ok(idsIn(res.body.data, "final-A").includes(pilots[6]));
  assert.strictEqual(res.body.data.evaluation.nodes["final-A"].lineups[0].conflict, null);

  const finals = raceStore.listSessions(eventId).find((s) => s.name === "Finals");
  await call("post", `/api/sessions/${finals.id}/activate`);
  res = await call("put", `/api/events/${eventId}/format/next`, { slot: "final-A:1:0" });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.strictEqual(res.body.data.evaluation.runningOrder.next, "final-A:1:0");
  const statesOf = (data) => data.sessions.map((s) => [s.name, s.active, s.pinned]);
  assert.deepStrictEqual(statesOf(res.body.data), [["Qualifying", false, null], ["Finals", false, "final-A:1:0"]], "no race attaches to it while another event is active");
  await call("post", `/api/events/${eventId}/activate`);
  res = await call("get", `/api/events/${eventId}/format`);
  assert.deepStrictEqual(statesOf(res.body.data), [["Qualifying", false, null], ["Finals", true, "final-A:1:0"]]);
  res = await call("delete", `/api/events/${eventId}/format/next`);
  assert.strictEqual(res.body.data.evaluation.runningOrder.next, "final-B:1:0");
  assert.strictEqual(sessionOf(res.body.data, "finals").pinned, null);

  // A pin is spent once its race runs, here put in its slot by hand.
  await call("put", `/api/events/${eventId}/format/next`, { slot: "final-A:1:0" });
  const pinnedSeats = idsIn(res.body.data, "final-A");
  const pinnedRace = seedRace(eventId, finals.id, pinnedSeats, (id) => 40 + pinnedSeats.indexOf(id));
  res = await call("put", `/api/heats/${pinnedRace}/slot`, { slotKey: "final-A:1:0" });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.strictEqual(sessionOf(res.body.data, "finals").pinned, null);
  assert.strictEqual(raceStore.listSessions(eventId).find((s) => s.id === finals.id).pinnedSlot, null);

  // Each slot names itself and the race that fills it.
  const slotView = (key) => res.body.data.evaluation.runningOrder.slots.find((s) => s.id === key);
  assert.deepStrictEqual([slotView("final-A:1:0").name, slotView("final-A:1:0").heatId], ["A1", pinnedRace]);
  assert.strictEqual(slotView("qualifying:1:0").name, "R1 H1");
  assert.strictEqual(slotView("final-B:1:0").heatId, null);
  res = await call("delete", `/api/heats/${pinnedRace}/slot`);
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));

  const aSeats = idsIn(res.body.data, "final-A");
  raceStore.fillSlot(eventId, "final-A:1:0", seedRace(eventId, finals.id, aSeats, (id) => 40 + aSeats.indexOf(id)));
  res = await call("post", `/api/events/${eventId}/format/nodes/finals-seeding/lineups`, { action: "move", pilotId: pilots[7], to: "A" });
  assert.strictEqual(res.status, 422);
  assert.strictEqual(res.body.error.code, "RACED");
  assert.match(res.body.error.message, /A Final, which has already raced/);
  const removed = await call("post", `/api/events/${eventId}/format/edits`, { op: "removeNode", node: "final-A" });
  assert.deepStrictEqual([removed.status, removed.body.error.message], [422, "That would change A Final, which has already raced."], "named by its title, though it would be gone");
  const nodes = (await call("get", `/api/events/${eventId}/format`)).body.data.evaluation.nodes;
  assert.deepStrictEqual(
    [nodes["final-A"].lineups[0].raced, nodes["final-B"].lineups[0].raced],
    [true, false],
    "the page says which line-ups have raced, so it offers only Keep this one on those"
  );
});

test("a qualifying ranking can be wired and cut after racing, since it moves no pilot", async () => {
  const { eventId, pilots, view } = await buildChampionship("Format Qualifying Wire Event", "QWE");
  const base = `/api/events/${eventId}/format`;
  runQualifyingRound(eventId, view, pilots);
  await call("post", `${base}/frames/qualifying/stop`, { mode: "round" });
  const finals = view.graph.frames.find((f) => f.id === "finals").sessionId;
  const seats = idsIn((await call("get", base)).body.data, "final-A");
  raceStore.fillSlot(eventId, "final-A:1:0", seedRace(eventId, finals, seats, (id) => 30 + seats.indexOf(id)));
  const wire = { from: { node: "qualifying", out: "rank" }, to: { node: "event-result", in: "qualifying" } };

  let res = await call("post", `${base}/edits`, { op: "connect", ...wire });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.deepStrictEqual(res.body.data.graph.nodes["event-result"].ins.qualifying, [wire.from]);
  assert.deepStrictEqual(idsIn(res.body.data, "final-A"), seats);

  res = await call("post", `${base}/edits`, { op: "disconnect", ...wire });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.ok(!("qualifying" in res.body.data.graph.nodes["event-result"].ins));
});

test("repeats can't stop short of a round that has raced, until its races are taken out", async () => {
  const { eventId, pilots, view } = await buildChampionship("Format Repeats Event", "REP");
  const base = `/api/events/${eventId}/format`;
  runQualifyingRound(eventId, view, pilots);
  await call("post", `${base}/frames/qualifying/stop`, { mode: "round" });
  const finals = view.graph.frames.find((f) => f.id === "finals").sessionId;
  // A race of the A final's `round`, filling its slot; answers the race's id.
  const flown = (round) => {
    const heatId = seedRace(eventId, finals, pilots.slice(0, 6), (id) => 30 + pilots.indexOf(id) * 0.1);
    raceStore.fillSlot(eventId, `final-A:${round}:0`, heatId);
    return heatId;
  };
  const setFinal = (set) => call("post", `${base}/edits`, { op: "updateNode", node: "final-A", set });
  flown(1);
  const second = flown(2);
  const scoreOf = (current, pilotId) => current.evaluation.nodes["final-A"].ranking.find((r) => r.pilotId === pilotId).points;
  const both = scoreOf((await call("get", base)).body.data, pilots[0]);

  let res = await setFinal({ repeats: 1 });
  assert.strictEqual(res.status, 422);
  assert.strictEqual(res.body.error.code, "RACED");
  assert.match(res.body.error.message, /raced in round 2, so it needs at least 2 rounds/);
  res = await setFinal({ combine: "position", repeats: 1 });
  assert.strictEqual(res.status, 422, "a single race can't hide the second one either");

  // Going back to a version with fewer rounds is the same change.
  assert.strictEqual((await setFinal({ repeats: 3 })).status, 200);
  const third = flown(3);
  res = await call("post", `${base}/versions/1/restore`, {});
  assert.strictEqual(res.status, 422);
  assert.match(res.body.error.message, /raced in round 3/);

  // Taken out, the later race stops counting and the lower number is accepted.
  assert.strictEqual((await call("delete", `/api/heats/${third}/slot`)).status, 200);
  assert.strictEqual((await call("delete", `/api/heats/${second}/slot`)).status, 200);
  res = await setFinal({ repeats: 1 });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.strictEqual(scoreOf(res.body.data, pilots[0]), both / 2);
  assert.strictEqual(res.body.data.evaluation.runningOrder.slots.filter((s) => s.group === "final-A").length, 1);

  // Raising it, or opening it, is never a problem.
  assert.strictEqual((await setFinal({ repeats: 4 })).status, 200);
});

test("a bracket's final can't drop to one race once a second has run", async () => {
  const eventId = await createEvent("Format Bracket Final Event");
  const pilots = await createPilots("BFR", 16);
  const base = `/api/events/${eventId}/format`;
  const built = await buildFrom(eventId, pilots, { preset: "multigp" });
  assert.strictEqual(built.status, 200, JSON.stringify(built.body));
  const finalSlot = built.body.data.evaluation.runningOrder.slots.find((s) => s.group === "bracket.final");
  assert.ok(finalSlot, "first to two wins, so the final has a race to fill");
  const brackets = built.body.data.graph.frames.find((f) => f.id === "brackets").sessionId;
  raceStore.fillSlot(eventId, "bracket.final:2:0", seedRace(eventId, brackets, pilots.slice(0, 4), () => 30));

  const res = await call("post", `${base}/edits`, { op: "updateNode", node: "bracket", set: { final: "single" } });
  assert.strictEqual(res.status, 422);
  assert.match(res.body.error.message, /raced in round 2/);
});

test("a late change to a locked line-up is flagged, then kept or taken", async () => {
  const { eventId, pilots, view } = await buildChampionship("Format Late Change Event", "LAT");
  runQualifyingRound(eventId, view, pilots);
  await call("post", `/api/events/${eventId}/format/frames/qualifying/stop`, { mode: "round" });
  await call("post", `/api/events/${eventId}/format/frames/qualifying/lock`);

  // A ruling after the lock: the 7th qualifier's laps turn out quicker than everyone's.
  run("UPDATE laps SET lapTime = 20 WHERE pilotId = @pilotId", { pilotId: pilots[6] });
  let current = (await call("get", `/api/events/${eventId}/format`)).body.data;
  const conflict = current.evaluation.nodes["final-A"].lineups[0].conflict;
  assert.deepStrictEqual([conflict.added, conflict.removed], [[pilots[6]], [pilots[5]]]);
  assert.ok(current.evaluation.checks.some((c) => c.code === "conflict"));

  let res = await call("post", `/api/events/${eventId}/format/nodes/final-A/lineups/0/keep`);
  assert.strictEqual(res.body.data.evaluation.nodes["final-A"].lineups[0].conflict, null);
  assert.deepStrictEqual(idsIn(res.body.data, "final-A"), pilots.slice(0, 6));

  res = await call("post", `/api/events/${eventId}/format/nodes/final-A/lineups/0/use-new`);
  current = res.body.data;
  assert.ok(idsIn(current, "final-A").includes(pilots[6]));
  assert.strictEqual(current.evaluation.nodes["final-A"].lineups[0].locked, false);
});

// The channels each pilot in a line-up is shown on, by pilot id.
const channelsIn = (data, nodeId) => Object.fromEntries(seatsOf(data, nodeId).map((s) => [s.pilotId, s.frequencyMhz]));

test("a line-up's channels lock with it, and only a pilot new to it is given one when the new line-up is used", async () => {
  const { eventId, pilots, view } = await buildChampionship("Format Channels Event", "CHN");
  runQualifyingRound(eventId, view, pilots);
  await call("post", `/api/events/${eventId}/format/frames/qualifying/stop`, { mode: "round" });
  const locked = (await call("post", `/api/events/${eventId}/format/frames/qualifying/lock`)).body.data;
  const given = channelsIn(locked, "final-A");
  assert.strictEqual(new Set(Object.values(given)).size, 6, "a channel each");

  // The 7th qualifier's laps turn out quicker than everyone's, so the 6th drops out of the final.
  run("UPDATE laps SET lapTime = 20 WHERE pilotId = @pilotId", { pilotId: pilots[6] });
  const flagged = (await call("get", `/api/events/${eventId}/format`)).body.data;
  assert.deepStrictEqual(channelsIn(flagged, "final-A"), given);

  const taken = (await call("post", `/api/events/${eventId}/format/nodes/final-A/lineups/0/use-new`)).body.data;
  const { [pilots[5]]: freed, ...stayed } = given;
  assert.deepStrictEqual(channelsIn(taken, "final-A"), { ...stayed, [pilots[6]]: freed });
});

test("a pilot's channel changed by hand swaps with whoever has it, and holds through a corrected result and a lock", async () => {
  const { eventId, pilots, view } = await buildChampionship("Format Hand Channels Event", "CHH");
  const path = (node) => `/api/events/${eventId}/format/nodes/${node}/lineups/0/channels`;
  const give = (node, pilotId, frequencyMhz) => call("put", path(node), { pilotId, frequencyMhz });

  // Before anyone has flown: two of a heat's pilots swap, and nobody else moves.
  const heat = channelsIn(view, "qualifying");
  const [first, second, third] = idsIn(view, "qualifying");
  let res = await give("qualifying", first, heat[third]);
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.deepStrictEqual(res.body.data.channelResult, { swappedWith: third });
  assert.deepStrictEqual(channelsIn(res.body.data, "qualifying"), { ...heat, [first]: heat[third], [third]: heat[first] });
  res = await give("qualifying", first, heat[first]);
  assert.deepStrictEqual(channelsIn(res.body.data, "qualifying"), heat, "and back");

  runQualifyingRound(eventId, view, pilots);
  // Provisional: only the two changed are held.
  const provisional = (await call("get", `/api/events/${eventId}/format`)).body.data;
  const was = channelsIn(provisional, "final-A");
  const [top, next] = pilots;
  const swapped = { ...was, [top]: was[next], [next]: was[top] };
  res = await give("final-A", top, was[next]);
  assert.deepStrictEqual(channelsIn(res.body.data, "final-A"), swapped);
  run("UPDATE laps SET lapTime = lapTime - 5 WHERE pilotId = @pilotId", { pilotId: pilots[4] });
  const after = channelsIn((await call("get", `/api/events/${eventId}/format`)).body.data, "final-A");
  assert.deepStrictEqual([after[top], after[next]], [swapped[top], swapped[next]], "held though another pilot is now the best qualifier");

  await call("post", `/api/events/${eventId}/format/frames/qualifying/stop`, { mode: "round" });
  const locked = (await call("post", `/api/events/${eventId}/format/frames/qualifying/lock`)).body.data;
  assert.deepStrictEqual([channelsIn(locked, "final-A")[top], locked.evaluation.nodes["final-A"].lineups[0].locked], [swapped[top], true]);
  // On the whole event's channels there is one free, which nobody need swap for.
  await call("put", `/api/events/${eventId}`, { channelsMhz: [...view.evaluation.nodes["final-A"].channelsMhz, 5732] });
  res = await give("final-A", next, 5732);
  assert.deepStrictEqual([res.body.data.channelResult.swappedWith, channelsIn(res.body.data, "final-A")], [null, { ...channelsIn(locked, "final-A"), [next]: 5732 }]);

  assert.strictEqual((await give("final-A", next, 5999)).body.error.code, "UNKNOWN_CHANNEL");
  assert.strictEqual((await give("final-A", pilots[11], 5732)).body.error.code, "UNKNOWN_PILOT");
  assert.strictEqual((await give("nowhere", next, 5732)).status, 404);
  assert.strictEqual((await give("qualifying", first, second)).status, 400);
  assert.strictEqual((await give("qualifying", first, heat[second])).body.error.code, "NOT_PENDING", "qualifying was stopped, with no race left");
});

test("the race after the one staged has its pilots' channels again when a result is corrected", async () => {
  const { eventId, pilots, view } = await buildChampionship("Format Channels After Event", "CHA");
  runQualifyingRound(eventId, view, pilots);
  await call("post", `/api/events/${eventId}/format/frames/qualifying/stop`, { mode: "round" });
  const { graph, evaluation } = (await call("get", `/api/events/${eventId}/format`)).body.data;
  const finals = graph.frames.find((f) => f.id === "finals").sessionId;
  const [first, second] = evaluation.runningOrder.slots.filter((s) => s.frame === "finals");
  const after = () => raceStore.getRaceAfter(finals, first.id);
  const group = after().slotKey.split(":")[0];
  assert.strictEqual(after().slotKey, second.id);
  const before = after().seats.map((s) => s.pilotId);
  // The last of them is ruled the quickest, or the slowest, of all.
  run("UPDATE laps SET lapTime = @lapTime WHERE pilotId = @pilotId", { lapTime: group === "final-A" ? 90 : 20, pilotId: before[0] });
  const current = (await call("get", `/api/events/${eventId}/format`)).body.data;
  assert.notDeepStrictEqual(idsIn(current, group), before);
  assert.deepStrictEqual(
    after().seats.map((s) => [s.pilotId, s.frequencyMhz]),
    seatsOf(current, group).map((s) => [s.pilotId, s.frequencyMhz])
  );
});

// Settled on Race control, at a race of the line-up: the chip that needs the decision is marked.
test("a late change to a locked line-up is settled at the line-up's next race still to run", async () => {
  const { eventId, pilots, view } = await buildChampionship("Format Late Change Race Event", "LCR");
  runQualifyingRound(eventId, view, pilots);
  await call("post", `/api/events/${eventId}/format/frames/qualifying/stop`, { mode: "round" });
  await call("post", `/api/events/${eventId}/format/frames/qualifying/lock`);
  run("UPDATE laps SET lapTime = 20 WHERE pilotId = @pilotId", { pilotId: pilots[6] });

  // The A final's change; the B final's, as the pilot moving up leaves it, is the same at its races.
  const settledAt = (data) => {
    const check = data.evaluation.checks.find((c) => c.code === "conflict" && c.node === "final-A");
    const marked = data.evaluation.runningOrder.slots.filter((s) => s.group === "final-A" && s.checks.includes("conflict")).map((s) => s.id);
    assert.deepStrictEqual(marked, [check.slot], "only that race's chip is marked");
    assert.strictEqual(data.evaluation.nodes["final-A"].lineups[0].conflict.slot, check.slot, "the line-up names the same race");
    return check.slot;
  };
  let data = (await call("get", `/api/events/${eventId}/format`)).body.data;
  const [first, second] = data.evaluation.runningOrder.slots.filter((s) => s.group === "final-A");
  assert.strictEqual(settledAt(data), first.id);

  const finals = data.graph.frames.find((f) => f.id === "finals").sessionId;
  raceStore.fillSlot(eventId, first.id, seedRace(eventId, finals, pilots.slice(0, 6), () => 30));
  data = (await call("get", `/api/events/${eventId}/format`)).body.data;
  assert.ok(data.evaluation.nodes["final-A"].lineups[0].conflict, "still to settle once it has raced");
  assert.strictEqual(settledAt(data), second.id);
});

test("a hand edit leaves a flagged line-up for the operator to settle", async () => {
  const { eventId, pilots, view } = await buildChampionship("Format Flag Survives Edit Event", "FSE");
  runQualifyingRound(eventId, view, pilots);
  await call("post", `/api/events/${eventId}/format/frames/qualifying/stop`, { mode: "round" });
  await call("post", `/api/events/${eventId}/format/frames/qualifying/lock`);
  run("UPDATE laps SET lapTime = 20 WHERE pilotId = @pilotId", { pilotId: pilots[6] });

  // Withdrawing a B finalist is an edit on the same seeding; the A final's late change is still
  // the operator's to keep or take.
  const res = await call("post", `/api/events/${eventId}/format/nodes/finals-seeding/lineups`, { action: "withdraw", pilotId: pilots[11] });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  const conflict = res.body.data.evaluation.nodes["final-A"].lineups[0].conflict;
  assert.ok(conflict, "still flagged");
  assert.deepStrictEqual([conflict.added, conflict.removed], [[pilots[6]], [pilots[5]]]);
  assert.deepStrictEqual(idsIn(res.body.data, "final-A"), pilots.slice(0, 6));
});

test("a pilot entered in an event can't be deleted from under it", async () => {
  const { pilots } = await buildChampionship("Format Delete Event", "DEL");
  const res = await call("delete", `/api/pilots/${pilots[0]}`);
  assert.strictEqual(res.status, 400);
  assert.match(res.body.error.message, /entered in Format Delete Event/);
});

test("the view carries the feed-gap warning, and it can be cleared", async () => {
  const { eventId } = await buildChampionship("Format Feed Gap Event", "GAP");
  let res = await call("get", `/api/events/${eventId}/format`);
  assert.ok("feedGap" in res.body.data);
  res = await call("delete", `/api/events/${eventId}/format/feed-gap`);
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.strictEqual(res.body.data.feedGap, null);
});

test("structural edits are versions with the server's note; moves are not", async () => {
  const { eventId } = await buildChampionship("Format Structure Event", "STR");
  const edits = `/api/events/${eventId}/format/edits`;

  let res = await call("post", edits, { op: "addNode", type: "board", x: 40, y: 900, baseVersion: 1 });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.deepStrictEqual(res.body.data.edit, { version: 2, nodeId: "board", nodeIds: null, frameId: null });
  assert.strictEqual(res.body.data.note, "Added Board");
  assert.ok(res.body.data.evaluation.checks.some((c) => c.code === "unwired" && c.node === "board"));

  res = await call("post", edits, { op: "connect", from: { node: "qualifying", out: "rank" }, to: { node: "board", in: "in" }, baseVersion: 1 });
  assert.strictEqual(res.status, 409);
  res = await call("post", edits, { op: "connect", from: { node: "qualifying", out: "rank" }, to: { node: "board", in: "in" } });
  assert.strictEqual(res.body.data.note, "Wired Qualifying (Ranking) into Board");
  res = await call("post", edits, { op: "updateNode", node: "board", set: { name: "qualifying" } });
  assert.strictEqual(res.status, 400);
  assert.match(res.body.error.message, /Two boards are called "qualifying"/);
  res = await call("post", edits, { op: "connect", from: { node: "final-A", out: "rank" }, to: { node: "finals-seeding", in: "in" } });
  assert.strictEqual(res.body.error.code, "LOOP");

  res = await call("put", `/api/events/${eventId}/format/layout`, { positions: { board: { x: 61.6, y: 905 }, gone: { x: 0, y: 0 } } });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.deepStrictEqual([res.body.data.version, res.body.data.graph.nodes.board.x], [3, 62]);
  res = await call("put", `/api/events/${eventId}/format/layout`, { positions: { board: { x: "left" } } });
  assert.strictEqual(res.body.error.code, "BAD_POSITION");

  // Going back is a version; the board it drops goes, and the nodes it keeps stay where they are.
  await call("put", `/api/events/${eventId}/format/layout`, { positions: { qualifying: { x: 999, y: 7 } } });
  res = await call("post", `/api/events/${eventId}/format/versions/1/restore`);
  assert.ok(!res.body.data.graph.nodes.board);
  assert.deepStrictEqual([res.body.data.graph.nodes.qualifying.x, res.body.data.graph.nodes.qualifying.y], [999, 7]);
  const versions = (await call("get", `/api/events/${eventId}/format/versions`)).body.data.map((v) => v.note);
  assert.deepStrictEqual(versions, ["Went back to version 1", "Wired Qualifying (Ranking) into Board", "Added Board", "Built from the championship template"]);
});

test("sessions are added, renamed and removed through the format, and a group that has raced stays in its own", async () => {
  const { eventId, pilots, view } = await buildChampionship("Format Session Event", "SES");
  const edits = `/api/events/${eventId}/format/edits`;

  let res = await call("post", edits, { op: "addSession", name: "Semis" });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.strictEqual(res.body.data.edit.frameId, "semis");
  assert.deepStrictEqual(res.body.data.sessions.map((s) => s.name), ["Qualifying", "Finals", "Semis"]);
  const { version } = res.body.data;
  res = await call("post", edits, { op: "addSession", name: "semis" });
  assert.strictEqual(res.body.error.code, "DUPLICATE");

  res = await call("post", edits, { op: "updateSession", session: "semis", set: { name: "Semi-finals" } });
  assert.strictEqual(res.body.data.version, version, "renaming a session isn't a version");
  assert.ok(raceStore.listSessions(eventId).some((s) => s.name === "Semi-finals"));
  res = await call("post", edits, { op: "updateSession", session: "semis", set: { raceType: "team" } });
  assert.strictEqual(res.body.data.version, version, "a session's race type isn't a version either");
  assert.strictEqual(res.body.data.sessions.find((s) => s.frame === "semis").raceType, "team");
  res = await call("post", edits, { op: "updateSession", session: "semis", set: { raceType: "pairs" } });
  assert.strictEqual(res.body.error.code, "BAD_VALUE");

  res = await call("post", edits, { op: "setSession", node: "final-B", session: "semis" });
  assert.strictEqual(res.body.data.note, "Put B Final in Semi-finals");

  runQualifyingRound(eventId, view, pilots);
  res = await call("post", edits, { op: "setSession", node: "qualifying", session: "semis" });
  assert.strictEqual(res.status, 422);
  assert.match(res.body.error.message, /Qualifying has already raced in Qualifying, so it stays there/);
  res = await call("post", edits, { op: "removeSession", session: "qualifying" });
  assert.strictEqual(res.body.error.code, "RACED");
  res = await call("post", edits, { op: "removeNode", node: "qualifying-draw" });
  assert.strictEqual(res.body.error.code, "RACED");

  res = await call("post", edits, { op: "removeSession", session: "semis" });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.ok(res.body.data.evaluation.checks.some((c) => c.code === "no-session" && c.node === "final-B"));
});

test("a session's place in the running order is its own order number, moved without a version, and a raced session stays put", async () => {
  const { eventId, pilots, view } = await buildChampionship("Format Session Order Event", "ORD");
  const edits = `/api/events/${eventId}/format/edits`;
  let res = await call("post", edits, { op: "addSession", name: "Semis" });
  const { version } = res.body.data;
  res = await call("post", edits, { op: "setSession", node: "final-B", session: "semis" });
  const order = (data) => ({
    sessions: data.sessions.map((s) => s.name),
    frames: data.graph.frames.map((f) => f.id),
    races: [...new Set(data.evaluation.runningOrder.slots.map((s) => s.frame))],
    program: raceStore.listSessions(eventId).map((s) => s.name),
  });
  assert.deepStrictEqual(order(res.body.data).races, ["qualifying", "finals", "semis"]);

  res = await call("post", edits, { op: "updateSession", session: "semis", set: { place: 2 } });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.strictEqual(res.body.data.version, version + 1, "the move itself isn't a version; only Put B Final in Semis was");
  assert.deepStrictEqual(order(res.body.data), {
    sessions: ["Qualifying", "Semis", "Finals"],
    frames: ["qualifying", "semis", "finals"],
    races: ["qualifying", "semis", "finals"],
    program: ["Qualifying", "Semis", "Finals"],
  });
  res = await call("post", edits, { op: "updateSession", session: "semis", set: { place: 4 } });
  assert.strictEqual(res.body.error.code, "BAD_VALUE");
  // The finals are seeded from qualifying, so running them first would stop the running order.
  res = await call("post", edits, { op: "updateSession", session: "finals", set: { place: 1 } });
  assert.match(res.body.error.message, /Finals waits for Qualifying's results, so it can't run before it/);

  runQualifyingRound(eventId, view, pilots);
  res = await call("post", edits, { op: "updateSession", session: "qualifying", set: { place: 2 } });
  assert.match(res.body.error.message, /Qualifying has already raced, so it stays where it is/);
  res = await call("post", edits, { op: "updateSession", session: "finals", set: { place: 1 } });
  assert.match(res.body.error.message, /Qualifying has already raced, so Finals can't move past it/);
  res = await call("post", edits, { op: "updateSession", session: "finals", set: { place: 2 } });
  assert.deepStrictEqual(order(res.body.data).sessions, ["Qualifying", "Finals", "Semis"], "two sessions yet to race still swap");
});

test("a dry run plays the format forward without saving anything", async () => {
  const { eventId } = await buildChampionship("Format Dry Run Event", "DRY");
  const path = `/api/events/${eventId}/format/dry-run`;
  let res = await call("get", `${path}?races=2&rounds=1`);
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.deepStrictEqual(Object.keys(res.body.data.dryRun.results), ["qualifying:1:0", "qualifying:1:1"]);
  assert.deepStrictEqual([res.body.data.dryRun.lastRace, res.body.data.dryRun.nextRound], ["qualifying:1:1", "Round 1"]);
  assert.strictEqual(res.body.data.evaluation.runningOrder.slots.find((s) => s.id === "qualifying:1:0").state, "done");

  res = await call("get", `${path}?then=end&rounds=1`);
  const { dryRun } = res.body.data;
  assert.deepStrictEqual([dryRun.races, dryRun.done, dryRun.rounds], [2 + 2 * 2, true, 1]);
  const again = (await call("get", `${path}?then=end&rounds=1`)).body.data.dryRun;
  assert.deepStrictEqual(again.results, dryRun.results, "the same made-up results every time");
  assert.strictEqual(res.body.data.evaluation.nodes["event-result-board"].board.status, "final");
  assert.deepStrictEqual(Object.keys(dryRun.results["final-A:1:0"][0]), ["pilotId", "position", "laps", "timeMs", "scoreMs"]);

  const real = (await call("get", `/api/events/${eventId}/format`)).body.data;
  assert.strictEqual(real.version, 1);
  assert.strictEqual(real.evaluation.runningOrder.next, "qualifying:1:0");
  assert.deepStrictEqual([raceStore.listSlots(eventId), raceStore.listLineupLocks(eventId)], [[], []]);

  res = await call("get", `${path}?then=later`);
  assert.strictEqual(res.body.error.code, "BAD_DRY_RUN");
  res = await call("get", `${path}?races=-1`);
  assert.strictEqual(res.body.error.code, "BAD_DRY_RUN");
});

// The one-final format with `count` pilots and both its draws making enough line-ups for everyone.
async function buildFitted(name, prefix, count) {
  const eventId = await createEvent(name);
  const pilots = await createPilots(prefix, count);
  let res = await buildFrom(eventId, pilots, { preset: "one-final" });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  for (const node of ["qualifying-draw", "finals-seeding"]) {
    res = await call("post", `/api/events/${eventId}/format/edits`, { op: "updateNode", node, set: { enoughForAll: true } });
    assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  }
  return { eventId, pilots, view: res.body.data };
}

test("line-ups made for everyone follow who is entered until one is locked, with no new version of the format", async () => {
  const { eventId, pilots, view } = await buildFitted("Format Fitted Event", "FIT", 13);
  const lineupsOf = (data) => ["qualifying", "finals"].map((id) => data.graph.nodes[id].lineups.length);
  const entrants = async (body) => {
    const res = await call("patch", `/api/events/${eventId}/entrants`, body);
    assert.strictEqual(res.status, 200, JSON.stringify(res.body));
    return (await call("get", `/api/events/${eventId}/format`)).body.data;
  };
  assert.deepStrictEqual(lineupsOf(view), [3, 3]);
  const twelve = await entrants({ remove: [pilots[12]] });
  assert.deepStrictEqual(lineupsOf(twelve), [2, 2]);
  assert.strictEqual(twelve.version, view.version);

  const dry = await call("get", `/api/events/${eventId}/format/dry-run?field=20&then=end&rounds=1`);
  assert.deepStrictEqual([lineupsOf(dry.body.data), dry.body.data.dryRun.done], [[4, 4], true]);

  lockLineups(eventId, "qualifying");
  const late = await entrants({ enter: [{ pilotId: pilots[12] }] });
  assert.deepStrictEqual(lineupsOf(late), [2, 2], "the 13th has no heat, so doesn't reach the finals");
  assert.strictEqual(late.evaluation.nodes["qualifying-draw"].lineupsStay, true);

  const copyId = (await call("post", `/api/events/${eventId}/duplicate`)).body.data.id;
  assert.deepStrictEqual(lineupsOf(raceStore.getFormat(copyId)), [3, 3], "the copy has no lock to keep it at two");

  // Taking the new pilots into the last locked line-up lets the number follow again.
  const locked = raceStore.listLineupLocks(eventId);
  assert.strictEqual(locked.length, 2);
  let res;
  for (const { lineupIndex } of locked) res = await call("post", `/api/events/${eventId}/format/nodes/qualifying/lineups/${lineupIndex}/use-new`);
  assert.deepStrictEqual(lineupsOf(res.body.data), [3, 3]);
});

test("a dry run with a field size plays the format from the start with made-up pilots", async () => {
  const { eventId, pilots } = await buildChampionship("Format Made-up Event", "MDP");
  const withdrawn = await call("post", `/api/events/${eventId}/format/nodes/qualifying-draw/lineups`, { action: "withdraw", pilotId: pilots[0] });
  assert.strictEqual(withdrawn.status, 200, JSON.stringify(withdrawn.body));
  const path = `/api/events/${eventId}/format/dry-run`;
  const res = await call("get", `${path}?field=8&then=end&rounds=1`);
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  const { dryRun, entered, evaluation, madeUpPilots } = res.body.data;
  const editsIn = (view) => view.nodes["qualifying-draw"].edits;
  assert.deepStrictEqual([dryRun.field, dryRun.done], [8, true]);
  assert.deepStrictEqual(madeUpPilots.slice(0, 2), [{ pilotId: -1, name: "Pilot 1" }, { pilotId: -2, name: "Pilot 2" }]);
  assert.deepStrictEqual(entered.pilotIds, [-1, -2, -3, -4, -5, -6, -7, -8]);
  assert.strictEqual(editsIn(evaluation), 0, "a hand edit names a real pilot");
  const flown = new Set(Object.values(dryRun.results).flatMap((entries) => entries.map((e) => e.pilotId)));
  assert.deepStrictEqual([...flown].sort((a, b) => b - a), [-1, -2, -3, -4, -5, -6, -7, -8]);

  const real = (await call("get", `/api/events/${eventId}/format`)).body.data;
  assert.deepStrictEqual(real.entered.pilotIds, pilots);
  assert.strictEqual(editsIn(real.evaluation), 1);
  assert.strictEqual((await call("get", `${path}?field=0`)).body.error.code, "BAD_DRY_RUN");
  assert.strictEqual((await call("get", `${path}?field=257`)).body.error.code, "BAD_DRY_RUN");
});

test("a format saved as a template carries no hand edits or sessions, and builds another event's format", async () => {
  const { eventId, pilots } = await buildChampionship("Format Template Source", "TSR");
  await call("post", `/api/events/${eventId}/format/nodes/finals-seeding/lineups`, { action: "withdraw", pilotId: pilots[0] });
  await call("post", `/api/events/${eventId}/format/edits`, { op: "updateNode", node: "final-A", set: { points: [12, 9, 7, 5, 3, 1] } });

  let res = await call("post", "/api/format-templates", { eventId, name: "Two finals" });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  const saved = res.body.data.templates.find((t) => t.id === res.body.data.id);
  assert.deepStrictEqual([saved.name, saved.sessions, saved.disciplines], ["Two finals", ["Qualifying", "Finals"], 1]);
  res = await call("post", "/api/format-templates", { eventId, name: "two FINALS" });
  assert.strictEqual(res.body.error.code, "DUPLICATE");

  // Replacing makes a new version of the template of that name, keeping its id; renaming refuses a name
  // another template has.
  await call("post", `/api/events/${eventId}/format/edits`, { op: "updateNode", node: "final-A", set: { points: [10, 8, 6, 4, 2, 1] } });
  res = await call("post", "/api/format-templates", { eventId, name: "two finals", replace: true });
  assert.strictEqual(res.body.data.id, saved.id);
  assert.deepStrictEqual(raceStore.getFormatTemplate(saved.id).graph.nodes["final-A"].points, [10, 8, 6, 4, 2, 1]);
  await call("post", `/api/events/${eventId}/format/edits`, { op: "updateNode", node: "final-A", set: { points: [12, 9, 7, 5, 3, 1] } });
  res = await call("post", "/api/format-templates", { eventId, name: "Two finals", replace: true });
  res = await call("post", "/api/format-templates", { eventId, name: "Spare" });
  const spare = res.body.data.id;
  res = await call("put", `/api/format-templates/${spare}`, { name: "TWO finals" });
  assert.strictEqual(res.body.error.code, "DUPLICATE");
  res = await call("put", `/api/format-templates/${spare}`, { name: "  Kept spare  " });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.ok(res.body.data.templates.some((t) => t.id === spare && t.name === "Kept spare"));
  res = await call("put", `/api/format-templates/${spare}`, { name: " " });
  assert.strictEqual(res.body.error.code, "BAD_VALUE");
  res = await call("put", "/api/format-templates/9999", { name: "Nobody" });
  assert.strictEqual(res.status, 404);
  await call("delete", `/api/format-templates/${spare}`);

  const stored = raceStore.getFormatTemplate(saved.id).graph;
  assert.ok(!JSON.stringify(stored).includes("withdrawn"));
  assert.deepStrictEqual(stored.frames.map((f) => [f.label, f.sessionId]), [["Qualifying", null], ["Finals", null]]);

  const other = await createEvent("Format Template Target");
  const entrants = await createPilots("TTG", 12);
  res = await buildFrom(other, entrants, { templateId: saved.id });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  const built = res.body.data;
  assert.strictEqual(built.note, "Built from the template Two finals");
  assert.deepStrictEqual(built.entered.pilotIds, entrants);
  assert.deepStrictEqual(built.graph.nodes["final-A"].points, [12, 9, 7, 5, 3, 1]);
  assert.deepStrictEqual(built.sessions.map((s) => s.name), ["Qualifying", "Finals"]);
  assert.ok(built.graph.frames.every((f) => !("label" in f) && Number.isInteger(f.sessionId)));
  assert.ok(built.evaluation.checks.some((c) => c.code === "conservation" && c.level === "ok"));

  res = await call("post", `/api/events/${other}/format/template`, { templateId: 9999 });
  assert.strictEqual(res.status, 404);
  res = await call("delete", `/api/format-templates/${saved.id}`);
  assert.ok(!res.body.data.templates.some((t) => t.id === saved.id));
  res = await call("delete", `/api/format-templates/${saved.id}`);
  assert.strictEqual(res.status, 404);
});

test("removing a line-up moves the locks after it with their line-ups", async () => {
  const { eventId } = await buildChampionship("Format Lock Shift Event", "LCK");
  lockLineups(eventId, "qualifying");
  let res = await call("get", `/api/events/${eventId}/format`);
  const second = res.body.data.evaluation.nodes.qualifying.lineups[1].seats.map((s) => s.pilotId);

  res = await call("post", `/api/events/${eventId}/format/edits`, { op: "removeItem", node: "qualifying", list: "lineups", index: 0 });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.deepStrictEqual(
    raceStore.listLineupLocks(eventId).map((l) => [l.nodeId, l.lineupIndex, l.pilotIds]),
    [["qualifying", 0, second]]
  );
  assert.strictEqual(res.body.data.evaluation.nodes.qualifying.lineups[0].locked, true);
  const channelled = () => query("SELECT lineupIndex, pilotId FROM lineup_channels WHERE eventId = @eventId ORDER BY frequencyMhz", { eventId }).map(Object.values);
  assert.deepStrictEqual(channelled(), second.map((id) => [0, id]), "with the channels given out");

  res = await call("post", `/api/events/${eventId}/format/edits`, { op: "removeNode", node: "qualifying" });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.deepStrictEqual([raceStore.listLineupLocks(eventId), channelled()], [[], []], "a removed group's locks go with it");
});

test("a heat removed at the draw moves the locks of the group it fills", async () => {
  const { eventId } = await buildChampionship("Format Draw Lock Shift Event", "DLS");
  lockLineups(eventId, "qualifying");
  let res = await call("get", `/api/events/${eventId}/format`);
  const second = res.body.data.evaluation.nodes.qualifying.lineups[1].seats.map((s) => s.pilotId);
  assert.strictEqual(res.body.data.evaluation.nodes["qualifying-draw"].fills, "qualifying");

  res = await call("post", `/api/events/${eventId}/format/edits`, { op: "removeItem", node: "qualifying-draw", list: "lineups", index: 0 });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.strictEqual(res.body.data.graph.nodes.qualifying.lineups.length, 1);
  assert.deepStrictEqual(
    raceStore.listLineupLocks(eventId).map((l) => [l.nodeId, l.lineupIndex, l.pilotIds]),
    [["qualifying", 0, second]]
  );
});

// Stopping the source resets the live feed, and with it the boards the overlays read between
// heats. The reset hook republishes them from the database; it once didn't, so a server came
// up with no boards until something else republished them.
test("the boards survive a settings save that stops the source", async () => {
  const { eventId } = await buildChampionship("Format Boards After Reset Event", "BAR");
  await call("post", `/api/events/${eventId}/activate`);
  const res = await call("post", "/api/settings", { sourceEnabled: false });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  const feed = await call("get", "/api/feed");
  assert.ok(Object.keys(feed.body.data.derived.boards || {}).length > 0, "the format's boards are on the feed");
});
