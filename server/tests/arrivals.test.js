const test = require("node:test");
const assert = require("node:assert");
const { scratchStore } = require("./testHarness");
const { createFrameIngest } = require("../services/adapters/frameIngest");
const { createRaceFrameAdapter } = require("../services/adapters/raceFrameAdapter");
const { createStore } = require("../services/normalizedStore");
const { raceFrame, entrant } = require("./raceFrameFixture");

// What's arriving from another timing system, as the Timing page shows it beside its settings
// (docs/design/timing-page.md, 23): frames driven through the frame ingest into a real store and
// a scratch database.

const { raceStore } = scratchStore("arrivals-db-");
const ace = raceStore.createPilot({ name: "Ace", nickname: "Ace" });

// A frame ingest on the scratch database, as each adapter makes one.
const ingestOf = () => createFrameIngest({ normalizedStore: createStore(), raceStore, ws: { broadcast: () => {} }, state: { getLatest: () => ({}), setLatest: () => {} } });
const send = (ingest, frame) => ingest.frame(frame, { contentKey: JSON.stringify(frame), lastUpdateMs: Date.now(), isActive: true, adapterMeta: {} });
// A race-frame poller whose source answers with `read()` every 20 ms.
const pollerOf = (read) =>
  createRaceFrameAdapter({ source: { read, pollMs: 20, adaptive: false, meta: () => ({}) }, normalizedStore: createStore(), raceStore, ws: { broadcast: () => {} }, state: { getLatest: () => ({}), setLatest: () => {} } });
const racing = (laps) => raceFrame({ state: "racing", label: "Heat 1/1", startedAtMs: Date.now() }, [entrant(1, "Ace", laps), entrant(2, "Nobody", laps)]);

test("with no event active, a race being flown isn't recorded, and what's arriving says why, once", () => {
  const ingest = ingestOf();
  assert.deepStrictEqual(ingest.arriving(), { lastFrameAtMs: null, race: null, pilots: null, refused: [] }, "nothing yet");

  send(ingest, raceFrame({ state: "staging", label: "Heat 1/1" }, [entrant(1, "Ace")]));
  assert.deepStrictEqual(ingest.arriving().refused, [], "a race staged isn't recorded, so nothing is refused");
  send(ingest, racing([]));
  send(ingest, racing([30]));
  const { refused, race } = ingest.arriving();
  assert.deepStrictEqual(race, { label: "Heat 1/1", round: 1, heat: 1, state: "racing" });
  assert.deepStrictEqual(
    refused.map(({ why, times }) => [why, times]),
    [["Its race isn't recorded: no event is active. Make one on the Events page", 2]]
  );
  assert.ok(Number.isFinite(refused[0].lastAtMs));
});

test("what's arriving says when the last frame came, its race, and which of its pilots are matched to the roster", () => {
  const event = raceStore.createEvent({ name: "Club night", isActive: true });
  raceStore.setActiveEvent(event.id);
  const ingest = ingestOf();
  send(ingest, raceFrame({ state: "staging", label: "Heat 1/1" }, [entrant(1, "Ace"), entrant(2, "Nobody")]));
  send(ingest, racing([30]));
  const arriving = ingest.arriving();
  assert.ok(Number.isFinite(arriving.lastFrameAtMs));
  assert.deepStrictEqual(arriving.pilots, { count: 2, matched: 1, unmatched: ["Nobody"] }, `${ace.nickname} is on the roster`);
  assert.deepStrictEqual(arriving.refused, [], "recorded in the active event");

  send(ingest, null);
  assert.deepStrictEqual([ingest.arriving().race, ingest.arriving().pilots], [null, null], "the timing system on no race");
});

test("a frame that isn't one, or a read that fails, is refused saying why", async () => {
  const reads = ["[]", "not json", JSON.stringify({ race: null })];
  const adapter = pollerOf(() => reads.shift() ?? JSON.stringify({ race: null }));
  adapter.start();
  try {
    for (let tries = 0; tries < 100 && adapter.arriving().lastFrameAtMs === null; tries += 1) await new Promise((resolve) => setTimeout(resolve, 20));
  } finally {
    adapter.stop();
  }
  const { refused, lastFrameAtMs } = adapter.arriving();
  assert.ok(Number.isFinite(lastFrameAtMs), "the frame after them arrived");
  assert.strictEqual(refused.length, 2);
  assert.strictEqual(refused[1].why, "A race frame is a JSON object with `race` and `entrants`", "oldest last");
  assert.match(refused[0].why, /JSON/);
});

test("a frame the timing system repeats unchanged still arrived, so the last frame stays recent", async () => {
  const adapter = pollerOf(() => JSON.stringify({ race: null }));
  adapter.start();
  let first = null;
  let latest = null;
  try {
    for (let tries = 0; tries < 100 && (first === null || latest === first); tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      latest = adapter.arriving().lastFrameAtMs;
      first ??= latest;
    }
  } finally {
    adapter.stop();
  }
  assert.ok(latest > first, "the repeats moved it on");
});
