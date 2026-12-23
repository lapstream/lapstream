// The Dashboard: the setup path until the first race has run, then the day at a glance, from the
// readiness and progress answered here (fixtures/readiness.js) and the fixture feed.
//
// Deliberately read-only: it never presses anything that saves, because a settings save restarts
// ingest on whatever server the tests run against.
const { test, expect } = require("@playwright/test");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");
const { buildFeedFrame } = require("./fixtures/buildFeedFrame");
const { racingProgress, readinessSummary } = require("./fixtures/readiness");
const { shoot } = require("./fixtures/shoot");

// A card by its title.
const card = (page, title) => page.locator("[data-slot=card]", { has: page.locator("[data-slot=card-title]", { hasText: title }) });

// The event's traced track, for the audience card's picture.
const TRACK = { points: [[0.2, 0.7], [0.3, 0.2], [0.7, 0.2], [0.8, 0.7]], sectorTimers: [], aspect: 1.6, layout: false };

test("before the first race: the steps, the next one as the page's button, what the audience gets, and the running order", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  await page.route("**/api/events/3/track", (route) => route.fulfill({ json: { data: TRACK, error: null } }));
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "BDRA Champs" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("3 of 5 steps done. Next: measure the timer's backgrounds.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Measure the timer's backgrounds" })).toHaveAttribute("href", "/timing");

  const steps = page.getByRole("list", { name: "Setting up the event" }).getByRole("listitem");
  await expect(steps).toHaveCount(5);
  await expect(steps.nth(0)).toContainText("Done");
  await expect(page.getByRole("img", { name: "3 of 5 steps done" })).toBeVisible();
  await expect(steps.nth(3)).toHaveAttribute("aria-current", "step");
  await expect(steps.nth(3).getByRole("img", { name: /^Each timer slot's background: 1 843, .*4 not measured, .*7 set aside/ })).toBeVisible();
  await expect(steps.nth(4)).toContainText("First up: R1 H1");

  const audience = page.getByRole("list", { name: "For the audience" });
  await expect(audience.getByRole("listitem")).toHaveCount(3);
  await expect(card(page, /^For the audience$/).getByRole("img", { name: "The traced track" })).toBeVisible();

  const order = card(page, /^The day's running order$/);
  await expect(order).toContainText("4 races a round, until it is stopped");
  await expect(order).toContainText("6 races, and up to 1 more if needed");
  await expect(order.getByRole("img", { name: /^Round 1: H1 next, H2 to come/ })).toBeVisible();
  await expect(card(page, /^Needs attention$/)).toBeVisible();
  await shoot(page, "dashboard/setup", { fullPage: true });
  expect(errors).toEqual([]);
});

// Answers the demo and the readiness summary (as `summary`) here, never running the demo, and
// counts each: { demos, reads, bodies }. The demo's GET says it would switch `switches`, or nothing.
async function answerDemo(page, summary, switches = null) {
  const counts = { demos: 0, reads: 0, bodies: [] };
  await page.route("**/api/demo", (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: { data: { refused: null, switches }, error: null } });
    counts.demos += 1;
    counts.bodies.push(route.request().postDataJSON());
    return route.fulfill({ json: { data: { id: 2, name: "Demo event" }, error: null } });
  });
  await page.route("**/api/readiness", (route) => {
    counts.reads += 1;
    route.fulfill({ json: { data: summary, error: null } });
  });
  return counts;
}

// Clicks `demo`, and checks the demo ran once and the summaries were read again at once for what
// it changed, not at the next poll.
async function startsTheDemo(page, demo, counts) {
  await expect.poll(() => counts.reads).toBeGreaterThan(0);
  const before = counts.reads;
  await demo.click();
  await expect(page.getByText("The demo is ready: start the race from the bar above")).toBeVisible();
  expect(counts.demos).toBe(1);
  // The message can show just before the read goes out. Well short of the poll's 5 s.
  await expect.poll(() => counts.reads, { timeout: 2000 }).toBeGreaterThan(before);
}

// The demo is offered beside the next step while the event has no format.
test("with no format the setup offers the demo, and reads the event again after it", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  const frame = buildFeedFrame();
  frame.normalized.event.hasFormat = false;
  await page.routeWebSocket(/^ws:\/\//, (ws) => ws.send(JSON.stringify(frame)));
  const counts = await answerDemo(page, readinessSummary({ ready: [] }));
  await page.goto("/");

  const demo = page.getByRole("button", { name: "Try the demo" });
  await expect(demo).toBeVisible({ timeout: 15_000 });
  await startsTheDemo(page, demo, counts);
  expect(errors).toEqual([]);
});

