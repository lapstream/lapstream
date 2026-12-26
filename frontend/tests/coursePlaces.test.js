import { describe, expect, test } from "vitest";
import { movedAlong, placesOf, timersAt, timersWith } from "../lib/coursePlaces";

// A LapRF on the line, an FPVGate at the first of three timing points and a NaeTime at the third.
const CHOSEN = [{ type: "laprf" }, { type: "fpvgate", timingPoint: "a" }, { type: "naetime", timingPoint: "c" }];
const POINTS = ["a", "b", "c"];
const listed = (chosen) => chosen.map(({ type, timingPoint = null }) => ({ type, timingPoint }));
const places = placesOf(listed(CHOSEN), POINTS);
// Each place as "point: timer".
const read = (list, chosen = CHOSEN) => list.map(({ timer, number }) => `${number ?? "-"}: ${timer === null ? "none" : chosen[timer].type}`);

describe("placesOf", () => {
  test("shows each timing point with its timer or none, after the start/finish line", () => {
    expect(read(places)).toEqual(["-: laprf", "1: fpvgate", "2: none", "3: naetime"]);
  });

  test("shows the timers alone with no track map, and a timer with no point in its order", () => {
    expect(read(placesOf(listed(CHOSEN), null))).toEqual(["-: laprf", "-: fpvgate", "-: naetime"]);
    const more = [...CHOSEN, { type: "rotorhazard" }];
    expect(read(placesOf(listed(more), POINTS), more).at(-1)).toBe("-: rotorhazard");
  });
});

describe("movedAlong", () => {
  test("moves a timer into the empty point beside it, leaving its own empty", () => {
    const moved = movedAlong(places, 3, -1);
    expect(read(moved)).toEqual(["-: laprf", "1: fpvgate", "2: naetime", "3: none"]);
    expect(timersAt(moved, CHOSEN)).toEqual([{ type: "laprf" }, { type: "fpvgate", timingPoint: "a" }, { type: "naetime", timingPoint: "b" }]);
  });

  test("changes places with a timer beside it, each taking the other's point", () => {
    const full = placesOf(listed(CHOSEN), ["a", "c"]);
    expect(timersAt(movedAlong(full, 1, 1), CHOSEN)).toEqual([{ type: "laprf" }, { type: "naetime", timingPoint: "a" }, { type: "fpvgate", timingPoint: "c" }]);
  });

  test("never leaves the start/finish line empty", () => {
    const later = [{ type: "laprf" }, { type: "fpvgate", timingPoint: "c" }];
    const swapped = movedAlong(placesOf(listed(later), POINTS), 0, 1);
    expect(timersAt(swapped, later)).toEqual([{ type: "fpvgate" }, { type: "laprf", timingPoint: "c" }]);
    expect(movedAlong(placesOf([{ timingPoint: null }], POINTS), 0, 1)).toBeNull();
  });

  test("goes no further than the ends of the lap", () => {
    expect(movedAlong(places, 0, -1)).toBeNull();
    expect(movedAlong(places, 3, 1)).toBeNull();
  });
});

test("a timer added goes in the point it was added at, or after them all, and one replaced keeps its point", () => {
  const added = { type: "rotorhazard" };
  expect(timersWith(places, CHOSEN, 2, added).map(({ type, timingPoint }) => [type, timingPoint])).toEqual([["laprf", undefined], ["fpvgate", "a"], ["rotorhazard", "b"], ["naetime", "c"]]);
  expect(timersWith(places, CHOSEN, null, added).at(-1)).toEqual(added);
  expect(timersWith(places, CHOSEN, 3, added).at(-1)).toEqual({ type: "rotorhazard", timingPoint: "c" });
});
