const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer, makePilots } = require("./testHarness");

const server = bootServer();
const raceStore = require("../services/raceStore");
const { championshipFor } = require("./formatFixture");
const { raceFrame, entrant } = require("./raceFrameFixture");
const { finishFrame } = require("./frameRecorder");

// Races finishing into an event's format: which slot a checkered fills, what the next-heat
// graphic shows afterwards, and whose rules score the race. Driven through the store's finish
// path, the one every timing source but race control uses.

const driverFor = (pilot) => entrant(90000 + pilot.id, pilot.nickname, [], { scoredLaps: null, totalSeconds: null });

// Heat `n` of `of` in feed round `round`.
const heatRace = (n, of, round) => ({ className: "FPV", label: `Heat ${n}/${of}`, heat: n, round });

// Green flag then checkered, the way an adapter plays a race. Returns the finished heat.
function runRace(race, pilots) {
  raceStore.startHeatRun(raceFrame(race).race);
  return finishFrame(raceStore, raceFrame(race, pilots.map(driverFor)));
}

// A championship of six: two qualifying heats of three, then an A and a B final of one run.
// `prefix` keeps each test's pilots apart, since pilot names are unique across events.
async function buildEvent(name, prefix) {
  const eventId = (await request(server).post("/api/events").send({ name })).body.data.id;
  await request(server).post(`/api/events/${eventId}/activate`);
  const pilots = await makePilots(server, ["A", "B", "C", "D", "E", "F"].map((letter) => `${prefix}_${letter}`));
  const ids = pilots.map((p) => p.id);
  const graph = championshipFor(raceStore, eventId, { entrants: ids, heats: 2, seatsPerHeat: 3, hand: { H1: ids.slice(0, 3), H2: ids.slice(3) }, finals: { names: ["A", "B"], seats: 3, repeats: 1 } });
  const res = await request(server).put(`/api/events/${eventId}/format`).send({ graph });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  const sessionOf = (frameId) => res.body.data.graph.frames.find((f) => f.id === frameId).sessionId;
  const qualifying = sessionOf("qualifying");
  const finals = sessionOf("finals");
  await request(server).post(`/api/sessions/${qualifying}/activate`);
  return { eventId, pilots, qualifying, finals };
}

// Runs the round of qualifying, stops it and moves on to the finals session.
async function qualifyThenFinals({ eventId, pilots, finals }) {
  runRace(heatRace(1, 2, 1), pilots.slice(0, 3));
  runRace(heatRace(2, 2, 1), pilots.slice(3));
  await request(server).post(`/api/events/${eventId}/format/frames/qualifying/stop`).send({ mode: "round" });
  await request(server).post(`/api/sessions/${finals}/activate`);
}

const viewOf = async (eventId) => (await request(server).get(`/api/events/${eventId}/format`)).body.data;
const slotKeys = (eventId) => raceStore.listSlots(eventId).map((s) => s.slotKey);
const slotState = (view, slotKey) => view.evaluation.runningOrder.slots.find((s) => s.id === slotKey).state;
// The race the format engine counts in a slot.
const countedIn = (eventId, slotKey) => raceStore.evaluateEventFormat(eventId).state.runs[slotKey].heatId;

// As runRace, with three laps each, so the pilots finish in the order given.
function runRaceInOrder(race, pilots) {
  raceStore.startHeatRun(raceFrame(race).race);
  const flown = pilots.map((p, i) => entrant(90000 + p.id, p.nickname, [30 + i, 30 + i, 30 + i]));
  return finishFrame(raceStore, raceFrame(race, flown));
}

// Enter results by hand for `slotKey`: `pilots` finishing in the order given.
const enter = (eventId, slotKey, pilots) =>
  request(server)
    .post(`/api/events/${eventId}/format/slots/${slotKey}/races`)
    .send({ results: pilots.map((p, i) => ({ pilotId: p.id, laps: [30 + i, 30 + i, 30 + i] })) });
const countThis = (eventId, slotKey, heatId) => request(server).put(`/api/events/${eventId}/format/slots/${slotKey}/counting`).send({ heatId });
const dismiss = (eventId, code, subject) => request(server).post(`/api/events/${eventId}/format/checks/dismiss`).send({ code, subject });
const checksOf = async (eventId) => (await viewOf(eventId)).evaluation.checks;

// A race typed in for `slotKey`, a lap each for `pilots`, filling its slot as a finished race does.
function typeIn(sessionId, slotKey, pilots) {
  const heat = raceStore.createHeat({ sessionId, source: "manual" });
  raceStore.saveResultVersion(heat.id, {
    source: "manual",
    entries: pilots.map((p, i) => ({ pilotId: p.id, position: i + 1, laps: [{ lapNumber: 1, lapTime: 30 + i }] })),
  });
  raceStore.fillRaceSlot(raceStore.getHeat(heat.id), slotKey);
}

// The published feed's `derived`.
async function readDerived() {
  const res = await request(server).get("/api/feed");
  const normalized = res.body?.data?.normalized || res.body?.normalized || res.body?.data || res.body;
  return normalized?.derived || {};
}

const readNextHeat = async () => (await readDerived()).nextHeat ?? null;

