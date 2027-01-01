const test = require("node:test");
const assert = require("node:assert");
const { bootServer, callerFor, senderFor } = require("./testHarness");

const server = bootServer();
const raceStore = require("../services/raceStore");
const { query, run } = require("../db/db");

// Changing an event to another format until its first race, and going back to the one it had
// (docs/design/format-graph.md, "All formats").

const call = callerFor(server);
const sent = senderFor(server);
const TIERED = { preset: "tiered-finals" };
const ONE_FINAL = { preset: "one-final" };
const FAI = { preset: "fai" };
const build = (eventId, source) => sent("post", `/api/events/${eventId}/format/build`, source);
const asks = (eventId, source) => call("get", `/api/events/${eventId}/format/build?${new URLSearchParams(source)}`);
const edit = (eventId, change) => sent("post", `/api/events/${eventId}/format/edits`, change);
const restore = (eventId, version) => sent("post", `/api/events/${eventId}/format/versions/${version}/restore`, {});
const sessionsOf = ({ sessions }) => sessions.map(({ name, raceType }) => [name, raceType]);
const activeIn = (eventId) => raceStore.getMarkedSession(eventId).id;
const addRace = (eventId) => Number(run("INSERT INTO heats (eventId, heatNumber) VALUES (@eventId, 1)", { eventId }).lastInsertRowid);

let pilots = 0;
// An event with twelve pilots and its format built from `source`.
async function newEvent(name, source) {
  const { id } = await sent("post", "/api/events", { name });
  const enter = [];
  for (let n = 0; n < 12; n++) enter.push({ pilotId: (await sent("post", "/api/pilots", { name: `Made-up ${++pilots}`, code: `M${pilots}` })).id });
  await sent("patch", `/api/events/${id}/entrants`, { enter });
  return { id, view: await build(id, source) };
}

// The pilots of each qualifying heat.
const heatsOf = ({ evaluation }) => evaluation.nodes.qualifying.lineups.map(({ seats }) => seats.map(({ pilotId }) => pilotId));

// Changes the line-ups in every way there is beside the format: a pilot moved by hand, and the first heat locked, as a
// race that was Not a race leaves it.
async function changeByHand(eventId, view) {
  const [pilotId] = heatsOf(view)[0];
  const to = view.graph.nodes["qualifying-draw"].lineups[1].key;
  await sent("post", `/api/events/${eventId}/format/nodes/qualifying-draw/lineups`, { action: "move", pilotId, to });
  raceStore.lockAtStart(eventId, "qualifying:1:0", raceStore.seatsToLock(raceStore.evaluateEventFormat(eventId), "qualifying", 0));
}
// What is kept of an event's line-ups beside its format.
const keptOf = (eventId) =>
  ["lineup_locks", "lineup_channels", "hand_changes", "hand_change_steps", "check_dismissals"].map((table) => query(`SELECT COUNT(*) AS n FROM ${table} WHERE eventId = @eventId`, { eventId })[0].n);
const NOTHING_KEPT = [0, 0, 0, 0, 0];

test("an event changes to another format before its first race, with everyone entered and nothing done by hand to the old one", async () => {
  const { id, view: first } = await newEvent("Changes its mind", TIERED);
  await edit(id, { op: "updateSession", session: "qualifying", set: { raceType: "team" } });
  await changeByHand(id, first);
  raceStore.dismissCheck(id, "made-up", "qualifying", "then");
  assert.notDeepStrictEqual(keptOf(id), NOTHING_KEPT);

  const view = await build(id, FAI);
  assert.strictEqual(view.version, 2);
  assert.strictEqual(view.entered.pilotIds.length, 12);
  assert.deepStrictEqual(keptOf(id), NOTHING_KEPT);
  assert.deepStrictEqual(sessionsOf(view), [["Qualifying", "individual"], ["Brackets", "individual"]], "its sessions are its own, even one with the same name");
  assert.strictEqual(activeIn(id), view.sessions[0].sessionId);
  assert.strictEqual(raceStore.listSessions(id)[0].id, view.sessions[0].sessionId, "and lead the event's, as the first is what a race in none goes by");
});

test("going back to the format there was brings its sessions back, and not what was done by hand since", async () => {
  const { id, view: first } = await newEvent("Goes back", TIERED);
  await edit(id, { op: "updateSession", session: "qualifying", set: { raceType: "team" } });
  await edit(id, { op: "updateSession", session: "finals", set: { name: "Sunday finals" } });
  await changeByHand(id, await build(id, ONE_FINAL));

  const view = await restore(id, 1);
  assert.deepStrictEqual(sessionsOf(view), [["Qualifying", "team"], ["Sunday finals", "individual"]]);
  assert.strictEqual(activeIn(id), view.sessions[0].sessionId);
  assert.deepStrictEqual(heatsOf(view), heatsOf(first));
  assert.deepStrictEqual(keptOf(id), NOTHING_KEPT);
});

test("going back a version of the same format keeps the session that is active", async () => {
  const { id } = await newEvent("Same one", TIERED);
  const { sessions } = await edit(id, { op: "addSession", name: "Extra" });
  await sent("post", `/api/sessions/${sessions[1].sessionId}/activate`);
  await restore(id, 1);
  assert.strictEqual(activeIn(id), sessions[1].sessionId);
});

test("an event that has raced keeps its format, unless the race was Not a race", async () => {
  const { id } = await newEvent("Under way", TIERED);
  const heatId = addRace(id);
  for (const res of [await asks(id, FAI), await call("post", `/api/events/${id}/format/build`, FAI)]) {
    assert.deepStrictEqual([res.status, res.body.error.code], [422, "RACED"]);
    assert.match(res.body.error.message, /Under way has raced/);
  }
  assert.strictEqual(raceStore.getFormat(id).version, 1);

  raceStore.markNotARace(heatId, true);
  assert.strictEqual((await build(id, FAI)).version, 2);
});

test("what it asks says what goes: nothing for a first format, or the one there, its disciplines and what was done by hand", async () => {
  const { id: bare } = await sent("post", "/api/events", { name: "Nothing yet" });
  assert.strictEqual((await asks(bare, FAI)).body.data.replaces, null);

  const { id, view } = await newEvent("Two kinds", TIERED);
  const replaces = async (source) => (await asks(id, source)).body.data.replaces;
  assert.deepStrictEqual(await replaces(FAI), { version: 1, disciplines: [], hasLineupChanges: false });
  await changeByHand(id, view);
  const entered = raceStore.getEntered(id);
  raceStore.saveEntered(id, { ...entered, disciplines: [{ ...entered.disciplines[0], name: "5-inch" }, { key: "d2", name: "Tinywhoop", pilotIds: [] }] });
  assert.strictEqual(await replaces({ ...ONE_FINAL, discipline: "d2" }), null, "a discipline's races are added to it");
  await build(id, { ...ONE_FINAL, discipline: "d2" });
  assert.deepStrictEqual(await replaces(FAI), { version: 2, disciplines: ["5-inch", "Tinywhoop"], hasLineupChanges: true });
});

test("a copy of an event has the sessions of its format, and none of the one it had before", async () => {
  const { id } = await newEvent("Copied", TIERED);
  await build(id, FAI);
  const { id: copy } = await sent("post", `/api/events/${id}/duplicate`);
  assert.deepStrictEqual(raceStore.listSessions(copy).map(({ name }) => name), ["Qualifying", "Brackets"]);
});
