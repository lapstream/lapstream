// Custom thresholds (docs/design/race-control.md, "Custom thresholds"): the panel in a pilot's lane that sends, resets and
// restores one, and the Timing page's list of them. The race and the list are made up; each change is checked by
// what the page sends.
const { test, expect } = require("@playwright/test");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");
const { openRaceControl } = require("./fixtures/raceControlPage");
const { shoot } = require("./fixtures/shoot");
const { RUNNING, YOURS, answerCustomThresholds, answerSettings, answerTimers, fpvgateTimer } = require("./fixtures/timingPage");

const iconOf = (page, name) => page.getByRole("button", { name: new RegExp(`^${name}'s threshold`) });
const panelOf = (page, name) => page.getByRole("dialog", { name: `${name}'s threshold` });
const press = async (panel, name, times = 1) => {
  for (let time = 0; time < times; time += 1) await panel.getByRole("button", { name, exact: true }).click();
};
const value = (panel) => panel.locator("output");

test("a new threshold is drawn on the pilot's lane, in full view, until it is sent for them", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const { race, sent } = await openRaceControl(page);
  const own = race.page.customThresholds[0];
  const { step } = race.page.race.levels.threshold;
  await expect(page.locator("[data-custom]")).toHaveCount(0);
  await iconOf(page, "KPV").click();
  const panel = panelOf(page, "KPV");
  await expect(panel).toContainText("This is the default threshold.");
  await expect(panel.getByRole("button", { name: "Send" })).toBeDisabled();
  await expect(panel.getByRole("button", { name: "Reset" })).toBeDisabled();

  await press(panel, "Lower", 2);
  const lane = page.locator("[data-lane='1']");
  const lowered = own.defaultThreshold - 2 * step;
  await expect(lane.locator("[data-pending]")).toHaveAttribute("data-pending", String(lowered));
  await expect(panel).toContainText("Not sent yet. It will be saved for KPV, on every timer.");
  // Over every peak in view, to judge it by, and not only from now on.
  const widthOf = async (part) => (await lane.locator(part).boundingBox()).width;
  expect(await widthOf("[data-pending]")).toBeGreaterThanOrEqual(await widthOf("[data-plot]"));
  const [laneBox, panelBox] = [await lane.boundingBox(), await panel.boundingBox()];
  expect(panelBox.y).toBeGreaterThanOrEqual(laneBox.y + laneBox.height);
  await shoot(page, "race-control/threshold-panel");
  await press(panel, "Send");
  await expect.poll(() => sent).toEqual([{ kind: "threshold", pilotId: 100, value: lowered }]);
  await expect(page.getByText("KPV now has a custom threshold, saved in the Sports hall profile.")).toBeVisible();
  await expect(panel).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("closing the panel, or opening another pilot's, forgets a threshold not sent, and Space in it doesn't start the race", async ({ page }) => {
  const { sent } = await openRaceControl(page, { state: "staged" });
  await iconOf(page, "KPV").click();
  await page.keyboard.press("Space");
  await press(panelOf(page, "KPV"), "Raise");
  await expect(page.locator("[data-lane='1'] [data-pending]")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-pending]")).toHaveCount(0);
  await expect(iconOf(page, "KPV")).toBeFocused();

  await iconOf(page, "KPV").click();
  await press(panelOf(page, "KPV"), "Raise");
  await iconOf(page, "Dr Q").click();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  // The last lane has no room under it, so its panel is over it.
  const [lane, panel] = [await page.locator("[data-lane='5']").boundingBox(), await panelOf(page, "Dr Q").boundingBox()];
  expect(panel.y + panel.height).toBeLessThanOrEqual(lane.y);
  await expect(page.locator("[data-pending]")).toHaveCount(0);
  expect(sent).toEqual([]);
});

test("a pilot's custom threshold has a dot and the default beside it, and − and + stop on the default and at the lowest", async ({ page }) => {
  const { race } = await openRaceControl(page, { customs: [{ seat: 0, ofDefault: 0.9, on: true }] });
  const { custom, defaultThreshold, lowest } = race.page.customThresholds[0];
  await expect(page.getByRole("button", { name: `KPV's threshold, ${custom} (custom)` }).locator("[data-custom]")).toBeVisible();
  await expect(page.locator("[data-default]")).toHaveCount(1);
  await iconOf(page, "KPV").click();
  const panel = panelOf(page, "KPV");
  await expect(panel).toContainText(`This is KPV's custom threshold. The default is ${defaultThreshold}.`);
  const { step } = race.page.race.levels.threshold;
  await panel.getByRole("slider").press("ArrowLeft");
  const finer = Number(await value(panel).textContent());
  expect(finer).toBeGreaterThan(custom - step);
  await press(panel, "Raise", Math.ceil((defaultThreshold - finer) / step));
  await expect(value(panel)).toHaveText(String(defaultThreshold));
  await press(panel, "Lower", Math.ceil((defaultThreshold - lowest) / step) + 2);
  await expect(value(panel)).toHaveText(String(lowest));
});

test("Reset puts a pilot back on the default, keeping their custom threshold to restore", async ({ page }) => {
  const customs = [{ seat: 0, ofDefault: 0.75, on: true }, { seat: 1, ofDefault: 0.75, on: false }];
  const { race } = await openRaceControl(page, { customs });
  const changes = await answerCustomThresholds(page);
  await iconOf(page, "KPV").click();
  await press(panelOf(page, "KPV"), "Reset");
  await expect(page.getByText("KPV is back on the default threshold.")).toBeVisible();

  const { custom, defaultThreshold } = race.page.customThresholds[1];
  await expect(iconOf(page, "Vortex")).toHaveAccessibleName(`Vortex's threshold, ${defaultThreshold}`);
  await iconOf(page, "Vortex").click();
  await expect(panelOf(page, "Vortex")).toContainText(`This is the default. Vortex's custom threshold, ${custom}, is off.`);
  await press(panelOf(page, "Vortex"), `Restore ${custom}`);
  await expect(page.getByText("Vortex is back on their custom threshold.")).toBeVisible();
  expect(changes).toEqual([["PATCH", "/100", { on: false }], ["PATCH", "/101", { on: true }]]);
});

test("once the race has ended, the panel says what it was flown at, and a change is for the next race", async ({ page }) => {
  const { sent } = await openRaceControl(page, { state: "ended", customs: [{ seat: 0, ofDefault: 0.75, on: true }] });
  await iconOf(page, "KPV").click();
  const panel = panelOf(page, "KPV");
  await expect(panel).toContainText("This race was flown at 600. A change now is for the next race or a re-run.");
  await press(panel, "Raise");
  await press(panel, "Send");
  await expect.poll(() => sent.length).toBe(1);
});

const BANDIT = { pilotId: 100, name: "Bandit", percent: -20, on: true };
const COMET = { pilotId: 101, name: "Comet", percent: 12, on: false };

// The Timing page with `list` as its custom thresholds, an FPVGate on the start/finish line.
async function openTiming(page, list, onChange) {
  await signInAsAdmin(page);
  await answerSettings(page, { source: "race-control", ...RUNNING, raceControlTimers: [YOURS.fpvgate], raceControlProfile: 1 });
  await answerTimers(page, [fpvgateTimer()]);
  const changes = await answerCustomThresholds(page, list, onChange);
  await page.goto("/timing");
  const section = page.getByRole("region", { name: "Custom thresholds" });
  await expect(section).toBeVisible({ timeout: 15_000 });
  return { changes, section };
}

test("the Timing page lists the pilots' custom thresholds, to turn off and to remove", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const answers = [{ pilots: [{ ...BANDIT, on: false }, COMET] }, { pilots: [COMET] }, { pilots: [] }].map((list) => ({ alike: null, approximateOn: [], ...list }));
  const { changes, section } = await openTiming(page, { pilots: [BANDIT, COMET], alike: null, approximateOn: [] }, () => answers.shift());
  const rows = section.getByRole("listitem");
  await expect(rows.nth(0)).toContainText("20% below default");
  await expect(rows.nth(1)).toContainText("Off");
  await shoot(page, "timing/custom-thresholds");
  await section.getByRole("checkbox", { name: "Use Bandit's custom threshold" }).click();
  await expect(rows.nth(0)).toContainText("Off");
  await section.getByRole("button", { name: "Remove Bandit's custom threshold" }).click();
  await expect(rows).toHaveCount(1);
  await section.getByRole("button", { name: "Remove Comet's custom threshold" }).click();
  await expect(section).toContainText("None yet.");
  expect(changes).toEqual([["PATCH", "/100", { on: false }], ["DELETE", "/100", null], ["DELETE", "/101", null]]);
  expect(errors).toEqual([]);
});

test("the Timing page says when the default looks wrong, and where the backgrounds aren't measured", async ({ page }) => {
  const { section } = await openTiming(page, { pilots: [BANDIT], alike: "below", approximateOn: ["Club FPVGate"] });
  await expect(section).toContainText("the default threshold is probably too high for this venue. Try lowering it on each timer, then remove these.");
  await expect(section).toContainText("The backgrounds haven't been measured on Club FPVGate");
});
