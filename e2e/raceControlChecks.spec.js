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

// Nothing about a split holds up a race: a timer that went quiet is one check, and a split missed while its
// timer worked is only a note under the pilot's name.
test("a quiet split timer is a check that opens the timeline there, and a missed split a note under the pilot's name", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const splitGaps = [
    { pilotId: 101, split: 2, laps: [1] },
    { pilotId: 102, split: 1, laps: null },
  ];
  const quiet = (toneAtMs) => [{ fromMs: toneAtMs + 42_000, untilMs: toneAtMs + 70_000 }];
  const toneOf = (made) => made.page.toneAtMs;
  const nowMs = Date.now();
  const toneAtMs = toneOf(raceControlPage({ count: 5, nowMs }));
  const { sent } = await openRaceControl(page, { nowMs, splitGaps, checks: [{ key: "split-quiet:2:1", level: "warn", kind: "split-quiet", split: 2, quiet: quiet(toneAtMs), atMs: toneAtMs + 42_000 }] });
  // Under each one's name, in the same label.
  const under = (name) => page.getByText(name, { exact: true }).locator("xpath=../..").filter({ has: page.getByRole("button", { name: `${name}'s threshold` }) });
  await expect(under("Vortex")).toContainText("no S2 on lap 1");
  await expect(under("Ghost")).toContainText("no times at S1");
  await expect(under("KPV")).not.toContainText(/S[12]/);

  const row = panel(page).getByRole("listitem").filter({ hasText: "Split 2 was quiet from 0:42 to 1:10" });
  await row.getByRole("button", { name: /Split 2 was quiet/ }).click();
  await expect(page.getByText(/Showing 0:3\d to 1:1\d/)).toBeVisible();
  await shoot(page, "race-control/split-quiet");
  await row.getByRole("button", { name: "Mark as fine" }).click();
  await expect.poll(() => sent).toEqual([{ ops: [{ op: "fine", check: "split-quiet:2:1" }] }]);
  expect(errors).toEqual([]);
});

test("the race bar's note opens the page on its check", async ({ page }) => {
  await openRaceControl(page, { checks: [SHORT, LONG] });
  await page.getByRole("region", { name: "The race" }).getByRole("link", { name: "2 checks to look at" }).click();
  await expect(page.locator("[data-lane='3'] [data-flag='L2'] rect.fill-selected")).toHaveCount(1);
  await expect(page).toHaveURL(/\/race-control$/);
});
