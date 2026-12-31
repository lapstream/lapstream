const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { feedFixture } = require("./feedRaceFixture");

const { server, raceStore, adapter, heatRace, where, checksOf } = feedFixture();
const { query } = require("../db/db");
const { makePilots } = require("./testHarness");
const { saveFormat, sessionsFormat } = require("./formatFixture");

// Sessions that take turns, over HTTP and with another timing system's races: active together, each race recorded in its
// own session however the turn has moved on, and what can't be changed once they have raced (docs/ideas/entrants.md,
// "Taking turns").

const call = (method, path, body = {}) => request(server)[method](path).send(body);

// An active event with sessions Pro Qualifying, Sport Qualifying and Finals, the first two taking turns by `by`, each
// with two heats of two pilots, with the pilots of each heat as `heat(session, n)`. `isShared` puts one of Pro's second
// heat in Sport's first.
async function buildEvent(name, prefix, { isShared = false } = {}) {
  const eventId = (await call("post", "/api/events", { name })).body.data.id;
  await call("post", `/api/events/${eventId}/activate`);
  const pilots = await makePilots(server, [...Array(10).keys()].map((i) => `${prefix}_${i}`));
  const heats = { pro: [pilots.slice(0, 2), pilots.slice(2, 4)], sport: [isShared ? [pilots[3], pilots[4]] : pilots.slice(4, 6), pilots.slice(6, 8)], finals: [pilots.slice(8)] };
  const names = { pro: "Pro Qualifying", sport: "Sport Qualifying", finals: "Finals" };
  const [first] = raceStore.listSessions(eventId);
  raceStore.updateSession(first.id, { name: names.pro });
  const added = ["sport", "finals"].map((id, i) => [id, raceStore.createSession(eventId, { name: names[id], orderNumber: i + 2 }).id]);
  const ids = { pro: first.id, ...Object.fromEntries(added) };
  const sessions = Object.entries(heats).map(([id, own]) => ({ id, sessionId: ids[id], heats: own.map((heat) => heat.map((p) => p.id)) }));
  saveFormat(raceStore, eventId, sessionsFormat(sessions, [{ sessions: ["pro", "sport"], by: "round" }]));
  await call("post", `/api/sessions/${ids.pro}/activate`);
  const base = `/api/events/${eventId}/format`;
  return {
    eventId,
    ids,
    base,
    heat: (session, n) => heats[session][n - 1],
    view: async () => (await call("get", base)).body.data,
    // The pilots of `session`'s heat `n` flown in `round`, the timing system numbering both sessions alike.
    fly: (feed, session, n, round = 1) => feed.fly(heatRace(n, 2, round), heats[session][n - 1]),
  };
}

const activeIn = (view) => view.sessions.filter((s) => s.active).map((s) => s.frame);
const nextIn = (view) => view.evaluation.runningOrder.next;

test("sessions taking turns are active together, and the feed's races go to their own", async () => {
  const event = await buildEvent("Turns Feed", "TFD");
  assert.deepStrictEqual(activeIn(await event.view()), ["pro", "sport"]);
  const feed = adapter();
  const flown = ["pro", "sport"].flatMap((session) => [1, 2].map((n) => ({ session, n })));
  flown.forEach(({ session, n }) => {
    const race = event.fly(feed, session, n);
    assert.deepStrictEqual(where(race), [`${session}-group:1:${n - 1}`, `${session}-group:1:${n - 1}`]);
    assert.strictEqual(raceStore.getHeat(race.heatId).sessionId, event.ids[session]);
    assert.strictEqual(feed.normalizedStore.getState().session.dbId, event.ids[session], "the overlays stay with the race that has just finished");
  });
  const view = await event.view();
  assert.deepStrictEqual(activeIn(view), ["pro", "sport"], "with nobody making either active");
  assert.strictEqual(nextIn(view), "pro-group:2:0");
  assert.deepStrictEqual((await checksOf(event.eventId)).filter((c) => ["other-session", "races-skipped"].includes(c.code)), []);
});

test("the last race of a turn stays one race, in its own session, from a system that gives no start time to know it by", async () => {
  const event = await buildEvent("Turns No Start", "TNS");
  const feed = adapter();
  event.fly(feed, "pro", 1);
  const seen = (state, laps) => feed.frame({ ...heatRace(2, 2, 1), state, startedAtMs: null }, event.heat("pro", 2), { laps });
  seen("racing", 1);
  seen("finished", 3);
  assert.strictEqual(raceStore.getActiveSession(event.eventId).id, event.ids.sport, "the turn has passed");
  seen("finished", 3);
  assert.strictEqual(feed.normalizedStore.getState().session.sessionName, "Pro Qualifying");
  const sessionsOf = query("SELECT sessionId FROM heats WHERE eventId = @eventId ORDER BY id", { eventId: event.eventId }).map((h) => h.sessionId);
  assert.deepStrictEqual(sessionsOf, [event.ids.pro, event.ids.pro]);
});

