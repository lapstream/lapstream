const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer, makePilots } = require("./testHarness");

const server = bootServer();
const raceStore = require("../services/raceStore");
const { createFrameIngest } = require("../services/adapters/frameIngest");
const { createStore } = require("../services/normalizedStore");
const { championshipFor } = require("./formatFixture");
const { raceFrame, entrant } = require("./raceFrameFixture");

// Races from another timing system finding their slot, live and at the finish: the re-run rule
// (docs/design/slot-races.md, "A race from another timing system") and the checks on re-runs.
// Each race is sent through an adapter's frame ingest into the real store and a real
// normalizedStore, as a race-frame source sends it.

const START = Date.UTC(2026, 5, 6, 10, 0, 0);

// A championship with `heats` qualifying heats of three, then `finals`, as formatFixture builds
// it. `prefix` keeps each test's pilots apart, since pilot names are unique across events.
async function buildEvent(name, prefix, { heats = 2, finals = { names: ["A", "B"], seats: 3, repeats: 1 } } = {}) {
  const eventId = (await request(server).post("/api/events").send({ name })).body.data.id;
  await request(server).post(`/api/events/${eventId}/activate`);
  const pilots = await makePilots(server, [...Array(heats * 3).keys()].map((i) => `${prefix}_${i}`));
  const ids = pilots.map((p) => p.id);
  const hand = Object.fromEntries([...Array(heats).keys()].map((i) => [`H${i + 1}`, ids.slice(i * 3, i * 3 + 3)]));
  const graph = championshipFor(raceStore, eventId, { entrants: ids, heats, seatsPerHeat: 3, hand, finals });
  const res = await request(server).put(`/api/events/${eventId}/format`).send({ graph });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  const sessionOf = (frameId) => res.body.data.graph.frames.find((f) => f.id === frameId).sessionId;
  const [qualifying, finalsSession] = [sessionOf("qualifying"), sessionOf("finals")];
  await request(server).post(`/api/sessions/${qualifying}/activate`);
  const heat = (n) => pilots.slice((n - 1) * 3, n * 3);
  return { eventId, pilots, heat, qualifying, finals: finalsSession };
}

// Heat `n` of `of` in the timing system's round `round`.
const heatRace = (n, of, round) => ({ className: "FPV", label: `Heat ${n}/${of}`, heat: n, round });

// Qualifying's two heats flown by `feed`, heat `slower` slower, so the finals' line-ups are
// known: its pilots are in the lower final. Then qualifying stops and the finals session goes
// active.
async function qualify(feed, { eventId, heat, finals }, slower) {
  [1, 2].forEach((n) => feed.fly(heatRace(n, 2, 1), heat(n), { pace: n === slower ? 40 : 30 }));
  await request(server).post(`/api/events/${eventId}/format/frames/qualifying/stop`).send({ mode: "round" });
  await request(server).post(`/api/sessions/${finals}/activate`);
}

// One timing system's adapter. `fly` sends a race as the system would, green with a lap each,
// then the checkered with three, each pilot a second a lap slower than the one before, from
// `pace` seconds. It returns where the race showed live (the slot the ingest scored it in) and
// where its finish went.
function adapter() {
  let liveSlot = null;
  let finished = null;
  const watched = {
    ...raceStore,
    getBoardInputs: (args) => {
      const inputs = raceStore.getBoardInputs(args);
      liveSlot = inputs ? inputs.liveSlot && inputs.liveSlot.id : null;
      return inputs;
    },
    recordRaceFinish: (race) => (finished = raceStore.recordRaceFinish(race)),
  };
  let latest = {};
  const normalizedStore = createStore();
  const ingest = createFrameIngest({
    normalizedStore,
    raceStore: watched,
    ws: { broadcast: () => {} },
    state: { getLatest: () => latest, setLatest: (message) => (latest = message) },
  });
  let frames = 0;
  const send = (frame) => ingest.frame(frame, { contentKey: ++frames, lastUpdateMs: Date.now(), isActive: true, adapterMeta: {} });
  const entrants = (pilots, laps, pace) => pilots.map((p, i) => entrant(90000 + p.id, p.nickname, Array(laps).fill(pace + i)));

  function fly(race, pilots, { pace = 30 } = {}) {
    const startedAtMs = START + frames * 60000;
    liveSlot = null;
    send(raceFrame({ ...race, state: "racing", startedAtMs }, entrants(pilots, 1, pace)));
    const live = liveSlot;
    send(raceFrame({ ...race, state: "finished", startedAtMs }, entrants(pilots, 3, pace)));
    const filled = raceStore.listSlots(finished.eventId).find((s) => s.heatId === finished.id);
    return { live, slot: filled ? filled.slotKey : null, heatId: finished.id };
  }
  return { fly, send, entrants, normalizedStore };
}

