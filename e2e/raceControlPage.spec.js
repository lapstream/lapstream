// The Race control page (docs/design/race-control.md, "The Race control page"): the race timeline
// at a laptop's 1280 x 720 and at 1920 x 1080, its lanes fitting the screen and then scrolling,
// selecting a lap, a threshold sent for one pilot, and a race read back after it was finalised.
// Fed a made-up race over intercepted routes; nothing is sent to the server.
const { test, expect } = require("@playwright/test");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");
const { buildFeedFrame } = require("./fixtures/buildFeedFrame");
const { openRaceControl: openPage, raceControlPage } = require("./fixtures/raceControlPage");
const { shoot } = require("./fixtures/shoot");
const { FPVGATE_SHAPE, NAETIME_SHAPE } = require("../server/services/timing/timerSetup");

const LAPTOP = { width: 1280, height: 720 };
const WIDE = { width: 1920, height: 1080 };

const laneBoxes = (page) => page.locator("[data-lane]").evaluateAll((lanes) => lanes.map((lane) => lane.getBoundingClientRect().toJSON()));

for (const size of [LAPTOP, WIDE]) {
  test(`at ${size.width}x${size.height} five pilots' lanes fit the screen, with the signal and a flag on each lap`, async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await openPage(page, { count: 5, size });
    await expect(page.locator("[data-lane] path.stroke-signal")).toHaveCount(5);
    await expect(page.locator("[data-lane='1'] [data-flag='L2']")).toHaveCount(1);
    const boxes = await laneBoxes(page);
    for (const box of boxes) {
      expect(box.height).toBeGreaterThanOrEqual(80);
      expect(box.height).toBeLessThanOrEqual(134);
      expect(box.bottom).toBeLessThanOrEqual(size.height);
      expect(box.right).toBeLessThanOrEqual(size.width);
    }
    await shoot(page, `race-control/racing-${size.width}`);
    expect(errors).toEqual([]);
  });
}

test("eight pilots on a laptop: each lane at its least, and the lanes scroll", async ({ page }) => {
  await openPage(page, { count: 8 });
  const boxes = await laneBoxes(page);
  expect(boxes.every((box) => box.height === 80)).toBe(true);
  const lanes = page.locator("[data-lanes]");
  expect(await lanes.evaluate((el) => el.scrollHeight > el.clientHeight + 100)).toBe(true);
  expect((await lanes.boundingBox()).y + (await lanes.boundingBox()).height).toBeLessThanOrEqual(LAPTOP.height);
  await shoot(page, "race-control/eight-1280");
});

// The whole race's strip, the box in it for the part the lanes show, and where that box is.
const overview = (page) => {
  const strip = page.getByLabel(/^The whole race/);
  return { strip, box: strip.locator("rect.stroke-ring"), left: async () => (await strip.locator("rect.stroke-ring").boundingBox()).x };
};

test("the box in the whole race's strip is dragged from where it is held, past the start and back", async ({ page }) => {
  await openPage(page, { state: "ended", racedMs: 170_000 });
  for (let press = 0; press < 5; press += 1) await page.getByRole("button", { name: "Zoom in" }).click();
  const { strip, box, left } = overview(page);
  await page.evaluate(() => {
    window.dragsStarted = 0;
    window.addEventListener("dragstart", () => (window.dragsStarted += 1));
  });
  const first = await box.boundingBox();
  const heldAt = first.x + 6;
  const y = first.y + 16;
  await page.mouse.move(heldAt, y);
  await page.mouse.down();
  await page.mouse.move(heldAt + 40, y, { steps: 4 });
  expect(Math.abs((await left()) - first.x - 40)).toBeLessThan(2);
  // Off the strip to the left, over the words beside it, where the browser would select them.
  const start = await strip.boundingBox();
  await page.mouse.move(start.x - 80, y + 30, { steps: 10 });
  expect(Math.abs((await left()) - start.x)).toBeLessThan(2);
  await page.mouse.up();
  expect(await page.evaluate(() => window.getSelection().toString())).toBe("");
  await page.mouse.move(start.x + 6, y);
  await page.mouse.down();
  await page.mouse.move(start.x + 106, y, { steps: 10 });
  expect(Math.abs((await left()) - start.x - 100)).toBeLessThan(2);
  await page.mouse.up();
  expect(await page.evaluate(() => window.dragsStarted)).toBe(0);
});

