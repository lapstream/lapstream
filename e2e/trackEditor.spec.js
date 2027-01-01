// The Track page: drawing an event's course over its layout image, its list in flying order, and its Preview
// (docs/design/track-page.md).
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

const controlPoints = (points) => points.map((controlPoint) => ({ controlPoint }));
// The loop traced, as a track drawn before there were obstacles is.
const TRACED = { course: controlPoints(LOOP), aspect: ASPECT };
// A square lap from a gate on the start/finish, with a two-high gate and a flag on it, and a control point at each
// corner left over.
const COURSE = {
  course: [{ obstacle: "start" }, { controlPoint: [0.2, 0.8] }, { obstacle: "tower", timingPoint: "b" }, { controlPoint: [0.8, 0.2] }, { obstacle: "flag", flown: "clockwise" }].map((entry) =>
    entry.controlPoint ? entry : { level: 1, flown: "through", ...entry }
  ),
  obstacles: [
    { id: "start", kind: "gate", name: "Start gate", at: [0.5, 0.8], orientation: 180, high: 1 },
    { id: "tower", kind: "gate", name: "", at: [0.2, 0.3], orientation: 270, high: 2 },
    { id: "flag", kind: "flag", name: "", at: [0.8, 0.7], orientation: 45, high: 1 },
  ].map((obstacle) => ({ ...obstacle, raised: 0 })),
  aspect: ASPECT,
};
// Small enough that its gates are big on the screen in 3D.
const SIZE = { width: 20, gate: 1.5 };

// Answers the page's event list with `event` and its track routes from `state`, which starts as
// `track` over an empty one and takes every save.
async function serveTrack(page, track, event = EVENT) {
  const state = { course: [], obstacles: [], loneTimingPoints: [], aspect: null, size: null, layout: false, timedPoints: [], ...track, saves: [] };
  await page.route("**/api/events", (route) => route.fulfill({ json: { data: [event], error: null } }));
  await page.route(`**/api/events/${EVENT.id}/track`, async (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON();
      Object.assign(state, body);
      state.saves.push(body);
    }
    const { saves: _, ...data } = state;
    await route.fulfill({ json: { data: { ...data, points: [] }, error: null } });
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

// Chooses `thing` under Add, for a click on the map to put there, or each one with `keep`.
async function add(page, thing, { keep = false } = {}) {
  await page.getByRole("button", { name: "Add", exact: true }).click();
  if (keep) await page.getByLabel("Keep adding until I click Done").check();
  // The first, as the list below has a row of that name for each one already there.
  await page.getByRole("button", { name: thing, exact: true }).first().click();
}

// Drags from one place on the page to another, in px.
async function drag(page, from, to) {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 5 });
  await page.mouse.up();
}

async function middleOf(locator) {
  const box = await locator.boundingBox();
  return [box.x + box.width / 2, box.y + box.height / 2];
}

const rows = (page) => page.locator("ol > li");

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

test("drawing: click round the lap to put gates down, drag one, click the line to put one between, Delete and Undo", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const state = await serveTrack(page, {});
  const canvas = await open(page);
  await add(page, "Gate", { keep: true });

  // Four clicks make a loop, saved once they stop, with each gate facing the way round.
  const square = [[0.2, 0.8], [0.2, 0.2], [0.8, 0.2], [0.8, 0.8]];
  for (const place of square) await page.mouse.click(...(await at(canvas, place)));
  await expect(page.getByText("4 obstacles · Saved")).toBeVisible();
  const saved = state.saves.at(-1);
  expect(saved.aspect).toBeCloseTo(16 / 9, 6);
  expect(saved.course.map(({ obstacle }) => obstacle)).toEqual(saved.obstacles.map(({ id }) => id));
  expect(saved.obstacles.map((gate) => gate.at)).toEqual(square.map((place) => place.map((v) => expect.closeTo(v, 2))));
  const quarterOf = ({ orientation }) => Math.floor(orientation / 90);
  expect(saved.obstacles.map(quarterOf), "up and out, right, down and back").toEqual([2, 3, 0, 1]);
  await expect(page.getByText("S/F")).toBeVisible();

  // One more on the line between the third and the fourth goes between them in the lap.
  await page.mouse.click(...(await onLine(page, [0.8, 0.5])));
  await expect.poll(() => state.obstacles.length).toBe(5);
  const added = state.obstacles.at(-1);
  expect(state.course[3].obstacle).toBe(added.id);
  expect(added.orientation, "the way the line goes there").toBe(90);

  // Done adding, a click on empty ground puts nothing down, and dragging moves a gate.
  await page.getByRole("button", { name: "Done" }).click();
  await page.mouse.click(...(await at(canvas, [0.5, 0.5])));
  await drag(page, await at(canvas, [0.2, 0.2]), await at(canvas, [0.3, 0.3]));
  await expect.poll(() => state.obstacles[1].at[0]).toBeCloseTo(0.3, 2);
  expect(state.obstacles.length).toBe(5);

  // It is selected, so Delete takes it out, and Ctrl+Z puts it back.
  await page.keyboard.press("Delete");
  await expect.poll(() => state.obstacles.length).toBe(4);
  await page.keyboard.press("Control+z");
  await expect.poll(() => state.obstacles.length).toBe(5);
  await shoot(page, "track-editor/grid");
  expect(errors).toEqual([]);
});

