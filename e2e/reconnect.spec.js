// Open pages and overlays come back by themselves once the server does (frontend/lib/feedLink.js):
// nobody is at an OBS source or a wall screen to reload it.
const { test, expect } = require("@playwright/test");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { buildFeedFrame } = require("./fixtures/buildFeedFrame");
const { controlStatus } = require("./fixtures/raceBarStatus");
const { feedSockets, controlFrame } = require("./fixtures/feedSockets");

const bar = (page) => page.getByRole("region", { name: "The race" });
const SOON = { timeout: 15_000 };

test("an admin page that loses the server says so, then shows the race as it is once the server is back", async ({ page }) => {
  await signInAsAdmin(page);
  const sockets = await feedSockets(page, controlFrame(controlStatus()));
  await page.goto("/");
  await expect(bar(page)).toContainText("Staged", SOON);

  await sockets.drop();
  await expect(page.getByRole("banner").getByText("Server link lost")).toBeVisible();
  await expect(bar(page), "what it last had stays up").toContainText("Staged");
  // Heard only by a new connection, as the last ones are closed.
  sockets.send(controlFrame(controlStatus({ state: "racing", toneAtMs: Date.now() })));
  await expect(bar(page)).toContainText("Racing", SOON);
  await expect(page.getByRole("banner").getByText("Server link lost")).toHaveCount(0);
});

test("an overlay that loses the server shows the next frame once the server is back", async ({ page }) => {
  const sockets = await feedSockets(page, buildFeedFrame({ pilotCount: 3 }));
  await page.goto("/overlay/solo/leaderboard");
  await expect(page.locator(".leaderboard-row")).toHaveCount(3, SOON);
  await sockets.drop();
  sockets.send(buildFeedFrame({ pilotCount: 4 }));
  await expect(page.locator(".leaderboard-row")).toHaveCount(4, SOON);
});

test("an overlay opened before the server has started finds it when it does, and the teams' colours with it", async ({ page }) => {
  let up = false;
  let teamsRead = 0;
  // On a port only the server's answer gives, so a page that guessed one would never be fed.
  await page.routeWebSocket(/^ws:\/\//, (ws) => {
    if (new URL(ws.url()).port === "3999") ws.send(JSON.stringify(buildFeedFrame({ pilotCount: 3 })));
  });
  await page.route("**/api/status", (route) => (up ? route.fulfill({ json: { data: { connection: { wsPort: "3999" } }, error: null } }) : route.abort()));
  await page.route("**/api/teams", (route) => {
    if (!up) return route.abort();
    teamsRead += 1;
    return route.fulfill({ json: { data: [], error: null } });
  });
  const refused = page.waitForEvent("requestfailed", (request) => request.url().endsWith("/api/status"));
  await page.goto("/overlay/solo/leaderboard");
  await refused;
  up = true;
  await expect(page.locator(".leaderboard-row")).toHaveCount(3, SOON);
  await expect.poll(() => teamsRead).toBeGreaterThan(0);
});

test("an admin page opened while the server is away opens by itself once it answers", async ({ page }) => {
  await signInAsAdmin(page);
  await feedSockets(page, controlFrame(controlStatus()));
  let up = false;
  await page.route("**/api/auth/session", (route) => (up ? route.fallback() : route.abort()));
  await page.goto("/");
  await expect(page.getByText("Can't reach the race server")).toBeVisible(SOON);
  up = true;
  await expect(bar(page)).toContainText("Staged", SOON);
});