test("a checkered fills the next race once, and the next heat moves on", async () => {
  const { eventId, pilots, qualifying } = await buildEvent("Finish Next Event", "NXT");
  const race = heatRace(1, 2, 1);
  const heat = runRace(race, pilots.slice(0, 3));
  assert.deepStrictEqual(slotKeys(eventId), ["qualifying:1:0"]);

  // A polled source fires the checkered again whenever the frame changes.
  finishFrame(raceStore, raceFrame(race, pilots.slice(0, 3).map(driverFor)));
  assert.deepStrictEqual(raceStore.listSlots(eventId).map((s) => [s.slotKey, s.heatId]), [["qualifying:1:0", heat.id]]);

  const next = raceStore.getNextHeat(qualifying);
  // Named by its slot: on its own, as commentary says it, and beside its round on a graphic.
  assert.deepStrictEqual(
    [next.slot, next.name, next.fullName, next.nameInRound, next.roundNumber, next.source],
    ["qualifying:1:1", "R1 H2", "Round 1, Heat 2 of 2", "Heat 2", 1, "order"]
  );
  assert.deepStrictEqual(next.pilots.map((p) => p.name), pilots.slice(3).map((p) => p.name));
  const view = await viewOf(eventId);
  assert.strictEqual(view.evaluation.nodes.qualifying.lineups[0].locked, true, "a line-up that has raced is frozen");
});

test("a race flown out of turn fills the race its pilots match", async () => {
  const { eventId, pilots } = await buildEvent("Finish Match Event", "MAT");
  runRace(heatRace(1, 2, 1), pilots.slice(3));
  assert.deepStrictEqual(slotKeys(eventId), ["qualifying:1:1"]);
  const order = (await viewOf(eventId)).evaluation.runningOrder;
  assert.strictEqual(order.slots.find((s) => s.id === "qualifying:1:0").state, "skipped");
  assert.strictEqual(order.next, "qualifying:2:0");
});

test("pilots who fit no race still count as the next one, and it is flagged", async () => {
  const { eventId, pilots } = await buildEvent("Finish Swap Event", "SWP");
  runRace(heatRace(1, 2, 1), [pilots[0], pilots[1], pilots[3]]);
  assert.deepStrictEqual(slotKeys(eventId), ["qualifying:1:0"]);
  const view = await viewOf(eventId);
  const flag = view.evaluation.checks.find((c) => c.code === "different-pilots");
  assert.strictEqual(flag.slot, "qualifying:1:0");
  assert.match(flag.text, /^H1 in round 1: 1 pilot who wasn't in its line-up flew, and 1 in it didn't fly\.$/);
  const marks = (slotKey) => view.evaluation.runningOrder.slots.find((s) => s.id === slotKey).checks;
  assert.deepStrictEqual([marks("qualifying:1:0"), marks("qualifying:1:1")], [["different-pilots"], []], "a mark on the race's chip");
});

test("a re-run joins the slot of the race it re-ran, and the newer counts", async () => {
  const { eventId, pilots } = await buildEvent("Finish Rerun Event", "RRN");
  const first = runRace(heatRace(1, 2, 1), pilots.slice(0, 3));
  const rerun = runRace(heatRace(1, 2, 1), pilots.slice(0, 3));
  assert.notStrictEqual(rerun.id, first.id);
  assert.deepStrictEqual(raceStore.listSlots(eventId).map((s) => [s.slotKey, s.heatId]), [["qualifying:1:0", first.id], ["qualifying:1:0", rerun.id]]);
  assert.strictEqual(countedIn(eventId, "qualifying:1:0"), rerun.id);
  const checks = (await viewOf(eventId)).evaluation.checks;
  assert.ok(!checks.some((c) => c.code === "unassigned"), "the attempt stays in its slot, not left over");
});

test("Count this holds when a newer race joins the slot, on an older race and on the newest", async () => {
  const { eventId, pilots } = await buildEvent("Finish Count Event", "CNT");
  const flyH1 = () => runRace(heatRace(1, 2, 1), pilots.slice(0, 3));
  const first = flyH1();
  flyH1();
  let res = await countThis(eventId, "qualifying:1:0", first.id);
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  flyH1();
  assert.strictEqual(countedIn(eventId, "qualifying:1:0"), first.id, "a newer race doesn't take over a pick");

  const newest = flyH1();
  await countThis(eventId, "qualifying:1:0", newest.id);
  flyH1();
  assert.strictEqual(countedIn(eventId, "qualifying:1:0"), newest.id, "a pick on the newest race holds too");

  const elsewhere = runRace(heatRace(2, 2, 1), pilots.slice(3));
  res = await countThis(eventId, "qualifying:1:0", elsewhere.id);
  assert.deepStrictEqual([res.status, res.body.error.code], [400, "NOT_IN_SLOT"]);
});

test("Enter results by hand makes a typed-in race in its slot, numbered as race control would, and it counts", async () => {
  const { eventId, pilots, qualifying } = await buildEvent("Finish Enter Event", "ENT");
  const timed = runRace(heatRace(1, 2, 1), pilots.slice(0, 3));
  const res = await enter(eventId, "qualifying:1:0", pilots.slice(0, 3));
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  const heat = raceStore.getHeat(res.body.data.heatId);
  assert.deepStrictEqual(
    [heat.source, heat.sessionId, heat.roundNumber, heat.heatInRound, heat.runNumber],
    ["manual", qualifying, 1, 1, 2],
    "the run after the timed race with those numbers"
  );
  assert.ok(heat.finishedAt);
  assert.strictEqual(countedIn(eventId, "qualifying:1:0"), heat.id, "the newest counts");
  assert.deepStrictEqual(
    res.body.data.slotRaces["qualifying:1:0"].map((r) => [r.heatId, r.typedIn, r.counts, r.winner]),
    [
      [heat.id, true, true, pilots[0].id],
      [timed.id, false, false, null],
    ],
    "the counting race first, then the rest newest first"
  );
});

