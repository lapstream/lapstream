const request = require("supertest");
const assert = require("node:assert");
const { makePilots } = require("./testHarness");
const { championshipFor } = require("./formatFixture");
const { raceFrame, entrant } = require("./raceFrameFixture");

// Races from another timing system, each sent through an adapter's frame ingest into the real
// store and a real normalizedStore, as a race-frame source sends it: the events they fly in, and
// where each race showed live and where its finish went. `server` is the test file's
// bootServer(), which has to come first, so the store is required here and not above.
function feedFixture(server) {
  const raceStore = require("../services/raceStore");
  const { createFrameIngest } = require("../services/adapters/frameIngest");
  const { createStore } = require("../services/normalizedStore");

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
  // active, unless `switchSession` is false.
  async function qualify(feed, { eventId, heat, finals }, slower, { switchSession = true } = {}) {
    [1, 2].forEach((n) => feed.fly(heatRace(n, 2, 1), heat(n), { pace: n === slower ? 40 : 30 }));
    await request(server).post(`/api/events/${eventId}/format/frames/qualifying/stop`).send({ mode: "round" });
    if (switchSession) await request(server).post(`/api/sessions/${finals}/activate`);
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

  return { START, buildEvent, heatRace, qualify, adapter, where, checksOf };
}

module.exports = { feedFixture };
