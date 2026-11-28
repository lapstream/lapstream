import { describe, expect, test } from "vitest";
import { barFraction, lapFraction, stepMarker } from "../lib/trackMotion";

// Marker motion for the live track graphics: the server's parameters and the clock, followed
// frame by frame (see docs/track-map-calculations.md).

const LAP = 30000;
// Lap 3 of a race: two laps done, the second from 10s to 40s.
const lap3 = { completedLaps: 2, lapStartAtMs: 40000, previousLapStartAtMs: 10000, estimateMs: LAP, totalLaps: 5 };

// Steps a marker frame by frame from `fromMs` to `toMs`; `params` may be a function of time,
// for a feed that changes along the way. Returns the last result and every position drawn.
function run(params, fromMs, toMs, { fps = 60, trailMs = 0, bounds = null, was = null } = {}) {
  const dt = 1000 / fps;
  const track = { trailMs, bounds };
  let marker = was ?? stepMarker(null, typeof params === "function" ? params(fromMs) : params, fromMs, 0, track);
  const drawn = [marker.position];
  for (let t = fromMs + dt; t <= toMs + 1e-9; t += dt) {
    marker = stepMarker(marker, typeof params === "function" ? params(t) : params, t, dt, track);
    drawn.push(marker.position);
  }
  return { marker, drawn };
}

describe("stepMarker", () => {
  test("runs at the predicted pace through the lap", () => {
    expect(run(lap3, 40000, 55000).marker.position).toBeCloseTo(2.5, 3);
    expect(run(lap3, 40000, 40000 + 0.9 * LAP).marker.position).toBeCloseTo(2.9, 3);
  });

  test("never crosses a line the timing has not confirmed, and greys while it waits", () => {
    const { marker } = run(lap3, 40000, 40000 + 3 * LAP);
    expect(marker.position).toBeLessThan(3);
    expect(marker.position).toBeGreaterThan(2.99);
    expect(marker.ghost).toBe(true);
    expect(run(lap3, 40000, 40000 + 0.9 * LAP).marker.ghost).toBe(false);
  });

  test("a confirmed crossing is caught up on gently, never jumped to", () => {
    // The pilot crosses at 35s rather than 30s, and the timing says so at once.
    const feed = (t) => (t < 75000 ? lap3 : { ...lap3, completedLaps: 3, lapStartAtMs: 75000, previousLapStartAtMs: 40000 });
    const { drawn } = run(feed, 40000, 85000);
    // As a multiple of lap pace: laps per frame, at 60 frames a second, against laps per second.
    const fastest = Math.max(...drawn.slice(1).map((p, i) => ((p - drawn[i]) * 60 * LAP) / 1000));
    expect(fastest).toBeLessThan(2);
    expect(drawn.findIndex((p) => p >= 3)).toBeGreaterThan(0);
  });

  test("falls behind toward the line by the trail, and is back with the pilot mid-lap", () => {
    // Confirmed the instant the pilot crosses at 70s, so only the trail delays the marker.
    const feed = (t) =>
      t < 70000 ? lap3 : { ...lap3, completedLaps: 3, lapStartAtMs: 70000, previousLapStartAtMs: 40000 };
    const { drawn } = run(feed, 40000, 85000, { trailMs: 2000 });
    const crossedAt = 40000 + (drawn.findIndex((p) => p >= 3) * 1000) / 60;
    expect(crossedAt - 70000).toBeGreaterThan(1500);
    expect(crossedAt - 70000).toBeLessThan(2500);
    expect(run(feed, 40000, 85000).marker.position).toBeCloseTo(drawn[drawn.length - 1], 2);
  });

  test("follows a frame rate, not a frame count", () => {
    const slow = run(lap3, 40000, 52000, { fps: 30, trailMs: 2000 }).marker.position;
    const fast = run(lap3, 40000, 52000, { fps: 144, trailMs: 2000 }).marker.position;
    expect(slow).toBeCloseTo(fast, 3);
  });

  test("never moves backwards for a correction, but starts again for a new race", () => {
    const ahead = { position: 2.6, trail: 0 };
    expect(stepMarker(ahead, lap3, 45000, 16).position).toBe(2.6);
    const newRace = { completedLaps: 0, lapStartAtMs: 45000, estimateMs: LAP };
    expect(stepMarker(ahead, newRace, 45000, 16).position).toBe(0);
  });

  test("opens where the pilot is, so an overlay reloaded mid-race carries on", () => {
    expect(stepMarker(null, lap3, 55000, 0).position).toBeCloseTo(2.5, 6);
  });

  test("a pilot not away yet is pinned to the start, and stale or not away is ghosted", () => {
    expect(stepMarker({ position: 0.3, trail: 0 }, { ...lap3, awaitingStart: true }, 55000, 16)).toEqual({
      position: 0,
      trail: 0,
      ghost: true,
    });
    expect(stepMarker(null, { ...lap3, stale: true }, 55000, 0).ghost).toBe(true);
  });

  test("a finisher runs home to the line and stops there", () => {
    const done = { completedLaps: 5, lapStartAtMs: 160000, previousLapStartAtMs: 130000, estimateMs: LAP, finished: true, totalLaps: 5 };
    expect(run(done, 158000, 170000, { was: { position: 4.9, trail: 2000 }, trailMs: 2000 }).marker.position).toBe(5);
  });

  test("with no estimate a marker holds at its last line rather than drift", () => {
    expect(run({ ...lap3, estimateMs: null }, 40000, 55000).marker.position).toBe(2);
    expect(stepMarker(null, { ...lap3, lapStartAtMs: null }, 55000, 0).position).toBe(2);
  });
});

