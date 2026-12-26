import { describe, expect, it } from "vitest";
import { changesInForce, undoneBy, dragRange, dragReadout, editUntilMs, handTime, moveOps, placeOps, placeProblem, removeOps, replacedBy, snapTarget } from "../lib/raceEdits";
import { peakNear } from "../lib/raceTimeline";
import { createSignalStore } from "../lib/signalStore";

const TONE = 1_000_000;
const BACKGROUND = 900;
// How far over the background a peak stands for the magnet on a LapRF.
const PEAK_ABOVE = 120;

// Timer slot 1's signal every 50 ms for a minute: its background, and a pass at 20.0 s and 40.03 s.
function signal() {
  const store = createSignalStore();
  const readings = [];
  for (let atMs = TONE; atMs < TONE + 60_000; atMs += 50) {
    const bump = (top) => 1500 * Math.exp(-(((atMs - top) / 150) ** 2) / 2);
    readings.push([atMs, BACKGROUND + bump(TONE + 20_000) + bump(TONE + 40_030)]);
  }
  store.add(readings);
  return store;
}

// KPV's lane: counted at 4 s and 25 s, a double left out at 26 s, a lap timed by hand at 46 s.
const LANE = {
  timerSlot: 1,
  seat: { pilotId: 7 },
  flags: [
    { key: "crossing:1", crossingId: 1, atMs: TONE + 4000, hand: false },
    { key: "crossing:3", crossingId: 3, atMs: TONE + 25_000, hand: false },
    { key: "hand:h1", handLapId: "h1", atMs: TONE + 46_000, hand: true },
  ],
  detections: [
    { key: "crossing:4", crossingId: 4, atMs: TONE + 26_100, status: "too-soon" },
    { key: "crossing:9", crossingId: 9, atMs: TONE - 2000, status: "before-start" },
  ],
};

describe("the magnet", () => {
  const snap = (atMs, extra = {}) => snapTarget({ lane: LANE, store: signal(), background: BACKGROUND, peakAbove: PEAK_ABOVE, atMs, msPerPx: 100, range: [TONE, TONE + 60_000], ...extra });

  it("pulls to a detection that counting would make a lap, keeping the timer's time", () => {
    expect(snap(TONE + 25_400)).toEqual({ crossingId: 4, atMs: TONE + 26_100 });
  });

  it("pulls to the top of a peak in the signal, timed by hand, between the readings", () => {
    const target = snap(TONE + 40_500);
    expect(target.how).toBe("peak");
    expect(Math.abs(target.atMs - (TONE + 40_030))).toBeLessThan(10);
  });

  it("lets go anywhere else, and never pulls to a crossing before the tone", () => {
    expect(snap(TONE + 10_000)).toBeNull();
    expect(snap(TONE - 2100, { range: [TONE - 5000, TONE + 60_000] })).toBeNull();
  });

  it("can take a flag back to its own crossing", () => {
    const self = LANE.flags[1];
    expect(snap(TONE + 24_700, { self, range: [TONE + 4050, TONE + 45_950] })).toEqual({ crossingId: 3, atMs: TONE + 25_000 });
  });
});

describe("the peak finder", () => {
  const near = (atMs, background, peakAbove = PEAK_ABOVE) => peakNear(signal(), 0, { atMs, reachMs: 400, range: [TONE, TONE + 60_000], background, peakAbove });

  it("takes no peak at the window's edge, nor one below the background's noise", () => {
    expect(near(TONE + 19_000, BACKGROUND)).toBeNull();
    expect(near(TONE + 20_000, 2500)).toBeNull();
  });

  it("takes a peak standing as far over the background as the race's timer asks", () => {
    // Smoothed over five readings, the pass tops out near 2248: about 60 over this background,
    // short of a LapRF's bar.
    expect(near(TONE + 20_000, 2190)).toBeNull();
    expect(near(TONE + 20_000, 2190, 24)).toBeCloseTo(TONE + 20_000, -1);
  });
});

describe("a change's ops", () => {
  it("move a lap: the crossing stops counting and another counts, or a lap is timed by hand", () => {
    expect(moveOps(LANE.flags[1], 7, { crossingId: 4, atMs: TONE + 26_100 })).toEqual([
      { op: "stop", crossingId: 3 },
      { op: "count", crossingId: 4 },
    ]);
    expect(moveOps(LANE.flags[2], 7, { atMs: TONE + 45_500, how: "hand" })).toEqual([
      { op: "remove-lap", handLapId: "h1" },
      { op: "add-lap", pilotId: 7, atMs: TONE + 45_500, how: "hand" },
    ]);
    expect(moveOps(LANE.flags[1], 7, { crossingId: 3, atMs: TONE + 25_000 })).toEqual([]);
  });

  it("take a lap away, or place one", () => {
    expect(removeOps(LANE.flags[0])).toEqual([{ op: "stop", crossingId: 1 }]);
    expect(removeOps(LANE.flags[2])).toEqual([{ op: "remove-lap", handLapId: "h1" }]);
    expect(placeOps(7, { atMs: TONE + 60_000, how: "peak" })).toEqual([{ op: "add-lap", pilotId: 7, atMs: TONE + 60_000, how: "peak" }]);
  });
});