const where = ({ live, slot }) => [live, slot];
const checksOf = async (eventId) => (await request(server).get(`/api/events/${eventId}/format`)).body.data.evaluation.checks;

test("a re-run straight after its attempt joins its slot live and at the finish, with a check", async () => {
  const { eventId, heat } = await buildEvent("Reruns One Session", "ROS");
  const feed = adapter();
  const attempt = feed.fly(heatRace(1, 2, 1), heat(1));
  assert.deepStrictEqual(where(attempt), ["qualifying:1:0", "qualifying:1:0"]);
  const rerun = feed.fly(heatRace(1, 2, 1), heat(1));
  assert.deepStrictEqual(where(rerun), ["qualifying:1:0", "qualifying:1:0"], "not R2 H1, the next slot with its pilots");

  const flagged = (await checksOf(eventId)).filter((c) => c.code === "rerun");
  assert.deepStrictEqual(flagged.map((c) => c.subject), ["qualifying:1:0"]);
  assert.deepStrictEqual(where(feed.fly(heatRace(2, 2, 1), heat(2))), ["qualifying:1:1", "qualifying:1:1"], "the order goes on");
});

test("a re-run joins its attempt's slot when the session was switched between them", async () => {
  const event = await buildEvent("Reruns Session Switch", "RSS");
  const { heat, finals } = event;
  const feed = adapter();
  // The B final, first in the finals, has heat 1's pilots.
  await qualify(feed, event, 1);

  const rerun = feed.fly(heatRace(2, 2, 1), heat(2));
  assert.deepStrictEqual(where(rerun), ["qualifying:1:1", "qualifying:1:1"]);
  assert.strictEqual(raceStore.getHeat(rerun.heatId).sessionId, finals, "stored under the session active when it flew");
});

test("a re-run with a pilot just moved into its race joins the attempt flown without them", async () => {
  const { eventId, pilots, heat } = await buildEvent("Reruns Moved Pilot", "RMP");
  const [a, b, c, d, e, f] = pilots;
  // d is moved into heat 1 in c's place just before it flies; the timing system still has c.
  const graph = raceStore.getFormat(eventId).graph;
  graph.nodes["qualifying-draw"].hand = { H1: [a.id, b.id, d.id], H2: [c.id, e.id, f.id] };
  const res = await request(server).put(`/api/events/${eventId}/format`).send({ graph });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  const feed = adapter();

  assert.deepStrictEqual(where(feed.fly(heatRace(1, 2, 1), heat(1))), ["qualifying:1:0", "qualifying:1:0"], "fits nothing, so the next race");
  assert.deepStrictEqual(where(feed.fly(heatRace(1, 2, 1), [a, b, d])), ["qualifying:1:0", "qualifying:1:0"], "its slot's line-up as it is now");
});

test("in a qualifying of one heat, the numbers tell a re-run from the next round", async () => {
  const { heat } = await buildEvent("Reruns One Heat", "ROH", { heats: 1, finals: { names: ["A"], seats: 3, repeats: 1 } });
  const feed = adapter();
  assert.deepStrictEqual(where(feed.fly(heatRace(1, 1, 1), heat(1))), ["qualifying:1:0", "qualifying:1:0"]);
  assert.deepStrictEqual(where(feed.fly(heatRace(1, 1, 1), heat(1))), ["qualifying:1:0", "qualifying:1:0"], "the same race again");
  assert.deepStrictEqual(where(feed.fly(heatRace(1, 1, 2), heat(1))), ["qualifying:2:0", "qualifying:2:0"], "round 2");
});

test("a final's runs: a new race is the next run, the same race flown again a re-run", async () => {
  const event = await buildEvent("Reruns Final Runs", "RFR", { finals: { names: ["A"], seats: 3, repeats: 3 } });
  const { eventId, heat } = event;
  const feed = adapter();
  await qualify(feed, event, 2);

  const run = (n) => ({ className: "FPV", label: `A Final Race ${n}`, round: 1, heat: n });
  assert.deepStrictEqual(where(feed.fly(run(1), heat(1))), ["final-A:1:0", "final-A:1:0"]);
  assert.deepStrictEqual(where(feed.fly(run(1), heat(1))), ["final-A:1:0", "final-A:1:0"], "Race 1 flown again");
  assert.deepStrictEqual(where(feed.fly(run(2), heat(1))), ["final-A:2:0", "final-A:2:0"], "Race 2");
  const flagged = (await checksOf(eventId)).filter((c) => c.code === "rerun");
  assert.deepStrictEqual(flagged.map((c) => c.subject), ["final-A:1:0"]);
});