test("Add puts one thing down, and the next click adds nothing", async ({ page }) => {
  const state = await serveTrack(page, COURSE);
  const canvas = await open(page);
  await add(page, "Flag");
  const spot = await at(canvas, [0.5, 0.5]);
  await page.mouse.click(...spot);
  await expect.poll(() => state.obstacles.length).toBe(4);
  await expect(page.locator("ol button[aria-expanded=true]"), "it is open, to be set").toContainText("Flag");
  await expect(page.getByRole("button", { name: "Add", exact: true })).toBeVisible();
  await page.mouse.click(...(await at(canvas, [0.5, 0.3])));
  await expect(page.locator("ol button[aria-expanded=true]")).toHaveCount(0);
  expect(state.obstacles.length).toBe(4);

  // Dragged as it is put down, it is still one.
  await add(page, "Gate");
  await drag(page, await at(canvas, [0.6, 0.6]), await at(canvas, [0.65, 0.5]));
  await expect.poll(() => state.obstacles.length).toBe(5);
  await expect.poll(() => state.obstacles[4].at[1]).toBeCloseTo(0.5, 1);
  await expect(page.getByRole("button", { name: "Add", exact: true })).toBeVisible();
});

test("a flag taken out of the lap still stands there, can be moved, and goes back in where it was", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const state = await serveTrack(page, COURSE);
  const canvas = await open(page);
  const flown = () => state.course.map(({ obstacle }) => obstacle ?? "point");
  const standing = page.getByRole("list", { name: "Not part of the lap" }).getByRole("listitem");
  const line = page.locator("path[data-role=line]");
  const before = await line.getAttribute("d");

  await page.locator("[data-obstacle=flag]").first().click();
  await page.getByRole("checkbox", { name: "Part of the lap" }).uncheck();
  await expect.poll(flown).toEqual(["start", "point", "tower", "point"]);
  expect(state.obstacles.map(({ id }) => id)).toEqual(["start", "tower", "flag"]);
  await expect(rows(page)).toHaveCount(4);
  await expect(standing.locator("[aria-expanded=true]")).toContainText("Flag");
  const without = await line.getAttribute("d");
  expect(without).not.toBe(before);
  await shoot(page, "track-editor/not-part-of-the-lap");

  // Moved about, it leaves the line alone; clicked on the map, it opens.
  await page.mouse.click(...(await at(canvas, [0.5, 0.5])));
  await expect(standing.locator("[aria-expanded=true]")).toHaveCount(0);
  await drag(page, await middleOf(page.locator("[data-obstacle=flag]").first()), await at(canvas, [0.85, 0.6]));
  await expect.poll(() => state.obstacles[2].at[0]).toBeCloseTo(0.85, 1);
  await expect(standing.locator("[aria-expanded=true]")).toHaveCount(1);
  expect(await line.getAttribute("d")).toBe(without);

  await page.getByRole("checkbox", { name: "Part of the lap" }).check();
  await expect.poll(flown).toEqual(["start", "point", "tower", "point", "flag"]);
  await expect(standing).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(standing).toHaveCount(1);
  await standing.getByRole("button").first().click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect.poll(() => state.obstacles.map(({ id }) => id)).toEqual(["start", "tower"]);
  expect(errors).toEqual([]);
});

// An edit saves the whole course, so one made before the saved one is there would replace it.
test("2D zooms to the pointer and moves with a drag, and neither lets go of what is open", async ({ page }) => {
  const state = await serveTrack(page, COURSE);
  const canvas = await open(page);
  const before = await canvas.boundingBox();
  await rows(page).first().getByRole("button").first().click();
  const isOpen = page.locator("ol button[aria-expanded=true]");
  await expect(isOpen).toHaveCount(1);

  const spot = await at(canvas, [0.3, 0.55]);
  await page.mouse.move(...spot);
  await page.mouse.wheel(0, -400);
  await expect.poll(async () => (await canvas.boundingBox()).width).toBeGreaterThan(before.width * 1.2);
  const under = await at(canvas, [0.3, 0.55]);
  expect(Math.hypot(under[0] - spot[0], under[1] - spot[1]), "what was under the pointer still is").toBeLessThan(2);

  await drag(page, spot, [spot[0] + 40, spot[1] - 30]);
  const [x, y] = await at(canvas, [0.3, 0.55]);
  expect(Math.hypot(x - spot[0] - 40, y - spot[1] + 30), "the map went with the pointer").toBeLessThan(2);
  await expect(isOpen).toHaveCount(1);
  expect(state.course, "and nothing on it was moved").toEqual(COURSE.course);

  await page.mouse.click(x, y);
  await expect(isOpen).toHaveCount(0);
  await page.getByRole("button", { name: "Whole track" }).click();
  await expect.poll(async () => (await canvas.boundingBox()).width).toBeCloseTo(before.width, 0);
});