describe("where a lap can go", () => {
  it("a flag drags between its neighbours, the tone before the first, and no later than now", () => {
    expect(dragRange(LANE, 0, TONE, TONE + 50_000)).toEqual([TONE + 50, TONE + 24_950]);
    expect(dragRange(LANE, 2, TONE, TONE + 50_000)).toEqual([TONE + 25_050, TONE + 49_950]);
  });

  it("a lap is placed after the tone, before now, and not on top of one", () => {
    expect(placeProblem(LANE, TONE - 1, TONE, TONE + 50_000)).toMatch(/start tone/);
    expect(placeProblem(LANE, TONE + 50_000, TONE, TONE + 50_000)).toMatch(/later than the race/);
    expect(placeProblem(LANE, TONE + 25_200, TONE, TONE + 50_000)).toMatch(/already a lap/);
    expect(placeProblem(LANE, TONE + 35_000, TONE, TONE + 50_000)).toBeNull();
  });

  it("until now while racing, and until the race's end once it has ended", () => {
    expect(editUntilMs({ state: "racing", score: { endsAtMs: null } }, TONE + 30_000)).toBe(TONE + 30_000);
    expect(editUntilMs({ state: "ended", score: { endsAtMs: null }, ended: { atMs: TONE + 70_000 } }, TONE + 99_000)).toBe(TONE + 70_000);
    expect(editUntilMs({ state: "ended", score: { endsAtMs: TONE + 65_000 }, ended: { atMs: TONE + 70_000 } }, TONE + 99_000)).toBe(TONE + 65_000);
  });
});

// Pilot 7 at Split 2, on two laps: passed on the first at 20 s, and missed on the second, whose Split 1 was at 35 s.
const SPLIT_LANE = {
  timerSlot: 3,
  seat: { pilotId: 7 },
  flags: [{ key: "split2:crossing:1", crossingId: 1, atMs: TONE + 20_000, number: 1, hand: false, room: [TONE + 14_000, TONE + 25_000] }],
  detections: [],
  laps: [
    { lap: 1, fromMs: TONE + 4000, untilMs: TONE + 25_000, room: [TONE + 14_000, TONE + 25_000] },
    { lap: 2, fromMs: TONE + 25_000, untilMs: null, room: [TONE + 35_000, null] },
  ],
};

describe("where a split's crossing can go", () => {
  it("drags within its lap, after the split before", () => {
    expect(dragRange(SPLIT_LANE, 0, TONE, TONE + 50_000)).toEqual([TONE + 14_050, TONE + 24_950]);
  });

  it("is placed during a lap and in the order the splits are flown, one on each lap", () => {
    const problem = (seconds) => placeProblem(SPLIT_LANE, TONE + seconds * 1000, TONE, TONE + 50_000);
    expect(problem(2)).toMatch(/has to be during a lap/);
    expect(problem(30)).toMatch(/out of order/);
    expect(problem(40)).toBeNull();
    expect(problem(22)).toBeNull();
    expect(replacedBy(SPLIT_LANE, TONE + 22_000)).toBe(SPLIT_LANE.flags[0]);
    expect(replacedBy(SPLIT_LANE, TONE + 40_000)).toBeNull();
    expect(replacedBy(LANE, TONE + 22_000)).toBeNull();
  });
});

describe("the changes", () => {
  it("in force: each undo takes back the latest", () => {
    const changes = [{ ops: [1] }, { ops: [2] }, { undo: true }, { ops: [3] }];
    expect(changesInForce(changes)).toEqual([{ ops: [1] }, { ops: [3] }]);
    expect(changesInForce([...changes, { undo: true }, { undo: true }])).toEqual([]);
  });

  it("each undo took back the latest change still in force", () => {
    const changes = [{ ops: [1] }, { ops: [2] }, { undo: true }, { ops: [3] }, { undo: true }, { undo: true }];
    expect([...undoneBy(changes).values()]).toEqual([{ ops: [2] }, { ops: [3] }, { ops: [1] }]);
  });

  it("a hand time is to the hundredth of race time, and the readout says where a time comes from", () => {
    expect(handTime(TONE + 12_346, TONE)).toBe(TONE + 12_350);
    expect(dragReadout({ crossingId: 4, atMs: TONE + 26_123 }, TONE)).toBe("0:26.123 · the timer's time");
    expect(dragReadout({ atMs: TONE + 40_030, how: "peak" }, TONE)).toBe("0:40.03 · top of the signal, timed by hand");
    expect(dragReadout({ atMs: TONE + 40_000, how: "hand" }, TONE)).toBe("0:40.00 · timed by hand");
  });
});
