import { describe, expect, it } from "vitest";
import { clampView, formatRaceTime, formatSpan, laneHeight, levelY, liveView, signalPaths, ticksOf, zoomView } from "../lib/raceTimeline";
import { createSignalStore } from "../lib/signalStore";

const TONE = 1_000_000;
// A lane's plot, on a LapRF's signal scale.
const SCALE = { top: 26, plot: 82, signal: { lowest: 700, highest: 2900 } };

describe("the lanes' height", () => {
  it("is the mock-up's with room, shrinks to fit, and past 80 px the lanes scroll", () => {
    expect(laneHeight(4, 1000)).toEqual({ height: 134, scrolls: false });
    expect(laneHeight(4, 430)).toEqual({ height: 103, scrolls: false });
    expect(laneHeight(8, 430)).toEqual({ height: 80, scrolls: true });
  });
});

describe("race times", () => {
  it("count from the tone, with a minus before it", () => {
    expect(formatRaceTime(65_300)).toBe("1:05.3");
    expect(formatRaceTime(-4_000, 0)).toBe("−0:04");
    expect(formatRaceTime(0, 0)).toBe("0:00");
    expect(formatRaceTime(46_213, 3)).toBe("0:46.213");
    expect(formatSpan(31_250)).toBe("31.25");
    expect(formatSpan(62_500)).toBe("1:02.50");
  });
});

describe("the view", () => {
  it("follows the race live: a minute from the tone, growing to two and a half, then scrolling", () => {
    const at = (nowMs, endAtMs = null) => liveView({ toneAtMs: TONE, endAtMs, nowMs });
    expect(at(TONE + 10_000)).toEqual([TONE - 5000, TONE + 60_000]);
    expect(at(TONE + 100_000)).toEqual([TONE - 5000, TONE + 105_000]);
    expect(at(TONE + 200_000)).toEqual([TONE + 55_000, TONE + 205_000]);
    expect(at(TONE + 200_000, TONE + 150_000)).toEqual([TONE - 3000, TONE + 153_000]);
    expect(liveView({ toneAtMs: null, endAtMs: null, nowMs: TONE })).toEqual([TONE - 15_000, TONE + 600]);
  });

  it("zooms about a moment and stays inside the race", () => {
    const extent = [TONE - 15_000, TONE + 120_000];
    expect(zoomView([TONE, TONE + 100_000], 0.5, TONE + 50_000, extent)).toEqual([TONE + 25_000, TONE + 75_000]);
    expect(clampView([TONE - 60_000, TONE], extent)).toEqual([TONE - 15_000, TONE + 45_000]);
    expect(clampView([TONE, TONE + 500], extent)).toEqual([TONE, TONE + 2000]);
  });

  it("ticks far enough apart to label, counted from the tone", () => {
    const ticks = ticksOf([TONE - 5000, TONE + 55_000], 1200, TONE);
    expect(ticks.map((tick) => tick.label)).toEqual(["−0:05", "0:00", "0:05", "0:10", "0:15", "0:20", "0:25", "0:30", "0:35", "0:40", "0:45", "0:50", "0:55"]);
    expect(ticks[1].x).toBeCloseTo(100);
    expect(ticksOf([TONE - 5000, TONE + 55_000], 1000, TONE).map((tick) => tick.label)).toEqual(["0:00", "0:10", "0:20", "0:30", "0:40", "0:50"]);
  });
});

describe("the signal", () => {
  // Readings every 50 ms on timer slot 1 at 900, with one reading of 2500 (a pass) and a gap, and
  // on timer slot 2 at 1000.
  function store() {
    const signal = createSignalStore();
    const readings = [];
    for (let atMs = TONE; atMs < TONE + 60_000; atMs += 50) {
      if (atMs > TONE + 40_000 && atMs < TONE + 45_000) continue;
      readings.push([atMs, atMs === TONE + 20_000 ? 2500 : 900, 1000]);
    }
    signal.add(readings);
    return signal;
  }

  it("keeps readings in order, leaving out the overlap between the history and the live stream", () => {
    const signal = store();
    const size = signal.size;
    signal.add([[TONE + 59_950, 1, 1], [TONE + 60_000, 901, 1001]]);
    expect(signal.size).toBe(size + 1);
    expect(signal.levelAt(signal.indexAt(TONE + 60_000), 0)).toBe(901);
    expect(signal.since(TONE + 59_900).map((reading) => reading[0])).toEqual([TONE + 59_950, TONE + 60_000]);
  });

  it("keeps a pass's peak when many readings share a pixel, and breaks the line at a gap", () => {
    const paths = signalPaths(store(), 0, [TONE, TONE + 60_000], 300, SCALE);
    const peakY = levelY(2500, SCALE).toFixed(1);
    expect(paths.line).toContain(`,${peakY}`);
    expect(paths.line.match(/M/g)).toHaveLength(2);
  });

  it("breaks the line where one timer slot has no level, zoomed in or out, and draws the others through it", () => {
    const signal = createSignalStore();
    signal.add(Array.from({ length: 600 }, (_, idx) => [TONE + idx * 100, idx > 200 && idx < 300 ? null : 900, 1000]));
    for (const view of [[TONE, TONE + 60_000], [TONE + 18_000, TONE + 32_000]]) {
      const linesOf = (column) => signalPaths(signal, column, view, 300, SCALE).line;
      expect(linesOf(0).match(/M/g)).toHaveLength(2);
      expect(linesOf(0)).not.toContain("NaN");
      expect(linesOf(1).match(/M/g)).toHaveLength(1);
    }
    expect(signalPaths(signal, 0, [TONE + 22_000, TONE + 28_000], 300, SCALE)).toBeNull();
  });

  it("draws nothing where there are no readings", () => {
    expect(signalPaths(store(), 0, [TONE + 41_000, TONE + 44_000], 300, SCALE)).toBeNull();
  });
});
