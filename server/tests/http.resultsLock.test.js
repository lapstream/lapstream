const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer, makePilots, resultRoute } = require("./testHarness");

const server = bootServer();
const { query } = require("../db/db");
const raceStore = require("../services/raceStore");

// Locking a session's results (docs/design/scoring-again.md): qualifying is flown and stopped, its
// results locked, and nothing that would move them goes through until they are unlocked.

const call = (method, path, body = {}) => request(server)[method](path).send(body);
const typed = (pilotIds, lapOf) => ({ results: pilotIds.map((pilotId) => ({ pilotId, laps: [lapOf(pilotId), lapOf(pilotId), lapOf(pilotId)], didNotStart: false })) });

// Twelve pilots in tiered finals, with a round of qualifying typed in, each a little slower than the
// one before. Answers what the tests ask the format.
async function flownQualifying(name) {
  const eventId = (await call("post", "/api/events", { name })).body.data.id;
  const pilots = (await makePilots(server, Array.from({ length: 12 }, (_, i) => `${name}${i + 1}`))).map((pilot) => pilot.id);
  const base = `/api/events/${eventId}/format`;
  await call("patch", `/api/events/${eventId}/entrants`, { enter: pilots.map((pilotId) => ({ pilotId })) });
  await call("post", `${base}/template`, { preset: "tiered-finals" });
  const view = async () => (await call("get", base)).body.data;
  const qualifyingSlots = (await view()).evaluation.runningOrder.slots.filter((slot) => slot.group === "qualifying" && slot.round === 1);
  const heats = [];
  for (const slot of qualifyingSlots) {
    const seated = (await view()).evaluation.nodes.qualifying.lineups[slot.lineup].seats.map((seat) => seat.pilotId);
    heats.push((await call("post", `${base}/slots/${slot.id}/races`, typed(seated, (id) => 30 + pilots.indexOf(id)))).body.data.heatId);
  }
  const { graph } = await view();
  const frame = (group) => graph.frames.find((f) => f.nodes.includes(group)).id;
  const lock = `${base}/frames/${frame("qualifying")}/lock`;
  const session = async () => (await view()).sessions.find((s) => s.frame === frame("qualifying"));
  const stop = () => call("post", `${base}/frames/${frame("qualifying")}/stop`, { mode: "round" });
  const finals = async () => (await view()).evaluation.nodes.finals.lineups;
  return { eventId, pilots, base, heats, slots: qualifyingSlots, lock, stop, view, session, finals, frame };
}

test("a session's results lock once it has no race left to run, with the line-ups they fill", async () => {
  const { lock, stop, session, finals } = await flownQualifying("Lock");
  assert.strictEqual((await session()).resultsLockable, false);
  const early = await call("post", lock);
  assert.deepStrictEqual([early.status, early.body.error.code], [409, "NOT_FINISHED"]);

  await stop();
  assert.strictEqual((await session()).resultsLockable, true);
  assert.deepStrictEqual((await finals()).map((lineup) => lineup.locked), [false, false]);
  const locked = await call("post", lock);
  assert.deepStrictEqual(locked.body.data.lockResult, { session: "Qualifying", lineups: 2 });
  assert.deepStrictEqual((await finals()).map((lineup) => lineup.locked), [true, true]);
  const { resultsLocked, resultsLockable, sessionId } = await session();
  assert.deepStrictEqual([resultsLocked.by, resultsLockable], ["Test admin", false]);
  assert.strictEqual((await call("post", lock)).status, 409, "already");

  await call("delete", lock);
  assert.strictEqual((await session()).resultsLocked, null);
  assert.deepStrictEqual((await finals()).map((lineup) => lineup.locked), [true, true], "they may have been read out");
  assert.strictEqual((await call("delete", lock)).status, 409, "not locked");
  assert.deepStrictEqual(query("SELECT locked, changedBy FROM results_locks WHERE sessionId = @sessionId ORDER BY id", { sessionId }).map(Object.values), [[1, "Test admin"], [0, "Test admin"]]);
});

