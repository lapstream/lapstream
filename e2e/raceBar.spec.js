// The race bar (docs/design/race-control.md, "The race bar"): under the header on every admin page,
// in view as the page scrolls, with race control's race and only the buttons that apply now, or
// the timing feed's race with none. Fed on the page's own socket, and every button press is
// answered here, never sent to the server.
const { test, expect } = require("@playwright/test");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");
const { buildFeedFrame } = require("./fixtures/buildFeedFrame");
const { shoot } = require("./fixtures/shoot");
const { controlStatus, splitStatus, timerStatus } = require("./fixtures/raceBarStatus");
const { feedSockets, controlFrame } = require("./fixtures/feedSockets");

const SIZES = [
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
];

// Every button press the bar sends, answered as the server would.
async function answerCommands(page) {
  const sent = [];
  await page.route("**/api/race-control/commands", (route) => {
    sent.push(route.request().postDataJSON().kind);
    route.fulfill({ json: { data: {}, error: null } });
  });
  return sent;
}

const bar = (page) => page.getByRole("region", { name: "The race" });

for (const size of SIZES) {
  test(`at ${size.width}x${size.height} the bar is one row under the header, and stays in view as the page scrolls`, async ({ page }) => {
    await page.setViewportSize(size);
    await signInAsAdmin(page);
    const errors = trackConsoleErrors(page);
    await feedSockets(page, controlFrame(controlStatus()));
    await page.goto("/");
    await expect(bar(page).getByRole("button", { name: /Start the race/ })).toBeVisible({ timeout: 15_000 });

    const header = await page.locator("header").first().boundingBox();
    const box = await bar(page).boundingBox();
    expect(box.y).toBeGreaterThanOrEqual(header.y + header.height);
    expect(box.height).toBeLessThanOrEqual(56);
    expect(box.x + box.width).toBeLessThanOrEqual(size.width);
    await shoot(page, `race-bar/staged-${size.width}`, { clip: { x: 0, y: 0, width: size.width, height: box.y + box.height + 8 } });

    // Taller than any screen, so the page scrolls at both sizes.
    await page.evaluate(() => {
      const spacer = Object.assign(document.createElement("div"), { style: "height: 2000px" });
      document.querySelector('[aria-label="The race"]').parentElement.append(spacer);
    });
    await page.mouse.wheel(0, 600);
    await expect.poll(async () => (await bar(page).boundingBox()).y).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
  });
}

test("while staged, the bar names the countdown and links to where it is set, and Space starts the race but not while typing", async ({ page }) => {
  await signInAsAdmin(page);
  await feedSockets(page, controlFrame(controlStatus()));
  const sent = await answerCommands(page);
  await page.goto("/");
  await expect(bar(page).getByText("Staged")).toBeVisible({ timeout: 15_000 });
  await expect(bar(page).getByText("R2 H3")).toBeVisible();
  await expect(bar(page).getByText("0:00.0")).toBeVisible();
  await expect(bar(page).getByRole("link", { name: "Qualifying" })).toHaveAttribute("href", "/format?node=qualifying&section=Race%20control");
  await expect(bar(page)).toContainText("Countdown: Random delay. Change it on Qualifying");

  // A field on the page: Space types a space there and doesn't start the race.
  await page.evaluate(() => {
    const input = document.createElement("input");
    input.id = "typing";
    document.body.prepend(input);
  });
  await page.locator("#typing").pressSequentially("Dr Q");
  await expect(page.locator("#typing")).toHaveValue("Dr Q");
  expect(sent).toEqual([]);

  await page.locator("#typing").blur();
  await page.keyboard.press("Space");
  await expect.poll(() => sent).toEqual(["start"]);
});

test("End Race acts only on a second click within 3 seconds, and the clock runs from the tone", async ({ page }) => {
  await signInAsAdmin(page);
  await feedSockets(page, controlFrame(controlStatus({ state: "racing", toneAtMs: Date.now() - 65_000 })));
  const sent = await answerCommands(page);
  await page.goto("/");
  const end = bar(page).getByRole("button", { name: "End Race" });
  await expect(end).toBeVisible({ timeout: 15_000 });
  await expect(bar(page)).toContainText(/1:0[5-9]\.\d/);
  // Only End Race applies while racing; the timer's pill and the sound are buttons too.
  await expect(bar(page).getByRole("button").filter({ hasNotText: /Virtual LapRF|^Sound/ })).toHaveCount(1);

  await end.click();
  const again = bar(page).getByRole("button", { name: "Click again to end it" });
  await expect(again).toBeVisible();
  expect(sent).toEqual([]);
  await expect(bar(page).getByRole("button", { name: "End Race" })).toBeVisible({ timeout: 4000 });
  expect(sent, "a second click after 3 seconds is a first click again").toEqual([]);

  await end.click();
  await again.click();
  await expect.poll(() => sent).toEqual(["end"]);
});

