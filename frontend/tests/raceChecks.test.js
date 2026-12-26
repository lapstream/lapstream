import { describe, expect, it } from "vitest";
import { checkFocus, checkText, flaggedLaps } from "../lib/raceChecks";
import { changeText } from "../lib/raceLanes";

const TONE = 1_000_000;
const s = (seconds) => TONE + seconds * 1000;
const SEAT = { pilotId: 7, callsign: "KPV", frequencyMhz: 5658 };
// KPV's lane: the holeshot at 4 s and laps at 34 s and 89 s.
const LANE = {
  timerSlot: 1,
  seat: SEAT,
  flags: [
    { key: "crossing:1", atMs: s(4) },
    { key: "crossing:2", atMs: s(34) },
    { key: "crossing:5", atMs: s(89) },
  ],
  detections: [],
};
const LONG = { key: "long-lap:7:c5", level: "warn", kind: "long-lap", pilotId: 7, lap: 2, lapMs: 55_000, usualMs: 30_000, atMs: s(89) };

const LEFT_OUT = { key: "left-out-lap:7:c3", level: "bad", kind: "left-out-lap", pilotId: 7, crossingId: 3, atMs: s(43.5), gapMs: 9_500, from: "last", minLapMs: 10_000 };

describe("a check", () => {
  it("says what it found, from the server's figures", () => {
    expect(checkText(LONG, SEAT, TONE)).toBe("KPV: lap 2 is 55.00, against a usual lap of 30.00. A crossing may have been missed.");
    expect(checkText({ kind: "short-lap", lap: 1, lapMs: 12_000, usualMs: 30_000 }, SEAT, TONE)).toBe("KPV: lap 1 is 12.00, under half the usual lap of 30.00. A false crossing may have split it.");
    expect(checkText({ kind: "not-seen" }, SEAT, TONE)).toBe("KPV isn't seen on R1 yet. Check their video transmitter is on, and on R1.");
    expect(checkText({ kind: "not-answering", timerSlot: 1 }, SEAT, TONE)).toBe("KPV's timer slot, 1, isn't answering, so their laps aren't being timed. Check its receiver's connection to the timer.");
    expect(checkText({ kind: "no-finish", atMs: s(89) }, SEAT, TONE)).toBe("KPV didn't finish: the last crossing counted on R1 was at 1:29.00.");
    expect(checkText({ kind: "no-finish", atMs: null }, SEAT, TONE)).toBe("KPV has no crossings counted.");
  });

  it("says when a split timer was quiet, in race time, and goes to where it first was", () => {
    const quiet = (...spells) => ({ key: "split-quiet:2:1", level: "warn", kind: "split-quiet", split: 2, quiet: spells.map(([from, until]) => ({ fromMs: s(from), untilMs: until && s(until) })), atMs: s(spells[0][0]) });
    expect(checkText(quiet([42, 70]), undefined, TONE)).toBe("Split 2 was quiet from 0:42 to 1:10. Sector times from then may be missing. Lap times aren't affected.");
    expect(checkText(quiet([42, 70], [95, null]), undefined, TONE)).toContain("Split 2 was quiet from 0:42 to 1:10, and has been quiet since 1:35.");
    expect(checkFocus(quiet([42, 70]), [LANE], TONE)).toEqual({ selected: null, cell: null, view: [s(36), s(76)] });
  });

  it("says why a pass was left out, by the one it was too close to", () => {
    expect(checkText(LEFT_OUT, SEAT, TONE)).toBe("KPV: the pass at 0:43.50 was left out. It is 9.50 after the last one, and the minimum lap is 10.00. It may be a real lap.");
    expect(checkText({ ...LEFT_OUT, from: "next" }, SEAT, TONE)).toContain("It is 9.50 before the next one,");
  });

  it("goes to a pass that was left out, which is no lap's", () => {
    const lane = { ...LANE, detections: [{ key: "crossing:3", crossingId: 3, atMs: s(43.5), status: "too-soon" }] };
    expect(checkFocus(LEFT_OUT, [lane], TONE)).toEqual({ selected: { timerSlot: 1, key: "crossing:3" }, cell: null, view: [s(35.5), s(51.5)] });
  });

  it("goes to its lap, selected and shown; or, for a pilot who didn't finish, to the cell after their last lap", () => {
    expect(checkFocus(LONG, [LANE], TONE)).toEqual({ selected: { timerSlot: 1, key: "crossing:5" }, cell: null, view: [s(34) - 16_500, s(89) + 16_500] });
    expect(checkFocus({ kind: "no-finish", pilotId: 7, atMs: s(89) }, [LANE], TONE)).toEqual({ selected: null, cell: { timerSlot: 1, col: 3 }, view: [s(83), s(129)] });
    expect(checkFocus({ kind: "not-seen", pilotId: 7 }, [LANE], TONE)).toBeNull();
  });

  it("flags its lap while it waits, and not once marked fine", () => {
    expect([...flaggedLaps([LONG, LEFT_OUT, { ...LONG, pilotId: 8, fine: { by: "Robin" } }, { kind: "no-finish", pilotId: 7 }])]).toEqual([["7:2", "warn"]]);
  });
});

it("a check marked fine reads as such in the race director's changes", () => {
  const page = { toneAtMs: TONE, crossings: [], changes: [], race: { seats: [SEAT] } };
  expect(changeText({ ops: [{ op: "fine", check: "long-lap:7:c5" }] }, page)).toBe("Marked KPV's long lap as fine");
  expect(changeText({ ops: [{ op: "fine", check: LEFT_OUT.key }] }, page)).toBe("Marked KPV's left-out pass as fine");
  expect(changeText({ ops: [{ op: "fine", check: "no-finish:7" }] }, page)).toBe("Marked KPV not finishing as fine");
    expect(changeText({ ops: [{ op: "fine", check: "split-quiet:2:1" }] }, page)).toBe("Marked Split 2 being quiet as fine");
});

it("a pilot moved mid-race, in an older race's log, reads as such in its changes", () => {
  const page = { toneAtMs: TONE, crossings: [], changes: [], race: { seats: [SEAT] } };
  expect(changeText({ ops: [{ op: "move", pilotId: 7, from: 3, to: 8 }] }, page)).toBe("Moved KPV to timer slot 8");
});
