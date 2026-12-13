// The Timing page: the source, race control's timer and its setup, and the active event's pads
// check. Every save is answered in the test, never sent, because a settings save restarts ingest
// on whatever server the tests run against.
const { test, expect } = require("@playwright/test");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");
const { shoot } = require("./fixtures/shoot");

// The settings route answered here: `over` on top of the server's own, and every POST merged in
// and kept in `saved`.
async function answerSettings(page, over, saved = []) {
  let settings = null;
  await page.route("**/api/settings", async (route) => {
    if (route.request().method() === "POST") {
      const sent = route.request().postDataJSON();
      saved.push(sent);
      settings = { ...settings, ...sent };
    } else {
      settings = { ...(await (await route.fetch()).json()).data, ...over };
    }
    await route.fulfill({ json: { data: settings, error: null } });
  });
  return saved;
}

test("the Timing page shows the source and its buttons", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  await page.goto("/timing");
  await expect(page.locator("[data-slot=card-title]", { hasText: /^Source$/ })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: /Start Source|Pause Source|Resume Source/ })).toBeVisible();
  await expect(page.getByRole("banner").getByRole("link", { name: "Timing", exact: true })).toHaveAttribute("aria-current", "page");
  expect(errors).toEqual([]);
});

test("with nothing chosen, as on a fresh install, Start waits for a source", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  const saved = await answerSettings(page, { source: "none", sourceEnabled: false, sourcePaused: false, raceControlTimers: [] });
  await page.goto("/timing");
  const source = page.getByLabel("Source", { exact: true });
  await expect(source).toHaveValue("none", { timeout: 15_000 });
  await expect(page.getByText("Choose how the races are timed, then start it.")).toBeVisible();
  const start = page.getByRole("button", { name: "Start Source" });
  await expect(start).toBeDisabled();
  await source.selectOption("mock");
  await expect(start).toBeEnabled();
  expect(saved.at(-1).source).toBe("mock");
  expect(errors).toEqual([]);
});

test("race control's source settings choose its timer, and a LapRF's address", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  const saved = await answerSettings(page, { source: "race-control", sourceEnabled: false, raceControlTimers: [{ type: "virtual" }] });
  await page.goto("/timing");
  const timer = page.getByLabel("Timer", { exact: true });
  await expect(timer).toHaveValue("virtual", { timeout: 15_000 });
  await expect(page.getByLabel("Timer's address")).toHaveCount(0);

  await timer.selectOption("laprf");
  const address = page.getByLabel("Timer's address");
  await expect(address).toBeVisible();
  await address.fill("192.168.1.10");
  await address.blur();
  await expect.poll(() => saved.at(-1)?.raceControlTimers).toEqual([{ type: "laprf", address: "192.168.1.10" }]);
  await shoot(page, "timing/race-control-timer");
  expect(errors).toEqual([]);
});

test("race control with no timer chosen says so and can't start; choosing one saves it as the timer in use", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  const saved = await answerSettings(page, { source: "race-control", sourceEnabled: false, raceControlTimers: [] });
  await page.goto("/timing");
  const timer = page.getByLabel("Timer", { exact: true });
  await expect(timer).toHaveValue("none", { timeout: 15_000 });
  await expect(page.getByText("Choose the timer on the start/finish line.")).toBeVisible();
  const start = page.getByRole("button", { name: "Start Source" });
  await expect(start).toBeDisabled();
  await timer.selectOption("virtual");
  await expect.poll(() => saved.at(-1)?.raceControlTimers).toEqual([{ type: "virtual" }]);
  await expect(start).toBeEnabled();
  expect(errors).toEqual([]);
});