test("once ended, Re-run needs a second click and Finalise waits for late passings", async ({ page }) => {
  await signInAsAdmin(page);
  const endedAtMs = Date.now() - 1000;
  // Finalise unlocks 8 s from now, not race control's 3 s after the end: the Dashboard can take
  // over 2 s to load while other tests run, and then it opened with Finalise already unlocked.
  const status = controlStatus({ state: "ended", toneAtMs: endedAtMs - 125_400, ended: { by: "window", atMs: endedAtMs }, finaliseFromMs: endedAtMs + 9000, heatId: 9 });
  await feedSockets(page, controlFrame(status));
  const sent = await answerCommands(page);
  await page.goto("/");
  const finalise = bar(page).getByRole("button", { name: "Finalise" });
  await expect(finalise).toBeDisabled({ timeout: 15_000 });
  await expect(bar(page).getByText("Ended")).toBeVisible();
  await expect(bar(page).getByText("2:05.4")).toBeVisible();
  await expect(finalise).toBeEnabled({ timeout: 10_000 });
  await shoot(page, "race-bar/ended", { clip: await bar(page).boundingBox() });

  await bar(page).getByRole("button", { name: "Re-run" }).click();
  await bar(page).getByRole("button", { name: "Click again to run it again" }).click();
  await finalise.click();
  await expect.poll(() => sent).toEqual(["re-run", "finalise"]);
});

test("with the timer silent at the end Finalise waits for it, then asks for a second click as laps may be missing", async ({ page }) => {
  await signInAsAdmin(page);
  const endedAtMs = Date.now() - 1000;
  const timer = timerStatus({ level: "slow", lastHeardAtMs: endedAtMs - 1000 });
  const ended = { state: "ended", toneAtMs: endedAtMs - 125_400, ended: { by: "window", atMs: endedAtMs }, heatId: 9, lapsMayBeMissing: true };
  const sockets = await feedSockets(page, controlFrame(controlStatus({ ...ended, finaliseFromMs: Date.now() + 60_000, timer })));
  const sent = await answerCommands(page);
  await page.goto("/");
  const finalise = bar(page).getByRole("button", { name: "Finalise" });
  await expect(finalise).toBeDisabled({ timeout: 15_000 });
  await expect(bar(page)).toContainText("Waiting for the timer, which may still have laps to send");
  await shoot(page, "race-bar/ended-timer-slow", { clip: await bar(page).boundingBox() });

  sockets.send(controlFrame(controlStatus({ ...ended, finaliseFromMs: Date.now() - 1000, timer: { ...timer, level: "quiet" } })));
  await expect(finalise).toBeEnabled();
  await expect(bar(page)).not.toContainText("Waiting for the timer");
  await finalise.click();
  const again = bar(page).getByRole("button", { name: "Laps may be missing: click again to finalise" });
  await shoot(page, "race-bar/ended-timer-quiet", { clip: await bar(page).boundingBox() });
  expect(sent).toEqual([]);
  await again.click();
  await expect.poll(() => sent).toEqual(["finalise"]);
});

test("a refused button says why, and with nothing staged the bar says why and offers to stage the next race", async ({ page }) => {
  await signInAsAdmin(page);
  const problem = "Finals has no races left to run.";
  await feedSockets(page, controlFrame(controlStatus({ state: "idle", race: null, problem })));
  await page.route("**/api/race-control/commands", (route) =>
    route.fulfill({ status: 409, json: { data: null, error: { message: problem, code: "REFUSED" } } })
  );
  await page.goto("/");
  await expect(bar(page).getByText("Nothing staged")).toBeVisible({ timeout: 15_000 });
  await expect(bar(page).getByText(problem)).toBeVisible();
  await bar(page).getByRole("button", { name: "Stage the next race" }).click();
  await expect(bar(page).getByRole("alert")).toHaveText(problem);
});