test("the starting grid stands before the lap, and there is only one", async ({ page }) => {
  const state = await serveTrack(page, COURSE);
  const canvas = await open(page);
  const inLap = state.course.length;
  await add(page, "Starting grid");
  await page.mouse.click(...(await at(canvas, [0.5, 0.5])));
  await expect.poll(() => state.obstacles.filter(({ kind }) => kind === "grid").length).toBe(1);
  expect(state.course).toHaveLength(inLap);
  await expect(page.getByText("The drones take off from here, the way the arrow points.")).toBeVisible();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByLabel("Keep adding until I click Done")).toBeVisible();
  await expect(page.getByRole("button", { name: "Starting grid", exact: true }), "only its row in the list").toHaveCount(1);
});

test("the track cannot be edited until the saved one has loaded", async ({ page }) => {
  await serveTrack(page, COURSE);
  let answer;
  const asked = new Promise((resolve) => (answer = resolve));
  await page.route(`**/api/events/${EVENT.id}/track`, async (route) => {
    await asked;
    await route.fallback();
  });
  const canvas = await open(page);
  await expect(page.getByText("Loading…")).toBeVisible();
  await expect(canvas).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Clear" })).toBeDisabled();
  answer();
  await expect(page.getByText("3 obstacles · Saved")).toBeVisible();

  await page.route(`**/api/events/${EVENT.id}/track`, (route) => route.fulfill({ status: 500, json: { data: null, error: "No" } }));
  await open(page);
  await expect(page.getByText("The track could not be loaded.")).toBeVisible();
  await expect(canvas).toHaveCount(0);
});

test("a track traced before: its points are control points to drag, and a gate put on one takes its place", async ({ page }) => {
  const state = await serveTrack(page, { ...TRACED, layout: true });
  const canvas = await open(page);
  await expect(rows(page)).toHaveCount(LOOP.length);

  await drag(page, await at(canvas, LOOP[2]), await at(canvas, [0.08, 0.75]));
  await expect.poll(() => state.course[2].controlPoint).toEqual([0.08, 0.75].map((v) => expect.closeTo(v, 2)));
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect.poll(() => state.course.length).toBe(LOOP.length - 1);
  await page.keyboard.press("Control+z");
  await expect.poll(() => state.course.length).toBe(LOOP.length);

  await add(page, "Two gates, stacked");
  await page.mouse.click(...(await at(canvas, LOOP[0])));
  await expect.poll(() => state.obstacles.length).toBe(1);
  expect(state.course.length, "in the control point's place, not beside it").toBe(LOOP.length);
  expect(state.course[0].obstacle).toBe(state.obstacles[0].id);
  await expect(rows(page).first()).toContainText("Start/finish line");
});

test("the list opens one pass at a time, from its row or the map, and changes how it is flown", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const state = await serveTrack(page, COURSE);
  await open(page);
  await expect(rows(page)).toHaveText([/Start gate.*Start\/finish line/, /Control point/, /Double gate, bottom.*Timing point 1/, /Control point/, /Flag/]);
  const opened = page.locator("ol button[aria-expanded=true]");

  await rows(page).nth(2).getByRole("button", { name: /Double gate/ }).first().click();
  await page.getByLabel("Fly through").selectOption("Top");
  await expect(page.getByLabel(/^Entry/), "the lap says how, until someone does").toHaveValue("");
  await page.getByLabel("Name").fill("Tower");
  await page.getByLabel("Name").press("Enter");
  await expect(rows(page).nth(2)).toContainText("Tower, top");
  await expect.poll(() => state.course[2]).toEqual({ obstacle: "tower", level: 2, flown: "through", timingPoint: "b" });
  await expect.poll(() => state.obstacles[1].name).toBe("Tower");

  // A stack is usually flown again a level on: here round to the bottom one.
  await page.getByRole("button", { name: "Fly it again later in the lap" }).click();
  await expect(rows(page).nth(5)).toContainText("Tower, bottom");
  await expect(opened).toHaveCount(1);
  await page.getByRole("button", { name: "Fly Tower, bottom earlier" }).click();
  await expect.poll(() => state.course.map(({ obstacle }) => obstacle ?? "point")).toEqual(["start", "point", "tower", "point", "tower", "flag"]);
  await expect(rows(page).nth(4).locator("[aria-expanded=true]"), "still the one open").toHaveCount(1);
  await shoot(page, "track-editor/list");

  await page.locator("[data-obstacle=flag]").first().click();
  await expect(opened).toHaveCount(1);
  await expect(opened).toContainText("Flag");
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect.poll(() => state.obstacles.map(({ id }) => id)).toEqual(["start", "tower"]);
  await expect(opened).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a gate where the lap turns back has the entry and exit it is given", async ({ page }) => {
  const state = await serveTrack(page, { ...COURSE, course: COURSE.course.with(3, { controlPoint: [0.25, 0.8] }) });
  await open(page);
  await rows(page).nth(2).getByRole("button", { name: /Double gate/ }).first().click();
  await page.getByLabel(/^Entry/).selectOption("Split-S, over the top");
  await expect.poll(() => state.course[2].entered).toBe("over");
  await expect(page.getByText(/^Split-S entry, through the bottom gate/)).toBeVisible();
  await page.getByLabel(/^Entry/).selectOption("");
  await expect.poll(() => state.course[2].entered).toBeUndefined();
  await page.getByLabel(/^Exit/).selectOption("Reverse split-S, over the top");
  await expect.poll(() => state.course[2].exited).toBe("over");
});

