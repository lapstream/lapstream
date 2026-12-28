import { expect, test } from "vitest";
import { dronesAt, sampleAt } from "@shared/sampleRace.mjs";

// The sample race on the Lights tab (docs/design/track-page.md, 11).

const COURSE = { way: "round", passes: [], timingPoints: [] };

test("the drone in front is the one the lights say is leading", () => {
  const colours = ["red", "blue"];
  const said = new Set();
  for (let ms = 0, now; (now = sampleAt(ms, COURSE)); ms += 100) {
    const words = colours.find((colour) => now.words.includes(colour));
    const [red, blue] = dronesAt(ms);
    // Not beside each other, as when one overtakes, nor finished.
    if (!words || !red || !blue || Math.abs(red.laps - blue.laps) < 0.01) continue;
    // The lights learn who leads at the start/finish line, so after a change they are right from the next lap on.
    if (Math.floor(red.laps) !== Math.floor(blue.laps) || red.laps % 1 > 0.4) continue;
    expect(red.laps > blue.laps ? "red" : "blue", `${ms} ms`).toBe(words);
    said.add(words);
  }
  expect([...said].sort()).toEqual(["blue", "red"]);
});

test("the drones wait on their stands until the tone, and never fly backwards", () => {
  let before = [0, 0, 0, 0];
  for (let ms = 0; sampleAt(ms, COURSE); ms += 50) {
    const drones = dronesAt(ms);
    if (sampleAt(ms, COURSE).moment === "countdown") expect(drones.every(({ launched }) => launched === 0)).toBe(true);
    const far = drones.map((drone, idx) => (drone ? drone.launched + drone.laps : before[idx]));
    far.forEach((now, idx) => expect(now).toBeGreaterThanOrEqual(before[idx]));
    before = far;
  }
});
