const test = require("node:test");
const assert = require("node:assert");
const { scoreSplits } = require("../services/timing/scoreSplits");

// Which of a split timer's crossings count (docs/design/split-timing.md): one a lap at each split, the race
// director's before the timer's, and why the others don't.

const TONE = 1_000_000;
const at = (seconds) => TONE + seconds * 1000;
// Pilot 7 holeshots at 5 s and flies laps of 30 seconds, still on their third unless `finished`.
const LINE = [5, 35, 65];
const scored = (splits, { changes = [], finished = false, endsAt = null } = {}) =>
  scoreSplits(
    splits.map((seconds, idx) => ({ split: idx + 1, seats: [{ pilotId: 7, timerSlot: 2 }], crossings: seconds.map((second, id) => ({ id: id + 1, timerSlot: 2, crossedAtMs: second === null ? null : at(second) })) })),
    {
      score: { pilots: [{ pilotId: 7, finishedAtMs: finished ? at(65) : null, passes: LINE.map((second) => ({ atMs: at(second) })) }], endsAtMs: endsAt && at(endsAt) },
      toneAtMs: TONE,
      changes: changes.map((ops) => ({ kind: "change", attempt: 1, by: "Robin", ops })),
    }
  );
// Split `split`'s passes as [lap, seconds after the tone], and its crossings' statuses.
const passes = (splits, split) => splits[split - 1].score.pilots[0].passes.map(({ lap, atMs }) => [lap, (atMs - TONE) / 1000]);
const statuses = (splits, split) => splits[split - 1].score.crossings.map(({ status }) => status);

test("one crossing counts on each lap, the first, and the others say why they don't", () => {
  const splits = scored([[-2, 3, 15, 17, 45, 75, 90, null]], { endsAt: 80 });
  assert.deepStrictEqual(passes(splits, 1), [[1, 15], [2, 45], [3, 75]]);
  assert.deepStrictEqual(statuses(splits, 1), ["before-start", "no-lap", "counted", "another-counts", "counted", "counted", "after-end", "unplaced"]);
  assert.deepStrictEqual(statuses(scored([[75]], { finished: true }), 1), ["no-lap"], "after the finish");
});

test("a lap passes the splits in order, and a sector begins at the split before, unless that was missed", () => {
  const splits = scored([[15, 45], [10, 25, 55, 85]]);
  assert.deepStrictEqual(passes(splits, 2), [[1, 25], [2, 55], [3, 85]]);
  assert.deepStrictEqual(statuses(splits, 2), ["another-counts", "counted", "counted", "counted"]);
  assert.deepStrictEqual(splits[1].score.pilots[0].passes.map(({ sectorFromMs }) => sectorFromMs && (sectorFromMs - TONE) / 1000), [15, 45, null]);
  assert.deepStrictEqual(statuses(scored([[15], [10]]), 2), ["out-of-order"]);
});

test("the race director's crossing is the one that counts, and one they stopped gives way to the next", () => {
  const twice = [[15, 17]];
  assert.deepStrictEqual(passes(scored(twice, { changes: [[{ op: "count", split: 1, crossingId: 2 }]] }), 1), [[1, 17]]);
  assert.deepStrictEqual(passes(scored(twice, { changes: [[{ op: "stop", split: 1, crossingId: 1 }]] }), 1), [[1, 17]]);
  const byHand = scored(twice, { changes: [[{ op: "add-lap", split: 1, pilotId: 7, atMs: at(20), how: "hand", handLapId: "h1" }]] });
  assert.deepStrictEqual(passes(byHand, 1), [[1, 20]]);
  assert.deepStrictEqual(statuses(byHand, 1), ["another-counts", "another-counts"]);
  assert.deepStrictEqual(passes(scored(twice, { changes: [[{ op: "stop", crossingId: 1 }]] }), 1), [[1, 15]], "a change to the line's crossing 1 isn't about this one");
});

test("before the tone nothing is scored", () => {
  assert.strictEqual(scoreSplits([{ split: 1, seats: [], crossings: [] }], { score: null, toneAtMs: null, changes: [] })[0].score, null);
});