test("a flag is kept on either side, and looped round, as wide as it is set to", async ({ page }) => {
  const state = await serveTrack(page, COURSE);
  await open(page);
  await page.locator("ol button", { hasText: "Flag" }).first().click();
  const pass = () => state.course.find(({ obstacle }) => obstacle === "flag");
  await page.getByLabel("Keep the flag").selectOption("anticlockwise");
  await expect.poll(() => pass().flown).toBe("anticlockwise");
  await page.getByLabel("Loop round the flag").check();
  await expect.poll(() => pass().round).toBe(true);
  await expect(page.getByText("Loop round it, keeping the flag on your left.")).toBeVisible();
  await page.getByLabel(/^Distance from the flag/).fill("0.08");
  await expect.poll(() => pass().reach).toBeCloseTo(0.08, 5);
});

test("control points put on a gate and beyond it take the line over it and back through", async ({ page }) => {
  const state = await serveTrack(page, COURSE);
  const canvas = await open(page);
  const order = () => state.course.map(({ obstacle }) => obstacle ?? "point");

  await add(page, "Control point");
  await page.mouse.click(...(await middleOf(page.locator("[data-obstacle=tower]").first())));
  await expect.poll(order, "just before the gate").toEqual(["start", "point", "point", "tower", "point", "flag"]);
  expect(state.course[2].controlPoint).toEqual([0.2, 0.3]);

  await add(page, "Control point");
  await page.mouse.click(...(await at(canvas, [0.35, 0.3])));
  await expect.poll(order, "off the line, after the one that is open").toEqual(["start", "point", "point", "point", "tower", "point", "flag"]);
  expect(state.course[3].controlPoint[0]).toBeCloseTo(0.35, 2);

  await add(page, "Control point");
  await page.mouse.click(...(await middleOf(page.locator("[data-obstacle=start]").first())));
  await expect.poll(order, "never before the start").toEqual(["start", "point", "point", "point", "tower", "point", "flag", "point"]);
});

test("a dive gate is put on the line, sloped, and left by the side under its high edge until another is chosen", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const state = await serveTrack(page, { ...COURSE, size: SIZE });
  const canvas = await open(page);
  await page.getByRole("button", { name: "2D", exact: true }).click();
  await add(page, "Dive gate");
  await page.mouse.click(...(await onLine(page, [0.5, 0.2])));
  const dive = () => state.obstacles.find(({ kind }) => kind === "dive");
  await expect.poll(dive).toBeTruthy();
  await expect(page.getByText("Drop down through the top, then leave by any side.")).toBeVisible();

  await page.getByLabel(/^Top/).selectOption("Sloped, with one side higher");
  await expect.poll(() => dive().side).toBe(0);
  const high = page.getByLabel(/^Height of the high side/);
  const low = page.getByLabel(/^Height of the low side/);
  expect(Number(await high.inputValue())).toBeGreaterThan(Number(await low.inputValue()));
  await low.fill("3");
  await expect.poll(() => dive().tall).toBe(3);
  expect(Number(await high.inputValue()), "the high side goes up with it").toBeGreaterThan(3);

  await page.getByLabel("Leave through").selectOption("On your right");
  await expect(page.getByText("Drop down through the top, then leave on your right.")).toBeVisible();
  await shoot(page, "track-editor/dive-gate");

  await page.getByLabel(/^Flown/).selectOption("Up, out through the top");
  await expect.poll(() => state.course.find(({ obstacle }) => obstacle === dive().id).flown).toBe("up");
  await expect(page.getByLabel("Enter through")).toBeVisible();
  await expect(canvas).toBeVisible();
  expect(errors).toEqual([]);
});

test("a gate is raised in 2D once the track has a size, and says what holds it up", async ({ page }) => {
  const state = await serveTrack(page, COURSE);
  await open(page);
  const start = () => state.obstacles.find(({ id }) => id === "start");
  await page.locator("[data-obstacle=start]").first().click();
  await expect(page.getByText("To set heights, open 3D and say how big the track is.")).toBeVisible();
  await expect(page.getByLabel(/^Height off the ground/)).toHaveCount(0);

  await page.getByRole("button", { name: "3D", exact: true }).click();
  await page.getByLabel(/^Width of/).fill("40");
  await page.getByRole("button", { name: "Show in 3D" }).click();
  await page.getByRole("button", { name: "2D", exact: true }).click();
  await expect(page.getByLabel("Held up by")).toHaveCount(0);
  await page.getByLabel(/^Height off the ground/).fill("2.5");
  await expect.poll(() => start().raised).toBe(2.5);
  await page.getByLabel("Held up by").selectOption("Cables, hung from above");
  await expect.poll(() => start().stand).toBe("hung");
});

