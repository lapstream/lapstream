const test = require("node:test");
const assert = require("node:assert");
const { evaluateFormat, dryRun } = require("../services/formatEngine");
const { bracketGraph, championship, formatsOf, raceRun } = require("./formatFixture");

// Who flies on which channel (docs/design/channels.md).

const [R1, R2, R3, R4, R5, R6] = [5658, 5695, 5732, 5769, 5806, 5843];
const EVENT = { channelsMhz: [R1, R2, R3, R4, R5, R6], minLapSeconds: 3, countdown: "random" };

// Two qualifying heats of six and one final of six, with each heat's pilots in seat order, so
// seat n's pilot qualifies on Rn.
const twoHeats = (params = {}) =>
  championship({
    entrants: [...Array(12).keys()].map((i) => i + 1),
    qualifyingSessionId: 1,
    finalsSessionId: 2,
    heats: 2,
    hand: { H1: [1, 2, 3, 4, 5, 6], H2: [7, 8, 9, 10, 11, 12] },
    finals: { names: ["A"] },
    ...params,
  });

// Both heats of round one, the pilots fastest first in `order`.
function qualified(order) {
  const entryOf = (id) => {
    const at = order.indexOf(id);
    return { pilotId: id, position: at + 1, laps: 3, bestConsecMs: 90000 + at * 100, bestLapMs: 30000 + at * 30, totalTimeMs: 95000 + at * 100 };
  };
  const heat = (ids, seq) => ({ seq, entries: ids.map(entryOf).sort((a, b) => a.bestConsecMs - b.bestConsecMs) });
  return { "qualifying:1:0": heat([1, 2, 3, 4, 5, 6], 1), "qualifying:1:1": heat([7, 8, 9, 10, 11, 12], 2) };
}

const stopped = { qualifying: { round: 1, mode: "round" } };
const evaluated = (graph, state = {}) => evaluateFormat(graph, { eventRules: EVENT, stops: stopped, ...state });

// A line-up's channels by pilot id.
function channelsIn({ ev, channels }, groupId, li = 0) {
  return Object.fromEntries(ev.info[groupId].lus[li].seats.map((s, i) => [s.p, channels[groupId][li][i]]));
}

// Qualified 1st to 6th on R5, R5, R1, R3, R1 and R6: the design page's example.
const EXAMPLE = [5, 11, 1, 3, 7, 6, 2, 4, 8, 9, 10, 12];

test("before anyone has flown, a line-up takes the channels in seat order", () => {
  const result = evaluated(twoHeats());
  assert.deepStrictEqual(result.channels.qualifying, [EVENT.channelsMhz, EVENT.channelsMhz]);
  assert.ok(result.channels["final-A"][0].every((mhz) => mhz === null), "a seat whose pilot isn't known has none yet");
});

test("in a final each pilot keeps the channel they flew on unless a better qualifier has it, and the rest are filled in after", () => {
  const result = evaluated(twoHeats(), { runs: qualified(EXAMPLE) });
  assert.deepStrictEqual(channelsIn(result, "final-A"), { 5: R5, 11: R2, 1: R1, 3: R3, 7: R4, 6: R6 });
});

test("a pilot left without a channel gets the free one furthest from those taken", () => {
  // Four pilots, two of them on R1: R6 is five away from it, and then R3 or R4 is as far as can be.
  const graph = twoHeats({ finals: { names: ["A"], seats: 4 } });
  const result = evaluated(graph, { runs: qualified([1, 7, 2, 8, 3, 4, 5, 6, 9, 10, 11, 12]) });
  assert.deepStrictEqual(channelsIn(result, "final-A"), { 1: R1, 7: R6, 2: R2, 8: R4 });
});

test("a pilot whose channel the group doesn't use is given one that it does", () => {
  const graph = twoHeats({ finals: { names: ["A"], seats: 4 } });
  graph.nodes["final-A"].channelsMhz = [R1, R3, R4, R6];
  const result = evaluated(graph, { runs: qualified([2, 1, 3, 6, 4, 5, 7, 8, 9, 10, 11, 12]) });
  assert.deepStrictEqual(channelsIn(result, "final-A"), { 2: R4, 1: R1, 3: R3, 6: R6 });
});

test("a pilot moved off a channel stays on the new one in later races", () => {
  const graph = twoHeats({ finals: { names: ["B", "A"], seats: 6 } });
  // The finals drawn from the B Final's ranking next: pilot 11 was moved from R5 to R2 there.
  graph.nodes["next-draw"] = { ...graph.nodes["finals-seeding"], id: "next-draw", lineups: [{ key: "N", label: "Next", seats: 2 }], ins: { in: [{ node: "final-B", out: "rank" }] } };
  graph.nodes["final-A"].ins = { lu0: [{ node: "next-draw", out: "N" }] };
  const final = (seq) => raceRun([11, 1, 5, 3, 7, 6], seq);
  const runs = { ...qualified(EXAMPLE), "final-B:1:0": final(3), "final-B:2:0": final(4), "final-B:3:0": final(5) };
  const result = evaluated(graph, { runs });
  assert.deepStrictEqual(channelsIn(result, "final-B"), { 5: R5, 11: R2, 1: R1, 3: R3, 7: R4, 6: R6 });
  assert.deepStrictEqual(channelsIn(result, "final-A"), { 11: R2, 1: R1 }, "R5 is free for pilot 11 again, and isn't taken back");
});

