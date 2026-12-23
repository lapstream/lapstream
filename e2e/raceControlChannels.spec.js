// Changing a pilot's channel by hand on the Race control page (docs/design/channels.md, "Changing
// one by hand"): in the staged race's lanes and with the pilots of a race still to run, each channel
// opens a menu of the group's, saying which are free and whose the others are; and only shown once
// the line-up is racing. What a change does is the server's (http.formats.test.js,
// raceControlRestage.test.js); it is answered here. The menu itself (SeatMenu.jsx) stays on the
// screen, and keeps Space, which starts the race from anywhere else.
const { test, expect } = require("@playwright/test");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");
const { openRaceControl } = require("./fixtures/raceControlPage");
const { shoot } = require("./fixtures/shoot");

const NEXT_ROUND = "/race-control?slot=qualifying:3:2";
const theRace = (page) => page.getByRole("region", { name: "The race shown" });

const choices = (page) => page.getByRole("dialog").getByRole("region", { name: "Channel" }).getByRole("button");

test("before the start, a pilot's channel opens the group's, and picking a taken one swaps", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const { given } = await openRaceControl(page, { state: "staged" });
  const channel = page.getByLabel("Vortex's channel and timer slot");
  await channel.click();
  await expect(choices(page).filter({ hasText: "swap with" })).toHaveCount(4);
  await expect(choices(page).filter({ hasText: "free" })).not.toHaveCount(0);
  await expect(choices(page).filter({ hasText: "Vortex" })).toBeFocused();
  await shoot(page, "race-control/channels-staged");
  // The name still has room beside the button.
  const name = page.locator("[data-lane='2']").getByText("Vortex", { exact: true }).first();
  expect(await name.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

  await choices(page).filter({ hasText: "swap with" }).first().click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect.poll(() => given.length).toBe(1);
  expect(given[0]).toMatchObject({ path: "/api/events/1/format/nodes/qualifying/lineups/2/channels", body: { pilotId: 101 } });
  await expect(page.getByText(/^Vortex and .+ swapped channels$/)).toBeVisible();
  expect(errors).toEqual([]);
});

test("a race still to run has its pilots' channels to change too, but no timer slots yet", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const { given } = await openRaceControl(page, { state: "staged", rounds: 3 });
  await page.goto(NEXT_ROUND);
  await theRace(page).getByLabel("Vortex's channel").click();
  await expect(page.getByRole("dialog").getByRole("region", { name: "Timer slot" })).toHaveCount(0);
  await shoot(page, "race-control/channels-to-run");
  await choices(page).filter({ hasText: "free" }).first().click();
  await expect(page.getByText("Vortex's channel changed")).toBeVisible();
  expect(given).toHaveLength(1);
  expect(errors).toEqual([]);
});

test("Space in the menu picks, and never starts the race; Escape and a click elsewhere close it", async ({ page }) => {
  const { given, sent } = await openRaceControl(page, { state: "staged" });
  const menu = page.getByRole("dialog");
  const channel = page.getByLabel("Vortex's channel and timer slot");
  await channel.click();
  await expect(choices(page).filter({ hasText: "Vortex" })).toBeFocused();
  await page.keyboard.press("Space");
  await expect(menu).toHaveCount(0);

  await channel.click();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await channel.click();
  await page.getByRole("region", { name: "The race", exact: true }).getByText("Staged").click();
  await expect(menu).toHaveCount(0);
  expect([given, sent]).toEqual([[], []]);
});

test("the menu of the lowest lane, and in a window too short for it, stays on the screen", async ({ page }) => {
  await openRaceControl(page, { state: "staged" });
  const onScreen = async () => {
    const box = await page.getByRole("dialog").boundingBox();
    const { width, height } = page.viewportSize();
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(height);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
  };
  await page.getByLabel("Dr Q's channel and timer slot").click();
  await onScreen();
  await shoot(page, "race-control/channels-lowest-lane");
  await page.setViewportSize({ width: 700, height: 300 });
  await expect(async () => onScreen()).toPass();
  await page.getByRole("dialog").getByRole("button").last().scrollIntoViewIfNeeded();
  await expect(page.getByRole("dialog").getByRole("button").last()).toBeInViewport();
});

test("once the line-up is racing its channels are only shown, there and in its later races, which say why", async ({ page }) => {
  await openRaceControl(page, { state: "racing", rounds: 3 });
  await expect(page.getByLabel(/'s channel/)).toHaveCount(0);
  await page.goto(NEXT_ROUND);
  await expect(theRace(page)).toContainText("You can change its channels once that race is finalised.");
  await expect(theRace(page).getByLabel(/'s channel/)).toHaveCount(0);
  await page.goto("/race-control?slot=qualifying:3:0");
  await expect(theRace(page).getByLabel(/'s channel/), "another line-up's can be").toHaveCount(5);
});
