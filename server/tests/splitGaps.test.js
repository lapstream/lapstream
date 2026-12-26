const test = require("node:test");
const assert = require("node:assert");
const { createSilences, quietSplits, splitGapsOf } = require("../services/timing/splitGaps");
const { checksOf } = require("../services/timing/raceChecks");
const { scoreSplits } = require("../services/timing/scoreSplits");

// What a race's split timers missed (docs/design/split-timing.md, decision 6): one gone quiet is a check on
// the race, one stopped on purpose isn't, and a split missed while its timer worked is a note on the pilot.

const TONE = 1_000_000;
const at = (seconds) => TONE + seconds * 1000;

// The silences of a split timer by `now`, from what the log was told of it: each [state, since], in seconds
// from the tone.
function silencesOf(told, now = 120) {
  const silences = createSilences();
  told.forEach(([state, since]) => silences.line({ kind: "split", state, fromMs: at(since) }));
  return silences.at(at(now));
}
// Quiet over these spells, each [from, until], `until` left out for one still going on.
const quietFor = (...spells) => spells.flatMap(([from, until]) => [["quiet", from], ...(until === undefined ? [] : [["working", until]])]);
const statusWith = (silences, fields = {}) => ({ state: "racing", toneAtMs: TONE, ended: null, seats: [], crossings: [], changes: [], splits: [{ split: 1, seats: [], crossings: [], silences }], ...fields });
const quietOf = (silences, fields) => quietSplits(statusWith(silences, fields)).flatMap(({ quiet }) => quiet.map(({ fromMs, untilMs }) => [(fromMs - TONE) / 1000, untilMs && (untilMs - TONE) / 1000]));

test("a split timer is quiet from its last word until its next, and one just started only after 15 seconds", () => {
  assert.deepStrictEqual(quietOf(silencesOf(quietFor([42, 70], [80]))), [[42, 70], [80, null]]);
  assert.deepStrictEqual(quietOf(silencesOf(quietFor([42, 46]))), [], "connecting");
  assert.deepStrictEqual(quietOf(silencesOf(quietFor([42]), 50)), [], "and still connecting");
});

test("only the race's part of a silence counts: from the tone, to the end", () => {
  assert.deepStrictEqual(quietOf(silencesOf(quietFor([-25, 10]))), [[0, 10]]);
  assert.deepStrictEqual(quietOf(silencesOf(quietFor([-25, -5]))), [], "over before the tone");
  assert.deepStrictEqual(quietOf(silencesOf(quietFor([90])), { ended: { by: "window", atMs: at(100) } }), [[90, 100]]);
  assert.deepStrictEqual(quietOf(silencesOf(quietFor([42, 70])), { toneAtMs: null }), [], "no race yet");
});

test("one stopped by itself isn't quiet, unless nothing comes from it once started again", () => {
  assert.deepStrictEqual(quietOf(silencesOf([["stopped", 40], ["quiet", 70], ["working", 74]])), []);
  assert.deepStrictEqual(quietOf(silencesOf([["stopped", 40], ["quiet", 70], ["working", 90]])), [[70, 90]]);
});

test("a quiet split timer is one check however often it went, and a new one if it goes again after being marked fine", () => {
  const checks = (away, changes = []) => checksOf({ status: statusWith(silencesOf(quietFor(...away)), { changes }), race: { lineup: [], rules: { laps: 3 } } });
  const [check, ...others] = checks([[10, 30], [42, 70]]);
  assert.deepStrictEqual(others, []);
  assert.deepStrictEqual([check.kind, check.level, check.split, check.quiet.length], ["split-quiet", "warn", 1, 2]);
  const fine = { kind: "change", attempt: 1, by: "Robin", ops: [{ op: "fine", check: checks([[10, 30]])[0].key }] };
  assert.ok(checks([[10, 30]], [fine])[0].fine);
  assert.ok(!checks([[10, 30], [42, 70]], [fine])[0].fine);
});

// Two pilots on laps of 30 seconds, the split 15 into each.
const LINEUP = [{ pilotId: 1 }, { pilotId: 2 }];
const passes = [0, 30, 60, 90].map((second) => ({ atMs: at(second) }));
const crossings = (seconds) => seconds.map((second, idx) => ({ id: idx + 1, timerSlot: 1, crossedAtMs: at(second) }));
const gaps = (split, silences = []) => {
  const splits = [{ split: 1, seats: [{ pilotId: 1, timerSlot: 1 }], silences, ...split }];
  const score = { pilots: LINEUP.map(({ pilotId }) => ({ pilotId, finishedAtMs: null, passes: pilotId === 1 ? passes : [] })), endsAtMs: null };
  return splitGapsOf(statusWith([], { splits: scoreSplits(splits, { score, toneAtMs: TONE, changes: [] }), score }), { lineup: LINEUP });
};

test("a split missed while its timer was working is noted by lap, and a pilot with no timer slot there is said to have none", () => {
  assert.deepStrictEqual(gaps({ crossings: crossings([15, 75]) }), [
    { pilotId: 1, split: 1, laps: [2] },
    { pilotId: 2, split: 1, laps: null },
  ]);
  assert.deepStrictEqual(gaps({ crossings: [] })[0].laps, [1, 2, 3], "one that has timed nobody yet too");
});

test("a split missed while its timer was quiet or stopped isn't noted, as that is the timer's", () => {
  const own = (silences) => gaps({ crossings: crossings([15, 75]) }, silences).filter(({ laps }) => laps);
  assert.deepStrictEqual(own(silencesOf(quietFor([35, 55]))), []);
  assert.deepStrictEqual(own(silencesOf([["stopped", 40], ["working", 50]])), []);
});
