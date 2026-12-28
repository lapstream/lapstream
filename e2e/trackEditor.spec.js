// The Track page: tracing an event's track over its layout image, and its Preview
// (docs/track-map-calculations.md, "The graphics").
//
// The track's routes are answered here, not by the dev server, so nothing is written to the
// database it runs on; every save the page makes is caught and checked instead. Each test
// writes a PNG to .screenshots/track-editor/.
const { test, expect } = require("@playwright/test");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");
const { shoot } = require("./fixtures/shoot");

const EVENT = { id: 7, name: "British Championships 2026", isActive: 1 };
const ASPECT = 1.6;
// A loop round the layout below, in race order from the start/finish, and its timing points.
const LOOP = [
  [0.5, 0.82], [0.28, 0.84], [0.12, 0.7], [0.14, 0.4], [0.3, 0.22], [0.52, 0.18], [0.66, 0.3],
  [0.6, 0.46], [0.74, 0.56], [0.88, 0.5], [0.9, 0.72], [0.74, 0.84],
];
const TIMING_POINTS = [{ id: "a", at: [0.13, 0.55] }, { id: "b", at: [0.6, 0.24] }, { id: "c", at: [0.9, 0.62] }];

// A layout drawing like one an organiser lays a track out from: the field, the racing line as
// a wide grey ribbon, gates across it and flags beside it.
function layoutSvg() {
  const [w, h] = [1600, 1000];
  const pts = LOOP.map(([x, y]) => `${x * w},${y * h}`).join(" ");
  const gates = LOOP.filter((_, i) => i % 3 === 1)
    .map(([x, y]) => `<rect x="${x * w - 30}" y="${y * h - 30}" width="60" height="60" fill="none" stroke="#f97316" stroke-width="6"/>`)
    .join("");
  const flags = LOOP.filter((_, i) => i % 3 === 2)
    .map(([x, y]) => `<circle cx="${x * w + 50}" cy="${y * h}" r="12" fill="#facc15"/>`)
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <rect width="${w}" height="${h}" fill="#3f6f3a"/>
    <polygon points="${pts}" fill="none" stroke="#9ca3af" stroke-width="70" stroke-linejoin="round"/>
    ${gates}${flags}
    <text x="40" y="70" font-family="sans-serif" font-size="40" fill="#ffffff">Track layout v3</text>
  </svg>`;
}

// Answers the page's event list with `event` and its track routes from `state`, which starts as
// `track` and takes every save.
async function serveTrack(page, track, event = EVENT) {
  const state = { ...track, saves: [] };
  await page.route("**/api/events", (route) => route.fulfill({ json: { data: [event], error: null } }));
  await page.route(`**/api/events/${EVENT.id}/track`, async (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON();
      Object.assign(state, { points: body.points, timingPoints: body.timingPoints });
      state.saves.push(body);
    }
    const { points, timingPoints, aspect, layout, timedPoints = [] } = state;
    await route.fulfill({ json: { data: { points, timingPoints, aspect, layout, timedPoints }, error: null } });
  });
  await page.route(`**/api/events/${EVENT.id}/track/layout*`, (route) =>
    route.fulfill({ contentType: "image/svg+xml", body: layoutSvg() })
  );
  return state;
}

// Opens the page and waits for its canvas.
async function open(page) {
  await page.goto(`/track/${EVENT.id}`);
  await expect(page.getByRole("heading", { name: EVENT.name })).toBeVisible({ timeout: 15_000 });
  return page.locator("svg.touch-none");
}

// A point on the canvas, as fractions of it, in page px.
async function at(canvas, [fx, fy]) {
  const box = await canvas.boundingBox();
  return [box.x + fx * box.width, box.y + fy * box.height];
}

const numbers = (page) => page.locator("svg.touch-none text").filter({ hasNotText: "S/F" }).allTextContents();

// The point on the drawn line nearest `target` (fractions of the canvas), in page px: a click
// meant for the line has to land on it, and the curve is not where the points' straight line is.
// Waits for the line first: under load the editor draws it after the test reaches here.
async function onLine(page, target) {
  await page.locator("svg.touch-none path[data-role=line]").waitFor();
  return page.evaluate(([tx, ty]) => {
    const svg = document.querySelector("svg.touch-none");
    const line = svg.querySelector("path[data-role=line]");
    const box = svg.getBoundingClientRect();
    const [x, y] = [tx * box.width, ty * box.height];
    const length = line.getTotalLength();
    let best = null;
    for (let s = 0; s <= length; s += 1) {
      const p = line.getPointAtLength(s);
      const d = Math.hypot(p.x - x, p.y - y);
      if (!best || d < best.d) best = { d, x: p.x, y: p.y };
    }
    return [box.left + best.x, box.top + best.y];
  }, target);
}

test.beforeEach(({ page }) => signInAsAdmin(page));

test("tracing: click to add, drag to move, click the line to insert, Delete and Undo", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const state = await serveTrack(page, { points: [], timingPoints: [], aspect: null, layout: false });
  const canvas = await open(page);

  // Four clicks make a loop, saved once they stop.
  const square = [[0.2, 0.8], [0.2, 0.2], [0.8, 0.2], [0.8, 0.8]];
  for (const point of square) await page.mouse.click(...(await at(canvas, point)));
  await expect(page.getByText("4 points · Saved")).toBeVisible();
  const saved = state.saves.at(-1);
  expect(saved.aspect).toBeCloseTo(16 / 9, 6);
  saved.points.forEach((p, i) => {
    expect(p[0]).toBeCloseTo(square[i][0], 2);
    expect(p[1]).toBeCloseTo(square[i][1], 2);
  });
  await expect(page.getByText("S/F")).toBeVisible();

  // Drag point 2 inwards.
  await page.mouse.move(...(await at(canvas, [0.2, 0.2])));
  await page.mouse.down();
  await page.mouse.move(...(await at(canvas, [0.3, 0.3])), { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => state.points[1][0]).toBeCloseTo(0.3, 2);

  // A click on the line between points 3 and 4 puts a point there, as the new point 4; the old
  // point 4 becomes 5.
  await page.mouse.click(...(await onLine(page, [0.8, 0.5])));
  await expect.poll(() => state.points.length).toBe(5);
  expect(state.points[3][1]).toBeCloseTo(0.5, 1);
  expect(state.points[4]).toEqual(square[3].map((v) => expect.closeTo(v, 2)));
  expect(await numbers(page)).toEqual(["1", "2", "3", "4", "5"]);

  // It is selected, so Delete takes it out again, and Ctrl+Z puts it back.
  await page.keyboard.press("Delete");
  await expect.poll(() => state.points.length).toBe(4);
  await page.keyboard.press("Control+z");
  await expect.poll(() => state.points.length).toBe(5);
  await shoot(page, "track-editor/grid");
  expect(errors).toEqual([]);
});

// An edit saves the whole trace, so one made before the saved track is there would replace it.
test("the track cannot be edited until the saved one has loaded", async ({ page }) => {
  await serveTrack(page, { points: LOOP, timingPoints: [], aspect: ASPECT, layout: false });
  let answer;
  const asked = new Promise((resolve) => (answer = resolve));
  await page.route(`**/api/events/${EVENT.id}/track`, async (route) => {
    await asked;
    await route.fallback();
  });
  const canvas = await open(page);
  await expect(page.getByText("Loading…")).toBeVisible();
  await expect(canvas).toHaveCount(0);
  answer();
  await expect(page.getByText(`${LOOP.length} points · Saved`)).toBeVisible();

  await page.route(`**/api/events/${EVENT.id}/track`, (route) => route.fulfill({ status: 500, json: { data: null, error: "No" } }));
  await open(page);
  await expect(page.getByText("The track map could not be loaded.")).toBeVisible();
  await expect(canvas).toHaveCount(0);
});

test("timing points: click the line to add one on it, Delete removes it, Undo brings it back", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const state = await serveTrack(page, { points: LOOP, timingPoints: [], aspect: ASPECT, layout: true });
  await open(page);
  await page.getByRole("button", { name: "Timing points" }).click();

  // A click on a point does nothing with the timing point tool on: the point stays put.
  await page.mouse.click(...(await onLine(page, LOOP[3])));
  await expect.poll(() => state.timingPoints.length).toBe(1);
  expect(state.points).toEqual(LOOP);
  // It sits on the line, not where the pointer happened to be.
  const [{ id, at: placed }] = state.timingPoints;
  const onCurve = await onLine(page, placed);
  const box = await page.locator("svg.touch-none").boundingBox();
  expect(Math.abs(box.x + placed[0] * box.width - onCurve[0])).toBeLessThan(2);
  expect(Math.abs(box.y + placed[1] * box.height - onCurve[1])).toBeLessThan(2);

  await page.keyboard.press("Delete");
  await expect.poll(() => state.timingPoints.length).toBe(0);
  await page.keyboard.press("Control+z");
  // The same point: the timers and the races there name it by its id.
  await expect.poll(() => state.timingPoints).toEqual([{ id, at: placed }]);
  expect(state.points).toEqual(LOOP);
  expect(errors).toEqual([]);
});

test("Remove takes out the point or timing point selected, and waits for one of the tool in use", async ({ page }) => {
  const state = await serveTrack(page, { points: LOOP, timingPoints: TIMING_POINTS, aspect: ASPECT, layout: false });
  const canvas = await open(page);
  const remove = page.getByRole("button", { name: /^Remove/ });
  await expect(remove).toHaveText("Remove point");
  await expect(remove).toBeDisabled();

  await page.mouse.click(...(await at(canvas, LOOP[2])));
  await expect(remove).toHaveText("Remove point 3");
  await page.getByRole("button", { name: "Timing points" }).click();
  await expect(remove).toHaveText("Remove timing point");
  await expect(remove, "the point selected isn't one of this tool's").toBeDisabled();

  await page.mouse.click(...(await onLine(page, TIMING_POINTS[1].at)));
  await expect(remove).toHaveText("Remove timing point 2");
  await remove.click();
  await expect.poll(() => state.timingPoints.map(({ id }) => id)).toEqual(TIMING_POINTS.filter((_, idx) => idx !== 1).map(({ id }) => id));
  await expect(remove).toBeDisabled();
  // From the keyboard, with the button just clicked now off.
  await page.keyboard.press("Control+z");
  await expect.poll(() => state.timingPoints.map(({ id }) => id)).toEqual(TIMING_POINTS.map(({ id }) => id));
  expect(state.points).toEqual(LOOP);
});

test("timing points are saved in the order the lap meets them, one dragged past another too", async ({ page }) => {
  const state = await serveTrack(page, { points: LOOP, timingPoints: [], aspect: ASPECT, layout: false });
  const canvas = await open(page);
  await page.getByRole("button", { name: "Timing points" }).click();
  const [early, middle, late] = TIMING_POINTS.map((point) => point.at);

  await page.mouse.click(...(await onLine(page, late)));
  await page.mouse.click(...(await onLine(page, early)));
  await expect.poll(() => state.timingPoints.length).toBe(2);
  const [first, second] = state.timingPoints;
  expect(first.at[0], "the one placed second is earlier in the lap").toBeLessThan(second.at[0]);
  await expect(canvas.locator("text").filter({ hasText: /^\d$/ })).toHaveText(["1", "2"]);

  // The earlier one dragged to beyond the other changes places with it, and stays itself.
  await page.mouse.move(...(await onLine(page, middle)));
  await page.mouse.move(...(await onLine(page, second.at)));
  await page.mouse.down();
  await page.mouse.move(...(await onLine(page, LOOP[2])), { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => state.timingPoints.map(({ id }) => id)).toEqual([second.id, first.id]);
});

test("dragging a timing point races have been timed at asks whether the timer has moved too", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const [first, second, third] = TIMING_POINTS;
  const state = await serveTrack(page, { points: LOOP, timingPoints: TIMING_POINTS, aspect: ASPECT, layout: true, timedPoints: ["b"] });
  await open(page);
  await page.getByRole("button", { name: "Timing points" }).click();
  const drag = async (id, to) => {
    const box = await page.locator(`[data-timing-point="${id}"]`).boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(...(await onLine(page, to)), { steps: 5 });
    await page.mouse.up();
  };
  const question = page.getByRole("dialog");
  const where = () => state.saves.at(-1).timingPoints.map(({ id, at: spot }) => [id, spot]);
  const placeOf = (id) => page.locator(`[data-timing-point="${id}"]`).getAttribute("cx");

  await drag("a", LOOP[3]);
  await expect.poll(() => state.saves.length, "one no race was timed at moves freely").toBe(1);
  await expect(question).toHaveCount(0);

  // Closed without an answer, it goes back.
  const before = await placeOf("b");
  await drag("b", LOOP[6]);
  await expect(question).toContainText("Has the timer moved on the track as well?");
  await expect(question).toContainText("point 2");
  await shoot(page, "track-editor/moved-timer");
  expect(state.saves.length, "nothing is saved until it is answered").toBe(1);
  await question.getByRole("button", { name: "Close" }).click();
  await expect.poll(() => placeOf("b")).toBe(before);

  await drag("b", LOOP[6]);
  await question.getByRole("button", { name: "No, only the drawing" }).click();
  await expect.poll(() => where()[1]).not.toEqual([second.id, second.at]);
  expect(where()[1][0], "the same place, drawn right").toBe("b");

  await drag("b", LOOP[5]);
  await question.getByRole("button", { name: "Yes, the timer has moved" }).click();
  await expect.poll(() => where()[1][0], "a new place, the timer there still found by its first part").toMatch(/^b-\w+$/);
  expect([where()[0][0], where()[2]]).toEqual([first.id, [third.id, third.at]]);

  await page.keyboard.press("Control+z");
  await expect.poll(() => where()[1][0], "undone, it is the place it was, with its records").toBe("b");
  expect(errors).toEqual([]);
});

test("a traced track over its layout, and its Preview with a lap run", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await serveTrack(page, { points: LOOP, timingPoints: TIMING_POINTS, aspect: ASPECT, layout: true });
  await open(page);
  await expect(page.locator("img[src*='/track/layout']")).toBeVisible();
  await shoot(page, "track-editor/layout", { fullPage: true });

  await page.getByRole("button", { name: "Preview" }).click();
  const dot = page.locator("g[transform] > circle[fill='#22d3ee']").locator("..");
  const before = await dot.getAttribute("transform");
  await page.getByRole("button", { name: "Run a lap" }).click();
  await expect.poll(() => dot.getAttribute("transform")).not.toBe(before);
  await shoot(page, "track-editor/preview", { fullPage: true });
  expect(errors).toEqual([]);
});

// The event's estimated lap time sits beside its track map, as only the track graphics read it.
// Typed in seconds, saved on the event in milliseconds when the box loses focus.
test("the estimated lap time saves on the event, in milliseconds", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await serveTrack(page, { points: LOOP, timingPoints: [], aspect: ASPECT, layout: false }, { ...EVENT, estimatedLapTimeMs: 28000 });
  const puts = [];
  await page.route(`**/api/events/${EVENT.id}`, async (route) => {
    const put = route.request().postDataJSON();
    puts.push(put);
    await route.fulfill({ json: { data: { ...EVENT, ...put }, error: null } });
  });
  await open(page);

  const lap = page.getByLabel("Estimated lap time (seconds)");
  await expect(lap).toHaveValue("28");
  await lap.fill("31.5");
  await lap.blur();
  await expect.poll(() => puts).toEqual([{ estimatedLapTimeMs: 31500 }]);
  await lap.fill("");
  await lap.blur();
  await expect.poll(() => puts.at(-1)).toEqual({ estimatedLapTimeMs: null });
  await shoot(page, "track-editor/estimated-lap");
  expect(errors).toEqual([]);
});

test("an estimated lap time typed while the last one saves is kept, and saved", async ({ page }) => {
  await serveTrack(page, { points: LOOP, timingPoints: [], aspect: ASPECT, layout: false }, { ...EVENT, estimatedLapTimeMs: 28000 });
  const puts = [];
  let answer;
  const firstSave = new Promise((resolve) => (answer = resolve));
  await page.route(`**/api/events/${EVENT.id}`, async (route) => {
    const put = route.request().postDataJSON();
    puts.push(put.estimatedLapTimeMs);
    if (puts.length === 1) await firstSave;
    await route.fulfill({ json: { data: { ...EVENT, ...put }, error: null } });
  });
  await open(page);

  const lap = page.getByLabel("Estimated lap time (seconds)");
  await lap.fill("31.5");
  await lap.blur();
  await expect.poll(() => puts).toEqual([31500]);
  await lap.fill("28");
  answer();
  await expect(page.getByText("Estimated lap time saved")).toBeVisible();
  await expect(lap).toHaveValue("28");
  await lap.blur();
  await expect.poll(() => puts).toEqual([31500, 28000]);
});

test("the bare address opens the active event's track, and another event's says it isn't on the overlays", async ({ page }) => {
  await serveTrack(page, { points: LOOP, timingPoints: [], aspect: ASPECT, layout: false });
  const later = { id: 9, name: "Spring Open", isActive: 0 };
  await page.route("**/api/events", (route) => route.fulfill({ json: { data: [later, EVENT], error: null } }));
  await page.goto("/track");
  await expect(page.getByRole("heading", { name: EVENT.name })).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(new RegExp(`/track/${EVENT.id}$`));
  const elsewhere = page.getByText("This isn't the active event");
  await expect(elsewhere).toHaveCount(0);

  await page.goto(`/events/${later.id}`);
  await page.getByRole("button", { name: "Track", exact: true }).click();
  await expect(page.getByRole("heading", { name: later.name })).toBeVisible();
  await expect(elsewhere).toBeVisible();
});

test("the whole map is on screen on a laptop, without scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 700 });
  await serveTrack(page, { points: LOOP, timingPoints: TIMING_POINTS, aspect: ASPECT, layout: true });
  const canvas = await open(page);
  await expect(canvas).toBeInViewport({ ratio: 1 });
  await shoot(page, "track-editor/laptop");
});

test("with no events, the Track page leads to making one", async ({ page }) => {
  await page.route("**/api/events", (route) => route.fulfill({ json: { data: [], error: null } }));
  await page.goto("/track");
  await expect(page.getByRole("link", { name: "Make one on the Events page" })).toHaveAttribute("href", "/events", { timeout: 15_000 });
});
