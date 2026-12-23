// The checks on the Race control page (docs/design/race-control.md, "The checks"): listed in the
// side panel worst first, a click going to the lap, a check marked fine, the flagged lap coloured
// on the timeline and in the table, and the race bar's note opening the page on its check. Race
// control's checks are made up here; the page is fed over intercepted routes.
const { test, expect } = require("@playwright/test");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");
const { openRaceControl, raceControlPage } = require("./fixtures/raceControlPage");
const { shoot } = require("./fixtures/shoot");

// Vortex's lap 1 flagged as long, and Ghost's lap 2 as short, as race control would.
const LONG = { key: "long-lap:101:c5", level: "warn", kind: "long-lap", pilotId: 101, lap: 1, lapMs: 56_000, usualMs: 35_000, atMs: 0 };
const SHORT = { key: "short-lap:102:c9", level: "bad", kind: "short-lap", pilotId: 102, lap: 2, lapMs: 12_000, usualMs: 35_000, atMs: 0 };
const panel = (page) => page.getByRole("complementary", { name: "The race's details" });

test("the checks are listed worst first; a click goes to the lap, and Mark as fine sends it", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const { sent } = await openRaceControl(page, { checks: [SHORT, LONG] });
  const rows = panel(page).getByRole("listitem").filter({ hasText: /usual lap/ });
  await expect(rows).toHaveText([/Ghost: lap 2 is 12\.00, under half the usual lap of 35\.00/, /Vortex: lap 1 is 56\.00, against a usual lap of 35\.00/]);
  await expect(page.locator("[data-lane='2'] text.fill-warn")).toHaveCount(1);
  await expect(page.locator("[data-lane='3'] text.fill-destructive")).toHaveCount(1);

  await rows.nth(1).getByRole("button", { name: /Vortex: lap 1/ }).click();
  await expect(page.locator("[data-lane='2'] [data-flag='L1'] rect.fill-selected")).toHaveCount(1);
  await expect(page.getByText(/Showing 0:00 to 0:5\d/)).toBeVisible();
  await shoot(page, "race-control/checks-1280");

  await rows.nth(1).getByRole("button", { name: "Mark as fine" }).click();
  await expect.poll(() => sent).toEqual([{ ops: [{ op: "fine", check: LONG.key }] }]);
  expect(errors).toEqual([]);
});

test("a pass the minimum lap left out opens on that pass, to count it as a lap", async ({ page }) => {
  const { page: made } = raceControlPage({ count: 5, doubled: true });
  const { id: crossingId } = made.score.crossings.find((crossing) => crossing.status === "too-soon");
  const leftOut = { key: `left-out-lap:100:c${crossingId}`, level: "bad", kind: "left-out-lap", pilotId: 100, crossingId, gapMs: 9500, from: "last", minLapMs: 10_000, atMs: Date.now() };
  const { sent } = await openRaceControl(page, { doubled: true, checks: [leftOut] });
  await panel(page).getByRole("button", { name: /was left out\. It is 9\.50 after the last one, and the minimum lap is 10\.00/ }).click();
  await panel(page).getByRole("button", { name: "Count it as a lap" }).click();
  await expect.poll(() => sent).toEqual([{ ops: [{ op: "count", crossingId }] }]);
});

test("a check marked fine says who marked it, and flags its lap no more", async ({ page }) => {
  await openRaceControl(page, { checks: [{ ...LONG, fine: { by: "Robin", atMs: Date.now() } }] });
  await expect(panel(page)).toContainText("Marked fine by Robin");
  await expect(panel(page).getByRole("button", { name: "Mark as fine" })).toHaveCount(0);
  await expect(page.locator("[data-lane='2'] text.fill-warn")).toHaveCount(0);
});

test("in the table a flagged lap's cell is tinted by its check", async ({ page }) => {
  await openRaceControl(page, { checks: [SHORT, LONG] });
  await page.getByRole("group", { name: "Layout" }).getByRole("button", { name: "Table" }).click();
  const tint = (timerSlot, col) => page.locator(`[data-cell='${timerSlot}:${col}']`).evaluate((td) => getComputedStyle(td).color);
  await expect.poll(() => tint(2, 1)).toBe("rgb(229, 168, 46)");
  expect(await tint(3, 2)).toBe("rgb(229, 89, 78)");
  expect(await tint(1, 1)).not.toBe("rgb(229, 168, 46)");
});

test("the race bar's note opens the page on its check", async ({ page }) => {
  await openRaceControl(page, { checks: [SHORT, LONG] });
  await page.getByRole("region", { name: "The race" }).getByRole("link", { name: "2 checks to look at" }).click();
  await expect(page.locator("[data-lane='3'] [data-flag='L2'] rect.fill-selected")).toHaveCount(1);
  await expect(page).toHaveURL(/\/race-control$/);
});
