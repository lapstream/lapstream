// The top bar's pages, in setup order (docs/design/dashboard-and-navigation.md): their order, the
// Roster with its count of feed names to match, and Judging's views for an admin and a judge.
const fs = require("node:fs");
const path = require("node:path");
const { test, expect } = require("@playwright/test");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");
const { buildFeedFrame } = require("./fixtures/buildFeedFrame");
const { feedSockets } = require("./fixtures/feedSockets");
const { formatView } = require("./fixtures/formatView");
const { shoot } = require("./fixtures/shoot");
const { repository } = require("../package.json");

const pages = (page) => page.getByRole("navigation", { name: "Pages" }).first();

// Judging's setup with its reads answered here, so it opens without a refusal.
async function answerJudgingSetup(page) {
  await page.route("**/api/events/active", (route) => route.fulfill({ json: { data: { id: 4, name: "Judged cup", isActive: 1 }, error: null } }));
  await page.route("**/api/events/4/penalty-types", (route) => route.fulfill({ json: { data: [], error: null } }));
}

test("the pages run in the order an event is set up and run, with the reference lists as the Roster's tabs", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  await page.route(
    (url) => url.pathname === "/api/pilot-aliases" && url.searchParams.get("needsReview") === "true",
    (route) => route.fulfill({ json: { data: [{ id: 1 }, { id: 2 }], error: null } })
  );
  await page.route("**/api/pilots", (route) => route.fulfill({ json: { data: [], error: null } }));
  await page.goto("/");

  const nav = pages(page);
  await expect(nav.getByRole("listitem")).toHaveText(
    ["Dashboard", "Events", /^Roster\s*2$/, "Format", "Track", "Timing", "Race control", "Broadcast", "Judging"],
    { timeout: 15_000 }
  );
  const roster = nav.getByRole("link", { name: /^Roster/ });
  await expect(roster.getByLabel("2 feed names to match")).toBeVisible();
  await roster.click();
  await expect(page).toHaveURL(/\/roster$/);
  const views = page.getByRole("navigation", { name: "Roster" });
  await expect(views.getByRole("link")).toHaveText(["Pilots", "Teams", /^Aliases\s*2$/, "Categories"]);
  await expect(views.getByLabel("2 feed names to match")).toBeVisible();
  await shoot(page, "navigation/roster");

  await views.getByRole("link", { name: "Teams" }).click();
  await expect(page).toHaveURL(/\/roster\/teams$/);
  await expect(views.getByRole("link", { name: "Teams" })).toHaveAttribute("aria-current", "page");
  await expect(roster).toHaveAttribute("aria-current", "page");
  expect(errors).toEqual([]);
});

test("Judging is one tab, with its queue, judge panel and setup as views", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  await answerJudgingSetup(page);
  await page.goto("/judging/setup");

  const views = page.getByRole("navigation", { name: "Judging" });
  await expect(views.getByRole("link")).toHaveText(["Queue", "Judge panel", "Setup"], { timeout: 15_000 });
  await expect(views.getByRole("link", { name: "Setup" })).toHaveAttribute("aria-current", "page");
  await expect(pages(page).getByRole("link", { name: "Judging", exact: true })).toHaveAttribute("href", "/judging");
  await expect(pages(page).getByRole("link", { name: "Judging", exact: true })).toHaveAttribute("aria-current", "page");

  await views.getByRole("link", { name: "Judge panel" }).click();
  await expect(page).toHaveURL(/\/judge-panel$/);
  await expect(pages(page).getByRole("link", { name: "Judging", exact: true })).toHaveAttribute("aria-current", "page");
  expect(errors).toEqual([]);
});

// The top bar's Format opens the canvas, its first view, even from Preview, as no page remembers the
// view used last. Reads only.
test("Format is one tab, and it opens on the canvas, even from Preview", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  const reply = (data) => (route) => route.fulfill({ json: { data, error: null } });
  await page.route("**/api/events/active", reply({ id: 1, name: "Test Event", isActive: 1 }));
  await page.route("**/api/pilots", reply([]));
  await page.route("**/api/events/1/format", reply(formatView()));
  await page.goto("/format");
  await expect(page).toHaveURL(/\/format\/canvas$/);

  await expect(pages(page).getByRole("link", { name: "Format", exact: true })).toHaveAttribute("aria-current", "page");

  await page.goto("/format/preview");
  await expect(page).toHaveURL(/\/format\/preview$/);
  await pages(page).getByRole("link", { name: "Format", exact: true }).click();
  await expect(page).toHaveURL(/\/format\/canvas$/);
  expect(errors).toEqual([]);
});