test("with the active session's races all run, the bar offers the next session", async ({ page }) => {
  await signInAsAdmin(page);
  await feedSockets(page, controlFrame(controlStatus({ state: "idle", race: null, problem: "Qualifying has no races left to run.", nextSession: { id: 2, name: "Finals" } })));
  const activated = [];
  await page.route("**/api/sessions/*/activate", (route) => {
    activated.push(new URL(route.request().url()).pathname);
    return route.fulfill({ json: { data: {}, error: null } });
  });
  await page.goto("/");
  await expect(bar(page).getByText("Qualifying has no races left to run.")).toBeVisible({ timeout: 15_000 });
  await expect(bar(page).getByRole("button", { name: "Stage the next race" })).toHaveCount(0);
  await shoot(page, "race-bar/next-session", { clip: await bar(page).boundingBox() });
  await bar(page).getByRole("button", { name: "Set Finals active" }).click();
  await expect.poll(() => activated).toEqual(["/api/sessions/2/activate"]);
});

test("at an event another timing system runs, the bar shows the feed's race and no buttons", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  const frame = buildFeedFrame();
  frame.normalized.source = { id: "race-frame-url", type: "race-frame-url" };
  frame.normalized.session = { ...frame.normalized.session, name: "Pro", information: "Round 2 Heat 4" };
  await feedSockets(page, frame);
  await page.goto("/");
  await expect(bar(page).getByText("Round 2 Heat 4")).toBeVisible({ timeout: 15_000 });
  await expect(bar(page)).toContainText("Pro · The timing system");
  await expect(bar(page)).toContainText("The timing system runs this race.");
  await expect(bar(page).getByText("Racing")).toBeVisible();
  await expect(bar(page)).toContainText(/2:0\d\.\d/);
  await expect(bar(page).getByRole("button")).toHaveCount(0);
  await shoot(page, "race-bar/timing-system", { clip: await bar(page).boundingBox() });
  expect(errors).toEqual([]);
});

test("the timer pill's details say why the timer isn't connected, and which timer slot didn't take its setup", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  const failure = "Can't reach the timer at 192.168.1.10: check the cable, and that this computer has a fixed address on the timer's network (192.168.1.x).";
  const timer = timerStatus({ name: "LapRF at 192.168.1.10", level: "quiet", lastHeardAtMs: null, connected: false, failure, switchedOnAtMs: null });
  const sockets = await feedSockets(page, controlFrame(controlStatus({ timer })));
  await page.goto("/");
  const pill = bar(page).getByRole("button", { name: /LapRF at 192\.168\.1\.10/ });
  await pill.click();
  const details = page.getByRole("dialog", { name: "The timers" });
  await expect(details).toContainText(failure);
  await expect(details).toContainText(/Not heard\s*Not yet/);
  const setupProblems = [
    { timerSlot: 2, event: "unanswered" },
    { timerSlot: 3, event: "refused" },
    { timerSlot: 5, event: "unanswered" },
    { timerSlot: 6, event: "unanswered" },
  ];
  sockets.send(controlFrame(controlStatus({ timer: timerStatus({ name: "LapRF at 192.168.1.10", setupProblems }) })));
  await expect(details).toContainText("Timer slot 3 didn't take the setup sent it.");
  await expect(details).toContainText("Timer slots 2, 5 and 6 didn't answer the setup sent them.");
  await expect(details).not.toContainText(failure);
  sockets.send(controlFrame(controlStatus({ timer: timerStatus({ stoppedTiming: true }) })));
  await expect(details).toContainText("It stopped timing for part of this race");
  await expect(details).not.toContainText("reached Lapstream");
  sockets.send(controlFrame(controlStatus({ timer: timerStatus({ missing: 2 }) })));
  await expect(details).toContainText("2 passes haven't reached Lapstream.");
  await shoot(page, "race-bar/timer-setup-problem");
  expect(errors).toEqual([]);
});

test("the timer pill: green while records arrive, amber then red when they stop, and its details on a click", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  const sockets = await feedSockets(page, controlFrame(controlStatus()));
  await page.goto("/");
  const pill = bar(page).getByRole("button", { name: /Virtual LapRF/ });
  await expect(pill).toContainText("Virtual LapRF working", { timeout: 15_000 });

  sockets.send(controlFrame(controlStatus({ timer: timerStatus({ level: "slow", lastHeardAtMs: Date.now() - 2000 }) })));
  await expect(pill).toContainText(/nothing for [23] s/);
  await pill.click();
  const details = page.getByRole("dialog", { name: "The timers" });
  await expect(details).toContainText("Keep racing");
  await expect(details.getByRole("rowgroup", { name: "Start/finish line" })).toContainText(/Slow\s*[23] s ago\s*38 min\s*0/);
  sockets.send(controlFrame(controlStatus({ timer: timerStatus({ level: "quiet", lastHeardAtMs: Date.now() - 16000 }) })));
  // Whether it is still on can't be told.
  await expect(details).toContainText(/Quiet\s*1[67] s ago\s*–/);
  await expect(details).toContainText("If a race is running, end it");
  await expect(details).not.toContainText("Keep racing");
  await expect(details).not.toContainText("It stopped timing for part of this race");
  await shoot(page, "race-bar/timer-quiet");
  await page.keyboard.press("Escape");
  await expect(details).toHaveCount(0);
  await pill.click();
  await details.getByRole("link", { name: "Start/finish line" }).click();
  await expect(page).toHaveURL(/\/timing\?timer=virtual$/);
  await expect(details).toHaveCount(0);
  expect(errors).toEqual([]);
});