test("Ctrl and scroll over the lanes zooms in on the moment under the pointer", async ({ page }) => {
  await openPage(page, { state: "ended", racedMs: 170_000 });
  const { box } = overview(page);
  const before = await box.boundingBox();
  await page.locator("[data-lane='1'] [data-flag='L2']").hover();
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -300);
  await page.keyboard.up("Control");
  await expect.poll(async () => (await box.boundingBox()).width).toBeLessThan(before.width - 20);
  await expect(page.locator("[data-lane='1'] [data-flag='L2']")).toHaveCount(1);
});

test("a lap selected on the timeline says when and how it was timed, and Esc clears it", async ({ page }) => {
  const { race } = await openPage(page);
  await page.locator("[data-lane='1'] [data-flag='L1']").click();
  const lap = race.page.score.pilots[0].passes[1].atMs - race.page.toneAtMs;
  const panel = page.getByRole("complementary", { name: "The race's details" });
  await expect(panel).toContainText(`Lap 1 at ${Math.floor(lap / 60000)}:${((lap % 60000) / 1000).toFixed(3).padStart(6, "0")}`);
  await expect(panel).toContainText("Timed by the timer: a peak of 2400 on timer slot 1.");
  await expect(page.locator("[data-lane='1'] [data-flag='L1'] rect.fill-selected")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(panel).not.toContainText("Timed by the timer");
});

test("a threshold raised for one pilot previews on their lane, and Send gives it to the timer", async ({ page }) => {
  const { sent } = await openPage(page);
  const raise = page.getByRole("button", { name: "Raise KPV's threshold" });
  await raise.click();
  await raise.click();
  await expect(page.locator("[data-lane='1']")).toContainText("900 · not sent");
  await page.locator("[data-lane='1']").getByRole("button", { name: "Send" }).click();
  await expect.poll(() => sent).toEqual([{ kind: "threshold", timerSlot: 1, value: 900 }]);
  await expect(page.locator("[data-lane='1']")).not.toContainText("not sent");
});

test("on an FPVGate, the threshold moves in its own steps, from its own default", async ({ page }) => {
  const { sent } = await openPage(page, { timer: "fpvgate" });
  const raised = FPVGATE_SHAPE.timerSlotFields[0].initial + 2 * FPVGATE_SHAPE.levels.thresholdStep;
  const raise = page.getByRole("button", { name: "Raise KPV's threshold" });
  await raise.click();
  await raise.click();
  await expect(page.locator("[data-lane='1']")).toContainText(`${raised} · not sent`);
  await page.locator("[data-lane='1']").getByRole("button", { name: "Send" }).click();
  await expect.poll(() => sent).toEqual([{ kind: "threshold", timerSlot: 1, value: raised }]);
  await expect(page.locator("[data-lane='1']").getByText("Threshold")).toHaveAttribute("title", /level the signal has to rise above/);
  await shoot(page, "race-control/fpvgate-1280");
});

test("on a NaeTime timer left to set its own levels, each lane shows its threshold with nothing to change", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await openPage(page, { timer: "naetime" });
  const lane = page.locator("[data-lane='1']");
  await expect(lane).toContainText(`Threshold${NAETIME_SHAPE.timerSlotFields[0].initial}auto`);
  await expect(page.getByRole("button", { name: /threshold/ })).toHaveCount(0);
  await shoot(page, "race-control/naetime-1280");
  expect(errors).toEqual([]);
});