// Track's menu leads to every track. The word itself goes to the active event's, as most visits are for that.
test("Track has a menu that opens under a resting mouse, by its arrow, or by a tap", async ({ page, browser }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  await page.route("**/api/events", (route) => route.fulfill({ json: { data: [{ id: 3, name: "Winter League", isActive: 1 }, { id: 4, name: "Spring Open", isActive: 0 }], error: null } }));
  await page.goto("/timing");
  const nav = pages(page);
  const track = nav.getByRole("link", { name: "Track", exact: true });
  const all = nav.getByRole("link", { name: /^All tracks/ });
  await track.hover({ timeout: 15_000 });
  await expect(all).toBeVisible();
  await shoot(page, "navigation/track-menu", { clip: { x: 300, y: 0, width: 700, height: 220 } });
  await page.mouse.move(900, 600);
  await expect(all).toHaveCount(0);

  const arrow = nav.getByRole("button", { name: "Pages under Track" });
  await arrow.focus();
  await page.keyboard.press("Enter");
  await expect(arrow).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Tab");
  await expect(nav.getByRole("link", { name: /^The active event's track/ })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(all).toHaveCount(0);
  await expect(arrow).toBeFocused();

  // Looking at another event's doesn't change where the menu leads.
  await page.goto("/track/all?event=4");
  await arrow.click({ timeout: 15_000 });
  await expect(nav.locator("[data-places] a")).toHaveCount(2);
  await expect(nav.getByRole("link", { name: /^The active event's track/ })).toHaveAttribute("href", "/track");
  await expect(all).toHaveAttribute("href", "/track/all");
  await expect(all).toHaveAttribute("aria-current", "page");
  expect(errors).toEqual([]);

  const context = await browser.newContext({ hasTouch: true, viewport: { width: 1180, height: 820 } });
  const tablet = await context.newPage();
  await signInAsAdmin(tablet);
  await tablet.goto("/timing");
  await pages(tablet).getByRole("link", { name: "Track", exact: true }).tap({ timeout: 15_000 });
  await expect(tablet).toHaveURL(/\/timing$/);
  await pages(tablet).getByRole("link", { name: /^All tracks/ }).tap();
  await expect(tablet).toHaveURL(/\/track\/all$/);
  await context.close();
});

test("Events' menu marks the active event only while that is the one open", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  const frame = buildFeedFrame();
  frame.normalized.event = { ...frame.normalized.event, id: 3, name: "Winter League" };
  await feedSockets(page, frame);
  await page.route("**/api/events", (route) => route.fulfill({ json: { data: [{ id: 3, name: "Winter League", isActive: 1 }, { id: 33, name: "Spring Open", isActive: 0 }], error: null } }));
  await page.goto("/events/33/colours");
  const nav = pages(page);
  await nav.getByRole("button", { name: "Pages under Events" }).click({ timeout: 15_000 });
  await expect(nav.locator("[data-places] a")).toHaveText([/^The active event\s*Winter League/, /^All events/]);
  await expect(nav.locator("[data-places] a[aria-current]")).toHaveCount(0);

  await nav.getByRole("link", { name: /^The active event/ }).click();
  await expect(page).toHaveURL(/\/events\/3$/);
  await nav.getByRole("button", { name: "Pages under Events" }).click();
  await expect(nav.getByRole("link", { name: /^The active event/ })).toHaveAttribute("aria-current", "page");
  expect(errors).toEqual([]);
});

// A judge has the judge panel only: the tab opens it, and there is no switch of views.
test("a judge's Judging tab opens the judge panel, with no other views", async ({ page }) => {
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({ json: { data: { signedIn: { name: "Spotter", level: "judge" }, setupRequired: false }, error: null } })
  );
  await page.goto("/judge-panel");
  const nav = pages(page);
  await expect(nav.getByRole("listitem")).toHaveText(["Judging"], { timeout: 15_000 });
  await expect(nav.getByRole("link", { name: "Judging" })).toHaveAttribute("href", "/judge-panel");
  await expect(page.getByRole("navigation", { name: "Judging" })).toHaveCount(0);
});

// The top bar's readings are only for what is switched on: none with no source, judging off and
// no recording; each once its part is on. The feed is fed on the page's own socket.
test("the top bar's health pill shows what is switched on, names the worst, and opens each reading", async ({ page }) => {
  await signInAsAdmin(page);
  const banner = page.getByRole("banner");
  const pill = banner.getByRole("button", { name: /^Race control|^Recording/ });
  const frame = buildFeedFrame();
  frame.normalized.source = { id: null, type: null };
  frame.normalized.event.judgingEnabled = false;
  const sockets = [];
  await page.routeWebSocket(/^ws:\/\//, (ws) => {
    sockets.push(ws);
    ws.send(JSON.stringify(frame));
  });
  await page.goto("/timing");
  await expect(banner.getByRole("link", { name: "Timing", exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(banner.locator("button[aria-expanded]").filter({ hasText: /connected|Judging|Recording|Server link/ })).toHaveCount(0);

  frame.normalized.source = { id: "race-control", type: "race-control" };
  frame.normalized.status = { state: "connected", lastUpdateMs: Date.now(), lastError: null };
  frame.normalized.event.judgingEnabled = true;
  frame.normalized.derived.recording = { state: "idle" };
  sockets.forEach((ws) => ws.send(JSON.stringify(frame)));
  await expect(pill).toHaveText("Race control connected");
  await pill.click();
  const details = page.getByRole("dialog", { name: "What is running" });
  await expect(details.getByRole("listitem")).toHaveCount(4);
  for (const reading of ["Race control connected", "Server link open", "Judging on", "Recording idle"]) await expect(details).toContainText(reading);
  await expect(details.getByRole("link", { name: "Timing ›" })).toHaveAttribute("href", "/timing");
  await shoot(page, "navigation/health-pill", { clip: { x: 1200, y: 0, width: 720, height: 260 } });
  await page.keyboard.press("Escape");
  await expect(details).toHaveCount(0);

  // A problem names itself, and colours the pill.
  frame.normalized.derived.recording = { state: "error", error: "ffmpeg exited" };
  sockets.forEach((ws) => ws.send(JSON.stringify(frame)));
  await expect(pill).toHaveText("Recording failed");
  await expect(pill.locator("span").first()).toHaveClass(/bg-destructive/);
  await shoot(page, "navigation/health-pill-problem", { clip: { x: 1200, y: 0, width: 720, height: 60 } });
});

// The user guide, beside the app at /guide/ (its serving is checked on the packaged app, as the
// full run's build has no guide): a new tab, so a form in progress isn't lost.
test("the top bar's Guide link opens the user guide in a new tab", async ({ page }) => {
  await signInAsAdmin(page);
  await page.goto("/timing");
  const guide = page.getByRole("banner").getByRole("link", { name: "Guide" });
  await expect(guide).toHaveAttribute("href", "/guide/", { timeout: 15_000 });
  await expect(guide).toHaveAttribute("target", "_blank");
});

// Whether an admin may sign in from other devices: changed on the server's computer, only shown on any other.
test("Passwords lets an admin in from other devices, and only the server's computer can change that", async ({ page }) => {
  await signInAsAdmin(page);
  const setting = { allowed: false, changeable: true };
  await page.route("**/api/auth/passwords", (route) => route.fulfill({ json: { data: { judge: true, headJudge: false, admin: true }, error: null } }));
  await page.route("**/api/auth/admin-from-other-devices", (route) => {
    if (route.request().method() === "PUT") setting.allowed = route.request().postDataJSON().allowed;
    return route.fulfill({ json: { data: setting, error: null } });
  });
  const open = async () => {
    await page.goto("/timing");
    await page.getByRole("banner").getByRole("button", { name: "E2E" }).click();
    await page.getByRole("menuitem", { name: "Passwords" }).click();
    return page.getByRole("dialog").getByLabel("Let an admin sign in from other devices");
  };

  const box = await open();
  await box.click();
  await expect(box).toBeChecked();
  expect(setting.allowed).toBe(true);
  await shoot(page.getByRole("dialog"), "passwords");

  setting.changeable = false;
  await expect(await open()).toBeDisabled();
  await expect(page.getByRole("dialog")).toContainText("You can only change this on the computer that runs Lapstream.");
});

// The licence's notices, for every sign-in, as NOTICE.md and LICENSE say them.
test("About in the account menu shows the copyright, the licence's terms and the licence itself", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  await page.goto("/timing");
  await page.getByRole("banner").getByRole("button", { name: "E2E" }).click();
  await page.getByRole("menuitem", { name: "About" }).click();

  const about = page.getByRole("dialog");
  await expect(about.getByRole("heading", { name: "About" })).toBeVisible();
  await expect(about).toContainText(/Version \d+\.\d+\.\d+/);
  await expect(about).toContainText("Copyright (C) 2025-2026 Karl Payne and contributors");
  await expect(about).toContainText("either version 3 of the License, or (at your option) any later version");
  await expect(about).toContainText("Additional terms (section 7 of the licence)");
  await expect(about.getByRole("link", { name: repository })).toHaveAttribute("href", repository);
  await about.getByRole("button", { name: "Show the licence" }).click();
  await expect(about.getByLabel("GNU Affero General Public License")).toContainText("GNU AFFERO GENERAL PUBLIC LICENSE");
  await shoot(page, "navigation/about");
  await about.getByRole("button", { name: "Close" }).click();
  await expect(about).toHaveCount(0);
  expect(errors).toEqual([]);
});

// The Report a problem dialog, opened from the account menu with the app's log answered as `log`.
async function openReport(page, log) {
  await signInAsAdmin(page);
  await page.route("**/api/app-log", (route) => route.fulfill({ json: { data: log, error: null } }));
  await page.goto("/timing");
  await page.getByRole("banner").getByRole("button", { name: "E2E" }).click();
  await page.getByRole("menuitem", { name: "Report a problem" }).click();
  return page.getByRole("dialog");
}

// GitHub ignores a field it doesn't know and opens the plain form for a file it can't find, so neither would be noticed.
test("Report a problem copies the log as edited, and opens the repository's form with the version filled in", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.addInitScript(() => (window.open = (url) => (window.opened = url)));
  const errors = trackConsoleErrors(page);
  const report = await openReport(page, `${"an earlier line\n".repeat(200)}Lapstream started\nsomething private\nthe server stopped`);
  const log = report.getByRole("textbox", { name: "The log" });
  await expect(log).toHaveValue(/the server stopped$/);
  expect(await log.evaluate((box) => box.scrollHeight - box.clientHeight - box.scrollTop), "it opens at its end").toBeLessThan(2);
  await shoot(page, "navigation/report-a-problem");
  await log.fill("Lapstream started\nthe server stopped");
  await report.getByRole("button", { name: "Copy the log" }).click();
  await expect(report.getByRole("status")).toHaveText(/copied/i);
  expect((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r/g, "")).toBe("Lapstream started\nthe server stopped");

  await report.getByRole("button", { name: "Open the form" }).click();
  const form = new URL(await page.evaluate(() => window.opened));
  expect(form.href.startsWith(`${repository}/issues/new?`)).toBe(true);
  const { template, ...filled } = Object.fromEntries(form.searchParams);
  const fields = fs.readFileSync(path.join(__dirname, "../.github/ISSUE_TEMPLATE", template), "utf8");
  expect(filled).toEqual({ version: expect.stringMatching(/^\d+\.\d+\.\d+$/) });
  for (const id of Object.keys(filled)) expect(fields).toContain(`id: ${id}\n`);
  expect(errors).toEqual([]);
});

test("with no log, Report a problem still offers the form", async ({ page }) => {
  const report = await openReport(page, null);
  await expect(report).toContainText("no log");
  await expect(report.getByRole("button", { name: "Copy the log" })).toHaveCount(0);
  await expect(report.getByRole("button", { name: "Open the form" })).toBeVisible();
});
