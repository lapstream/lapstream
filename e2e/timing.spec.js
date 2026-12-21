// The Timing page: how the races are timed, chosen in steps over the choice stored; race
// control's strip of timers, each one's settings and setup, and the active event's pads check; and
// another timing system's settings. Every save is answered in the test, never sent, because a
// settings save restarts ingest on whatever server the tests run against.
const { test, expect } = require("@playwright/test");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");
const { shoot } = require("./fixtures/shoot");
const { feedSockets, controlFrame } = require("./fixtures/feedSockets");
const { controlStatus, timerStatus } = require("./fixtures/raceBarStatus");
const { FPVGATE_SHAPE, LAPRF_SHAPE, blankSetup } = require("../server/services/timing/timerSetup");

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

const STOPPED = { sourceEnabled: false, sourcePaused: false };
const RUNNING = { sourceEnabled: true, sourcePaused: false };
const BACKGROUNDS = [843, 969, 908, 909, 859, 954, 1009, 947];

// Eight timer slots in use at a threshold of 800, with these backgrounds, timer slot 1's measured
// at `measuredAtMs`.
const timerSlotsOf = (backgrounds, measuredAtMs = null) => backgrounds.map((background, idx) => ({ inUse: true, threshold: 800, background, measuredAtMs: idx === 0 ? measuredAtMs : null }));
// A LapRF's eight receivers, one for each timer slot, at these gains (null for the timer's own).
const receiversOf = (gains = Array(8).fill(null)) => gains.map((gain) => ({ gain }));
const LAPRF_FIELDS = { timerSlotFields: LAPRF_SHAPE.timerSlotFields, receiverFields: LAPRF_SHAPE.receiverFields, timerFields: LAPRF_SHAPE.timerFields };
// The virtual LapRF on the start/finish line, as race control's timers are listed.
const virtualTimer = (timerSlots = timerSlotsOf(BACKGROUNDS), receivers = receiversOf()) => ({
  key: "virtual",
  type: "virtual",
  address: null,
  role: "Start/finish line",
  setup: { timerSlots, receivers },
  ...LAPRF_FIELDS,
});
// A LapRF at `address`, its backgrounds not measured.
const laprfTimer = (address, role = "Start/finish line") => ({
  key: `laprf ${address}`,
  type: "laprf",
  address,
  role,
  setup: { timerSlots: timerSlotsOf(BACKGROUNDS.map(() => null)), receivers: receiversOf() },
  ...LAPRF_FIELDS,
});

// An FPVGate on a USB cable, at its setup's starting values, its backgrounds measured.
const fpvgateTimer = () => {
  const setup = blankSetup(FPVGATE_SHAPE, { backgrounds: [33, 34, 31, 35, 32, 33, 34, 32] });
  return {
    key: "fpvgate 192.168.7.1",
    type: "fpvgate",
    address: "192.168.7.1",
    role: "Start/finish line",
    setup: { ...setup, timerSlots: setup.timerSlots.map((timerSlot) => ({ ...timerSlot, measuredAtMs: Date.now() - 60_000 })) },
    timerSlotFields: FPVGATE_SHAPE.timerSlotFields,
    receiverFields: FPVGATE_SHAPE.receiverFields,
    timerFields: FPVGATE_SHAPE.timerFields,
  };
};

// Race control's timers answered as `timers`, each read.
async function answerTimers(page, timers) {
  await page.route("**/api/race-control/timers", (route) => route.fulfill({ json: { data: { timers, measureMs: 5000 }, error: null } }));
}

const heading = (page, name) => page.getByRole("heading", { name });
// The breadcrumbs above a step, and the one named `name`.
const breadcrumbs = (page) => page.getByRole("navigation", { name: "Breadcrumb" });
const crumb = (page, name) => breadcrumbs(page).getByRole("button", { name, exact: true });