test("a race is named by the label its timing sent, else by its slot, wherever it is listed", async () => {
  const { eventId, pilots } = await buildEvent("Finish Names Event", "NAM");
  const timed = runRace(heatRace(1, 2, 1), pilots.slice(0, 3));
  const res = await enter(eventId, "qualifying:1:0", pilots.slice(0, 3));
  const typedIn = res.body.data.heatId;
  assert.deepStrictEqual(res.body.data.slotRaces["qualifying:1:0"].map((race) => race.name), ["R1 H1", "Heat 1/2"], "the race panel");
  const recap = raceStore.getLastRaceRecap(eventId);
  assert.deepStrictEqual([recap.heatId, recap.name, recap.fullName], [timed.id, "Heat 1/2", "Heat 1/2"], "the recap, of the last timed race");

  raceStore.takeOutOfSlot(typedIn);
  const leftover = (await viewOf(eventId)).leftovers.find((race) => race.heatId === typedIn);
  assert.strictEqual(leftover.name, `Race ${typedIn}`, "out of its slot, a typed-in race has nothing else to be named by");
});

test("Enter results by hand is refused for a race whose pilots aren't known, and a result refused leaves no race", async () => {
  const { eventId, pilots, qualifying } = await buildEvent("Finish Enter Refused Event", "ENR");
  let res = await enter(eventId, "final-A:1:0", pilots.slice(0, 3));
  assert.deepStrictEqual([res.status, res.body.error.code], [400, "NOT_READY"]);
  res = await enter(eventId, "qualifying:1:0", []);
  assert.strictEqual(res.status, 400);
  assert.deepStrictEqual(raceStore.listHeats(eventId, qualifying), [], "no race behind");
  res = await enter(eventId, "qualifying:9:9", pilots.slice(0, 3));
  assert.strictEqual(res.status, 404);
});

test("a race picked by hand with a newer race beside it is a check, dismissed until the slot changes", async () => {
  const { eventId, pilots } = await buildEvent("Finish Newer Event", "NWR");
  const flyH1 = () => runRace(heatRace(1, 2, 1), pilots.slice(0, 3));
  const first = flyH1();
  await countThis(eventId, "qualifying:1:0", first.id);
  assert.ok(!(await checksOf(eventId)).some((c) => c.code === "newer-race"), "no newer race yet");
  flyH1();
  const newer = (await checksOf(eventId)).find((c) => c.code === "newer-race");
  assert.deepStrictEqual([newer.subject, newer.text], ["qualifying:1:0", "A newer race arrived for R1 H1. The race picked by hand still counts."]);

  let res = await dismiss(eventId, "newer-race", "qualifying:1:0");
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.ok(!res.body.data.evaluation.checks.some((c) => c.code === "newer-race"));
  flyH1();
  assert.ok((await checksOf(eventId)).some((c) => c.code === "newer-race"), "another race arriving brings it back");

  res = await dismiss(eventId, "different-pilots", "qualifying:1:0");
  assert.deepStrictEqual([res.status, res.body.error.code], [404, "NOT_FOUND"]);
});

test("a typed-in race no timed race in its slot agrees with is a check", async () => {
  const { eventId, pilots } = await buildEvent("Finish Differ Event", "DIF");
  const h1 = pilots.slice(0, 3);
  runRaceInOrder(heatRace(1, 2, 1), h1);
  await enter(eventId, "qualifying:1:0", h1);
  assert.ok(!(await checksOf(eventId)).some((c) => c.code === "typed-and-timed-differ"), "the same order: two records of one flight");
  const res = await enter(eventId, "qualifying:1:0", [...h1].reverse());
  const differ = res.body.data.evaluation.checks.find((c) => c.code === "typed-and-timed-differ");
  assert.deepStrictEqual([differ.subject, differ.text], ["qualifying:1:0", "R1 H1: its typed-in race and its timed race finish in different orders."]);
});

test("a race whose lap count disagrees with its laps marks its slot until its results are edited", async () => {
  const { eventId, pilots } = await buildEvent("Finish Laps Event", "LAP");
  const h1 = pilots.slice(0, 3);
  raceStore.startHeatRun(raceFrame(heatRace(1, 2, 1)).race);
  const flown = h1.map((p, i) => entrant(90000 + p.id, p.nickname, [30, 31, 32], i === 0 ? { scoredLaps: 2 } : {}));
  const heat = finishFrame(raceStore, raceFrame(heatRace(1, 2, 1), flown));

  const view = await viewOf(eventId);
  const check = view.evaluation.checks.find((c) => c.code === "check-laps");
  assert.deepStrictEqual([check.slot, check.heatId, check.subject], ["qualifying:1:0", heat.id, undefined], "it has a fix, so no Dismiss");
  assert.match(check.text, /for 1 pilot,/);
  assert.ok(view.evaluation.runningOrder.slots.find((s) => s.id === "qualifying:1:0").checks.includes("check-laps"), "its chip is marked");

  raceStore.saveResultVersion(heat.id, { source: "manual", entries: h1.map((p) => ({ pilotId: p.id, scoredLaps: 3, laps: [30, 31, 32].map((lapTime) => ({ lapTime })) })) });
  assert.ok(!(await checksOf(eventId)).some((c) => c.code === "check-laps"), "an edited result is the answer");
});