test("a control point has a height set in 3D, and goes back to the line's own", async ({ page }) => {
  const state = await serveTrack(page, { ...COURSE, size: SIZE });
  const placeOf = await open3D(page);
  await page.getByRole("button", { name: "Side" }).click();
  const before = await placeOf("[data-control-point='1']");
  await page.locator("[data-control-point='1']").click();
  await page.getByLabel(/^Height/).fill("5");
  await expect.poll(() => state.course[1].height).toBe(5);
  await expect(rows(page).nth(1)).toContainText("5.0 m up");
  await expect.poll(async () => (await placeOf("[data-control-point='1']"))[1], "up on the screen too").toBeLessThan(before[1] - 20);
  await shoot(page, "track-editor/control-point");
  await page.getByRole("button", { name: "Let the line set the height" }).click();
  await expect.poll(() => state.course[1].height).toBeUndefined();
});

test("turning a gate is one change to undo, however far the slider goes", async ({ page }) => {
  const state = await serveTrack(page, COURSE);
  await open(page);
  await rows(page).first().getByRole("button", { name: /Start gate/ }).first().click();
  const slider = page.getByLabel(/^Orientation/);
  const box = await slider.boundingBox();
  await drag(page, [box.x + box.width / 2, box.y + box.height / 2], [box.x + 5, box.y + box.height / 2]);
  await expect.poll(() => state.obstacles[0].orientation).toBeLessThan(20);
  await page.keyboard.press("Control+z");
  await expect.poll(() => state.obstacles[0].orientation).toBe(180);
});

test("timing points: click the line to add one on it, Delete removes it, Undo brings it back", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const state = await serveTrack(page, { ...TRACED, layout: true });
  const canvas = await open(page);
  await add(page, "Timing point");

  // Away from the line there is nowhere for one to be.
  await page.mouse.click(...(await at(canvas, [0.4, 0.6])));
  await expect(page.getByText("Click the line where a split timer can stand")).toBeVisible();
  await page.mouse.click(...(await onLine(page, [0.12, 0.55])));
  await expect.poll(() => state.loneTimingPoints.length).toBe(1);
  expect(state.course).toEqual(TRACED.course);
  // It sits on the line, not where the pointer happened to be.
  const [{ id, at: spot }] = state.loneTimingPoints;
  const onCurve = await onLine(page, spot);
  const box = await canvas.boundingBox();
  expect(Math.abs(box.x + spot[0] * box.width - onCurve[0])).toBeLessThan(2);
  expect(Math.abs(box.y + spot[1] * box.height - onCurve[1])).toBeLessThan(2);

  await page.keyboard.press("Delete");
  await expect.poll(() => state.loneTimingPoints.length).toBe(0);
  await page.keyboard.press("Control+z");
  // The same point: the timers and the races there name it by its id.
  await expect.poll(() => state.loneTimingPoints).toEqual([{ id, at: spot }]);
  expect(state.course).toEqual(TRACED.course);
  expect(errors).toEqual([]);
});

test("Remove, over the map, takes out the timing point selected, and is only there for one", async ({ page }) => {
  const state = await serveTrack(page, { ...TRACED, loneTimingPoints: TIMING_POINTS });
  await open(page);
  const remove = page.getByRole("button", { name: /^Remove/ });
  await expect(remove).toHaveCount(0);

  await page.locator("[data-timing-point=b]").click();
  await expect(remove).toHaveText("Remove timing point 2");
  await remove.click();
  await expect.poll(() => state.loneTimingPoints.map(({ id }) => id)).toEqual(["a", "c"]);
  await expect(remove).toHaveCount(0);
  // From the keyboard, with the button just clicked now gone.
  await page.keyboard.press("Control+z");
  await expect.poll(() => state.loneTimingPoints).toEqual(TIMING_POINTS);
  expect(state.course).toEqual(TRACED.course);
});

test("timing points are numbered in the order the lap meets them, one dragged past another too", async ({ page }) => {
  const state = await serveTrack(page, TRACED);
  await open(page);
  await add(page, "Timing point", { keep: true });
  const [early, middle, late] = TIMING_POINTS.map((point) => point.at);
  const numberOf = (id) => page.locator(`[data-timing-point="${id}"] text`).textContent();

  await page.mouse.click(...(await onLine(page, late)));
  await page.mouse.click(...(await onLine(page, early)));
  await expect.poll(() => state.loneTimingPoints.length).toBe(2);
  const [placedFirst, placedSecond] = state.loneTimingPoints.map(({ id }) => id);
  expect([await numberOf(placedFirst), await numberOf(placedSecond)], "the one placed second is earlier in the lap").toEqual(["2", "1"]);

  // The later one dragged to before the other changes numbers with it, and stays itself.
  await page.mouse.move(...(await onLine(page, middle)));
  await drag(page, await middleOf(page.locator(`[data-timing-point="${placedFirst}"]`)), await onLine(page, LOOP[2]));
  await expect.poll(async () => [await numberOf(placedFirst), await numberOf(placedSecond)]).toEqual(["1", "2"]);
});