test("the profile the race's levels are from is beside its rules, on the timeline and the table, and leads to the Timing page", async ({ page }) => {
  await openPage(page, { state: "ended" });
  const profile = page.getByRole("link", { name: "Sports hall profile" });
  await expect(profile).toHaveAttribute("href", "/timing");
  await page.getByRole("button", { name: "Table", exact: true }).click();
  await expect(page.getByRole("table").first()).toBeVisible();
  await expect(profile).toBeVisible();
});

test("a race read back after it was finalised: no controls, and a way back to the race being run", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await openPage(page, { heat: true, state: "ended" });
  const panel = page.getByRole("complementary", { name: "The race's details" });
  await expect(panel).toContainText("Finalised");
  await expect(panel.getByRole("link", { name: "Back to the race being run" })).toHaveAttribute("href", "/race-control");
  await expect(page.getByRole("button", { name: /threshold/ })).toHaveCount(0);
  await expect(page.locator("[data-lane='1']")).toContainText("Threshold800");
  await expect(page.getByText("Sports hall profile")).toBeVisible();
  await expect(page.getByRole("link", { name: "Sports hall profile" })).toHaveCount(0);
  await shoot(page, "race-control/finished-1280");
  await expect(panel.getByRole("heading", { name: "Next race" })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the side panel has the pilots by position on track until the race is finalised, then by its result", async ({ page }) => {
  const placesUnder = (heading) => {
    const block = page.getByRole("complementary", { name: "The race's details" }).locator("section", { has: page.getByRole("heading", { name: heading }) });
    return block.locator("tbody tr td:nth-child(2)");
  };
  await openPage(page, { count: 3, state: "ended" });
  await expect(placesUnder("On track")).toHaveText(["KPV", "Vortex", "Ghost"]);

  const [first, second, third] = raceControlPage({ count: 3 }).page.results;
  const ranked = [second, first, third].map((result, idx) => ({ ...result, position: idx + 1, disqualified: false }));
  await openPage(page, { count: 3, heat: true, state: "ended", ranked });
  await expect(placesUnder("Results")).toHaveText(["Vortex", "KPV", "Ghost"]);
  await expect(page.getByRole("heading", { name: "On track" })).toHaveCount(0);
});

test("the side panel lists the next race, each pilot with their channel, for pilots who ask", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const seat = (pilotId, callsign, frequencyMhz) => ({ pilotId, label: null, frequencyMhz, callsign, name: callsign });
  const upNext = {
    slotKey: "qualifying:2:1",
    name: "R2 H4",
    fullName: "Round 2, Heat 4 of 4",
    nameInRound: "Heat 4",
    roundNumber: 2,
    waiting: false,
    seats: [seat(21, "Sparky", 5658), seat(22, "KTo", 5732), { pilotId: null, label: "Q · 9th", frequencyMhz: null, callsign: null, name: null }, seat(24, "Nine_Lives", null)],
  };
  await openPage(page, { upNext });
  const block = page.getByRole("complementary", { name: "The race's details" }).locator("section", { has: page.getByRole("heading", { name: "Next race" }) });
  await expect(block).toContainText("R2 H4");
  await expect(block.getByRole("listitem")).toHaveText(["R1Sparky", "R3KTo", "Q · 9th", "No channelNine_Lives"]);
  await block.scrollIntoViewIfNeeded();
  await shoot(page, "race-control/next-race");
  expect(errors).toEqual([]);
});

test("the Race control tab is in the nav at an event another timing system runs, as for our own timing", async ({ page }) => {
  await signInAsAdmin(page);
  const frame = buildFeedFrame();
  frame.normalized.source = { id: "race-frame-url", type: "race-frame-url" };
  await page.routeWebSocket(/^ws:\/\//, (ws) => ws.send(JSON.stringify(frame)));
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Pages" }).first();
  await expect(nav.getByRole("link", { name: "Race control" })).toBeVisible({ timeout: 15_000 });

  await openPage(page);
  await expect(page.getByRole("navigation", { name: "Pages" }).first().getByRole("link", { name: "Race control" })).toHaveAttribute("aria-current", "page");
});
