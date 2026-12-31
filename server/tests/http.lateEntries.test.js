const test = require("node:test");
const assert = require("node:assert");
const { bootServer, callerFor, makePilots } = require("./testHarness");

const server = bootServer();
const { run } = require("../db/db");
const raceStore = require("../services/raceStore");

// Pilots who come and go once racing has started (formatEngine/lateEntries.js): a late one can fly in any line-up, one
// that has raced included, one who never flew can be taken out, and nobody else moves.

const call = callerFor(server);
const LATE = "Latecomer";

// An event of the tiered finals format with `count` pilots, two heats of qualifying and the first of them flown once, where
// the pilots at `noShows` in it didn't start. With `moveFirst` one of them was moved to the second by hand before that.
async function racing(prefix, count, { noShows = [], moveFirst = false } = {}) {
  const eventId = (await call("post", "/api/events", { name: `${prefix} event` })).body.data.id;
  const base = `/api/events/${eventId}`;
  const pilots = (await makePilots(server, Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`))).map((pilot) => pilot.id);
  const change = (body) => call("patch", `${base}/entrants`, body);
  const format = async () => (await call("get", `${base}/format`)).body.data;
  const edit = (body) => call("post", `${base}/format/nodes/qualifying-draw/lineups`, body);
  const fly = async (slotKey, pilotIds, absent = []) => {
    const results = pilotIds.map((pilotId, i) => ({ pilotId, laps: absent.includes(i) ? [] : [30 + i, 30 + i, 30 + i], didNotStart: absent.includes(i) }));
    const res = await call("post", `${base}/format/slots/${slotKey}/races`, { results });
    assert.strictEqual(res.status, 200, JSON.stringify(res.body));
    return raceStore.listSlots(eventId).find((slot) => slot.slotKey === slotKey).heatId;
  };
  await change({ enter: pilots.map((pilotId) => ({ pilotId })) });
  await call("post", `${base}/format/template`, { preset: "tiered-finals" });
  if (moveFirst) await edit({ action: "move", pilotId: heats(await format())[0][0], to: "H2" });
  const before = heats(await format());
  assert.strictEqual(before.length, 2);
  const firstRace = await fly("qualifying:1:0", before[0], noShows);
  return { eventId, base, pilots, change, format, edit, fly, before, firstRace };
}

// The same with a late pilot entered.
async function lateAt(prefix, count) {
  const event = await racing(prefix, count);
  const { change } = event;
  const res = await change({ enter: [{ name: `${prefix} ${LATE}` }] });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  const entrant = res.body.data.entrants.at(-1);
  return { ...event, late: entrant.pilotId, entrant };
}

const lineups = (view) => view.evaluation.nodes.qualifying.lineups;
const heats = (view) => lineups(view).map((l) => l.seats.map((s) => s.pilotId));
const resting = (view) => view.evaluation.nodes["qualifying-draw"].outputs.rest.seats;
const saying = (view, code) => view.evaluation.checks.filter((c) => c.code === code).map((c) => c.text);
const isRefused = (res) => assert.deepStrictEqual([res.status, res.body.error?.code], [422, "RACED"]);

test("a late pilot waits to be put in a line-up, and nobody moves", async () => {
  const { format, entrant, late, before } = await lateAt("WAI", 8);
  assert.deepStrictEqual([entrant.raced, entrant.toPlace], [false, true]);
  const view = await format();
  assert.deepStrictEqual(heats(view), before);
  assert.deepStrictEqual(resting(view).map((s) => [s.pilotId, s.late]), [[late, true]]);
  assert.match(saying(view, "late").join(), /1 pilot entered after racing started/);
  assert.deepStrictEqual(view.evaluation.checks.filter((c) => c.level === "bad"), []);
});

test("a late pilot joins a line-up that has raced on a channel of their own, with no result for the race flown", async () => {
  const { base, format, edit, late, before } = await lateAt("JOI", 8);
  const channelsBefore = lineups(await format())[0].seats.map((s) => s.frequencyMhz);
  const moved = await edit({ action: "move", pilotId: late, to: "H1" });
  assert.strictEqual(moved.status, 200, JSON.stringify(moved.body));
  const view = await format();
  assert.deepStrictEqual(heats(view), [[...before[0], late], before[1]]);
  const channels = lineups(view)[0].seats.map((s) => s.frequencyMhz);
  assert.deepStrictEqual(channels.slice(0, -1), channelsBefore);
  assert.ok(channels.at(-1) && !channelsBefore.includes(channels.at(-1)));
  assert.strictEqual(lineups(view)[0].conflict, null);
  assert.deepStrictEqual(["late", "different-pilots"].map((code) => saying(view, code)), [[], []]);
  assert.deepStrictEqual(view.evaluation.nodes.qualifying.ranking.filter((r) => r.pilotId === late).map((r) => r.runs), [0]);
  const { entrants } = (await call("get", `${base}/entrants`)).body.data;
  assert.deepStrictEqual([entrants.at(-1).raced, entrants.at(-1).toPlace], [false, false]);
});

test("a late pilot can leave a line-up that has raced until they fly in it", async () => {
  const { format, edit, fly, change, late, before } = await lateAt("LEA", 8);
  await edit({ action: "move", pilotId: late, to: "H1" });
  assert.strictEqual((await edit({ action: "move", pilotId: late, to: "H2" })).status, 200);
  assert.deepStrictEqual(heats(await format()), [before[0], [...before[1], late]]);

  await edit({ action: "move", pilotId: late, to: "H1" });
  assert.strictEqual((await change({ remove: [late] })).status, 200, "nor have they raced, so they can be taken out");
  assert.deepStrictEqual(heats(await format()), before);

  await change({ enter: [{ pilotId: late }] });
  assert.deepStrictEqual(resting(await format()).map((s) => s.pilotId), [late], "back at the event, to be placed again");
  await edit({ action: "move", pilotId: late, to: "H1" });
  await fly("qualifying:2:0", [...before[0], late]);
  isRefused(await edit({ action: "move", pilotId: late, to: "H2" }));
  isRefused(await change({ remove: [late] }));
});

test("only a race flown since a late pilot was put in its line-up says they didn't fly", async () => {
  const { format, edit, fly, firstRace, late, before } = await lateAt("MIS", 8);
  const startedAt = (heatId, ms) => run("UPDATE heats SET startedAt = @at WHERE id = @heatId", { heatId, at: new Date(Date.now() + ms).toISOString() });
  startedAt(firstRace, -60000);
  await edit({ action: "move", pilotId: late, to: "H1" });
  startedAt(await fly("qualifying:2:0", before[0]), 60000);
  const said = saying(await format(), "different-pilots");
  assert.strictEqual(said.length, 1);
  assert.match(said[0], /H1 in round 2: 1 in it didn't fly/);
});

test("a full line-up takes a late pilot over its seats, and says so", async () => {
  const { format, edit, late, before } = await lateAt("FUL", 12);
  assert.strictEqual((await edit({ action: "move", pilotId: late, to: "H2" })).status, 200);
  const view = await format();
  assert.deepStrictEqual(heats(view), [before[0], [...before[1], late]]);
  assert.match(saying(view, "overflow").join(), /7 pilots arrive for 6 seats/);
});

test("a late pilot stays where they were put when the format goes back a version, and is dealt in as any other in a copy of the event", async () => {
  const { eventId, base, format, edit, late, before } = await lateAt("VER", 8);
  await edit({ action: "move", pilotId: late, to: "H1" });
  await call("post", `${base}/format/edits`, { op: "updateNode", node: "finals", set: { title: "The finals" } });
  const back = await call("post", `${base}/format/versions/1/restore`);
  assert.strictEqual(back.status, 200, JSON.stringify(back.body));
  assert.deepStrictEqual(heats(await format()), [[...before[0], late], before[1]]);

  const copy = raceStore.duplicateEvent(eventId, "A copy");
  assert.strictEqual(Object.values(raceStore.getHandChanges(copy.id)).some((changes) => Object.keys(changes.sinceDealt).length), false);
});

test("a late pilot who has qualified is seeded into the finals by their place", async () => {
  const { base, format, edit, fly, late, before } = await lateAt("FIN", 8);
  await edit({ action: "move", pilotId: late, to: "H2" });
  await fly("qualifying:1:1", [late, ...before[1]]);
  const { sessionId } = (await format()).sessions[0];
  assert.ok(sessionId);
  await call("post", `${base}/format/sessions/${(await format()).sessions[0].frame}/stop`, { mode: "now" });
  const view = await format();
  const [aFinal] = view.evaluation.nodes.finals.lineups;
  assert.ok(aFinal.seats.some((s) => s.pilotId === late), JSON.stringify(aFinal.seats));
  assert.deepStrictEqual(saying(view, "late"), []);
});

test("a pilot who hasn't flown is taken out without moving anyone, and has their seat back with Undo", async () => {
  const { pilots, change, format, before } = await racing("OUT", 9);
  const gone = before[1][1];
  const out = await change({ remove: [gone] });
  assert.strictEqual(out.status, 200, JSON.stringify(out.body));
  const view = await format();
  assert.deepStrictEqual(heats(view), [before[0], before[1].filter((id) => id !== gone)]);
  assert.deepStrictEqual(view.evaluation.checks.filter((c) => c.level === "bad"), []);
  const back = await change({ enter: [{ pilotId: gone, place: pilots.indexOf(gone) }] });
  assert.strictEqual(back.body.data.entrants.some((e) => e.toPlace), false);
  assert.deepStrictEqual(heats(await format()), before);
});

test("one moved by hand before racing started leaves their seat empty too", async () => {
  const { edit, format, before } = await racing("PIN", 12, { moveFirst: true });
  const moved = lineups(await format())[1].seats.find((s) => s.hand).pilotId;
  assert.strictEqual((await edit({ action: "withdraw", pilotId: moved })).status, 200);
  assert.deepStrictEqual(heats(await format()), [before[0], before[1].filter((id) => id !== moved)]);
  assert.strictEqual((await edit({ action: "restore", pilotId: moved })).status, 200);
  assert.deepStrictEqual(heats(await format()).map((ids) => [...ids].sort()), before.map((ids) => [...ids].sort()));
});

test("a no-show can be taken out of a line-up that has raced without them, and one who flew can't", async () => {
  const { change, edit, format, before } = await racing("NOS", 8, { noShows: [1, 2] });
  const [flew, first, second] = before[0];
  isRefused(await change({ remove: [flew] }));
  isRefused(await edit({ action: "withdraw", pilotId: flew }));

  assert.strictEqual((await change({ remove: [first] })).status, 200);
  assert.strictEqual((await edit({ action: "withdraw", pilotId: second })).status, 200);
  let view = await format();
  assert.deepStrictEqual(heats(view), [before[0].filter((id) => id !== first && id !== second), before[1]]);
  const ranked = view.evaluation.nodes.qualifying.ranking.map((r) => r.pilotId);
  assert.ok(!ranked.includes(first) && !ranked.includes(second) && ranked.length === 6, "nor are they ranked");
  assert.deepStrictEqual(saying(view, "different-pilots"), []);

  assert.strictEqual((await edit({ action: "restore", pilotId: second })).status, 200, "they turned up after all");
  view = await format();
  assert.ok(heats(view)[0].includes(second));
  assert.strictEqual(lineups(view)[0].conflict, null);
});

test("a heat added once racing has started is filled by hand, and nobody else moves", async () => {
  const { base, edit, fly, format, late, before } = await lateAt("ADD", 12);
  const change = (body) => call("post", `${base}/format/edits`, body);
  await change({ op: "updateNode", node: "qualifying-draw", set: { enoughForAll: false } });
  const added = await change({ op: "addItem", node: "qualifying-draw", list: "lineups" });
  assert.strictEqual(added.status, 200, JSON.stringify(added.body));
  assert.deepStrictEqual(heats(await format()), [...before, []]);

  const [mover, ...others] = before[1];
  await edit({ action: "move", pilotId: late, to: "H3" });
  assert.strictEqual((await edit({ action: "move", pilotId: mover, to: "H3" })).status, 200);
  assert.deepStrictEqual(heats(await format()), [before[0], others, [late, mover].sort((a, b) => a - b)]);
  await fly("qualifying:1:2", [late, mover]);
  assert.strictEqual((await format()).evaluation.runningOrder.slots.find((s) => s.id === "qualifying:1:2").state, "done");
});

test("withdrawing from a final moves the next pilot up, unless their final has raced", async () => {
  const { base, format, fly, before } = await racing("WIT", 8);
  await fly("qualifying:1:1", before[1]);
  await call("post", `${base}/format/sessions/${(await format()).sessions[0].frame}/stop`, { mode: "now" });
  const finals = async () => (await format()).evaluation.nodes.finals.lineups.map((l) => l.seats.map((s) => s.pilotId));
  const withdraw = (pilotId) => call("post", `${base}/format/nodes/finals-seeding/lineups`, { action: "withdraw", pilotId });
  const [a, b] = await finals();
  assert.strictEqual((await withdraw(a[0])).status, 200);
  assert.deepStrictEqual(await finals(), [[...a.slice(1), b[0]], b.slice(1)]);

  await fly("finals:1:1", b.slice(1));
  assert.strictEqual((await withdraw(a[1])).status, 200);
  assert.deepStrictEqual(await finals(), [[...a.slice(2), b[0]], b.slice(1)]);
});
