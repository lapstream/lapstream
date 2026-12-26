import { describe, expect, test } from "vitest";
import { fitOutline, inCourseOrder, nearestOnOutline, outlinePath, outlinePieces, pointAlong, spotOnOutline, trackOutline } from "../lib/trackPath";

// The track map's line: a smooth closed curve through the traced points (see
// docs/track-map-calculations.md, "The graphics").

// A square loop, traced clockwise on screen from the bottom-left corner.
const SQUARE = [
  [0.2, 0.8],
  [0.2, 0.2],
  [0.8, 0.2],
  [0.8, 0.8],
];
const close = (a, b) => expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(1e-9);

describe("trackOutline", () => {
  test("passes through every point, in order, and closes back on the first", () => {
    const outline = trackOutline(SQUARE, 1);
    SQUARE.forEach((point, i) => close(outline.samples[i * 24], point));
    close(outline.samples.at(-1), SQUARE[0]);
    expect(outline.spans[24]).toBe(1);
  });

  test("works in the drawing area's shape: x stretched by its aspect", () => {
    const outline = trackOutline(SQUARE, 2);
    close(outline.samples[24 * 2], [1.6, 0.2]);
  });

  test("is no loop with fewer than three points", () => {
    expect(trackOutline(SQUARE.slice(0, 2), 1)).toBeNull();
    expect(trackOutline(null, 1)).toBeNull();
  });

  test("survives two points traced on top of each other", () => {
    const outline = trackOutline([SQUARE[0], SQUARE[0], ...SQUARE.slice(1)], 1);
    expect(Number.isFinite(outline.total)).toBe(true);
  });
});

describe("pointAlong", () => {
  const outline = trackOutline(SQUARE, 1);

  test("starts on the first point, heading for the second, and wraps at a lap", () => {
    const start = pointAlong(outline, 0);
    close([start.x, start.y], SQUARE[0]);
    // Half way up the first side, heading up the screen to the second point: -90 degrees.
    // The direction of the sample-to-sample step it falls on, so within a degree or two.
    expect(pointAlong(outline, 0.125).angle).toBeCloseTo(-Math.PI / 2, 1);
    const lap = pointAlong(outline, 1.25);
    const quarter = pointAlong(outline, 0.25);
    close([lap.x, lap.y], [quarter.x, quarter.y]);
  });

  test("half way round a symmetric loop is opposite the start", () => {
    const half = pointAlong(outline, 0.5);
    close([half.x, half.y], SQUARE[2]);
  });
});

describe("fitOutline", () => {
  const outline = trackOutline(SQUARE, 1);
  const extent = (toPx) => {
    const px = outline.samples.map(toPx);
    const [xs, ys] = [px.map(([x]) => x), px.map(([, y]) => y)];
    return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
  };

  test("fits the loop inside the box with the padding clear, centred", () => {
    const fitted = extent(fitOutline(outline, 1000, 500, { top: 50, right: 50, bottom: 50, left: 50 }));
    expect(fitted.top).toBeCloseTo(50, 6);
    expect(fitted.bottom).toBeCloseTo(450, 6);
    expect((fitted.left + fitted.right) / 2).toBeCloseTo(500, 6);
  });

  test("keeps a point drawn bigger than the line clear of the edges, padding only its side", () => {
    // The square's first point is its bottom-left corner, 50px from the edges once fitted.
    const pad = { top: 50, right: 50, bottom: 50, left: 50 };
    const toPx = fitOutline(outline, 1000, 1000, pad, [{ at: SQUARE[0], radius: 120 }]);
    const [x, y] = toPx(SQUARE[0]);
    expect(x).toBeGreaterThanOrEqual(119.5);
    expect(1000 - y).toBeGreaterThanOrEqual(119.5);
    // The top-right corner keeps its own side's padding.
    const fitted = extent(toPx);
    expect(fitted.top).toBeCloseTo(50, 0);
    // A point already clear changes nothing.
    expect(extent(fitOutline(outline, 1000, 1000, pad, [{ at: SQUARE[0], radius: 10 }]))).toEqual(extent(fitOutline(outline, 1000, 1000, pad)));
  });

  test("keeps each side's own padding clear, centring in the room left over", () => {
    const fitted = extent(fitOutline(outline, 1000, 1000, { top: 20, right: 400, bottom: 20, left: 0 }));
    expect(fitted.right - fitted.left).toBeCloseTo(600, 6);
    expect(fitted.left).toBeCloseTo(0, 6);
    expect(fitted.top).toBeCloseTo(200, 6);
  });
});

test("outlinePath draws every sample and closes", () => {
  const outline = trackOutline(SQUARE, 1);
  const d = outlinePath(outline, ([x, y]) => [x * 100, y * 100]);
  expect(d.startsWith("M20.0 80.0L")).toBe(true);
  expect(d.endsWith("Z")).toBe(true);
});

test("outlinePieces cuts the loop into equal pieces that meet end to end", () => {
  const outline = trackOutline(SQUARE, 1);
  const pieces = outlinePieces(outline, ([x, y]) => [x * 100, y * 100], 8);
  expect(pieces.map((piece) => piece.fraction)).toEqual([1, 3, 5, 7, 9, 11, 13, 15].map((n) => n / 16));
  const ends = pieces.map(({ d }) => {
    const points = d.slice(1).split("L").map((point) => point.split(" ").map(Number));
    return { first: points[0], last: points.at(-1), count: points.length };
  });
  expect(ends[0].first).toEqual([20, 80]);
  ends.forEach((piece, i) => {
    expect(piece.count).toBeGreaterThan(2);
    expect(piece.last).toEqual(ends[(i + 1) % ends.length].first);
  });
});

describe("nearestOnOutline", () => {
  const outline = trackOutline(SQUARE, 1);

  test("finds the stretch of line a click landed on", () => {
    expect(nearestOnOutline(outline, [0.5, 0.21]).span).toBe(1);
    expect(nearestOnOutline(outline, [0.21, 0.5]).span).toBe(0);
    expect(nearestOnOutline(outline, [0.5, 0.79]).span).toBe(3);
  });

  test("lands on the line, with how far round it is and which way it runs", () => {
    // Off the middle of the square's top side, which it crosses heading right.
    const near = nearestOnOutline(outline, [0.5, 0.1]);
    const along = pointAlong(outline, near.fraction);
    close([near.x, near.y], [along.x, along.y]);
    expect(near.fraction).toBeCloseTo(0.375, 2);
    expect(near.angle).toBeCloseTo(0, 1);
  });
});

test("spotOnOutline puts a timing point placed on the drawing area onto the line, in the area's shape", () => {
  const outline = trackOutline(SQUARE, 2);
  const spot = spotOnOutline(outline, [0.5, 0.1]);
  expect(spot.x).toBeCloseTo(1, 2);
  // Twice as wide, the top side is twice the left: its middle is a third of the way round.
  expect(spot.fraction).toBeCloseTo(1 / 3, 1);
});

test("timing points are in the order the line comes to them, not the order they were placed", () => {
  const outline = trackOutline(SQUARE, 1);
  const placed = [{ id: "right", at: [0.8, 0.5] }, { id: "left", at: [0.2, 0.5] }, { id: "top", at: [0.5, 0.2] }];
  expect(inCourseOrder(outline, placed).map(({ id }) => id)).toEqual(["left", "top", "right"]);
});
