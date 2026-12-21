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

describe("a check", () => {
  it("says what it found, from the server's figures", () => {
    expect(checkText(LONG, SEAT, TONE)).toBe("KPV: lap 2 is 55.00, against a usual lap of 30.00. A crossing may have been missed.");
    expect(checkText({ kind: "short-lap", lap: 1, lapMs: 12_000, usualMs: 30_000 }, SEAT, TONE)).toBe("KPV: lap 1 is 12.00, under half the usual lap of 30.00. A false crossing may have split it.");
    expect(checkText({ kind: "not-seen" }, SEAT, TONE)).toBe("KPV isn't seen on R1 yet. Check their video transmitter is on, and on R1.");
    expect(checkText({ kind: "no-finish", atMs: s(89) }, SEAT, TONE)).toBe("KPV didn't finish: the last crossing counted on R1 was at 1:29.00.");
    expect(checkText({ kind: "no-finish", atMs: null }, SEAT, TONE)).toBe("KPV has no crossings counted.");
  });

  it("goes to its lap, selected and shown; or, for a pilot who didn't finish, to the cell after their last lap", () => {
    expect(checkFocus(LONG, [LANE], TONE)).toEqual({ selected: { timerSlot: 1, key: "crossing:5" }, cell: null, view: [s(34) - 16_500, s(89) + 16_500] });
    expect(checkFocus({ kind: "no-finish", pilotId: 7, atMs: s(89) }, [LANE], TONE)).toEqual({ selected: null, cell: { timerSlot: 1, col: 3 }, view: [s(83), s(129)] });
    expect(checkFocus({ kind: "not-seen", pilotId: 7 }, [LANE], TONE)).toBeNull();
  });

  it("flags its lap while it waits, and not once marked fine", () => {
    expect([...flaggedLaps([LONG, { ...LONG, pilotId: 8, fine: { by: "Robin" } }, { kind: "no-finish", pilotId: 7 }])]).toEqual([["7:2", "warn"]]);
  });
});

it("a check marked fine reads as such in the race director's changes", () => {
  const page = { toneAtMs: TONE, crossings: [], changes: [], race: { seats: [SEAT] } };
  expect(changeText({ ops: [{ op: "fine", check: "long-lap:7:c5" }] }, page)).toBe("Marked KPV's long lap as fine");
  expect(changeText({ ops: [{ op: "fine", check: "no-finish:7" }] }, page)).toBe("Marked KPV not finishing as fine");
});