test("Take out takes a race out of its slot, and a race put back by hand counts", async () => {
  const { eventId, pilots } = await buildEvent("Finish Take Out Event", "TKO");
  const flyH1 = () => runRace(heatRace(1, 2, 1), pilots.slice(0, 3));
  const first = flyH1();
  const rerun = flyH1();
  let res = await request(server).delete(`/api/heats/${rerun.id}/slot`);
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.deepStrictEqual(raceStore.listSlots(eventId).map((s) => s.heatId), [first.id]);
  assert.strictEqual(countedIn(eventId, "qualifying:1:0"), first.id, "the race left counts");
  assert.strictEqual(res.body.data.evaluation.checks.find((c) => c.code === "unassigned").heatId, rerun.id);

  // Counting it as the slot by hand, as the race panel does, moves it there and picks it, so the
  // next re-run doesn't take it over.
  res = await request(server).put(`/api/heats/${rerun.id}/slot`).send({ slotKey: "qualifying:1:0" });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  res = await countThis(eventId, "qualifying:1:0", rerun.id);
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  flyH1();
  assert.strictEqual(countedIn(eventId, "qualifying:1:0"), rerun.id);

  res = await request(server).delete(`/api/heats/${rerun.id}/slot`);
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  res = await request(server).delete(`/api/heats/${rerun.id}/slot`);
  assert.deepStrictEqual([res.status, res.body.error.code], [400, "NOT_IN_SLOT"]);
  res = await request(server).delete("/api/heats/999999/slot");
  assert.strictEqual(res.status, 404);
});

test("Not a race takes a race out of its slot and every list, and undoing it leaves a leftover", async () => {
  const { eventId, pilots } = await buildEvent("Finish Not A Race Event", "NAR");
  const first = runRace(heatRace(1, 2, 1), pilots.slice(0, 3));
  const testLaps = runRace(heatRace(2, 2, 1), pilots.slice(3));
  raceStore.createJudgingEvent({ eventId, heatId: testLaps.id, pilotId: pilots[3].id, reason: "Cut" });

  let res = await request(server).post(`/api/heats/${testLaps.id}/not-a-race`);
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.deepStrictEqual(slotKeys(eventId), ["qualifying:1:0"]);
  assert.strictEqual(slotState(res.body.data, "qualifying:1:1"), "next", "the order goes back with it");
  assert.deepStrictEqual(res.body.data.leftovers, []);
  assert.ok(!res.body.data.evaluation.checks.some((c) => c.code === "unassigned"));
  assert.deepStrictEqual(res.body.data.notRaces.map((race) => [race.heatId, race.name]), [[testLaps.id, "Heat 2/2"]]);
  assert.deepStrictEqual(raceStore.listJudgingEvents({ eventId }), [], "its flags leave Judging's queue");

  // The recap is the race before, still provisional: no race has started since that was one.
  const { lastRace } = await readDerived();
  assert.deepStrictEqual([lastRace.heatId, lastRace.resultStatus], [first.id, "provisional"]);

  res = await request(server).delete(`/api/heats/${testLaps.id}/not-a-race`);
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.deepStrictEqual(res.body.data.leftovers.map((race) => race.heatId), [testLaps.id], "a leftover, not back in its slot");
  assert.deepStrictEqual(res.body.data.notRaces, []);
  assert.deepStrictEqual(slotKeys(eventId), ["qualifying:1:0"]);
});

test("a race's places put first the slot whose typed-in race agrees with it, then the nearest", async () => {
  const { eventId, pilots } = await buildEvent("Finish Places Event", "PLC");
  const heat1 = pilots.slice(0, 3);
  const round1 = runRaceInOrder(heatRace(1, 2, 1), heat1);
  runRaceInOrder(heatRace(2, 2, 1), pilots.slice(3));
  // Round 2 typed in during an outage, R2 H1's first time a few hundredths off the timing's.
  const typed = await request(server)
    .post(`/api/events/${eventId}/format/slots/qualifying:2:0/races`)
    .send({ results: heat1.map((p, i) => ({ pilotId: p.id, laps: [30 + i + (i === 0 ? 0.04 : 0), 30 + i, 30 + i] })) });
  assert.strictEqual(typed.status, 200, JSON.stringify(typed.body));
  assert.strictEqual((await enter(eventId, "qualifying:2:1", pilots.slice(3))).status, 200);
  runRaceInOrder(heatRace(1, 2, 3), heat1);
  // The timing's record of R2 H1 arrives late, numbered round 6, and is taken out: a leftover.
  const flight = runRaceInOrder(heatRace(1, 2, 6), heat1);
  assert.strictEqual((await request(server).delete(`/api/heats/${flight.id}/slot`)).status, 200);

  const res = await request(server).get(`/api/heats/${flight.id}/places`);
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  const { slotKey, places } = res.body.data;
  assert.strictEqual(slotKey, null);
  assert.deepStrictEqual(
    places.slice(0, 4).map((place) => place.slotKey),
    ["qualifying:2:0", "qualifying:4:0", "qualifying:5:0", "qualifying:6:0"],
    "the slot whose typed-in race agrees, though further from where it flew; then the empty ones, its own round 6 among them"
  );
  const [best] = places;
  assert.deepStrictEqual([best.exact, best.holds, best.typedInRace.heatId, best.typedInRace.agrees], [true, "typedIn", typed.body.data.heatId, true]);
  const [first] = best.typedInRace.places;
  assert.ok(first.sameTime && first.timed.timeMs !== first.typedIn.timeMs, "a time within a tenth is the same");
  const at = (key) => places.findIndex((place) => place.slotKey === key);
  assert.ok(at("qualifying:3:0") > at("qualifying:6:0"), "a slot holding a timed race comes after the empty ones, however near");
  assert.ok(places.some((place) => place.slotKey === "final-A:1:0"), "a provisional line-up can take a race by hand, so is a place");

  const own = (await request(server).get(`/api/heats/${round1.id}/places`)).body.data;
  assert.strictEqual(own.slotKey, "qualifying:1:0");
  assert.ok(!own.places.some((place) => place.slotKey === own.slotKey), "a race's own slot isn't one of its places");
  assert.strictEqual((await request(server).get("/api/heats/999999/places")).status, 404);
});