test("one stopped part-way through a round flies its turn in it, and the other carries on", async () => {
  const event = await buildEvent("Turns Stop", "TST");
  const feed = adapter();
  [1, 2].forEach((n) => event.fly(feed, "pro", n));
  const stopped = await call("post", `${event.base}/frames/sport/stop`, { mode: "round" });
  assert.strictEqual(stopped.status, 200, JSON.stringify(stopped.body));
  assert.deepStrictEqual((await event.view()).sessions.find((s) => s.frame === "sport").stop, { round: 1, mode: "round" });
  [1, 2].forEach((n) => event.fly(feed, "sport", n));
  [1, 2].forEach((n) => event.fly(feed, "pro", n, 2));
  assert.deepStrictEqual(raceStore.getNextHeat(event.ids.pro).slot, "pro-group:3:0");
});

test("a pilot who flies twice in a row across them is named, while both have races to run", async () => {
  const event = await buildEvent("Turns Twice", "TTW", { isShared: true });
  const said = async () => (await checksOf(event.eventId)).filter((c) => c.code === "twice-across-turns").map((c) => c.text);
  assert.deepStrictEqual(await said(), ["TTW_3 flies Pro R1 L2 and then Sport R1 L1 straight away."]);
  await call("post", `${event.base}/frames/sport/stop`, { mode: "round" });
  assert.deepStrictEqual(await said(), []);
});

test("only one race is moved up among them, whichever session it is in", async () => {
  const event = await buildEvent("Turns Pin", "TPN");
  const pinnedIn = (view) => view.sessions.map((s) => s.pinned);
  const pin = (slot) => call("put", `${event.base}/next`, { slot });
  const first = await pin("sport-group:1:1");
  assert.strictEqual(first.status, 200, JSON.stringify(first.body));
  assert.deepStrictEqual(pinnedIn(await event.view()), [null, "sport-group:1:1", null]);
  assert.strictEqual(raceStore.getActiveSession(event.eventId).id, event.ids.sport);
  await pin("pro-group:1:1");
  assert.deepStrictEqual(pinnedIn(await event.view()), ["pro-group:1:1", null, null]);
  assert.strictEqual((await pin("finals-group:1:0")).body.error.code, "NOT_LIVE");
});

test("taking turns can be set over HTTP, kept in the version, and can't be ended where that would skip races", async () => {
  const event = await buildEvent("Turns Edit", "TED");
  const set = (session, others, by) => call("post", `${event.base}/edits`, { op: "setTurns", session, others, by });
  const off = await set("sport", []);
  assert.strictEqual(off.status, 200, JSON.stringify(off.body));
  assert.deepStrictEqual([activeIn(off.body.data), off.body.data.graph.turns], [["pro"], []]);
  const on = await set("finals", ["pro"], "race");
  assert.deepStrictEqual(on.body.data.sessions.map((s) => s.frame), ["pro", "finals", "sport"], "brought together");
  assert.deepStrictEqual(raceStore.listSessions(event.eventId).map((s) => s.id), [event.ids.pro, event.ids.finals, event.ids.sport]);

  await set("finals", []);
  await set("sport", ["pro"], "round");
  const feed = adapter();
  [1, 2].forEach((n) => event.fly(feed, "pro", n));
  [1, 2].forEach((n) => event.fly(feed, "sport", n));
  const refused = await set("sport", []);
  assert.deepStrictEqual([refused.status, refused.body.error.code], [422, "RACED"]);
  assert.match(refused.body.error.message, /^Pro Qualifying still has races to run/);
});

test("they move past another session together, and swap places among themselves once raced", async () => {
  const event = await buildEvent("Turns Move", "TMV");
  const move = (session, place) => call("post", `${event.base}/edits`, { op: "updateSession", session, set: { place } });
  const framesOf = async () => (await event.view()).sessions.map((s) => s.frame);
  await call("post", `${event.base}/edits`, { op: "setTurns", session: "pro", others: ["sport"], by: "race" });
  await move("finals", 1);
  assert.deepStrictEqual(await framesOf(), ["finals", "pro", "sport"]);
  await move("sport", 1);
  assert.deepStrictEqual(await framesOf(), ["pro", "sport", "finals"]);
  event.fly(adapter(), "pro", 1);
  assert.strictEqual((await move("sport", 1)).status, 200);
  assert.deepStrictEqual(await framesOf(), ["sport", "pro", "finals"]);
  assert.strictEqual((await move("sport", 3)).body.error.code, "RACED", "Pro has raced, and would go with it");
});
