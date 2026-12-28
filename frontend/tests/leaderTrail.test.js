import { gatesPassed } from "@shared/leaderTrail.mjs";
import { LEADER_LAP_MS } from "@shared/looks.mjs";
import { describe, expect, it } from "vitest";
import { sampleAt } from "../components/lights/sampleRace";

// A lap from the start gate, through one gate twice, with timing points a third and two thirds round.
const PASSES = [["start", 0], ["a", 0.2], ["b", 1 / 3], ["a", 0.8]].map(([obstacle, along]) => ({ obstacle, level: 1, along }));

describe("the gates a leader has gone through", () => {
  it("has the gate the timer is at, and no gate twice for one pass", () => {
    expect(gatesPassed(PASSES, 0, 1 / 3)).toEqual(["a:1", "b:1"]);
    expect(gatesPassed(PASSES, 1 / 3, 1)).toEqual(["start:1", "a:1"]);
    expect(gatesPassed(PASSES, 1, 1 + 1 / 3)).toEqual(["a:1", "b:1"]);
  });

  it("has every gate flown when the timers in between saw nobody", () => {
    expect(new Set(gatesPassed(PASSES, 0.5, 2))).toEqual(new Set(["start:1", "a:1", "b:1"]));
  });
});

describe("the sample race", () => {
  const course = (way) => ({ way, passes: PASSES, timingPoints: [{ along: 1 / 3 }] });
  // Every tenth of a second of it, until it is over.
  const played = (way) => {
    const seen = [];
    for (let ms = 0; sampleAt(ms, course(way)); ms += 100) seen.push(sampleAt(ms, course(way)));
    return seen;
  };

  it("goes through every moment in turn, whatever the look does", () => {
    for (const way of ["round", "lap", "off"]) expect([...new Set(played(way).map(({ moment }) => moment))], way).toEqual(["ready", "countdown", "start", "racing", "finish"]);
  });

  it("has the new leader's colour on some gates while the last one's is still on others", () => {
    expect(played("round").some(({ held }) => new Set(Object.values(held)).size === 2)).toBe(true);
  });

  it("shows a lap's leader on every gate for a moment, then lets go", () => {
    const lit = played("lap").filter(({ held }) => Object.keys(held).length === 3).length * 100;
    expect(lit).toBeGreaterThan(LEADER_LAP_MS);
    expect(lit).toBeLessThanOrEqual(3 * LEADER_LAP_MS);
    expect(played("off").every(({ held }) => !Object.keys(held).length)).toBe(true);
  });
});