test("Move… brings the races after it a round on, shows it first, and Undo puts them back", async () => {
  const { eventId, pilots } = await buildEvent("Finish Move Event", "MOV");
  const [heat1, heat2] = [pilots.slice(0, 3), pilots.slice(3)];
  // The timing numbers round 2 as round 1, so the session runs a round behind.
  const first = runRaceInOrder(heatRace(1, 2, 1), heat1);
  const second = runRaceInOrder(heatRace(2, 2, 1), heat2);
  const third = runRaceInOrder(heatRace(1, 2, 1), heat1);
  const typed = await enter(eventId, "qualifying:2:1", heat2);
  const placed = () => Object.fromEntries(raceStore.listSlots(eventId).map((s) => [s.heatId, s.slotKey]));
  const start = placed();
  assert.deepStrictEqual([start[first.id], start[second.id], start[third.id]], ["qualifying:1:0", "qualifying:1:1", "qualifying:2:0"]);
  const nextOf = (view) => view.evaluation.runningOrder.next;
  const nextBefore = nextOf(await viewOf(eventId));

  const move = (body) => request(server).put(`/api/heats/${first.id}/slot`).send({ slotKey: "qualifying:2:0", bringAfter: true, ...body });
  let res = await move({ preview: true });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.deepStrictEqual(placed(), start, "a preview changes nothing");
  const preview = res.body.data;
  assert.deepStrictEqual(
    preview.moves.map((m) => [m.race.heatId, m.from.name, m.to.name]),
    [[first.id, "R1 H1", "R2 H1"], [second.id, "R1 H2", "R2 H2"], [third.id, "R2 H1", "R3 H1"]],
    "each slot's timed races, the same number of places on; the typed-in race stays"
  );
  const counted = (slotName) => preview.slots.find((s) => s.slot.name === slotName);
  assert.deepStrictEqual([counted("R2 H2").before.heatId, counted("R2 H2").after.heatId], [typed.body.data.heatId, typed.body.data.heatId], "the newer typed-in race still counts");
  assert.deepStrictEqual([counted("R1 H1").before.heatId, counted("R1 H1").after], [first.id, null]);
  assert.notStrictEqual(preview.next.after.slotKey, preview.next.before.slotKey);
  assert.deepStrictEqual(preview.picksDropped, []);

  res = await move();
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  const after = placed();
  assert.deepStrictEqual(preview.moves.map((m) => after[m.race.heatId]), preview.moves.map((m) => m.to.slotKey), "as the preview said");
  assert.strictEqual(after[typed.body.data.heatId], "qualifying:2:1");
  assert.strictEqual(nextOf(res.body.data), preview.next.after.slotKey);

  res = await request(server).put(`/api/events/${eventId}/format/placements`).send(res.body.data.undo);
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.deepStrictEqual(placed(), start);
  assert.strictEqual(nextOf(res.body.data), nextBefore, "the marker goes back with its race");
});

test("a race moved back takes the marker with it, and the order goes on from where it now is", async () => {
  const { eventId, pilots } = await buildEvent("Finish Move Marker Event", "MMK");
  runRace(heatRace(1, 2, 1), pilots.slice(0, 3));
  // Heat 2's pilots numbered round 3: R3 H2, which every race before it is skipped for.
  const ahead = runRace(heatRace(2, 2, 3), pilots.slice(3));
  assert.strictEqual(raceStore.listSlots(eventId).find((s) => s.heatId === ahead.id).slotKey, "qualifying:3:1");

  const res = await request(server).put(`/api/heats/${ahead.id}/slot`).send({ slotKey: "qualifying:2:1" });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.strictEqual(res.body.data.evaluation.runningOrder.next, "qualifying:3:0", "not R1 H2, from the race before it");
});

test("a moved race keeps its pick unless the slot it joins has its own", async () => {
  const { eventId, pilots } = await buildEvent("Finish Move Pick Event", "MPK");
  const heat1 = pilots.slice(0, 3);
  const attempt = runRace(heatRace(1, 2, 1), heat1);
  const rerun = runRace(heatRace(1, 2, 1), heat1);
  assert.strictEqual((await countThis(eventId, "qualifying:1:0", attempt.id)).status, 200);
  const typed = (await enter(eventId, "qualifying:2:0", heat1)).body.data.heatId;
  assert.strictEqual((await countThis(eventId, "qualifying:2:0", typed)).status, 200);

  const res = await request(server).put(`/api/heats/${attempt.id}/slot`).send({ slotKey: "qualifying:2:0", preview: true });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.deepStrictEqual(res.body.data.picksDropped.map((race) => race.heatId), [attempt.id]);
  const slot = (key) => res.body.data.slots.find((s) => s.slot.slotKey === key);
  assert.deepStrictEqual([slot("qualifying:1:0").after.heatId, slot("qualifying:2:0").after.heatId], [rerun.id, typed]);

  assert.strictEqual((await request(server).put(`/api/heats/${attempt.id}/slot`).send({ slotKey: "qualifying:2:0" })).status, 200);
  assert.deepStrictEqual([countedIn(eventId, "qualifying:1:0"), countedIn(eventId, "qualifying:2:0")], [rerun.id, typed]);
});