// A new install has no events (docs/design/timing-page.md): the Dashboard opens on the big demo bar,
// saying what the demo sets up, and offers making an event of your own.
test("with no events the Dashboard opens on the demo bar, which starts the demo", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  const counts = await answerDemo(page, { event: null, hasEvents: false, ready: [], attention: [], steps: [], timerSlots: null });
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "Try the demo" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("list", { name: "What the demo sets up" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Make an event" })).toHaveAttribute("href", "/events");
  await startsTheDemo(page, page.getByRole("button", { name: "Try the demo" }), counts);
  expect(errors).toEqual([]);
});

test("before the demo replaces a timing choice, it asks, saying what it switches", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  const sentence = "This switches the timing from the LapRF at 192.168.1.10 to the virtual LapRF";
  const counts = await answerDemo(page, { event: null, hasEvents: false, ready: [], attention: [], steps: [], timerSlots: null }, sentence);
  await page.goto("/");
  const demo = page.getByRole("button", { name: "Try the demo" });
  const question = page.getByRole("dialog");

  await demo.click();
  await expect(question).toContainText(`${sentence}.`);
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(question).toHaveCount(0);
  expect(counts.demos, "cancelled, nothing ran").toBe(0);

  await demo.click();
  await shoot(page, "dashboard/demo-switch");
  await question.getByRole("button", { name: "Switch and try the demo" }).click();
  await expect(page.getByText("The demo is ready: start the race from the bar above")).toBeVisible();
  expect(counts.bodies).toEqual([{ switchTiming: true }]);
  await expect(question).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("once racing: readiness as one strip, the day's figures, the running order so far, the board, the next race and the commentary", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  const frame = buildFeedFrame();
  await page.routeWebSocket(/^ws:\/\//, (ws) => ws.send(JSON.stringify(frame)));
  await page.route("**/api/event-progress", (route) => route.fulfill({ json: { data: racingProgress(), error: null } }));
  await page.goto("/");

  const strip = page.getByRole("region", { name: "Ready to race" });
  await expect(strip.getByRole("list", { name: "Areas" }).getByRole("listitem")).toHaveCount(7, { timeout: 15_000 });
  await expect(strip.getByRole("list", { name: "Ready to race" })).toHaveCount(0);
  await strip.getByRole("button", { name: "Details" }).click();
  await expect(strip.getByRole("list", { name: "Ready to race" }).getByRole("listitem")).toHaveCount(7);
  await strip.getByRole("button", { name: "Hide details" }).click();

  await expect(page.getByText("Next: Qualifying, Round 2")).toBeVisible();
  await expect(page.getByText("132", { exact: true })).toBeVisible();
  const lap = frame.normalized.derived.eventRecords.fastestLap;
  await expect(page.getByText(lap.display, { exact: true })).toBeVisible();

  await expect(card(page, /^The day so far$/).getByRole("img", { name: /^Round 2: H1 run, H2 run, H3 next, H4 to come$/ })).toBeVisible();
  const board = card(page, new RegExp(`^${frame.normalized.derived.liveBoard.title}$`));
  await expect(board.getByRole("row")).toHaveCount(7);
  // The podium in gold, silver and bronze; fourth plain.
  const place = (n) => board.getByRole("row").nth(n).getByRole("cell").first();
  await expect(place(1)).toHaveCSS("color", "rgb(255, 161, 51)");
  await expect(place(2)).toHaveCSS("color", "rgb(201, 204, 210)");
  await expect(place(3)).toHaveCSS("color", "rgb(211, 144, 88)");
  await expect(place(4)).toHaveCSS("color", "rgb(224, 225, 228)");
  await expect(card(page, /^Up next · R7 H4$/).getByRole("listitem")).toHaveCount(frame.normalized.derived.nextHeat.pilots.length);
  await expect(card(page, /^Just said$/).getByRole("listitem")).toHaveCount(3);

  // Cards side by side end level, however much each holds, so no gap opens under the shorter.
  const bottom = async (locator) => {
    const box = await locator.boundingBox();
    return Math.round(box.y + box.height);
  };
  expect(await bottom(card(page, /^The day so far$/))).toBe(await bottom(board));
  expect(await bottom(card(page, /^Up next/))).toBe(await bottom(card(page, /^Just said$/)));
  await shoot(page, "dashboard/racing", { fullPage: true });
  expect(errors).toEqual([]);
});