test("dragging a timing point races have been timed at asks whether the timer has moved too", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const [first, second, third] = TIMING_POINTS;
  const state = await serveTrack(page, { ...TRACED, loneTimingPoints: TIMING_POINTS, layout: true, timedPoints: ["b"] });
  await open(page);
  const handle = (id) => page.locator(`[data-timing-point="${id}"]`);
  const move = async (id, to) => drag(page, await middleOf(handle(id)), await onLine(page, to));
  const question = page.getByRole("dialog");
  const where = () => state.saves.at(-1).loneTimingPoints.map(({ id, at: spot }) => [id, spot]);
  const placeOf = (id) => handle(id).locator("circle").getAttribute("cx");

  await move("a", LOOP[3]);
  await expect.poll(() => state.saves.length, "one no race was timed at moves freely").toBe(1);
  await expect(question).toHaveCount(0);

  // Closed without an answer, it goes back.
  const before = await placeOf("b");
  await move("b", LOOP[6]);
  await expect(question).toContainText("Has the timer moved on the track as well?");
  await expect(question).toContainText("point 2");
  await shoot(page, "track-editor/moved-timer");
  expect(state.saves.length, "nothing is saved until it is answered").toBe(1);
  await question.getByRole("button", { name: "Close" }).click();
  await expect.poll(() => placeOf("b")).toBe(before);

  await move("b", LOOP[6]);
  await question.getByRole("button", { name: "No, only the drawing" }).click();
  await expect.poll(() => where()[1]).not.toEqual([second.id, second.at]);
  expect(where()[1][0], "the same place, drawn right").toBe("b");

  await move("b", LOOP[5]);
  await question.getByRole("button", { name: "Yes, the timer has moved" }).click();
  await expect.poll(() => where()[1][0], "a new place, the timer there still found by its first part").toMatch(/^b-\w+$/);
  expect([where()[0][0], where()[2]]).toEqual([first.id, [third.id, third.at]]);

  await page.keyboard.press("Control+z");
  await expect.poll(() => where()[1][0], "undone, it is the place it was, with its records").toBe("b");
  expect(errors).toEqual([]);
});

test("dragging a gate asks the same when races have been timed at it", async ({ page }) => {
  const state = await serveTrack(page, { ...COURSE, timedPoints: ["b"] });
  const canvas = await open(page);
  await drag(page, await middleOf(page.locator("[data-obstacle=start]").first()), await at(canvas, [0.55, 0.85]));
  await expect.poll(() => state.saves.length, "no timing point there").toBe(1);

  await drag(page, await middleOf(page.locator("[data-obstacle=tower]").first()), await at(canvas, [0.3, 0.4]));
  await page.getByRole("dialog").getByRole("button", { name: "Yes, the timer has moved" }).click();
  await expect.poll(() => state.course[2].timingPoint).toMatch(/^b-\w+$/);
  expect(state.obstacles[1].at[0]).toBeGreaterThan(0.25);
});

test("a course over its layout, and its Preview with a lap run", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await serveTrack(page, { ...COURSE, layout: true });
  await open(page);
  const layout = page.locator("img[src*='/track/layout']");
  await expect(layout).toBeVisible();
  await shoot(page, "track-editor/layout", { fullPage: true });

  await page.getByRole("button", { name: "Preview" }).click();
  const dot = page.locator("g[transform] > circle[fill='#22d3ee']").locator("..");
  const before = await dot.getAttribute("transform");
  await page.getByRole("button", { name: "Run a lap" }).click();
  await expect.poll(() => dot.getAttribute("transform")).not.toBe(before);
  await page.getByRole("button", { name: "Stop the lap" }).click();
  await expect(dot).toHaveAttribute("transform", before);
  await shoot(page, "track-editor/preview", { fullPage: true });

  await page.getByRole("button", { name: "2D" }).click();
  await page.getByRole("button", { name: "Layout image", exact: true }).click();
  await page.getByLabel("Fade").fill("0");
  await expect(layout, "faded until it is gone").toHaveCSS("opacity", "0");
  expect(errors).toEqual([]);
});

// Opens a course whose size is known, which opens in 3D, and waits for it to be drawn. Gives where a label is, in page px.
async function open3D(page) {
  await open(page);
  await expect(page.locator("canvas")).toBeVisible({ timeout: 15_000 });
  const placeOf = (label) => middleOf(page.locator(label));
  await expect.poll(async () => (await placeOf("[data-obstacle=start]"))[0]).toBeGreaterThan(100);
  return placeOf;
}

test("3D asks for the track's size the first time, and 2D never does", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const state = await serveTrack(page, { ...COURSE, layout: true });
  const map = await open(page);
  const in3D = page.getByRole("button", { name: "3D", exact: true });
  await in3D.click();
  await expect(page.locator("canvas")).toHaveCount(0);
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(map).toBeVisible();
  expect(state.saves).toEqual([]);

  await in3D.click();
  await page.getByLabel("Width of the layout image").fill("40");
  await page.getByRole("button", { name: "Show in 3D" }).click();
  await expect(page.locator("canvas")).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => state.size?.width).toBe(40);
  expect(state.size.gate).toBeGreaterThan(0);
  const lap = page.getByText(/about \d+ m a lap/);
  const before = await lap.textContent();
  await shoot(page, "track-editor/3d");

  // It is kept, and can be put right.
  await page.getByRole("button", { name: "2D" }).click();
  await in3D.click();
  await expect(page.locator("canvas")).toBeVisible();
  await page.getByRole("button", { name: "Size", exact: true }).click();
  await page.getByLabel("Width of the layout image").fill("80");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => state.size.width).toBe(80);
  await expect(lap).not.toHaveText(before);
  expect(errors).toEqual([]);
});