test("Move… is refused with the reason", async () => {
  const { pilots, finals } = await buildEvent("Finish Move Refused Event", "MRF");
  const raced = runRace(heatRace(1, 2, 1), pilots.slice(0, 3));
  await request(server).post(`/api/sessions/${finals}/activate`);
  const leftover = runRace(heatRace(1, 1, 1), [pilots[0], pilots[1], pilots[3]]);
  const move = (heatId, body) => request(server).put(`/api/heats/${heatId}/slot`).send(body);
  const refused = async (heatId, body) => {
    const res = await move(heatId, body);
    return [res.status, res.body.error && res.body.error.code];
  };
  assert.deepStrictEqual(await refused(leftover.id, { slotKey: "qualifying:1:1", bringAfter: true }), [400, "CANT_BRING"], "a race in no slot has no races after it");
  assert.deepStrictEqual(await refused(leftover.id, {}), [400, "BAD_REQUEST"], "no slot named");
  assert.deepStrictEqual(await refused(raced.id, { slotKey: "final-A:1:0", bringAfter: true }), [400, "CANT_BRING"], "not into another session");
  assert.strictEqual((await request(server).post(`/api/heats/${leftover.id}/not-a-race`)).status, 200);
  assert.deepStrictEqual(await refused(leftover.id, { slotKey: "qualifying:1:1" }), [400, "NOT_A_RACE"]);
});

test("Not a race is refused for the race being flown", async () => {
  await buildEvent("Finish Not A Race Live Event", "NRL");
  const live = raceStore.startHeatRun(raceFrame(heatRace(1, 2, 1)).race);
  let res = await request(server).post(`/api/heats/${live.id}/not-a-race`);
  assert.deepStrictEqual([res.status, res.body.error.code], [400, "NOT_FINISHED"]);
  res = await request(server).post("/api/heats/999999/not-a-race");
  assert.strictEqual(res.status, 404);
});

test("a pinned race is a detour: the order goes on from where it was, as race control's race after it says", async () => {
  const { eventId, pilots, qualifying } = await buildEvent("Finish Detour Event", "DTR");
  const [h1, h2] = [pilots.slice(0, 3), pilots.slice(3)];
  // H2's pilots fly first, so R1 H1 is skipped; then H1's fly round 2.
  runRace(heatRace(2, 2, 1), h2);
  runRace(heatRace(1, 2, 2), h1);
  assert.strictEqual(raceStore.getNextHeat(qualifying).slot, "qualifying:2:1");

  // R3 H1 moved up: H1's pilots again, but numbered as a race of their own, not a re-run of R2 H1.
  await request(server).put(`/api/events/${eventId}/format/next`).send({ slot: "qualifying:3:0" });
  assert.strictEqual(raceStore.getRaceAfter(qualifying, "qualifying:3:0").slotKey, "qualifying:2:1");
  runRace(heatRace(1, 2, 3), h1);
  assert.ok(slotKeys(eventId).includes("qualifying:3:0"));
  assert.strictEqual(raceStore.getNextHeat(qualifying).slot, "qualifying:2:1", "back where the order was");
  assert.strictEqual(slotState(await viewOf(eventId), "qualifying:1:0"), "skipped", "R1 H1 stays skipped");
});

test("a typed-in race moves the order on only when no race after it has run", async () => {
  const { eventId, pilots, qualifying } = await buildEvent("Finish Typed Event", "TYP");
  const [h1, h2] = [pilots.slice(0, 3), pilots.slice(3)];
  runRace(heatRace(1, 2, 1), h1);
  // The timer fails, and the next races are typed in as they fly; H1's pilots fly twice running.
  typeIn(qualifying, "qualifying:2:0", h1);
  typeIn(qualifying, "qualifying:3:0", h1);
  assert.strictEqual(raceStore.getNextHeat(qualifying).slot, "qualifying:3:1");

  // R1 H2 typed in late: races after it have run, so R2 H2, skipped on purpose, stays skipped.
  typeIn(qualifying, "qualifying:1:1", h2);
  assert.strictEqual(raceStore.getNextHeat(qualifying).slot, "qualifying:3:1");
  assert.strictEqual(slotState(await viewOf(eventId), "qualifying:2:1"), "skipped");
});

test("a race in a session the format doesn't run is left alone", async () => {
  const { eventId, pilots } = await buildEvent("Finish Practice Event", "PRC");
  const practice = raceStore.createSession(eventId, { name: "Practice" }).id;
  await request(server).post(`/api/sessions/${practice}/activate`);
  runRace(heatRace(1, 2, 1), pilots.slice(0, 3));
  assert.deepStrictEqual(slotKeys(eventId), []);
  assert.strictEqual(raceStore.getNextHeat(practice), null);
});