// The pill is the start/finish timer's alone: red says laps are being lost, which a quiet split never means.
test("a quiet split timer is an amber note beside a pill still green, and the panel lists every timer", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  const heard = splitStatus(1, { pilotsWithoutTimes: [102] });
  const sockets = await feedSockets(page, controlFrame(controlStatus({ splits: [heard, splitStatus(2)] })));
  await page.goto("/");
  const pill = bar(page).getByRole("button", { expanded: false });
  await expect(pill).toContainText("3 timers working", { timeout: 15_000 });
  await expect(bar(page).getByText(/quiet/)).toHaveCount(0);

  const quiet = { level: "quiet", lastHeardAtMs: Date.now() - 16_000 };
  sockets.send(controlFrame(controlStatus({ splits: [heard, splitStatus(2, quiet)] })));
  const note = bar(page).getByRole("button", { name: "Split 2 quiet", exact: true });
  await expect(note).toHaveClass(/text-warn/);
  await expect(pill).toContainText("2 of 3 timers working");
  await expect(pill).toHaveClass(/bg-ok/);
  await note.click();
  const panel = page.getByRole("dialog", { name: "The timers" });
  const rowsOf = (name) => panel.getByRole("rowgroup", { name });
  await expect(rowsOf("Start/finish line")).toContainText(/Virtual LapRF\s*Working\s*Now/);
  await expect(rowsOf("Split 1")).toContainText("Ghost gets no times here");
  await expect(rowsOf("Split 2")).toContainText(/Quiet\s*\d+ s ago/);
  await expect(rowsOf("Split 2")).toContainText("Keep racing. Only sector times are affected");
  await expect(rowsOf("Split 2").getByText("Quiet"), "red is for laps being lost").toHaveClass(/text-warn/);
  await shoot(page, "race-bar/split-quiet");

  sockets.send(controlFrame(controlStatus({ splits: [splitStatus(1, quiet), splitStatus(2, { ...quiet, stopped: true })] })));
  await expect(bar(page).getByRole("button", { name: "Split 1 quiet", exact: true })).toBeVisible();
  await expect(rowsOf("Split 2")).toContainText("Stopped");
  await expect(rowsOf("Split 2"), "somebody chose that, so there is nothing to do").not.toContainText("Keep racing");
  sockets.send(controlFrame(controlStatus({ timer: timerStatus(quiet), splits: [splitStatus(1), splitStatus(2)] })));
  await expect(bar(page).getByRole("button", { name: /^Start\/finish line nothing for \d+ s/ })).toHaveClass(/text-destructive/);
  expect(errors).toEqual([]);
});

test("before the start the bar names a pilot not seen on their channel, and says when every pilot is", async ({ page }) => {
  await signInAsAdmin(page);
  const notSeen = { key: "not-seen:101", level: "warn", kind: "not-seen", pilotId: 101 };
  const sockets = await feedSockets(page, controlFrame(controlStatus({ checks: [notSeen], allSeen: false })));
  await page.goto("/");
  const note = bar(page).getByRole("link", { name: "Vortex not seen on R2" });
  await expect(note).toHaveAttribute("href", "/race-control?check=not-seen%3A101", { timeout: 15_000 });
  sockets.send(controlFrame(controlStatus({ checks: [notSeen, { ...notSeen, key: "not-seen:102", pilotId: 102 }], allSeen: false })));
  await expect(bar(page).getByText("2 pilots not seen on their channels")).toBeVisible();
  sockets.send(controlFrame(controlStatus({ allSeen: true })));
  await expect(bar(page).getByText("Every pilot seen on their channel")).toBeVisible();
});

