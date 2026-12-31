import { describe, expect, it } from "vitest";
import { flownAt, sliderOf, stepped } from "../lib/thresholds";

const LAPRF = { defaultThreshold: 800, lowest: 400, highest: 10_000 };
// An FPVGate's, whose numbers are small and whose range isn't a whole number of steps.
const FPVGATE = { defaultThreshold: 60, lowest: 47, highest: 255 };

describe("a pilot's threshold as − and + move it", () => {
  it("stops on the default on the way past, from either side", () => {
    expect(stepped(777, 1, 50, LAPRF)).toBe(800);
    expect(stepped(823, -1, 50, LAPRF)).toBe(800);
    expect(stepped(800, 1, 50, LAPRF)).toBe(850);
  });

  it("goes no further than its range", () => {
    expect(stepped(410, -1, 50, LAPRF)).toBe(400);
    expect(stepped(254, 1, 5, FPVGATE)).toBe(255);
  });
});

describe("the slider", () => {
  it("lands on the default, in its middle, and stays in the range", () => {
    for (const [own, step] of [[LAPRF, 50], [FPVGATE, 5], [{ ...FPVGATE, defaultThreshold: 63 }, 20]]) {
      const slider = sliderOf(own.defaultThreshold, step, own);
      expect((own.defaultThreshold - slider.min) % slider.step).toBe(0);
      expect(own.defaultThreshold - slider.min).toBe(slider.max - own.defaultThreshold);
      expect(slider.min).toBeGreaterThanOrEqual(own.lowest);
    }
  });

  it("reaches a threshold far above the default", () => {
    expect(sliderOf(3000, 50, LAPRF).max).toBe(3000);
  });
});

describe("the thresholds a race was flown at", () => {
  const tried = [700, 800, 800, 650].map((value, idx) => ({ atMs: idx * 10, value }));

  it("start from the one in force at the tone, each once in a row", () => {
    expect(flownAt(tried, 15)).toEqual([800, 650]);
    expect(flownAt(tried, 5)).toEqual([700, 800, 650]);
  });

  it("are the last one while there has been no tone", () => {
    expect(flownAt(tried, null)).toEqual([650]);
  });
});
