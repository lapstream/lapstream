const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { feedFixture } = require("./feedRaceFixture");

// Races from another timing system fitted to slots by their pilots, searched across the whole
// event, live and at the finish (docs/design/slot-races.md, "A race from another timing system"),
// and the checks on where they went: other-session and races-skipped.

const { server, raceStore, buildEvent, heatRace, qualify, adapter, where, checksOf } = feedFixture();

const viewOf = async (eventId) => (await request(server).get(`/api/events/${eventId}/format`)).body.data;
const checkOf = async (eventId, code) => (await checksOf(eventId)).filter((c) => c.code === code);
const dismiss = (eventId, code, subject) => request(server).post(`/api/events/${eventId}/format/checks/dismiss`).send({ code, subject });

test("a final flown while qualifying is still active is the final, live and at the finish, with a check", async () => {
  const event = await buildEvent("Fitting Session Not Switched", "FSN");
  const { eventId, heat, qualifying } = event;
  const feed = adapter();
  // The B final, first in the finals, has heat 1's pilots; Qualifying stays the active session.
  await qualify(feed, event, 1, { switchSession: false });

  const final = { className: "FPV", label: "B Final", round: 1, heat: 1 };
  const flying = { id: null, sessionId: qualifying, slotKey: null, label: "B Final", roundNumber: 1, heatInRound: 1, pilotIds: heat(1).map((p) => p.id) };
  assert.strictEqual(raceStore.resolveSessionFormat(eventId, qualifying, flying).rulesFrom.group.id, "final-B", "scored by the final's rules while it flies");
  const race = feed.fly(final, heat(1));
  assert.deepStrictEqual(where(race), ["final-B:1:0", "final-B:1:0"]);
  assert.strictEqual(raceStore.getHeat(race.heatId).sessionId, qualifying, "stored under the session active when it flew");

  const [check] = await checkOf(eventId, "other-session");
  assert.deepStrictEqual([check.subject, check.text], ["final-B:1:0", "B ran while Qualifying was active."]);
  assert.strictEqual((await dismiss(eventId, "other-session", "final-B:1:0")).status, 200);
  assert.deepStrictEqual(await checkOf(eventId, "other-session"), []);
});

test("a late start: the first race seen, R2 H1, fills R2 H1 by its round, with a check that round 1 was skipped", async () => {
  const { eventId, heat } = await buildEvent("Fitting Late Start", "FLS");
  const feed = adapter();
  assert.deepStrictEqual(where(feed.fly(heatRace(1, 2, 2), heat(1))), ["qualifying:2:0", "qualifying:2:0"], "not R1 H1, the next race");

  const [check] = await checkOf(eventId, "races-skipped");
  assert.deepStrictEqual(
    [check.subject, check.skipped, check.text],
    ["qualifying:2:0", ["qualifying:1:0", "qualifying:1:1"], "R2 H1 ran when R1 H1 was due: 2 races are now skipped."]
  );
  assert.deepStrictEqual(where(feed.fly(heatRace(2, 2, 2), heat(2))), ["qualifying:2:1", "qualifying:2:1"], "the order goes on");

  // Dismissed, it stays away while round 1 is typed in.
  assert.strictEqual((await dismiss(eventId, "races-skipped", "qualifying:2:0")).status, 200);
  const typed = await request(server)
    .post(`/api/events/${eventId}/format/slots/qualifying:1:0/races`)
    .send({ results: heat(1).map((p, i) => ({ pilotId: p.id, laps: [30 + i, 30 + i, 30 + i] })) });
  assert.strictEqual(typed.status, 200, JSON.stringify(typed.body));
  assert.deepStrictEqual(await checkOf(eventId, "races-skipped"), []);
});