test("nothing that would move locked results goes through, and the rest of the event can still change", async () => {
  const { eventId, pilots, base, heats, slots, lock, stop, view, frame } = await flownQualifying("Hold");
  await stop();
  await call("post", lock);
  const was = await view();
  const slowest = typed(pilots.slice(0, 6), () => 90);
  const refused = [
    ["put", resultRoute(heats[0]), slowest],
    ["post", `${resultRoute(heats[0])}/dns`, { pilotId: pilots[0] }],
    ["delete", `/api/heats/${heats[0]}/slot`],
    ["post", `/api/heats/${heats[0]}/not-a-race`],
    ["put", `/api/heats/${heats[0]}/slot`, { slotKey: slots[1].id }],
    ["post", `${base}/slots/${slots[0].id}/races`, slowest],
    ["delete", `${base}/frames/${frame("qualifying")}/stop`],
    ["post", `${base}/edits`, { op: "updateNode", node: "qualifying", set: { scoringLaps: 2 } }],
  ];
  for (const [method, path, body] of refused) {
    const res = await call(method, path, body);
    assert.deepStrictEqual([res.status, res.body.error?.code], [409, "RESULTS_LOCKED"], `${method} ${path} ${JSON.stringify(body)}`);
    assert.match(res.body.error.message, /Qualifying's results/);
  }
  const { version, evaluation } = await view();
  assert.deepStrictEqual([version, evaluation.nodes.qualifying, raceStore.listSlots(eventId).length], [was.version, was.evaluation.nodes.qualifying, 2], "every one was taken back");

  const allowed = [
    ["post", `${base}/edits`, { op: "updateNode", node: "qualifying", set: { title: "Heats" } }],
    ["post", `${base}/edits`, { op: "updateNode", node: "finals", set: { minLapSeconds: 6 } }],
    ["put", `/api/events/${eventId}`, { countdown: "beeps" }],
  ];
  for (const [method, path, body] of allowed) assert.strictEqual((await call(method, path, body)).status, 200, `${path} ${JSON.stringify(body)}`);
});

test("a correction after unlocking flags the line-up it changes, and results locked again hold it", async () => {
  const { pilots, heats, lock, stop, finals } = await flownQualifying("Late");
  await stop();
  await call("post", lock);
  const first = (await finals())[0].seats.map((seat) => seat.pilotId);
  await call("delete", lock);
  const entries = (await call("get", `${resultRoute(heats[0])}/copy`)).body.data;
  const [ruledOut] = entries.results.filter((row) => first.includes(row.pilotId));
  const slower = { results: entries.results.map((row) => (row === ruledOut ? { ...row, laps: [99, 99, 99] } : row)) };
  assert.strictEqual((await call("put", resultRoute(heats[0]), slower)).status, 200);
  const flagged = await finals();
  assert.ok(flagged[0].conflict.removed.includes(ruledOut.pilotId));
  assert.deepStrictEqual(flagged[0].seats.map((seat) => seat.pilotId), first);
  const again = await call("post", lock);
  assert.strictEqual(again.body.data.lockResult.lineups, 0, "locked already, and still for the race director to settle");
  assert.ok((await finals())[0].conflict);
  assert.strictEqual(pilots.length, 12);
});

test("another timing system can't amend a locked race, or put a re-run in its place", async () => {
  const { eventId, heats, lock, stop, view } = await flownQualifying("Feed");
  await stop();
  await call("post", lock);
  const { evaluation, graph } = await view();
  const seated = evaluation.nodes.qualifying.lineups.at(-1).seats.map((seat) => seat.pilotId);
  const { sessionId } = graph.frames.find((frame) => frame.nodes.includes("qualifying"));
  const lapsOf = () => query("SELECT COUNT(*) AS n FROM laps WHERE heatId = @heatId", { heatId: heats[1] })[0].n;
  const amended = { race: { heatId: heats[1], state: "finished", slotKey: null }, entrants: [{ pilotId: seated[0], position: 1, scoredLaps: 1, laps: [{ lapNumber: 1, lapSeconds: 20 }] }] };
  raceStore.recordRaceProgress(amended);
  assert.strictEqual(raceStore.recordRaceFinish(amended).id, heats[1]);
  assert.strictEqual(lapsOf(), 0);

  const rerun = { id: null, eventId, sessionId, label: null, roundNumber: null, heatInRound: null };
  assert.strictEqual(raceStore.slotForFeedRace(rerun, seated), null);
  await call("delete", lock);
  assert.match(raceStore.slotForFeedRace(rerun, seated), /^qualifying:1:/, "the re-run it would be, once unlocked");
});