// The pads check belongs to the active event, so it saves on the event, and a running source
// doesn't lock it.
test("the pads check saves on the active event, with race control running", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  await answerSettings(page, { source: "race-control", sourceEnabled: true, sourcePaused: false, raceControlTimers: [{ type: "virtual" }] });
  await page.route("**/api/race-control/timer", (route) =>
    route.fulfill({ json: { data: { name: "Virtual LapRF", measuring: false, measureMs: 5000, receivers: [] }, error: null } })
  );
  const event = { id: 7, name: "Whoop night", checkPads: 0, isActive: 1 };
  await page.route("**/api/events/active", (route) => route.fulfill({ json: { data: event, error: null } }));
  const puts = [];
  await page.route("**/api/events/7", async (route) => {
    puts.push(route.request().postDataJSON());
    await route.fulfill({ json: { data: { ...event, checkPads: 1 }, error: null } });
  });
  await page.goto("/timing");

  const check = page.getByLabel("Check each pilot is seen on their channel before a race starts");
  await expect(check).not.toBeChecked({ timeout: 15_000 });
  await expect(check).toBeEnabled();
  await expect(page.getByText("For this event, Whoop night.")).toBeVisible();
  await check.check();
  await expect.poll(() => puts).toEqual([{ checkPads: true }]);
  await expect(check).toBeChecked();
  expect(errors).toEqual([]);
});

// Race control's timer setup below the source, with the settings and the setup's routes answered
// here: race control running on the virtual LapRF, receiver 1 measured half an hour ago.
test("the timer setup saves each receiver in use or not, its gain and default threshold, and measures the backgrounds", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  const halfHourAgo = Date.now() - 30 * 60_000;
  let setup = {
    name: "Virtual LapRF",
    measuring: false,
    measureMs: 5000,
    receivers: [843, 969, 908, 909, 859, 954, 1009, 947].map((background, idx) => ({ inUse: true, gain: null, threshold: 800, background, measuredAtMs: idx === 0 ? halfHourAgo : null })),
  };
  const puts = [];
  await answerSettings(page, { source: "race-control", sourceEnabled: true, sourcePaused: false, raceControlTimers: [{ type: "virtual" }] });
  await page.route("**/api/race-control/timer", async (route) => {
    if (route.request().method() === "PUT") {
      const sent = route.request().postDataJSON();
      puts.push(sent);
      setup = { ...setup, receivers: setup.receivers.map((receiver, idx) => ({ ...receiver, ...sent.receivers[idx] })) };
    }
    await route.fulfill({ json: { data: setup, error: null } });
  });
  let measure = null;
  await page.route("**/api/race-control/timer/backgrounds", async (route) => {
    await new Promise((resolve) => (measure = resolve));
    setup = { ...setup, receivers: setup.receivers.map((receiver) => ({ ...receiver, background: receiver.background + 2, measuredAtMs: Date.now() })) };
    await route.fulfill({ json: { data: setup, error: null } });
  });
  await page.goto("/timing");

  const panel = page.locator("[data-slot=card]", { has: page.locator("[data-slot=card-title]", { hasText: /^Timer setup$/ }) });
  await expect(panel.getByRole("row")).toHaveCount(9, { timeout: 15_000 });
  await expect(panel.getByRole("row").nth(1)).toContainText("843");
  await expect(panel.getByRole("row").nth(1)).toContainText("30 minutes ago");
  await expect(panel.getByRole("row").nth(2)).toContainText("Its own, known");
  const save = panel.getByRole("button", { name: "Save", exact: true });
  await expect(save).toBeDisabled();

  await panel.getByLabel("Receiver 1's gain").fill("40");
  await panel.getByLabel("Receiver 2's default threshold").fill("1100");
  await panel.getByLabel("Receiver 3 in use").uncheck();
  await expect(panel.getByRole("row").nth(3)).toHaveCSS("opacity", "0.5");
  await expect(save).toBeEnabled();
  await shoot(page, "timing/timer-setup", { clip: await panel.boundingBox() });
  await save.click();
  await expect.poll(() => puts.length).toBe(1);
  expect(puts[0].receivers.slice(0, 3)).toEqual([
    { inUse: true, gain: 40, threshold: 800 },
    { inUse: true, gain: null, threshold: 1100 },
    { inUse: false, gain: null, threshold: 800 },
  ]);
  await expect(save).toBeDisabled();

  await panel.getByRole("button", { name: "Measure backgrounds" }).click();
  await expect(panel.getByRole("button", { name: "Measuring for 5 s…" })).toBeDisabled();
  measure();
  await expect(panel.getByRole("row").nth(1)).toContainText("845");
  await expect(panel.getByRole("row").nth(1)).toContainText("Just now");
  expect(errors).toEqual([]);
});