test("a race numbered rounds ahead goes there with the check; moved back, the order goes on from it", async () => {
  const { eventId, heat } = await buildEvent("Fitting Moved Back", "FMB");
  const feed = adapter();
  feed.fly(heatRace(1, 2, 1), heat(1));
  feed.fly(heatRace(2, 2, 1), heat(2));
  // R2 H1, numbered round 3 by the timing system.
  const ahead = feed.fly(heatRace(1, 2, 3), heat(1));
  assert.deepStrictEqual(where(ahead), ["qualifying:3:0", "qualifying:3:0"]);
  const [check] = await checkOf(eventId, "races-skipped");
  assert.strictEqual(check.text, "R3 H1 ran when R2 H1 was due: 2 races are now skipped.");

  const res = await request(server).put(`/api/heats/${ahead.heatId}/slot`).send({ slotKey: "qualifying:2:0" });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.strictEqual(res.body.data.evaluation.runningOrder.next, "qualifying:2:1");
  assert.ok(!res.body.data.evaluation.checks.some((c) => c.code === "races-skipped"));
  assert.deepStrictEqual(where(feed.fly(heatRace(2, 2, 2), heat(2))), ["qualifying:2:1", "qualifying:2:1"]);
});

test("the A final's provisional line-up, heat 1's pilots, is never searched", async () => {
  const { eventId, heat } = await buildEvent("Fitting Provisional Final", "FPF");
  const feed = adapter();
  feed.fly(heatRace(1, 2, 1), heat(1));
  feed.fly(heatRace(2, 2, 1), heat(2), { pace: 40 });
  const view = await viewOf(eventId);
  const finalA = view.evaluation.runningOrder.slots.find((sl) => sl.id === "final-A:1:0");
  assert.strictEqual(finalA.state, "wait");
  assert.deepStrictEqual(view.evaluation.nodes["final-A"].lineups[0].seats.map((s) => s.pilotId), heat(1).map((p) => p.id));

  // Heat 1 again with round 1's numbers: the A final is in round 1, R2 H1 isn't.
  assert.deepStrictEqual(where(feed.fly(heatRace(1, 2, 1), heat(1))), ["qualifying:2:0", "qualifying:2:0"]);
});

test("a race whose pilots fit no line-up, flown in a session whose next race is in another, is a leftover", async () => {
  const event = await buildEvent("Fitting Leftover", "FLO");
  const { eventId, pilots } = event;
  const feed = adapter();
  await qualify(feed, event, 1, { switchSession: false });

  const race = feed.fly(heatRace(3, 3, 1), [pilots[0], pilots[1], pilots[3]]);
  assert.deepStrictEqual(where(race), [null, null]);
  const [check] = await checkOf(eventId, "unassigned");
  assert.strictEqual(check.heatId, race.heatId);
});

test("a race taken out by hand stays out when the timing system amends it", async () => {
  const { eventId, heat } = await buildEvent("Fitting Taken Out", "FTO");
  const feed = adapter();
  const race = feed.fly(heatRace(1, 2, 1), heat(1));
  raceStore.takeOutOfSlot(race.heatId);

  // The same race sent again with a lap more, as a timing system sends a correction.
  const startedAtMs = Date.parse(raceStore.getHeat(race.heatId).startedAt);
  feed.frame({ ...heatRace(1, 2, 1), state: "finished", startedAtMs }, heat(1), { laps: 4 });
  assert.ok(!raceStore.listSlots(eventId).some((s) => s.heatId === race.heatId), "not fitted again");
  assert.deepStrictEqual((await checkOf(eventId, "unassigned")).map((c) => c.heatId), [race.heatId]);
});

test("the feed names the slot of the race on it, out of turn too, and none between races", async () => {
  const { heat } = await buildEvent("Fitting Slot Published", "FSP");
  const feed = adapter();
  const slotKey = () => feed.normalizedStore.getState().session.slotKey;
  const race = { ...heatRace(2, 2, 1), startedAtMs: Date.now() };
  feed.frame({ ...race, state: "racing" }, heat(2), { laps: 1 });
  assert.strictEqual(slotKey(), "qualifying:1:1", "heat 2 flown first is heat 2, not the race next");
  feed.frame({ ...race, state: "finished" }, heat(2), { laps: 3 });
  assert.strictEqual(slotKey(), "qualifying:1:1", "and once it has finished");

  feed.noRace();
  assert.strictEqual(slotKey(), null, "not the race next, which no race on the feed is yet");
});