test("while racing the bar names the pilot whose timer slot isn't answering, over the other checks", async ({ page }) => {
  await signInAsAdmin(page);
  const checks = [
    { key: "not-answering:101", level: "bad", kind: "not-answering", pilotId: 101, timerSlot: 2 },
    { key: "long-lap:100:c3", level: "warn", kind: "long-lap", pilotId: 100 },
  ];
  await feedSockets(page, controlFrame(controlStatus({ state: "racing", toneAtMs: Date.now() - 65_000, checks })));
  await page.goto("/");
  await expect(bar(page).getByRole("link", { name: "Vortex's timer slot isn't answering" })).toBeVisible({ timeout: 15_000 });
});

test("once racing, the bar counts the checks waiting, red when one is bad, and opens the race page on the first", async ({ page }) => {
  await signInAsAdmin(page);
  const checks = [
    { key: "short-lap:101:c6", level: "bad", kind: "short-lap", pilotId: 101 },
    { key: "long-lap:100:c3", level: "warn", kind: "long-lap", pilotId: 100 },
  ];
  await feedSockets(page, controlFrame(controlStatus({ state: "racing", toneAtMs: Date.now() - 65_000, checks })));
  await page.goto("/");
  const note = bar(page).getByRole("link", { name: "2 checks to look at" });
  await expect(note).toHaveAttribute("href", "/race-control?check=short-lap%3A101%3Ac6", { timeout: 15_000 });
  await expect.poll(() => note.evaluate((link) => getComputedStyle(link).color)).toBe("rgb(229, 89, 78)");
  await shoot(page, "race-bar/checks", { clip: await bar(page).boundingBox() });
});

// What the page played: each note of a tone, and each thing said, caught before it reaches the
// speakers.
async function catchSounds(page) {
  await page.addInitScript(() => {
    window.played = [];
    const createOscillator = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function note() {
      window.played.push("note");
      return createOscillator.call(this);
    };
    window.speechSynthesis.speak = (words) => window.played.push(words.text);
  });
}

test("the sound plays in the one tab it is turned on in: a race's new sounds once each, none from before, and a test", async ({ page, context }) => {
  const before = [{ id: "s-1", sound: "beep", pilotId: null, say: null, atMs: Date.now() - 60_000 }];
  const status = controlStatus({ sounds: before });
  await signInAsAdmin(page);
  await catchSounds(page);
  const errors = trackConsoleErrors(page);
  const sockets = await feedSockets(page, controlFrame(status));
  await page.goto("/");
  const sound = bar(page).getByRole("button", { name: /^Sound/ });
  await expect(sound).toHaveText("Sound off", { timeout: 15_000 });
  await expect(sound).toHaveAttribute("title", /the start would be silent/);

  await sound.click();
  await expect(sound).toHaveText("Sound on");
  await expect(sound).toHaveAttribute("aria-pressed", "true");
  const later = [
    ...before,
    { id: "s-2", sound: "done", pilotId: 100, say: "K P V done", atMs: Date.now() },
    { id: "s-3", sound: "tone", pilotId: null, say: null, atMs: Date.now() },
  ];
  sockets.send(controlFrame(controlStatus({ state: "racing", toneAtMs: Date.now(), sounds: later })));
  await expect.poll(() => page.evaluate(() => window.played)).toEqual(["K P V done", "note"]);
  sockets.send(controlFrame(controlStatus({ state: "racing", toneAtMs: Date.now(), sounds: later })));
  // A new sound after the repeat, as the barrier: anything the repeat replayed would play first.
  const last = [...later, { id: "s-4", sound: "done", pilotId: 101, say: "Last done", atMs: Date.now() }];
  sockets.send(controlFrame(controlStatus({ state: "racing", toneAtMs: Date.now(), sounds: last })));
  await expect.poll(() => page.evaluate(() => window.played), "each sound once").toEqual(["K P V done", "note", "Last done"]);

  const other = await context.newPage();
  await signInAsAdmin(other);
  await catchSounds(other);
  await feedSockets(other, controlFrame(status));
  await other.goto("/");
  const otherSound = bar(other).getByRole("button", { name: /^Sound/ });
  await expect(otherSound).toHaveText("Sound in another tab", { timeout: 15_000 });
  await otherSound.click();
  await expect(otherSound).toHaveText("Sound on");
  await expect(sound).toHaveText("Sound in another tab");
  await expect(bar(page).getByRole("button", { name: "Test" }), "only the tab with the sound tests it").toHaveCount(0);

  await bar(other).getByRole("button", { name: "Test" }).click();
  await expect.poll(() => other.evaluate(() => window.played)).toEqual(["note", "Sound check"]);
  expect(errors).toEqual([]);
});