// A track whose markers move sector by sector: two sector timers, a fifth and three-fifths of the way round,
// and a pilot who laps in exactly 6s, 12s and 12s, so they cover distance at a steady pace.
const SECTORS = [6000, 12000, 12000];
const BOUNDS = [0, 0.2, 0.6, 1];

// The feed for that pilot from a start at 0, each crossing reported `delayMs` after it happens,
// with `extra` on top. Crossings stop after `laps` laps, if given.
function crossingsFeed(delayMs = 0, { laps = Infinity, extra = {} } = {}) {
  return (t) => {
    const crossings = [{ atMs: 0, laps: 0, point: 0 }];
    let at = 0;
    for (let lap = 0; lap < laps; lap++) {
      for (let g = 0; g < SECTORS.length; g++) {
        at += SECTORS[g];
        if (at + delayMs > t) return { recentCrossings: crossings.slice(-4), sectorEstimatesMs: SECTORS, estimateMs: 30000, ...extra };
        crossings.push(g === SECTORS.length - 1 ? { atMs: at, laps: lap + 1, point: 0 } : { atMs: at, laps: lap, point: g + 1 });
      }
    }
    return { recentCrossings: crossings.slice(-4), sectorEstimatesMs: SECTORS, estimateMs: 30000, ...extra };
  };
}

// The marker's fastest and slowest, as multiples of lap pace, over the frames drawn.
function speedRange(drawn) {
  const speeds = drawn.slice(1).map((p, i) => ((p - drawn[i]) * 60 * 30000) / 1000);
  return { fastest: Math.max(...speeds), slowest: Math.min(...speeds) };
}

describe("stepMarker, sector by sector", () => {
  test("keeps to the pilot through sectors of different lengths", () => {
    // At 21s the pilot is 3s into the 12s third sector: 0.6 + 0.4 / 4.
    expect(run(crossingsFeed(), 0, 21000, { bounds: BOUNDS }).marker.position).toBeCloseTo(0.7, 2);
  });

  test("never passes a sector timer the timing has not confirmed, and greys while it waits", () => {
    const { marker } = run(crossingsFeed(0, { laps: 0 }), 0, 20000, { bounds: BOUNDS });
    expect(marker.position).toBeLessThan(0.2);
    expect(marker.position).toBeGreaterThan(0.199);
    expect(marker.ghost).toBe(true);
  });

  test("runs the whole trail behind the pilot all the way round, not only into the line", () => {
    // At 15s, 2s behind is 13s: 7s into the second sector.
    const { marker } = run(crossingsFeed(), 0, 15000, { bounds: BOUNDS, trailMs: 2000 });
    expect(marker.position).toBeCloseTo(0.2 + (7 / 12) * 0.4, 2);
  });

  test("with an outside timing system's delay inside the trail, it goes through every sector timer smoothly and in colour", () => {
    const feed = crossingsFeed(1700);
    const dt = 1000 / 60;
    let marker = stepMarker(null, feed(0), 0, 0, { trailMs: 2000, bounds: BOUNDS });
    const drawn = [marker.position];
    let ghosted = false;
    for (let t = dt; t <= 62000; t += dt) {
      marker = stepMarker(marker, feed(t), t, dt, { trailMs: 2000, bounds: BOUNDS });
      drawn.push(marker.position);
      if (t > 3000) ghosted ||= marker.ghost;
    }
    const { fastest, slowest } = speedRange(drawn.slice(Math.round(3000 / dt)));
    expect(fastest).toBeLessThan(1.5);
    expect(slowest).toBeGreaterThan(0.5);
    expect(ghosted).toBe(false);
  });

  test("a finisher stops at the line, whatever timing points they pass on the way in to land", () => {
    const feed = crossingsFeed(0, { laps: 2, extra: { finished: true, totalLaps: 1 } });
    expect(run(feed, 0, 50000, { bounds: BOUNDS }).marker.position).toBe(1);
  });

  test("with no crossings to move from, a marker holds at its laps", () => {
    const p = { recentCrossings: null, completedLaps: 2, sectorEstimatesMs: SECTORS };
    expect(run(p, 0, 5000, { bounds: BOUNDS }).marker.position).toBe(2);
  });
});

describe("barFraction", () => {
  test("a position in laps across the whole bar, clamped to it", () => {
    expect(barFraction(2.5, 5)).toBe(0.5);
    expect(barFraction(6, 5)).toBe(1);
    expect(barFraction(-1, 5)).toBe(0);
  });

  test("no bar without a lap count", () => {
    expect(barFraction(2, 0)).toBe(0);
    expect(barFraction(2, null)).toBe(0);
  });
});

describe("lapFraction", () => {
  test("how far round the current lap, starting again at each line", () => {
    expect(lapFraction(36.25, false)).toBe(0.25);
    expect(lapFraction(37, false)).toBe(0);
    expect(lapFraction(0, false)).toBe(0);
  });

  test("a finished pilot stays at the far end", () => {
    expect(lapFraction(80, true)).toBe(1);
  });
});