test("the first final with the last qualifying heat's pilots is its own race; that heat flown again is a re-run", async () => {
  const event = await buildEvent("Reruns Heat Then Final", "RHF");
  const { heat } = event;
  const feed = adapter();
  // The B final, first in the finals, has heat 2's pilots.
  await qualify(feed, event, 2);

  assert.deepStrictEqual(where(feed.fly(heatRace(2, 2, 1), heat(2), { pace: 40 })), ["qualifying:1:1", "qualifying:1:1"], "the heat again");
  const final = { className: "FPV", label: "B Final", round: 1, heat: 1 };
  assert.deepStrictEqual(where(feed.fly(final, heat(2), { pace: 40 })), ["final-B:1:0", "final-B:1:0"], "named otherwise: the final");
});

test("an A final numbered like qualifying heat 1, with its pilots, is the A final, as numbers count only within a session", async () => {
  const event = await buildEvent("Reruns Numbered From One", "RNO", { finals: { names: ["A", "B"], seats: 3, repeats: 1, sequence: ["A", "B"] } });
  const { eventId, heat } = event;
  const feed = adapter();
  // The A final, first in the finals, has heat 1's pilots.
  await qualify(feed, event, 2);

  const final = { className: "FPV", label: "A Final", round: 1, heat: 1 };
  assert.deepStrictEqual(where(feed.fly(final, heat(1))), ["final-A:1:0", "final-A:1:0"]);
  assert.ok(!(await checksOf(eventId)).some((c) => c.code === "numbered-like"));
});

test("a re-run flown after other races goes on in the order, with a check that counts it as the re-run", async () => {
  const { eventId, heat } = await buildEvent("Reruns After Others", "RAO");
  const feed = adapter();
  feed.fly(heatRace(1, 2, 1), heat(1));
  feed.fly(heatRace(2, 2, 1), heat(2));
  const late = feed.fly(heatRace(1, 2, 1), heat(1));
  assert.deepStrictEqual(where(late), ["qualifying:2:0", "qualifying:2:0"]);

  const like = (await checksOf(eventId)).find((c) => c.code === "numbered-like");
  assert.deepStrictEqual(
    [like.subject, like.countAs, like.text],
    ["qualifying:2:0", { slot: "qualifying:1:0", name: "R1 H1", heatId: late.heatId }, "Heat 1/2 is numbered like R1 H1, which has run. Count it as a re-run of R1 H1?"]
  );
  const res = await request(server).put(`/api/events/${eventId}/format/slots/${like.countAs.slot}`).send({ heatId: like.countAs.heatId });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  const checks = res.body.data.evaluation.checks;
  assert.ok(!checks.some((c) => c.code === "numbered-like"), "counted as the re-run, it is numbered like nothing else");
  assert.deepStrictEqual(checks.filter((c) => c.code === "rerun").map((c) => c.subject), ["qualifying:1:0"]);
});

test("the timing system's record of a race typed in during an outage joins the typed-in race's slot", async () => {
  const { eventId, heat } = await buildEvent("Reruns Typed Then Timed", "RTT", { heats: 1, finals: { names: ["A"], seats: 3, repeats: 1 } });
  const typed = await request(server)
    .post(`/api/events/${eventId}/format/slots/qualifying:1:0/races`)
    .send({ results: heat(1).map((p, i) => ({ pilotId: p.id, laps: [30 + i, 30 + i, 30 + i] })) });
  assert.strictEqual(typed.status, 200, JSON.stringify(typed.body));

  const feed = adapter();
  // The next race has the same pilots: the typed-in race's numbers, its slot's, say it is this one.
  assert.deepStrictEqual(where(feed.fly(heatRace(1, 1, 1), heat(1))), ["qualifying:1:0", "qualifying:1:0"]);
  assert.ok(!(await checksOf(eventId)).some((c) => c.code === "rerun" || c.code === "typed-and-timed-differ"), "one flight, recorded twice");
});

test("a re-run replaces its attempt on the live board as it flies", async () => {
  const { pilots, heat } = await buildEvent("Reruns Live Board", "RLB");
  const feed = adapter();
  feed.fly(heatRace(1, 2, 1), heat(1));
  // Heat 1 flown again, slower: qualifying keeps each pilot's best race, so the attempt's
  // laps would still stand if the re-run were taken for round 2.
  const scoring = () => feed.normalizedStore.getState().derived.liveBoard.rows.find((row) => row.pilotId === String(pilots[0].id)).scoringMs;
  const before = scoring();
  feed.send(raceFrame({ ...heatRace(1, 2, 1), state: "racing", startedAtMs: START + 3600000 }, feed.entrants(heat(1), 3, 40)));
  assert.ok(scoring() > before, "the re-run's slower laps, in the attempt's place");
});