test("a race is scored by its group's rules, and the race in progress by the next race's", async () => {
  const { eventId, pilots, qualifying, finals } = await buildEvent("Finish Rules Event", "RUL");
  assert.strictEqual(raceStore.resolveSessionFormat(eventId, qualifying).rankingMode, "consecutive");
  const waiting = raceStore.resolveSessionFormat(eventId, finals);
  assert.deepStrictEqual([waiting.rankingMode, waiting.raceDistance], ["race_result", 3], "the finals' rules before their pilots are known");

  await qualifyThenFinals({ eventId, pilots, finals });
  const finalB = (await viewOf(eventId)).evaluation.nodes["final-B"].lineups[0].seats.map((s) => s.pilotId);
  const byId = new Map(pilots.map((p) => [p.id, p]));
  const heat = runRace(heatRace(1, 2, 1), finalB.map((id) => byId.get(id)));
  assert.ok(slotKeys(eventId).includes("final-B:1:0"));
  const scored = raceStore.getHeatResults(heat.id).format;
  assert.deepStrictEqual([scored.rankingMode, scored.raceDistance], ["race_result", 3]);
});

test("a race that fits nowhere is flagged, and can be put in its slot by hand", async () => {
  const { eventId, pilots, qualifying, finals } = await buildEvent("Finish Assign Event", "ASG");
  // Pilots who are no line-up, flown under the finals, which can't take a race while qualifying
  // is still open; the next race is in qualifying, another session.
  await request(server).post(`/api/sessions/${finals}/activate`);
  const heat = runRace(heatRace(1, 1, 1), [pilots[0], pilots[1], pilots[3]]);
  assert.deepStrictEqual(slotKeys(eventId), []);
  let checks = (await viewOf(eventId)).evaluation.checks;
  assert.strictEqual(checks.find((c) => c.code === "unassigned").heatId, heat.id);

  // Not even by hand while nobody has qualified: the A final's seats are still "Q · 1st".
  let res = await request(server).put(`/api/heats/${heat.id}/slot`).send({ slotKey: "final-A:1:0" });
  assert.strictEqual(res.status, 400);
  assert.strictEqual(res.body.error.code, "NOT_READY");

  // Once qualifying has results the finals' pilots are known, if not final, and it can go in.
  await request(server).post(`/api/sessions/${qualifying}/activate`);
  runRace(heatRace(1, 2, 1), pilots.slice(0, 3));
  runRace(heatRace(2, 2, 1), pilots.slice(3));
  res = await request(server).put(`/api/heats/${heat.id}/slot`).send({ slotKey: "final-A:1:0" });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.deepStrictEqual(slotKeys(eventId), ["qualifying:1:0", "qualifying:1:1", "final-A:1:0"]);
  assert.ok(!res.body.data.evaluation.checks.some((c) => c.code === "unassigned"));
  assert.strictEqual(res.body.data.evaluation.nodes["final-A"].lineups[0].locked, true);

  res = await request(server).delete(`/api/heats/${heat.id}/slot`);
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.deepStrictEqual(slotKeys(eventId), ["qualifying:1:0", "qualifying:1:1"]);
  checks = res.body.data.evaluation.checks;
  assert.strictEqual(checks.find((c) => c.code === "unassigned").heatId, heat.id);
  assert.strictEqual(res.body.data.evaluation.nodes["final-A"].lineups[0].locked, true, "its pilots stay put");

  res = await request(server).put(`/api/heats/${heat.id}/slot`).send({ slotKey: "final-Z:1:0" });
  assert.strictEqual(res.status, 404);
});

// A race ranks only by its slot's rules, so one in no slot is its pilots and their times: it can
// be moved into a slot with any rules and be ranked by them there (docs/design/format-graph.md).
test("a race in a session the format doesn't run is a leftover, listed with its time and no ranking", async () => {
  const { eventId, pilots } = await buildEvent("Finish Leftover Event", "LFT");
  const practice = raceStore.createSession(eventId, { name: "Practice" }).id;
  await request(server).post(`/api/sessions/${practice}/activate`);
  const flown = [pilots[1], pilots[0], pilots[2]];
  const heat = runRaceInOrder({ ...heatRace(1, 2, 1), startedAtMs: Date.UTC(2026, 5, 6, 9, 30) }, flown);
  assert.deepStrictEqual(slotKeys(eventId), [], "a practice ranks nothing");

  const view = await viewOf(eventId);
  const [leftover] = view.leftovers;
  assert.deepStrictEqual([leftover.heatId, leftover.name, leftover.session, leftover.typedIn], [heat.id, "Heat 1/2", "Practice", false]);
  assert.ok(!("winner" in leftover), "nothing ranks it, so no one won it");
  assert.strictEqual(Date.parse(leftover.startedAt), Date.UTC(2026, 5, 6, 9, 30));
  assert.ok(leftover.finishedAt);
  assert.match(view.evaluation.checks.find((c) => c.code === "unassigned").text, /^Heat 1\/2 in Practice counts nowhere/);

  const results = (await request(server).get(`/api/heats/${heat.id}/results`)).body.data;
  assert.strictEqual(results.format, null, "no rules to rank it by");
  assert.ok(results.results.every((row) => row.laps === 3 && row.totalTimeMs > 0 && row.bestLapMs > 0), "what each pilot flew is all there");
  assert.ok(results.results.every((row) => row.position === null && row.bestConsecMs === null && row.fastestAvgMs === null), "no place, and no figure a rule decides");
  const byCallsign = [...flown].sort((a, b) => a.nickname.localeCompare(b.nickname)).map((p) => String(p.id));
  assert.notDeepStrictEqual(byCallsign, flown.map((p) => String(p.id)), "the callsigns aren't in the order they flew");
  assert.deepStrictEqual(results.results.map((row) => row.pilotId), byCallsign, "listed by callsign, not in an order that reads as a ranking");
});

