const test = require("node:test");
const assert = require("node:assert");
const { createStore } = require("../services/normalizedStore");
const { createJudgingService } = require("../services/judgingService");

const PILOTS = { 11: { id: 11, name: "Stint Pilot", nickname: "Stinty", code: "STI" } };
const STINT_START = 1_000_000;

// The service on a real store, with the database stubbed to one team whose stint starts at
// STINT_START. `stints` can be swapped out by the test.
function relayService() {
  const db = {
    stints: [{ teamId: 5, pilotId: 11, effectiveAt: STINT_START }],
    resolveEventId: () => 1,
    getSession: () => null,
    listSessions: () => [],
    listRelayStints: () => db.stints,
    getPilot: (id) => PILOTS[id] || null,
    getMovementHeatId: () => null,
    underReviewPilotIds: () => [],
    listJudgingEvents: () => [],
  };
  const store = createStore();
  store.setState({ event: { judgingEnabled: true }, standings: { pilots: [{ id: "T5", name: "Team Five" }] } });
  createJudgingService({ raceStore: db, normalizedStore: store, broadcast: () => {} });
  return { db, store };
}

// A feed frame: the team on the feed as the timing system sends it, with no relay name.
function frame(store, { now, raceType = "team", pilots = [{ id: "T5", name: "Team Five", teamId: 5 }] }) {
  store.setState({ clock: { now }, session: { raceType }, pilots });
}

const shownName = (pilot) => pilot?.display?.name || null;
const standingsName = (store) => shownName(store.getState().standings.pilots.find((p) => p.id === "T5"));
const feedName = (store) => shownName(store.getState().pilots.find((p) => p.id === "T5"));

test("a team on the feed shows the pilot flying its stint, on the feed and the standings", () => {
  const { store } = relayService();
  frame(store, { now: STINT_START + 10 });
  assert.strictEqual(feedName(store), "Stint Pilot");
  assert.strictEqual(standingsName(store), "Stint Pilot");
});

test("the standings drop the relay name once the stint no longer applies", () => {
  const { db, store } = relayService();
  frame(store, { now: STINT_START + 10 });
  assert.strictEqual(standingsName(store), "Stint Pilot");

  db.stints = [{ teamId: 5, pilotId: 11, effectiveAt: STINT_START + 60_000 }];
  frame(store, { now: STINT_START + 20 });
  assert.strictEqual(feedName(store), null);
  assert.strictEqual(standingsName(store), null, "the clock is before every stint");
});

test("the standings drop the relay name when the race is no longer a team race", () => {
  const { store } = relayService();
  frame(store, { now: STINT_START + 10 });
  frame(store, { now: STINT_START + 20, raceType: "individual" });
  assert.strictEqual(standingsName(store), null);
});

test("the standings drop the relay name when the team is no longer on the feed", () => {
  const { store } = relayService();
  frame(store, { now: STINT_START + 10 });
  frame(store, { now: STINT_START + 20, pilots: [{ id: "T6", name: "Team Six", teamId: 6 }] });
  assert.strictEqual(standingsName(store), null);
});

test("the relay names come off when judging is turned off for the event", () => {
  const { store } = relayService();
  frame(store, { now: STINT_START + 10 });
  store.setState({ event: { judgingEnabled: false } });
  frame(store, { now: STINT_START + 20 });
  assert.strictEqual(standingsName(store), null);
});

// The relay names are a change of their own, announced after the frame's. The watcher must
// know them from a new frame, or it looks the stints up again for its own update.
test("a frame looks the stints up once", () => {
  const { db, store } = relayService();
  let lookups = 0;
  const listStints = db.listRelayStints;
  db.listRelayStints = (...args) => {
    lookups += 1;
    return listStints(...args);
  };
  frame(store, { now: STINT_START + 10 });
  assert.strictEqual(feedName(store), "Stint Pilot");
  assert.strictEqual(lookups, 1);
});