test("the channel last flown on is the last race's in time, not the running order's", () => {
  const graph = twoHeats();
  const runs = qualified(EXAMPLE);
  runs["qualifying:1:0"].heatId = 20;
  runs["qualifying:1:1"].heatId = 10;
  // Pilot 7 flew in both heats, on R1 and then, in heat 1 flown after it, on R2.
  const locks = { qualifying: { 0: [1, 7, 3, 4, 5, 6] } };
  const channels = { qualifying: { 0: { 1: R1, 7: R2, 3: R3, 4: R4, 5: R5, 6: R6 }, 1: { 7: R1, 8: R2, 9: R3, 10: R4, 11: R5, 12: R6 } } };
  const result = evaluated(graph, { runs, locks, channels });
  assert.strictEqual(channelsIn(result, "final-A")[7], R2);
});

test("a bracket's races go by its seeding, whichever race a pilot comes from, and never give two pilots one channel", () => {
  const ids = [...Array(16).keys()].map((i) => i + 1);
  const graph = bracketGraph(ids, { bracket: "fai16" });
  // The bracket is seeded from a ranking, 1 the top seed.
  graph.nodes.qualified = { id: "qualified", type: "standings", title: "Qualified", rule: "tie", tiers: [{ label: "All", elim: false }], ins: { t0: [{ node: "entrants", out: "out" }] } };
  graph.nodes.bracket.ins = { in: [{ node: "qualified", out: "out" }] };
  const { state, done } = dryRun(graph, {}, { formats: formatsOf(graph), then: "end" });
  assert.ok(done);
  const result = evaluateFormat(graph, { ...state, eventRules: { ...EVENT, channelsMhz: [R1, R3, R4, R6] } });
  const last = {};
  let changes = 0;
  result.order.slots
    .filter((slot) => slot.state === "done")
    .forEach((slot) => {
      const given = channelsIn(result, slot.group, slot.li);
      const pilots = Object.keys(given);
      assert.strictEqual(new Set(Object.values(given)).size, pilots.length, `${slot.id}: one channel each`);
      const flown = pilots.filter((p) => last[p]);
      // The best seed keeps theirs, and as many keep theirs as there are channels among them.
      if (flown.length) {
        const top = flown.sort((a, b) => a - b)[0];
        assert.strictEqual(given[top], last[top], `${slot.id}: the best seed keeps their channel`);
        const kept = flown.filter((p) => given[p] === last[p]).length;
        assert.strictEqual(kept, new Set(flown.map((p) => last[p])).size, `${slot.id}: nobody changes who needn't`);
        changes += flown.length - kept;
      }
      Object.assign(last, given);
    });
  assert.ok(changes > 0, "some had to change, or this shows nothing");
});

test("a locked line-up keeps its channels when a corrected result changes the qualifying order", () => {
  const lineup = [5, 11, 1, 3, 7, 6];
  const given = { 5: R5, 11: R2, 1: R1, 3: R3, 7: R4, 6: R6 };
  const corrected = [11, 5, 7, 3, 1, 6, 2, 4, 8, 9, 10, 12];
  const state = { runs: qualified(corrected), locks: { "final-A": { 0: lineup } } };
  assert.deepStrictEqual(channelsIn(evaluated(twoHeats(), { ...state, channels: { "final-A": { 0: given } } }), "final-A"), given);
  assert.notDeepStrictEqual(channelsIn(evaluated(twoHeats(), state), "final-A"), given, "it is their being given out that keeps them");
});

test("a pilot new to a line-up takes a free channel, and the others stay put though they qualified lower", () => {
  // Pilot 8, on R2 in qualifying, is now the top qualifier, and pilot 11 is out, who had R2.
  const given = { 5: R5, 11: R2, 1: R1, 3: R3, 7: R4, 6: R6 };
  const channels = { "final-A": { 0: given } };
  const result = evaluated(twoHeats(), { runs: qualified([8, 5, 1, 3, 7, 6, 11, 2, 4, 9, 10, 12]), channels });
  assert.deepStrictEqual(channelsIn(result, "final-A"), { 8: R2, 5: R5, 1: R1, 3: R3, 7: R4, 6: R6 });
  const taken = evaluated(twoHeats(), { runs: qualified([12, 5, 1, 3, 7, 6, 11, 2, 4, 8, 9, 10]), channels });
  assert.deepStrictEqual(channelsIn(taken, "final-A"), { 12: R2, 5: R5, 1: R1, 3: R3, 7: R4, 6: R6 }, "R6 is pilot 6's already");
});

test("a channel given out that the group has stopped using is given again", () => {
  const channels = { qualifying: { 0: { 1: R1, 2: R2, 3: R3, 4: R4, 5: R5, 6: 5880 } } };
  const locks = { qualifying: { 0: [1, 2, 3, 4, 5, 6] } };
  assert.deepStrictEqual(evaluated(twoHeats(), { channels, locks }).channels.qualifying[0], EVENT.channelsMhz);
});

test("with fewer channels than pilots, those left over have none", () => {
  const result = evaluated(twoHeats(), { eventRules: { ...EVENT, channelsMhz: [R1, R3, R5] }, runs: qualified(EXAMPLE) });
  assert.deepStrictEqual(result.channels.qualifying[0], [R1, R3, R5, null, null, null]);
  assert.strictEqual(result.channels["final-A"][0].filter((mhz) => mhz !== null).length, 3);
});

test("before anyone has flown, a channel given to one pilot leaves the others on their seats'", () => {
  const swapped = { qualifying: { 0: { 1: R3, 3: R1 } } };
  assert.deepStrictEqual(evaluated(twoHeats(), { channels: swapped }).channels.qualifying[0], [R3, R2, R1, R4, R5, R6]);
});
