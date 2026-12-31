const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer, makePilots } = require("./testHarness");

const server = bootServer();
const { run } = require("../db/db");
const raceStore = require("../services/raceStore");

// Pilots entered once racing has started (formatEngine/lateEntries.js): they can fly in any line-up, one that has raced
// included, and nobody else moves.

const call = (method, path, body = {}) => request(server)[method](path).send(body);
const LATE = "Latecomer";

// An event of the tiered finals format with `count` pilots, two heats of qualifying and the first of them flown once, and
// then a late pilot entered.
async function lateAt(prefix, count) {
  const eventId = (await call("post", "/api/events", { name: `${prefix} event` })).body.data.id;
  const base = `/api/events/${eventId}`;
  const pilots = (await makePilots(server, Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`))).map((pilot) => pilot.id);
  const change = (body) => call("patch", `${base}/entrants`, body);
  const format = async () => (await call("get", `${base}/format`)).body.data;
  const edit = (body) => call("post", `${base}/format/nodes/qualifying-draw/lineups`, body);
  const fly = async (slotKey, pilotIds) => {
    const results = pilotIds.map((pilotId, i) => ({ pilotId, laps: [30 + i, 30 + i, 30 + i], didNotStart: false }));
    const res = await call("post", `${base}/format/slots/${slotKey}/races`, { results });
    assert.strictEqual(res.status, 200, JSON.stringify(res.body));
    return raceStore.listSlots(eventId).find((slot) => slot.slotKey === slotKey).heatId;
  };
  await change({ enter: pilots.map((pilotId) => ({ pilotId })) });
  await call("post", `${base}/format/template`, { preset: "tiered-finals" });
  const before = heats(await format());
  assert.strictEqual(before.length, 2);
  const firstRace = await fly("qualifying:1:0", before[0]);

  const res = await change({ enter: [{ name: `${prefix} ${LATE}` }] });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  const entrant = res.body.data.entrants.at(-1);
  return { eventId, base, change, format, edit, fly, before, firstRace, late: entrant.pilotId, entrant };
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
  const back = await call("post", `${base}/format/versions/1/restore`);
  assert.strictEqual(back.status, 200, JSON.stringify(back.body));
  assert.deepStrictEqual(heats(await format()), [[...before[0], late], before[1]]);

  const copy = raceStore.duplicateEvent(eventId, "A copy");
  assert.strictEqual(raceStore.getFormat(copy.id).graph.nodes["qualifying-draw"].late, undefined);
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
