// The Race control page's table (docs/design/race-control.md, "The Race control page"): the race
// as a row per pilot and a column per crossing, at 1280 x 720 and 1920 x 1080; typing a lap time
// or a race time, inserting a lap, an empty cell, the keys, and the selection it shares with the
// timeline. Each change is checked by what the page sends race control, answered here; nothing
// reaches the server.
const { test, expect } = require("@playwright/test");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");
const { openRaceControl } = require("./fixtures/raceControlPage");
const { shoot } = require("./fixtures/shoot");

const LAPTOP = { width: 1280, height: 720 };
const WIDE = { width: 1920, height: 1080 };

// The page opened on a made-up race (openRaceControl's options), switched to the table.
async function openTable(page, options = {}) {
  const opened = await openRaceControl(page, options);
  await page.getByRole("group", { name: "Layout" }).getByRole("button", { name: "Table" }).click();
  await expect(page.locator("[data-row]")).toHaveCount(opened.race.page.race.seats.length);
  return opened;
}

const cell = (page, timerSlot, col) => page.locator(`[data-cell='${timerSlot}:${col}']`);
const panel = (page) => page.getByRole("complementary", { name: "The race's details" });
// Pilot `seat`'s passes, as ms after the tone, from the race as the page was given it.
const passesOf = (race, seat) => race.page.score.pilots[seat - 1].passes.map((pass) => pass.atMs - race.page.toneAtMs);

for (const size of [LAPTOP, WIDE]) {
  test(`at ${size.width}x${size.height} the table has a row per pilot and a column per crossing, inside the screen`, async ({ page }) => {
    const errors = trackConsoleErrors(page);
    const { race } = await openTable(page, { size });
    const region = page.getByRole("region", { name: "The race table" });
    await expect(region.locator("thead th")).toHaveText(["Track", "Pilot", "Laps", "Time", "Best", "HS", "L1", "L2", "L3"]);
    const [holeshot, first] = passesOf(race, 1);
    await expect(cell(page, 1, 1)).toHaveText(((first - holeshot) / 1000).toFixed(2));
    await expect(cell(page, 1, 0)).toHaveText((holeshot / 1000).toFixed(2));
    await expect(cell(page, 1, 3)).toHaveText("–");
    const table = await region.boundingBox();
    expect(table.x + table.width).toBeLessThanOrEqual(size.width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width);
    await shoot(page, `race-control/table-${size.width}`);
    expect(errors).toEqual([]);
  });
}

test("a lap time typed into a cell moves its crossing to the lap's start plus it, timed by hand", async ({ page }) => {
  const { race, sent } = await openTable(page);
  const [holeshot] = passesOf(race, 1);
  await cell(page, 1, 1).click();
  await page.keyboard.press("3");
  const box = page.getByRole("textbox", { name: "Time" });
  await expect(box).toBeFocused();
  await expect(page.getByText("KPV's L1: type the lap's time; the next lap takes up the difference")).toBeVisible();
  await page.keyboard.type("4.5");
  await shoot(page, "race-control/table-typing-1280");
  await page.keyboard.press("Enter");
  await expect.poll(() => sent).toEqual([
    {
      ops: [
        { op: "stop", crossingId: race.page.score.pilots[0].passes[1].crossingId },
        { op: "add-lap", pilotId: 100, atMs: race.page.toneAtMs + holeshot + 34_500, how: "typed" },
      ],
    },
  ]);
  await expect(box).toHaveCount(0);
});

test("with race times, a time typed in is when the crossing came, from the tone", async ({ page }) => {
  const { race, sent } = await openTable(page);
  await page.getByRole("group", { name: "The cells show" }).getByRole("button", { name: "Race times" }).click();
  await cell(page, 2, 1).dblclick();
  await page.getByRole("textbox", { name: "Time" }).fill("0:40.12");
  await page.keyboard.press("Enter");
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].ops[1]).toEqual({ op: "add-lap", pilotId: 101, atMs: race.page.toneAtMs + 40_120, how: "typed" });
});

