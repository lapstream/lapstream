import { describe, expect, it } from "vitest";
import { controlButtons, controlClockMs, formatRaceClock, startsRace } from "../lib/raceBar";

describe("the race bar's clock", () => {
  it("runs from the tone, stops where the race ended, and reads 0 before the tone", () => {
    expect(controlClockMs({ toneAtMs: null, ended: null }, 5000)).toBe(0);
    expect(controlClockMs({ toneAtMs: 1000, ended: null }, 66400)).toBe(65400);
    expect(controlClockMs({ toneAtMs: 1000, ended: { by: "end-race", atMs: 31000 } }, 99000)).toBe(30000);
  });

  it("shows tenths, cut rather than rounded", () => {
    expect(formatRaceClock(0)).toBe("0:00.0");
    expect(formatRaceClock(65399)).toBe("1:05.3");
    expect(formatRaceClock(599999)).toBe("9:59.9");
    expect(formatRaceClock(3000000)).toBe("50:00.0");
  });
});

describe("the race bar's buttons", () => {
  it("are only those that apply now", () => {
    expect(controlButtons({ state: "idle", toneAtMs: null })).toEqual(["stage"]);
    expect(controlButtons({ state: "staged", toneAtMs: null })).toEqual(["start"]);
    expect(controlButtons({ state: "armed", toneAtMs: null })).toEqual(["end"]);
    expect(controlButtons({ state: "racing", toneAtMs: 1 })).toEqual(["end"]);
    expect(controlButtons({ state: "ended", toneAtMs: 1 })).toEqual(["re-run", "finalise"]);
    expect(controlButtons({ state: "ended", toneAtMs: null })).toEqual(["re-run"]);
  });
});

describe("Space", () => {
  const key = (target, extra = {}) => ({ key: " ", repeat: false, target, ...extra });
  it("starts the race from anywhere but a field being typed in", () => {
    expect(startsRace(key({ tagName: "BODY" }))).toBe(true);
    expect(startsRace(key({ tagName: "BUTTON" }))).toBe(true);
    expect(startsRace(key({ tagName: "INPUT", type: "checkbox" }))).toBe(true);
    expect(startsRace(key({ tagName: "INPUT", type: "text" }))).toBe(false);
    expect(startsRace(key({ tagName: "INPUT", type: "number" }))).toBe(false);
    expect(startsRace(key({ tagName: "TEXTAREA" }))).toBe(false);
    expect(startsRace(key({ tagName: "SELECT" }))).toBe(false);
    expect(startsRace(key({ tagName: "DIV", isContentEditable: true }))).toBe(false);
  });

  it("starts it only once, and not with a modifier", () => {
    expect(startsRace(key({ tagName: "BODY" }, { repeat: true }))).toBe(false);
    expect(startsRace(key({ tagName: "BODY" }, { ctrlKey: true }))).toBe(false);
    expect(startsRace(key({ tagName: "BODY" }, { shiftKey: true }))).toBe(false);
    expect(startsRace({ key: "Enter", target: { tagName: "BODY" } })).toBe(false);
  });
});