test("with nothing chosen, the page asks how the races are timed, and its breadcrumbs go back without saving", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  const saved = await answerSettings(page, { source: "none", ...STOPPED, raceControlTimers: [] });
  await page.goto("/timing");
  await expect(heading(page, "How are the races timed?")).toBeVisible({ timeout: 15_000 });
  await expect(breadcrumbs(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Start", exact: true })).toHaveCount(0);
  await expect(page.getByRole("banner").getByRole("link", { name: "Timing", exact: true })).toHaveAttribute("aria-current", "page");
  await shoot(page, "timing/how-timed");

  await page.getByRole("button", { name: /^Race control/ }).click();
  await expect(heading(page, "Which timer is on the start/finish line?")).toBeVisible();
  await expect(page.locator("[aria-disabled=true]", { hasText: "RotorHazard's receivers" })).toContainText("Coming later");
  await expect(page.getByRole("button", { name: /RotorHazard's receivers/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /FPVGate/ })).toContainText("Coming later");
  await shoot(page, "timing/timer-picker");
  await page.getByRole("button", { name: /LapRF 8-Way/ }).click();
  await expect(heading(page, "Where is the LapRF?")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await expect(breadcrumbs(page).getByRole("button")).toHaveText(["How are the races timed?", "Which timer is on the start/finish line?"]);
  await crumb(page, "Which timer is on the start/finish line?").click();
  await expect(heading(page, "Which timer is on the start/finish line?")).toBeVisible();
  await crumb(page, "How are the races timed?").click();

  await page.getByRole("button", { name: /^Another timing system/ }).click();
  await expect(heading(page, "How do its races reach Lapstream?")).toBeVisible();
  await expect(page.locator("[aria-disabled=true]", { hasText: "RotorHazard" })).toContainText("Coming later");
  await crumb(page, "How are the races timed?").click();
  await expect(heading(page, "How are the races timed?")).toBeVisible();
  expect(saved).toEqual([]);
  expect(errors).toEqual([]);
});

// Race control with no timer is what an old settings file can leave: nothing times the races.
test("race control with no timer asks how the races are timed", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  await answerSettings(page, { source: "race-control", ...STOPPED, raceControlTimers: [] });
  await page.goto("/timing");
  await expect(heading(page, "How are the races timed?")).toBeVisible({ timeout: 15_000 });
  await expect(breadcrumbs(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("choosing the virtual LapRF saves race control on it, stopped, and shows its card", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  const saved = await answerSettings(page, { source: "none", ...STOPPED, raceControlTimers: [] });
  await answerTimers(page, [virtualTimer()]);
  await page.goto("/timing");
  await page.getByRole("button", { name: /^Race control/ }).click({ timeout: 15_000 });
  await page.getByRole("button", { name: /Virtual LapRF/ }).click();

  await expect.poll(() => saved.length).toBe(1);
  expect(saved[0]).toMatchObject({ source: "race-control", raceControlTimers: [{ type: "virtual" }], sourceEnabled: false });
  const card = page.getByRole("tab", { name: /Virtual LapRF/ });
  await expect(card).toHaveAttribute("aria-selected", "true");
  await expect(card).toContainText("Stopped");
  await expect(page.getByRole("button", { name: "Start", exact: true })).toBeEnabled();
  await expect(page.getByText("Start race control to set its timer up")).toBeVisible();
  await expect(page.getByRole("tabpanel", { name: /Virtual LapRF/ }).getByLabel("Receiver 1's gain")).toBeDisabled();
  await shoot(page, "timing/race-control-stopped");
  expect(errors).toEqual([]);
});

test("a LapRF's address completes its choice, and its card shows the address", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  const saved = await answerSettings(page, { source: "none", ...STOPPED, raceControlTimers: [] });
  await answerTimers(page, [laprfTimer("192.168.1.10")]);
  await page.goto("/timing");
  await page.getByRole("button", { name: /^Race control/ }).click({ timeout: 15_000 });
  await page.getByRole("button", { name: /LapRF 8-Way/ }).click();
  await page.getByLabel("The LapRF's address").fill(" 192.168.1.10 ");
  await shoot(page, "timing/laprf-address");
  await page.getByRole("button", { name: "Save", exact: true }).click();

  await expect.poll(() => saved.length).toBe(1);
  expect(saved[0]).toMatchObject({ source: "race-control", raceControlTimers: [{ type: "laprf", address: "192.168.1.10" }] });
  await expect(page.getByRole("tab", { name: /LapRF 8-Way/ })).toContainText("192.168.1.10");
  await expect(page.getByLabel("Its address")).toHaveValue("192.168.1.10");
  await shoot(page, "timing/race-control-timer");
  expect(errors).toEqual([]);
});

// FPVGate says "Coming later" until its tests with a drone have run, but can be chosen.
test("an FPVGate's address step starts where one is on a USB cable, and completes its choice", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  const saved = await answerSettings(page, { source: "race-control", ...STOPPED, raceControlTimers: [{ type: "laprf", address: "192.168.1.10" }] });
  await answerTimers(page, [laprfTimer("192.168.1.10")]);
  await page.goto("/timing");
  await page.getByRole("button", { name: "Replace timer" }).click({ timeout: 15_000 });
  await page.getByRole("button", { name: /FPVGate/ }).click();
  await expect(heading(page, "Where is the FPVGate?")).toBeVisible();
  await expect(page.getByLabel("The FPVGate's address")).toHaveValue("192.168.7.1");
  await expect(page.getByRole("link", { name: "networking guide" })).toHaveAttribute("href", /FPVGate.*NETWORKING\.md/);
  await shoot(page, "timing/fpvgate-address");
  await answerTimers(page, [fpvgateTimer()]);
  await page.getByRole("button", { name: "Save", exact: true }).click();

  await expect.poll(() => saved.length).toBe(1);
  expect(saved[0]).toMatchObject({ source: "race-control", raceControlTimers: [{ type: "fpvgate", address: "192.168.7.1" }] });
  await expect(page.getByRole("tab", { name: /FPVGate/ })).toContainText("192.168.7.1");
  expect(errors).toEqual([]);
});

// The page with race control stopped on the virtual LapRF, once its card shows: the card, and
// the settings saved.
async function openStoppedVirtual(page) {
  const saved = await answerSettings(page, { source: "race-control", ...STOPPED, raceControlTimers: [{ type: "virtual" }] });
  await answerTimers(page, [virtualTimer()]);
  await page.goto("/timing");
  const card = page.getByRole("tab", { name: /Virtual LapRF/ });
  await expect(card).toBeVisible({ timeout: 15_000 });
  return { card, saved };
}

test("the selected card's notch ends inside the strip, so the strip doesn't scroll up and down", async ({ page }) => {
  await signInAsAdmin(page);
  const { card } = await openStoppedVirtual(page);

  const strip = page.getByRole("tablist", { name: "Race control's timers" }).locator("..");
  const notch = await card.locator("xpath=following-sibling::span").boundingBox();
  const box = await strip.boundingBox();
  expect(notch.y + notch.height).toBeLessThanOrEqual(box.y + box.height);
  expect(await strip.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0);
});

// Replace timer is a view over the timer stored, so its breadcrumbs return to it unchanged; Remove
// timer, on the last, leaves nothing chosen.
test("a stopped timer can be replaced or removed, and removing the last leaves nothing chosen", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  const { card, saved } = await openStoppedVirtual(page);

  await page.getByRole("button", { name: "Replace timer" }).click();
  await expect(heading(page, "Which timer is on the start/finish line?")).toBeVisible();
  await expect(breadcrumbs(page).getByRole("button")).toHaveText(["Timing", "How are the races timed?"]);
  await crumb(page, "How are the races timed?").click();
  await expect(heading(page, "How are the races timed?")).toBeVisible();
  await crumb(page, "Timing").click();
  await expect(card).toBeVisible();
  expect(saved).toEqual([]);

  await page.getByRole("button", { name: "Remove timer" }).click();
  await expect.poll(() => saved.length).toBe(1);
  expect(saved[0]).toMatchObject({ source: "none", raceControlTimers: [] });
  await expect(heading(page, "How are the races timed?")).toBeVisible();
  expect(errors).toEqual([]);
});

// The card's status is the timer pill's, from the race bar's feed, so the two never disagree.
test("with race control running, the timer's card shows the pill's words, and the timer can't be replaced or removed", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  await answerSettings(page, { source: "race-control", ...RUNNING, raceControlTimers: [{ type: "virtual" }] });
  await answerTimers(page, [virtualTimer()]);
  const sockets = await feedSockets(page, controlFrame(controlStatus()));
  await page.goto("/timing");
  const card = page.getByRole("tab", { name: /Virtual LapRF/ });
  await expect(card).toContainText("Records arriving", { timeout: 15_000 });
  await expect(card.locator("img")).not.toHaveClass(/grayscale/);
  await expect(page.getByText("Stop race control first")).toBeVisible();
  await expect(page.getByRole("button", { name: "Replace timer" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Remove timer" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toHaveCount(0);
  await shoot(page, "timing/race-control-running");

  sockets.send(controlFrame(controlStatus({ timer: timerStatus(undefined, { level: "quiet", lastHeardAtMs: Date.now() - 6000 }) })));
  await expect(card).toContainText(/Nothing from it for \d+ s/);
  await expect(card.locator("img")).toHaveClass(/grayscale/);
  expect(errors).toEqual([]);
});

// A link naming a timer (the timer pill's) selects its card; the strip draws whatever list it is
// given, and behaves as tabs.
test("a link naming a timer selects its card, and the arrow keys move from card to card", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  await answerSettings(page, { source: "race-control", ...STOPPED, raceControlTimers: [{ type: "virtual" }] });
  await answerTimers(page, [virtualTimer(), laprfTimer("192.168.1.11", "Split 1")]);
  await page.goto(`/timing?timer=${encodeURIComponent("laprf 192.168.1.11")}`);
  const laprf = page.getByRole("tab", { name: /LapRF 8-Way/ });
  await expect(laprf).toHaveAttribute("aria-selected", "true", { timeout: 15_000 });
  await expect(page.getByRole("tabpanel")).toHaveAccessibleName(/LapRF 8-Way/);

  await laprf.focus();
  await page.keyboard.press("ArrowLeft");
  const virtual = page.getByRole("tab", { name: /Virtual LapRF/ });
  await expect(virtual).toHaveAttribute("aria-selected", "true");
  await expect(virtual).toBeFocused();
  await expect(page).toHaveURL(/\/timing\?timer=virtual$/);
  await page.keyboard.press("ArrowLeft");
  await expect(laprf).toBeFocused();
  expect(errors).toEqual([]);
});

test("choosing how another timing system's races arrive saves it as the source, stopped", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  const saved = await answerSettings(page, { source: "none", ...STOPPED, raceControlTimers: [] });
  await page.goto("/timing");
  await page.getByRole("button", { name: /^Another timing system/ }).click({ timeout: 15_000 });
  await shoot(page, "timing/arrival-picker");
  await page.getByRole("button", { name: /Mock race/ }).click();

  await expect.poll(() => saved.length).toBe(1);
  expect(saved[0]).toMatchObject({ source: "mock", sourceEnabled: false });
  await expect(page.getByText("Its races arrive as the mock race")).toBeVisible();
  await expect(page.getByRole("button", { name: "Start", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Change how races arrive" }).click();
  await expect(heading(page, "How do its races reach Lapstream?")).toBeVisible();
  await shoot(page, "timing/change-how-races-arrive");
  await crumb(page, "Timing").click();
  await expect(page.getByText("Its races arrive as the mock race")).toBeVisible();
  expect(saved).toHaveLength(1);
  expect(errors).toEqual([]);
});

test("another timing system running locks its settings and how its races arrive, and can pause", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  const saved = await answerSettings(page, { source: "race-frame-url", ...RUNNING, raceFrameUrl: "http://192.168.1.20:8080/race-frame.json", raceControlTimers: [] });
  await page.goto("/timing");
  await expect(page.getByText("Its races arrive as race frames from a URL")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Change how races arrive: stop it first")).toBeVisible();
  await expect(page.getByRole("button", { name: "Change how races arrive" })).toHaveCount(0);
  await expect(page.getByLabel("Race frame URL")).toBeDisabled();
  await shoot(page, "timing/other-running");
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect.poll(() => saved.at(-1)?.sourcePaused).toBe(true);
  await expect(page.getByRole("button", { name: "Resume", exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

// What's arriving is the server's (`arriving` in /api/status), answered here: a race with a pilot
// not on the roster, flown with no event active, and a frame refused.
test("another timing system running shows what's arriving: the last frame, its race, its pilots and what was refused", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  await answerSettings(page, { source: "race-frame-url", ...RUNNING, raceFrameUrl: "http://192.168.1.20:8080/race-frame.json", raceControlTimers: [] });
  const now = Date.now();
  const arriving = {
    lastFrameAtMs: now - 3000,
    race: { label: "Heat 1/1", round: 1, heat: 1, state: "racing" },
    pilots: { count: 3, matched: 2, unmatched: ["Nobody"] },
    refused: [
      { why: "A race frame's `entrants` is a list", lastAtMs: now - 1000, times: 1 },
      { why: "Its race isn't recorded: no event is active. Make one on the Events page", lastAtMs: now - 5000, times: 4 },
    ],
  };
  await page.route("**/api/status", (route) => route.fulfill({ json: { data: { adapter: { type: "race-frame-url", status: { state: "connected" }, arriving } }, error: null } }));
  await page.goto("/timing");

  const panel = page.locator("[data-slot=card]", { has: page.getByText("What's arriving", { exact: true }) });
  await expect(panel).toContainText(/Last frame\s*\d+ s ago/, { timeout: 15_000 });
  await expect(panel).toContainText("Heat 1/1, racing");
  await expect(panel).toContainText("2 of 3 matched to the roster");
  await expect(panel.getByRole("link", { name: "Match them on the Aliases page" })).toHaveAttribute("href", "/roster/aliases");
  await expect(panel.getByRole("listitem")).toHaveCount(2);
  await expect(panel.getByRole("listitem").first()).toContainText("`entrants` is a list");
  await expect(panel.getByRole("listitem").nth(1)).toContainText(/no event is active.*4 times, last \d+ s ago/);
  await shoot(page, "timing/whats-arriving");
  expect(errors).toEqual([]);
});

test("stopped, what's arriving says nothing is read", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  await answerSettings(page, { source: "mock", ...STOPPED, raceControlTimers: [] });
  await page.route("**/api/status", (route) => route.fulfill({ json: { data: { adapter: { type: null, status: { state: "idle" }, arriving: null } }, error: null } }));
  await page.goto("/timing");
  await expect(page.getByText("Nothing is read while it's stopped: start it to see what arrives.")).toBeVisible({ timeout: 15_000 });
  expect(errors).toEqual([]);
});

// The pads check belongs to the active event, so it saves on the event, and a running source
// doesn't lock it.
test("the pads check saves on the active event, with race control running", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  await answerSettings(page, { source: "race-control", ...RUNNING, raceControlTimers: [{ type: "virtual" }] });
  await answerTimers(page, [virtualTimer()]);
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

test("with no event active, the pads check says so and leads to the Events page", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  await answerSettings(page, { source: "race-control", ...STOPPED, raceControlTimers: [{ type: "virtual" }] });
  await answerTimers(page, [virtualTimer()]);
  await page.route("**/api/events/active", (route) => route.fulfill({ json: { data: null, error: null } }));
  await page.goto("/timing");
  const card = page.getByRole("region", { name: "Before each race" });
  await expect(card).toContainText("No event is active", { timeout: 15_000 });
  await expect(card.getByRole("link", { name: "Make or choose one on the Events page." })).toHaveAttribute("href", "/events");
  expect(errors).toEqual([]);
});

// Race control's timer setup, in the selected timer's settings, with the settings and the setup's
// routes answered here: race control running on the virtual LapRF, timer slot 1 measured half an
// hour ago.
test("the timer setup saves each timer slot in use or not and its default threshold, and each receiver's gain, and measures the backgrounds", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  let timerSlots = timerSlotsOf([843, 969, 908, 909, 859, 954, 1009, 947], Date.now() - 30 * 60_000);
  let receivers = receiversOf();
  const puts = [];
  await answerSettings(page, { source: "race-control", sourceEnabled: true, sourcePaused: false, raceControlTimers: [{ type: "virtual" }] });
  await answerTimers(page, [virtualTimer(timerSlots, receivers)]);
  // A change answers with race control's setup as it stands.
  const answered = () => ({ json: { data: { name: "Virtual LapRF", measuring: false, measureMs: 5000, timerSlots, receivers }, error: null } });
  await page.route("**/api/race-control/timer", async (route) => {
    const sent = route.request().postDataJSON();
    puts.push(sent);
    timerSlots = timerSlots.map((timerSlot, idx) => ({ ...timerSlot, ...sent.timerSlots[idx] }));
    receivers = sent.receivers;
    await route.fulfill(answered());
  });
  let measure = null;
  await page.route("**/api/race-control/timer/backgrounds", async (route) => {
    await new Promise((resolve) => (measure = resolve));
    timerSlots = timerSlots.map((timerSlot) => ({ ...timerSlot, background: timerSlot.background + 2, measuredAtMs: Date.now() }));
    await route.fulfill(answered());
  });
  await page.goto("/timing");

  const panel = page.getByRole("tabpanel", { name: /Virtual LapRF/ });
  await expect(panel.getByRole("row")).toHaveCount(9, { timeout: 15_000 });
  await expect(panel.getByRole("row").nth(1)).toContainText("843");
  await expect(panel.getByRole("row").nth(1)).toContainText("30 minutes ago");
  await expect(panel.getByRole("row").nth(2)).toContainText("Its own, known");
  const save = panel.getByRole("button", { name: "Save", exact: true });
  await expect(save).toBeDisabled();

  await panel.getByLabel("Receiver 1's gain").fill("40");
  await panel.getByLabel("Timer slot 2's default threshold").fill("1100");
  await panel.getByLabel("Timer slot 3 in use").uncheck();
  await expect(panel.getByRole("row").nth(3)).toHaveCSS("opacity", "0.5");
  await expect(save).toBeEnabled();
  await shoot(page, "timing/timer-setup", { clip: await panel.boundingBox() });
  await save.click();
  await expect.poll(() => puts.length).toBe(1);
  expect(puts[0].timerSlots.slice(0, 3)).toEqual([
    { inUse: true, threshold: 800 },
    { inUse: true, threshold: 1100 },
    { inUse: false, threshold: 800 },
  ]);
  expect(puts[0].receivers.slice(0, 3)).toEqual([{ gain: 40 }, { gain: null }, { gain: null }]);
  await expect(save).toBeDisabled();

  await panel.getByRole("button", { name: "Measure backgrounds" }).click();
  await expect(panel.getByRole("button", { name: "Measuring for 5 s…" })).toBeDisabled();
  measure();
  await expect(panel.getByRole("row").nth(1)).toContainText("845");
  await expect(panel.getByRole("row").nth(1)).toContainText("Just now");
  await expect(save).toBeDisabled();
  expect(errors).toEqual([]);
});

// Stopped is how the page is most often first seen, so the setup saved shows, read only, until
// race control runs and the timer slots can be set.
test("with race control stopped, the timer's saved setup shows read only", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  await answerSettings(page, { source: "race-control", sourceEnabled: false, sourcePaused: false, raceControlTimers: [{ type: "virtual" }] });
  const timerSlots = timerSlotsOf([843, 969, 908, 909, 859, 954, 1009, 947]);
  timerSlots[2] = { ...timerSlots[2], inUse: false };
  await answerTimers(page, [virtualTimer(timerSlots, receiversOf([null, null, 40, null, null, null, null, null]))]);
  await page.goto("/timing");

  const panel = page.getByRole("tabpanel", { name: /Virtual LapRF/ });
  await expect(panel.getByRole("row")).toHaveCount(9, { timeout: 15_000 });
  await expect(panel.getByText("Start race control to set its timer up")).toBeVisible();
  await expect(panel.getByLabel("Receiver 3's gain")).toHaveValue("40");
  await expect(panel.getByLabel("Timer slot 3 in use")).not.toBeChecked();
  await expect(panel.getByLabel("Receiver 3's gain")).toBeDisabled();
  await expect(panel.getByRole("button", { name: "Measure backgrounds" })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("an FPVGate's one gain and its exit percentage are set for the whole timer, above its timer slots, and saved with them", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  await answerSettings(page, { source: "race-control", ...RUNNING, raceControlTimers: [{ type: "fpvgate", address: "192.168.7.1" }] });
  const timer = fpvgateTimer();
  let setup = timer.setup;
  await answerTimers(page, [timer]);
  const puts = [];
  await page.route("**/api/race-control/timer", async (route) => {
    const sent = route.request().postDataJSON();
    puts.push(sent);
    setup = { ...setup, ...sent, timerSlots: setup.timerSlots.map((timerSlot, idx) => ({ ...timerSlot, ...sent.timerSlots[idx] })) };
    await route.fulfill({ json: { data: { name: "FPVGate", measuring: false, measureMs: 5000, ...setup }, error: null } });
  });
  await page.goto("/timing");

  const panel = page.getByRole("tabpanel", { name: /FPVGate/ });
  await expect(panel.getByRole("row")).toHaveCount(9, { timeout: 15_000 });
  await expect(panel.getByLabel("Its address")).toHaveValue("192.168.7.1");
  await expect(panel.getByText("When connected by USB, this is 192.168.7.1.")).toBeVisible();
  await expect(panel.getByRole("columnheader", { name: "Gain" })).toHaveCount(0);
  await expect(panel.getByRole("columnheader", { name: "Default enter" })).toBeVisible();
  const gain = panel.getByLabel("The timer's gain");
  const exitBelow = panel.getByLabel("The timer's exit below enter (%)");
  await expect(gain).toHaveAttribute("placeholder", "Timer's own");
  await expect(exitBelow).toHaveValue(String(FPVGATE_SHAPE.timerFields[0].initial));
  const wholeTimer = await panel.getByRole("group", { name: "For the whole timer" }).boundingBox();
  expect(wholeTimer.y + wholeTimer.height).toBeLessThanOrEqual((await panel.getByRole("table").boundingBox()).y);

  await gain.fill("40");
  await exitBelow.fill("8");
  await panel.getByLabel("Timer slot 2's default enter").fill("90");
  await shoot(page, "timing/fpvgate-setup", { clip: await panel.boundingBox() });
  const save = panel.getByRole("button", { name: "Save", exact: true });
  await save.click();
  await expect.poll(() => puts.length).toBe(1);
  expect(puts[0].receivers).toEqual([{ gain: 40 }]);
  expect(puts[0].exitBelowPercent).toBe(8);
  expect(puts[0].timerSlots[1]).toEqual({ inUse: true, threshold: 90 });
  await expect(save).toBeDisabled();
  await expect(exitBelow).toHaveValue("8");
  expect(errors).toEqual([]);
});