test("Insert puts a new lap before the selected one, and an empty cell takes the next", async ({ page }) => {
  const { race, sent } = await openTable(page);
  const [, first, second] = passesOf(race, 1);
  await cell(page, 1, 2).click();
  await page.keyboard.press("Insert");
  await expect(page.getByText("A new lap for KPV, before L2: type its lap time")).toBeVisible();
  await page.getByRole("textbox", { name: "Time" }).fill("20");
  await page.keyboard.press("Enter");
  await cell(page, 1, 3).click();
  await page.keyboard.press("5");
  await page.keyboard.press("Enter");
  await expect.poll(() => sent).toEqual([
    { ops: [{ op: "add-lap", pilotId: 100, atMs: race.page.toneAtMs + first + 20_000, how: "typed" }] },
    { ops: [{ op: "add-lap", pilotId: 100, atMs: race.page.toneAtMs + second + 5000, how: "typed" }] },
  ]);
});

test("a time out of order is refused, saying where it has to go, and nothing is sent", async ({ page }) => {
  const { sent } = await openTable(page);
  await cell(page, 1, 1).dblclick();
  await page.getByRole("textbox", { name: "Time" }).fill("1:30");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toContainText("It has to come after HS at");
  await expect(page.getByRole("alert")).toContainText("and before L2 at");
  expect(sent).toEqual([]);
});

test("the arrows move between cells, Tab saves and moves right, and Delete takes a lap away", async ({ page }) => {
  const { race, sent } = await openTable(page);
  await cell(page, 1, 1).click();
  await page.keyboard.press("ArrowDown");
  await expect(panel(page)).toContainText("Vortex · timer slot 2");
  await expect(panel(page)).toContainText("Lap 1 at");
  await page.keyboard.press("Enter");
  await page.getByRole("textbox", { name: "Time" }).fill("36");
  await page.keyboard.press("Tab");
  await expect(panel(page)).toContainText("Lap 2 at");
  await page.keyboard.press("Delete");
  const vortex = race.page.score.pilots[1].passes;
  await expect.poll(() => sent.map(({ ops }) => ops.map((op) => op.op))).toEqual([["stop", "add-lap"], ["stop"]]);
  expect(sent[1].ops[0]).toEqual({ op: "stop", crossingId: vortex[2].crossingId });
});

test("a detection left out sits in the lap it came during, and selecting it says why", async ({ page }) => {
  const { race } = await openTable(page, { doubled: true });
  const double = race.page.crossings.at(-1);
  const ring = cell(page, 1, 2).locator(`[data-detection='crossing:${double.id}']`);
  await expect(ring).toHaveCount(1);
  await ring.click();
  await expect(panel(page)).toContainText("Not counted: it came within the minimum lap of a lap that counts.");
  await shoot(page, "race-control/table-ring-1280");
});

test("the selection carries between the layouts, and Show on the timeline opens on the lap", async ({ page }) => {
  await openRaceControl(page);
  await page.locator("[data-lane='1'] [data-flag='L1']").click();
  await page.getByRole("group", { name: "Layout" }).getByRole("button", { name: "Table" }).click();
  // The cursor's outline, in the selection's orange (--selected, #ffa133).
  await expect.poll(() => cell(page, 1, 1).evaluate((td) => getComputedStyle(td).boxShadow)).toContain("rgb(255, 161, 51)");
  expect(await cell(page, 1, 2).evaluate((td) => getComputedStyle(td).boxShadow)).toBe("none");
  await expect(panel(page).getByText("Ins", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Show on the timeline" }).click();
  await expect(page.locator("[data-lane='1'] [data-flag='L1'] rect.fill-selected")).toHaveCount(1);
  await expect(page.getByText("Showing 0:00 to 0:49")).toBeVisible();
});
