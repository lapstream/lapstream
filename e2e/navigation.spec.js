// The top bar's pages, in setup order (docs/plans/dashboard-and-navigation.md): their order, the
// Roster with its count of feed names to match, and Judging's views for an admin and a judge.
const { test, expect } = require("@playwright/test");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");
const { buildFeedFrame } = require("./fixtures/buildFeedFrame");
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
    ["Dashboard", "Events", /^Roster\s*2$/, "Format", "Timing", "Race control", "Broadcast", "Judging"],
    { timeout: 15_000 }
  );
  const roster = nav.getByRole("link", { name: /^Roster/ });
  await expect(roster.getByLabel("2 feed names to match")).toBeVisible();
  await roster.click();
  await expect(page).toHaveURL(/\/roster$/);
  const views = page.getByRole("navigation", { name: "Roster" });
  await expect(views.getByRole("link")).toHaveText(["Pilots", "Teams", /^Aliases\s*2$/]);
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

// Program sits under Format until it folds in (docs/ideas/program-into-format.md); the top
// bar's Format opens whichever of Sessions or Canvas was used last. Reads only.
test("Format is one tab, with its sessions, canvas and Program as views", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  // An event with no format and no sessions yet, which is all these views need to draw.
  const reply = (data) => (route) => route.fulfill({ json: { data, error: null } });
  await page.route("**/api/events/active", reply({ id: 1, name: "Test Event", isActive: 1 }));
  await page.route("**/api/pilots", reply([]));
  await page.route("**/api/events/1/format", reply(null));
  await page.route("**/api/format-presets", reply([]));
  await page.route("**/api/format-templates", reply([]));
  await page.route("**/api/sessions?eventId=1", reply([]));
  await page.goto("/format");
  await expect(page).toHaveURL(/\/format\/sessions$/);

  const views = page.getByRole("navigation", { name: "Format" });
  await expect(views.getByRole("link")).toHaveText(["Sessions", "Canvas", "Program"], { timeout: 15_000 });
  await expect(views.getByRole("link", { name: "Sessions" })).toHaveAttribute("aria-current", "page");
  await expect(pages(page).getByRole("link", { name: "Format", exact: true })).toHaveAttribute("aria-current", "page");

  await views.getByRole("link", { name: "Program" }).click();
  await expect(page).toHaveURL(/\/format\/program$/);
  await expect(page.getByText("Program tree")).toBeVisible();
  await expect(pages(page).getByRole("link", { name: "Format", exact: true })).toHaveAttribute("aria-current", "page");
  await shoot(page, "navigation/format-program");

  await views.getByRole("link", { name: "Canvas" }).click();
  await expect(page).toHaveURL(/\/format\/canvas$/);
  await pages(page).getByRole("link", { name: "Format", exact: true }).click();
  await expect(page).toHaveURL(/\/format\/canvas$/);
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
