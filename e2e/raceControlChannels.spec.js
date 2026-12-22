// Changing a pilot's channel by hand on the Race control page (docs/design/channels.md, "Changing
// one by hand"): in the staged race's lanes and with the pilots of a race still to run, each a list
// of the group's channels saying which are free and whose the others are; and only shown once the
// line-up is racing. What a change does is the server's (http.formats.test.js,
// raceControlRestage.test.js); it is answered here.
const { test, expect } = require("@playwright/test");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");
const { openRaceControl } = require("./fixtures/raceControlPage");
const { shoot } = require("./fixtures/shoot");

const NEXT_ROUND = "/race-control?slot=qualifying:3:2";
const theRace = (page) => page.getByRole("region", { name: "The race shown" });

test("before the start, a pilot's channel lists the group's, and picking a taken one swaps", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const { given } = await openRaceControl(page, { state: "staged" });
  const channel = page.getByLabel("Vortex's channel");
  const options = await channel.locator("option").allTextContents();
  expect(options.filter((text) => text.endsWith(", free")).length).toBeGreaterThan(0);
  expect(options.filter((text) => text.includes(", swap with ")).length).toBe(4);
  await shoot(page, "race-control/channels-staged");
  // The name still has room beside the drop-down.
  const name = page.locator("[data-lane='2']").getByText("Vortex", { exact: true });
  expect(await name.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

  const swap = options.find((text) => text.includes(", swap with "));
  await channel.selectOption({ label: swap });
  await expect.poll(() => given.length).toBe(1);
  expect(given[0]).toMatchObject({ path: "/api/events/1/format/nodes/qualifying/lineups/2/channels", body: { pilotId: 101 } });
  await expect(page.getByText(/^Vortex and .+ swapped channels$/)).toBeVisible();
  expect(errors).toEqual([]);
});

test("a race still to run has its pilots' channels to change too", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const { given } = await openRaceControl(page, { state: "staged", rounds: 3 });
  await page.goto(NEXT_ROUND);
  const channel = theRace(page).getByLabel("Vortex's channel");
  await expect(channel).toBeVisible();
  const free = (await channel.locator("option").allTextContents()).find((text) => text.endsWith(", free"));
  await shoot(page, "race-control/channels-to-run");
  await channel.selectOption({ label: free });
  await expect(page.getByText("Vortex's channel changed")).toBeVisible();
  expect(given).toHaveLength(1);
  expect(errors).toEqual([]);
});

test("once the line-up is racing its channels are only shown, there and in its later races, which say why", async ({ page }) => {
  await openRaceControl(page, { state: "racing", rounds: 3 });
  await expect(page.getByLabel(/'s channel$/)).toHaveCount(0);
  await page.goto(NEXT_ROUND);
  await expect(theRace(page)).toContainText("You can change its channels once that race is finalised.");
  await expect(theRace(page).getByLabel(/'s channel$/)).toHaveCount(0);
  await page.goto("/race-control?slot=qualifying:3:0");
  await expect(theRace(page).getByLabel(/'s channel$/), "another line-up's can be").toHaveCount(5);
});