test("the next heat reaches the published feed, and a pin is spent when its race runs", async () => {
  // Checked against the real normalizedStore through /api/feed, not a stub: `setState` merges,
  // so a value that never landed would keep its old one instead of failing.
  const { eventId, pilots, qualifying } = await buildEvent("Finish Publish Event", "PUB");
  let published = await readNextHeat();
  assert.deepStrictEqual([published.slot, published.name, published.source], ["qualifying:1:0", "R1 H1", "order"]);

  await request(server).put(`/api/events/${eventId}/format/next`).send({ slot: "qualifying:1:1" });
  published = await readNextHeat();
  assert.deepStrictEqual([published.slot, published.source], ["qualifying:1:1", "pinned"]);

  runRace(heatRace(2, 2, 1), pilots.slice(3));
  assert.deepStrictEqual(slotKeys(eventId), ["qualifying:1:1"]);
  assert.strictEqual(raceStore.listSessions(eventId).find((s) => s.id === qualifying).pinnedSlot, null);
});

test("a format the engine can't evaluate doesn't cost a race its record or stop the feed", async () => {
  const { eventId, pilots, qualifying, finals } = await buildEvent("Finish Fault Event", "FLT");
  // A graph the API would refuse, saved straight to the store so the engine trips over it.
  const broken = JSON.parse(JSON.stringify(raceStore.getFormat(eventId).graph));
  broken.nodes.qualifying.lineups = null;
  raceStore.saveFormatVersion(eventId, broken);

  const heat = runRace(heatRace(1, 2, 1), pilots.slice(0, 3));
  assert.ok(raceStore.getHeat(heat.id).finishedAt, "the race is still recorded");
  assert.deepStrictEqual(slotKeys(eventId), []);
  assert.strictEqual(raceStore.getNextHeat(qualifying), null);
  const finalsFormat = raceStore.resolveSessionFormat(eventId, finals);
  assert.deepStrictEqual([finalsFormat.rankingMode, finalsFormat.raceDistance], ["consecutive", null], "the defaults, not the finals' rules");
});

test("the boards reach the published feed from the real store", async () => {
  const { eventId, pilots } = await buildEvent("Finish Boards Event", "BRD");
  runRace(heatRace(1, 2, 1), pilots.slice(0, 3));
  runRace(heatRace(2, 2, 1), pilots.slice(3));
  // Any format write republishes the boards, as it does the next heat.
  await request(server).put(`/api/events/${eventId}/format/next`).send({ slot: "qualifying:2:1" });
  const res = await request(server).get("/api/feed");
  const derived = (res.body?.data?.normalized || res.body?.normalized || res.body?.data || res.body).derived;
  assert.strictEqual(derived.liveBoard.title, "Qualifying");
  assert.deepStrictEqual(derived.liveBoard.rows.map((row) => row.pilotId).sort(), pilots.map((p) => String(p.id)).sort());
  assert.deepStrictEqual(Object.keys(derived.boards).sort(), ["event-result", "qualifying"]);
});

test("the race in progress is scored by the race its pilots fit, even run out of turn", async () => {
  const { eventId, pilots, finals } = await buildEvent("Finish Live Event", "LIV");
  await qualifyThenFinals({ eventId, pilots, finals });
  // The final the order expects next runs to 5 laps; the other stays at 3.
  let view = await viewOf(eventId);
  const expected = view.evaluation.runningOrder.next.split(":")[0];
  const other = expected === "final-A" ? "final-B" : "final-A";
  await request(server).post(`/api/events/${eventId}/format/edits`).send({ op: "updateNode", node: expected, set: { raceDistance: 5 } });
  view = await viewOf(eventId);
  const seats = (group) => view.evaluation.nodes[group].lineups[0].seats.map((s) => s.pilotId);

  const flying = (pilotIds) => ({ id: null, sessionId: finals, slotKey: null, label: null, roundNumber: null, heatInRound: null, pilotIds });
  const distance = (pilotIds) => raceStore.resolveSessionFormat(eventId, finals, flying(pilotIds)).raceDistance;
  assert.strictEqual(distance([]), 5, "before anyone is on the feed, the race the order expects");
  assert.strictEqual(distance(seats(expected)), 5);
  assert.strictEqual(distance(seats(other)), 3, "the other final's pilots: its own distance");
  assert.strictEqual(distance([seats(other)[0], seats(expected)[1], seats(expected)[2]]), 5, "pilots who fit no race: the race the order expects");

  // The live board follows it too: the race joins the group it is.
  const inputs = raceStore.getBoardInputs({ eventId, sessionId: finals, liveRace: flying(seats(other)) });
  assert.deepStrictEqual([inputs.liveSlot.group, inputs.liveGroupId], [other, other]);
});

test("the live rules say where they come from: a group, a session outside the format, or no format", async () => {
  const { eventId, qualifying } = await buildEvent("Finish Source Event", "SRC");
  const from = (sessionId) => raceStore.resolveSessionFormat(eventId, sessionId).rulesFrom;
  assert.deepStrictEqual(from(qualifying), { session: "Qualifying", group: { id: "qualifying", title: "Qualifying" }, hasFormat: true, fault: null });
  const practice = raceStore.createSession(eventId, { name: "Practice" }).id;
  assert.deepStrictEqual(from(practice), { session: "Practice", group: null, hasFormat: true, fault: null });

  const bare = (await request(server).post("/api/events").send({ name: "Finish No Format Event" })).body.data.id;
  const session = raceStore.createSession(bare, { name: "Open practice" }).id;
  assert.deepStrictEqual(raceStore.resolveSessionFormat(bare, session).rulesFrom, { session: "Open practice", group: null, hasFormat: false, fault: null });
});