test("in 3D a gate is dragged and raised, a drag on the ground turns the view, and Add puts one down", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const state = await serveTrack(page, { ...COURSE, size: SIZE });
  const placeOf = await open3D(page);
  const tower = () => state.obstacles.find(({ id }) => id === "tower");
  const opened = page.locator("ol button[aria-expanded=true]");
  await page.getByRole("button", { name: "Side" }).click();

  // By the gate itself, which is left of its number, and seen from its front from this side.
  await expect.poll(() => placeOf("[data-obstacle=tower]").then(([x]) => x)).toBeLessThan((await placeOf("[data-obstacle=flag]"))[0]);
  const [x, y] = await placeOf("[data-obstacle=tower]");
  await drag(page, [x - 35, y], [x + 65, y]);
  await expect.poll(() => tower().at[0]).toBeGreaterThan(0.25);
  expect(tower().at[1], "straight across").toBeCloseTo(0.3, 1);
  await expect(opened).toContainText("Double gate");

  const slider = page.getByLabel(/^Height off the ground/);
  await slider.fill("2");
  await expect.poll(() => tower().raised).toBe(2);
  await expect.poll(async () => (await placeOf("[data-obstacle=tower]"))[1], "up on the screen too").toBeLessThan(y - 20);

  const [, flagTop] = await placeOf("[data-obstacle=flag]");
  await page.locator("ol button", { hasText: "Flag" }).first().click();
  await page.getByLabel("Height of the flag").selectOption("6");
  await expect.poll(() => state.obstacles.find(({ id }) => id === "flag").tall).toBe(6);
  await expect.poll(async () => (await placeOf("[data-obstacle=flag]"))[1], "its number stays at its top").toBeLessThan(flagTop);

  // Empty ground: a drag looks round the course and changes nothing.
  const saves = state.saves.length;
  const before = await placeOf("[data-obstacle=start]");
  const [mapX, mapY] = await at(page.locator("canvas"), [0.5, 0.85]);
  await drag(page, [mapX, mapY], [mapX + 150, mapY]);
  await expect.poll(async () => (await placeOf("[data-obstacle=start]"))[0]).not.toBeCloseTo(before[0], 0);
  await expect(opened, "nor does it close what is open").toHaveCount(1);
  expect(state.saves.length).toBe(saves);
  await shoot(page, "track-editor/3d-raised");

  // From above, right of the middle of the map is right of the middle of the track.
  await page.getByRole("button", { name: "Above" }).click();
  await add(page, "Gate");
  await page.mouse.click(...(await at(page.locator("canvas"), [0.55, 0.5])));
  await expect.poll(() => state.obstacles.length).toBe(4);
  expect(state.course.at(-1).obstacle, "off the line, it goes at the end of the lap").toBe(state.obstacles[3].id);
  expect(state.obstacles[3].at[0]).toBeGreaterThan(0.5);

  expect(errors).toEqual([]);
});

test("the page opens in 2D with nothing drawn, though the track's size is known", async ({ page }) => {
  await serveTrack(page, { size: SIZE });
  await expect(await open(page)).toBeVisible();
});

test("a browser that can't do 3D opens in 2D, and says so when asked for 3D", async ({ page }) => {
  await page.addInitScript(() => {
    const { getContext } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
      return kind.startsWith("webgl") ? null : getContext.call(this, kind, ...rest);
    };
  });
  await serveTrack(page, { ...COURSE, size: SIZE });
  const map = await open(page);
  await expect(map).toBeVisible();
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await expect(page.getByText("This browser can't show 3D.")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "2D" }).click();
  await expect(map).toBeVisible();
});

// The event's estimated lap time sits over its course, as only the track graphics read it.
// Typed in seconds, saved on the event in milliseconds when the box loses focus.
test("the estimated lap time saves on the event, in milliseconds", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await serveTrack(page, TRACED, { ...EVENT, estimatedLapTimeMs: 28000 });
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
  await serveTrack(page, TRACED, { ...EVENT, estimatedLapTimeMs: 28000 });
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
  await serveTrack(page, TRACED);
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
  await serveTrack(page, { ...TRACED, loneTimingPoints: TIMING_POINTS, layout: true });
  const canvas = await open(page);
  await expect(canvas).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);
  await shoot(page, "track-editor/laptop");
});

test("with no events, the Track page leads to making one", async ({ page }) => {
  await page.route("**/api/events", (route) => route.fulfill({ json: { data: [], error: null } }));
  await page.goto("/track");
  await expect(page.getByRole("link", { name: "Make one on the Events page" })).toHaveAttribute("href", "/events", { timeout: 15_000 });
});

