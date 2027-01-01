// Judging's setup page: the active event's penalty list, moved from the event dialog, and race
// recording, moved from the Dashboard. The list's routes are answered here, never sent.
const { test, expect } = require("@playwright/test");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");
const { shoot } = require("./fixtures/shoot");

test("the penalty list is the active event's, and a penalty added saves on it", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  await page.route("**/api/events/active", (route) => route.fulfill({ json: { data: { id: 4, name: "Judged cup", isActive: 1 }, error: null } }));
  const types = [{ id: 1, name: "Missed gate", kind: "lap", amount: 1 }];
  const posts = [];
  await page.route("**/api/events/4/penalty-types", async (route) => {
    if (route.request().method() === "POST") {
      const sent = route.request().postDataJSON();
      posts.push(sent);
      types.push({ id: types.length + 1, ...sent });
    }
    await route.fulfill({ json: { data: types, error: null } });
  });
  await page.goto("/judging/setup");

  const penalties = page.locator("[data-slot=card]", { has: page.locator("[data-slot=card-title]", { hasText: /^Penalties/ }) });
  await expect(penalties.getByText("For this event, Judged cup.")).toBeVisible({ timeout: 15_000 });
  await expect(penalties.getByRole("textbox").first()).toHaveValue("Missed gate");
  await penalties.getByLabel("New penalty name").fill("Cut the course");
  await penalties.getByRole("button", { name: "Add", exact: true }).click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0].name).toBe("Cut the course");

  await expect(page.locator("[data-slot=card-title]", { hasText: /^Race Recording$/ })).toBeVisible();
  await expect(page.getByRole("banner").getByRole("link", { name: "Judging", exact: true })).toHaveAttribute("aria-current", "page");
  await shoot(page, "judging-setup/page");
  expect(errors).toEqual([]);
});

// The server refuses both too (server/tests/http.settings.test.js); this is what the page offers.
test("the ffmpeg path is shown but not editable, and detecting devices names no program", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  const settings = { recordingEnabled: true, recordingFfmpegPath: "C:/tools/ffmpeg.exe", recordingInputArgs: "", recordingEncoder: "libx264", recordingPostRollSeconds: 10 };
  await page.route("**/api/settings", (route) => route.fulfill({ json: { data: settings, error: null } }));
  await page.route("**/api/status", (route) => route.fulfill({ json: { data: { connection: { wsPort: "3001" }, recording: { state: "idle", judgingEvent: true, detectedEncoders: [], error: null } }, error: null } }));
  // Or the page asks for the penalties of whichever event is active on the server.
  await page.route("**/api/events/active", (route) => route.fulfill({ json: { data: null, error: null } }));
  const asked = page.waitForRequest("**/api/ffmpeg/devices");
  await page.route("**/api/ffmpeg/devices", (route) => route.fulfill({ json: { data: { platform: "win32", devices: [], warning: null }, error: null } }));
  await page.goto("/judging/setup");

  const path = page.getByLabel("ffmpeg path");
  await expect(path).toHaveValue("C:/tools/ffmpeg.exe", { timeout: 15_000 });
  await expect(path).not.toBeEditable();
  await expect(page.getByLabel("ffmpeg input args")).toBeEditable();
  expect((await asked).postData() ?? "").not.toContain("ffmpeg.exe");
  await shoot(page, "judging-setup/recording");
  expect(errors).toEqual([]);
});