// Answers the saved tracks' routes from `saved`, a list of `{ id, name, track }`, and the event's copy of one
// through `state` (serveTrack's). `asked` collects what was sent.
async function serveSaved(page, state, saved) {
  const asked = [];
  const listed = () => saved.map(({ id, name, track }) => ({ id, name, obstacles: track.obstacles?.length ?? 0, points: LOOP, aspect: ASPECT }));
  await page.route("**/api/saved-tracks", async (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: { data: listed(), error: null } });
    const body = route.request().postDataJSON();
    asked.push(body);
    if (!body.replace) saved.push({ id: 90, name: body.name, track: TRACED });
    return route.fulfill({ json: { data: { id: 90, tracks: listed() }, error: null } });
  });
  await page.route(`**/api/events/${EVENT.id}/track/saved`, (route) => {
    const { savedTrackId } = route.request().postDataJSON();
    asked.push({ savedTrackId });
    Object.assign(state, { obstacles: [], loneTimingPoints: [], layout: false, ...saved.find(({ id }) => id === savedTrackId).track });
    const { saves: _, ...data } = state;
    return route.fulfill({ json: { data: { ...data, points: [] }, error: null } });
  });
  return asked;
}

test("an event with nothing drawn takes a saved track without being asked", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await signInAsAdmin(page);
  const state = await serveTrack(page, {});
  const asked = await serveSaved(page, state, [{ id: 3, name: "Club field", track: COURSE }]);
  page.on("dialog", (dialog) => errors.push(dialog.message()));
  await open(page);

  await page.getByRole("button", { name: "Saved tracks" }).click();
  await expect(page.getByLabel("Name to save it under")).toHaveCount(0);
  await expect(page.getByText("3 obstacles")).toBeVisible();
  await page.getByRole("button", { name: "Use Club field" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(rows(page)).toHaveCount(COURSE.course.length);
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
  expect(asked).toEqual([{ savedTrackId: 3 }]);
  expect(state.saves).toEqual([]);
  expect(errors).toEqual([]);
});

test("using a saved track over one already drawn asks first, and saying no keeps what is there", async ({ page }) => {
  await signInAsAdmin(page);
  const state = await serveTrack(page, { ...COURSE, timedPoints: ["b"] });
  const asked = await serveSaved(page, state, [{ id: 3, name: "Bare loop", track: TRACED }]);
  await open(page);

  await rows(page).nth(1).getByRole("button", { expanded: false }).click();
  await page.getByRole("button", { name: "Saved tracks" }).click();
  page.once("dialog", (dialog) => {
    expect(dialog.message()).toContain("Races have already been timed here");
    dialog.dismiss();
  });
  await page.getByRole("button", { name: "Use Bare loop" }).click();
  expect(asked).toEqual([]);
  await expect(page.getByRole("dialog")).toBeVisible();

  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Use Bare loop" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(rows(page)).toHaveCount(LOOP.length);
  await expect(page.locator("[data-control-point]")).toHaveCount(LOOP.length);
});

test("saving a track suggests the event's name, and a name already taken asks before replacing", async ({ page }) => {
  await signInAsAdmin(page);
  const state = await serveTrack(page, COURSE);
  const asked = await serveSaved(page, state, [{ id: 3, name: "Club field", track: COURSE }]);
  await open(page);

  await page.getByRole("button", { name: "Saved tracks" }).click();
  const name = page.getByLabel("Name to save it under");
  await expect(name).toHaveValue(EVENT.name);
  await name.press("Enter");
  await expect(page.getByRole("button", { name: `Use ${EVENT.name}` })).toBeVisible();
  await shoot(page, "track-editor/saved-tracks");

  await name.fill("club field");
  page.once("dialog", (dialog) => dialog.dismiss());
  await name.press("Enter");
  page.once("dialog", (dialog) => dialog.accept());
  await name.press("Enter");
  await expect.poll(() => asked).toEqual([
    { eventId: EVENT.id, name: EVENT.name, replace: false },
    { eventId: EVENT.id, name: "club field", replace: true },
  ]);
});

test("a change to a track kept as a saved one is saved back to it in one click", async ({ page }) => {
  const state = await serveTrack(page, { ...COURSE, savedAs: { id: 3, name: "Club field", changed: true } });
  const asked = await serveSaved(page, state, [{ id: 3, name: "Club field", track: COURSE }]);
  await open(page);
  await page.getByRole("button", { name: "Saved tracks" }).click();
  await expect(page.getByText("no longer the same as Club field")).toBeVisible();
  await shoot(page, "track-editor/save-changes");

  // Using the saved one instead says that the changes would go.
  page.once("dialog", (dialog) => {
    expect(dialog.message()).toContain("isn't in Club field yet");
    dialog.dismiss();
  });
  await page.getByRole("button", { name: "Use Club field" }).click();

  // It asks nothing: the button has said what it does.
  page.on("dialog", (dialog) => expect(dialog.message()).toBe("no question"));
  state.savedAs = { ...state.savedAs, changed: false };
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("This event's track is the same as Club field.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save changes" })).toHaveCount(0);
  expect(asked).toEqual([{ eventId: EVENT.id, name: "Club field", replace: true }]);
});
