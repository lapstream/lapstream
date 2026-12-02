// The /overlays admin page: the only place overlay URLs are built.
//
// Worth a test because it is pure wiring. Each launcher opens a configurator, each
// configurator writes a URL, and nothing about a launcher pointing at the wrong modal --
// or a widget having no launcher at all -- is visible from the source. The grouping is
// data (SCENES / OVERLAYS in the page), so this checks the data reaches the screen and
// that every entry actually opens something.
const { test, expect } = require("@playwright/test");
const { buildFeedFrame } = require("./fixtures/buildFeedFrame");
const { shoot } = require("./fixtures/shoot");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");

test.beforeEach(({ page }) => signInAsAdmin(page));

// The two pilot grids are listed separately because they ARE separate scenes: six tiles
// and four tiles are different cell sizes against different OBS video transforms, so a
// launcher that offered one scene with a layout dropdown is exactly what this checks is
// no longer there.
const SCENES = ["Quad Scene", "Six-Pilot Grid", "Four-Pilot Grid"];
const OVERLAYS = [
  "Leaderboard",
  "Timing Tower",
  "Pace Cards",
  "Commentary Ticker",
  "Race Progress",
  "Track Lanes",
  "Track Map",
  "Pace Spread",
  "Form Chart",
  "Gap Graph",
  "Bracket",
  "Team Standings",
  "Team Standings Card",
  // The one-piece session ribbon became two widgets with two launchers -- the title block
  // and the flag state -- when the pilot grid's header band was split into a strip.
  "Session Title",
  "Race Status",
  "Fastest Lap",
  "Fastest Laps",
  "Battle",
  "Race Recap",
  "Heat Lineup",
  "Next Heat Lineup",
];

// A launcher: the button whose title reads exactly `name`. Exact, because "Fastest Lap"
// and "Fastest Laps" would otherwise match each other, and found by its text rather than
// its classes, so a restyle of the page does not break it.
const launcher = (page, name) => page.locator("button", { has: page.getByText(name, { exact: true }) });

test("both groups render with every launcher", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await page.goto("/overlays");
  await page.waitForSelector("text=Scenes", { timeout: 15_000 });

  for (const name of [...SCENES, ...OVERLAYS]) {
    await expect(launcher(page, name)).toHaveCount(1);
  }
  expect(errors).toEqual([]);
});

// The leaderboard's figure columns: picked in order, written as `cols` only once they differ
// from the defaults, and no more selects than the cap.
test("the leaderboard's column picker writes the columns in order, up to three", async ({ page }) => {
  await page.goto("/overlays");
  await page.waitForSelector("text=Scenes", { timeout: 15_000 });
  await launcher(page, "Leaderboard").click();
  const url = page.locator("input[readonly]").first();
  const column = (n) => page.getByLabel(`Column ${n}`);

  expect(new URL(await url.inputValue()).searchParams.has("cols")).toBe(false);
  await column(3).selectOption("speed");
  await expect(column(4)).toHaveCount(0);
  await shoot(page, "overlays-admin/leaderboard-columns");
  expect(new URL(await url.inputValue()).searchParams.get("cols")).toBe("score,behind,speed");

  await column(1).selectOption("");
  expect(new URL(await url.inputValue()).searchParams.get("cols")).toBe("behind,speed");
});

test("the race recap's column picker takes a fourth column", async ({ page }) => {
  await page.goto("/overlays");
  await page.waitForSelector("text=Scenes", { timeout: 15_000 });
  await launcher(page, "Race Recap").click();
  await page.getByLabel("Column 4").selectOption("pits");
  await expect(page.getByLabel("Column 5")).toHaveCount(0);
  await shoot(page, "overlays-admin/race-recap-columns");
  const url = await page.locator("input[readonly]").first().inputValue();
  expect(new URL(url).searchParams.get("cols")).toBe("best,avg,score,pits");
});

// A preview is a file named by the launcher's key, so a launcher added or renamed without running
// `npm run overlay:previews` shows a broken image, which nothing else would notice. In order too.
test("every launcher has a preview image, and each group is in alphabetical order", async ({ page }) => {
  await page.goto("/overlays");
  await page.waitForSelector("text=Scenes", { timeout: 15_000 });
  // The launcher groups only: the race bar is a section too while a source runs.
  const groups = page.locator("section").filter({ has: page.locator("[data-slot=launcher-title]") });
  await expect(groups).toHaveCount(2);
  for (const section of await groups.all()) {
    const titles = await section.locator("[data-slot=launcher-title]").allInnerTexts();
    expect(titles).toEqual([...titles].sort((a, b) => a.localeCompare(b)));
    const images = section.locator("button img");
    await expect(images).toHaveCount(titles.length);
    for (const image of await images.all()) {
      await image.scrollIntoViewIfNeeded();
      await expect.poll(() => image.evaluate((el) => el.naturalWidth), { message: await image.getAttribute("src") }).toBeGreaterThan(0);
    }
  }
  await shoot(page, "overlays-admin/launchers");
});

// The ticker's two options: written only where they differ from the page's own defaults, so an
// untouched copy is a bare URL, with the background on like every other overlay.
test("the commentary ticker writes its lines and clear time", async ({ page }) => {
  await page.goto("/overlays");
  await page.waitForSelector("text=Scenes", { timeout: 15_000 });
  await launcher(page, "Commentary Ticker").click();
  const params = async () => new URL(await page.locator("input[readonly]").first().inputValue()).searchParams;

  await expect(page.getByLabel("Show background image")).toBeChecked();
  expect(Object.fromEntries(await params())).toEqual({});
  await page.getByLabel("Lines shown").selectOption("3");
  await page.getByLabel("Clear after (seconds)").fill("0");
  await shoot(page, "overlays-admin/commentary-ticker");
  expect(Object.fromEntries(await params())).toEqual({ lines: "3", clear: "0" });
});

// Every launcher must open a configurator that produces a copyable URL. A launcher wired
// to the wrong setter opens the wrong modal, which looks fine until someone copies a URL
// for an overlay they did not pick.
for (const name of [...SCENES, ...OVERLAYS]) {
  test(`${name} opens a configurator with a URL`, async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await page.goto("/overlays");
    await page.waitForSelector("text=Scenes", { timeout: 15_000 });

    await launcher(page, name).click();

    // The modal titles itself with the overlay it configures -- that is what proves the
    // launcher opened the right one rather than merely opening something.
    const modalTitle = page.locator("h2, h3", { hasText: new RegExp(`^${name}`) }).first();
    await expect(modalTitle).toBeVisible({ timeout: 5_000 });

    const url = await page.locator("input[readonly], textarea[readonly]").first().inputValue();
    expect(url).toContain("/overlay/");
    expect(errors).toEqual([]);
  });
}

// The fixture's commentary (lines 41-43) with what the speech feed did with each, as
// `derived.speech` carries it, fed on the page's own socket rather than the server's.
test("the commentary panel says whether a voice is listening, and what it did with each line", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const frame = buildFeedFrame();
  frame.normalized.derived.speech = {
    listening: 1,
    file: "C:\\Users\\Organiser\\AppData\\Roaming\\lapstream-electron\\data\\speech.txt",
    lines: [
      { id: 41, decision: "said", afterMs: 400 },
      { id: 42, decision: "stale", afterMs: null },
      { id: 43, decision: "waiting", afterMs: null },
    ],
  };
  await page.routeWebSocket(/^ws:\/\//, (ws) => ws.send(JSON.stringify(frame)));
  await page.goto("/overlays/commentary");

  const panel = page.locator("[data-slot=card]", { has: page.locator("[data-slot=card-title]", { hasText: /^Commentary$/ }) });
  await expect(panel.getByText("Voice: 1 listening")).toBeVisible({ timeout: 15_000 });
  await expect(panel.getByText(/Speech file: C:\\Users\\Organiser/)).toBeVisible();
  await expect(panel.getByText("up-next · said 0.4s after")).toBeVisible();
  await expect(panel.getByText("race-start · not said: too old by its turn")).toBeVisible();
  await expect(panel.getByText("consec-record · waiting to be said")).toBeVisible();
  await panel.scrollIntoViewIfNeeded();
  await shoot(page, "overlays-admin/commentary-speech", { clip: await panel.boundingBox() });
  expect(errors).toEqual([]);
});

// The page's views as tabs: Graphics at /overlays, the rest each at an address of its own, which
// the Dashboard's commentary links open directly.
test("the Overlays page's views are tabs: graphics, video wall, branding and commentary", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await page.goto("/overlays");
  const views = page.getByRole("navigation", { name: "Overlays" });
  await expect(views.getByRole("link")).toHaveText(["Graphics", "Video wall", "Branding", "Commentary"], { timeout: 15_000 });
  await expect(views.getByRole("link", { name: "Graphics" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  await shoot(page, "overlays-admin/graphics");

  await views.getByRole("link", { name: "Video wall" }).click();
  await expect(page).toHaveURL(/\/overlays\/video-wall$/);
  await expect(page.getByRole("heading", { name: "Video Slots" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Scenes" })).toHaveCount(0);

  await views.getByRole("link", { name: "Branding" }).click();
  await expect(page).toHaveURL(/\/overlays\/branding$/);
  for (const title of [/^Logos$/, /^Overlay CSS override$/]) {
    await expect(page.locator("[data-slot=card-title]", { hasText: title })).toBeVisible();
  }
  await shoot(page, "overlays-admin/branding");
  await expect(page.getByRole("banner").getByRole("link", { name: "Overlays", exact: true })).toHaveAttribute("aria-current", "page");

  await page.goto("/overlays/nonsense");
  await expect(page).toHaveURL(/\/overlays$/);
  expect(errors).toEqual([]);
});

// The active event's overlay CSS override, moved here from the event dialog: it names the event,
// and an uploaded file saves on it. The save is answered here, never sent.
test("the overlay CSS override names the active event and saves an uploaded file on it", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await page.route("**/api/events/active", (route) => route.fulfill({ json: { data: { id: 9, name: "Club night", isActive: 1 }, error: null } }));
  const puts = [];
  await page.route("**/api/events/9/overlay-css", async (route) => {
    if (route.request().method() === "PUT") puts.push(route.request().postDataJSON());
    await route.fulfill({ json: { data: { css: puts.at(-1)?.css || "" }, error: null } });
  });
  await page.goto("/overlays/branding");

  const panel = page.locator("[data-slot=card]", { has: page.locator("[data-slot=card-title]", { hasText: /^Overlay CSS override$/ }) });
  await expect(panel.getByText("For this event, Club night.", { exact: false })).toBeVisible({ timeout: 15_000 });
  await expect(panel.getByText("No override file")).toBeVisible();
  await panel.getByLabel("Overlay CSS file").setInputFiles({ name: "club.css", mimeType: "text/css", buffer: Buffer.from(".overlay-root { --accent: red; }") });
  await expect.poll(() => puts).toEqual([{ css: ".overlay-root { --accent: red; }" }]);
  await expect(panel.getByText("Override uploaded")).toBeVisible();
  expect(errors).toEqual([]);
});

// The theme customiser starts from the event's theme, saves a pick as the event's values, warns
// when a pick fails the contrast rules, and resets to the theme. The saves are answered here.
test("the theme colours card starts from the event's theme, saves a pick, and warns of poor contrast", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const event = { id: 9, name: "Club night", isActive: 1, overlayTheme: "green-and-gold", overlayThemeValues: {} };
  await page.route("**/api/events/active", (route) => route.fulfill({ json: { data: event, error: null } }));
  const puts = [];
  await page.route("**/api/events/9", async (route) => {
    if (route.request().method() === "PUT") puts.push(route.request().postDataJSON());
    await route.fulfill({ json: { data: event, error: null } });
  });
  await page.goto("/overlays/branding");

  const panel = page.locator("[data-slot=card]", { has: page.locator("[data-slot=card-title]", { hasText: /^Theme colours$/ }) });
  await expect(panel.getByText("starting from its theme, Green and gold", { exact: false })).toBeVisible({ timeout: 15_000 });
  await expect(panel.getByText("Contrast passes")).toBeVisible();

  // An accent as dark as the panel: drawn as text on it, it can no longer be read.
  // Each value says where it shows.
  await panel.getByRole("button", { name: "About Accent" }).focus();
  await expect(page.getByRole("tooltip")).toContainText("keyline");
  await shoot(page, "overlays-admin/theme-colours-help");

  const accent = panel.getByLabel("Accent", { exact: true });
  const themeAccent = await accent.inputValue();
  await accent.fill("#1a2a24");
  await expect(panel.getByText(/contrast problem/)).toBeVisible();
  await shoot(page, "overlays-admin/theme-colours");
  await expect.poll(() => puts.at(-1)).toEqual({ overlayThemeValues: { accent: "#1a2a24" } });

  await panel.getByRole("button", { name: "Reset all to the theme" }).click();
  await expect.poll(() => puts.at(-1)).toEqual({ overlayThemeValues: {} });
  await expect(accent).toHaveValue(themeAccent);
  await expect(panel.getByText("Contrast passes")).toBeVisible();
  expect(errors).toEqual([]);
});

// The active event's logo and sponsors: each chosen image is scaled down in the browser and sent
// as a PNG, a sponsor is named from its file, and dragging one by its grip, or its grip's arrow
// keys, sends the new order. Every write is answered here, never sent.
test("the logos card scales a chosen logo down to a PNG, names a sponsor from its file, and reorders", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await page.route("**/api/events/active", (route) => route.fulfill({ json: { data: { id: 9, name: "Club night", isActive: 1 }, error: null } }));
  const stamp = "2026-11-24T20:00:00.000Z";
  let branding = {
    logo: null,
    sponsors: [
      { id: 1, eventId: 9, name: "Alpha", position: 1, width: 400, height: 100, updatedAt: stamp },
      { id: 2, eventId: 9, name: "Beta", position: 2, width: 300, height: 300, updatedAt: stamp },
    ],
  };
  const sent = [];
  await page.route("**/api/events/9/branding", (route) => route.fulfill({ json: { data: branding, error: null } }));
  await page.route(/\/api\/(events\/9\/(logo|sponsors)|sponsors\/)/, (route) => {
    const request = route.request();
    sent.push({ method: request.method(), path: new URL(request.url()).pathname, body: request.postDataJSON() });
    if (request.url().endsWith("/logo")) branding = { ...branding, logo: { width: 800, height: 400, updatedAt: stamp } };
    route.fulfill({ json: { data: {}, error: null } });
  });
  const demo = require("node:path").resolve(__dirname, "../server/assets/demo-logos");
  await page.route(/\/media\/(eventLogo|sponsorLogo)\?/, (route) => route.fulfill({ contentType: "image/png", path: `${demo}/northwind-props.png` }));
  await page.goto("/overlays/branding");

  const panel = page.locator("[data-slot=card]", { has: page.locator("[data-slot=card-title]", { hasText: /^Logos$/ }) });
  await expect(panel.getByText("For this event, Club night.", { exact: false })).toBeVisible({ timeout: 15_000 });
  await expect(panel.getByLabel("Name of Alpha")).toHaveValue("Alpha");

  // A 1600x400 SVG, twice the longest side kept: it arrives as an 800x200 PNG.
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="400"><rect width="1600" height="400" fill="#3fa9f5"/></svg>';
  await panel.getByLabel("Upload the event logo").setInputFiles({ name: "club.svg", mimeType: "image/svg+xml", buffer: Buffer.from(svg) });
  await expect.poll(() => sent.length).toBe(1);
  const { width, height } = require("../server/routes/imageFiles").pngSize(Buffer.from(sent[0].body.imageData.split(",")[1], "base64"));
  expect([sent[0].method, sent[0].path, width, height]).toEqual(["PUT", "/api/events/9/logo", 800, 200]);
  await expect(panel.getByRole("button", { name: "Remove the logo" })).toBeVisible();

  await panel.getByLabel("Add a sponsor").setInputFiles({ name: "gamma-frames_v2.svg", mimeType: "image/svg+xml", buffer: Buffer.from(svg) });
  await expect.poll(() => sent.length).toBe(2);
  expect([sent[1].method, sent[1].path, sent[1].body.name]).toEqual(["POST", "/api/events/9/sponsors", "gamma frames v2"]);

  // Beta dragged by its grip onto Alpha's place: mid-drag, a placeholder holds the slot it
  // would land in and the card follows the pointer.
  await panel.scrollIntoViewIfNeeded();
  const grip = panel.getByRole("button", { name: /^Move Beta/ });
  const target = await panel.getByLabel("Name of Alpha").boundingBox();
  const from = await grip.boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x, target.y + target.height / 2, { steps: 8 });
  await expect(panel.locator("li[aria-hidden=true]")).toHaveCount(1);
  await shoot(page, "overlays-admin/logos-dragging", { clip: await panel.boundingBox() });
  await page.mouse.up();
  await expect.poll(() => sent.length).toBe(3);
  expect(sent[2]).toEqual({ method: "PUT", path: "/api/events/9/sponsors/order", body: { ids: [2, 1] } });
  await expect(panel.locator("li[aria-hidden=true]")).toHaveCount(0);

  // The same from the keyboard: Alpha's grip, the right arrow.
  await panel.getByRole("button", { name: /^Move Alpha/ }).press("ArrowRight");
  await expect.poll(() => sent.length).toBe(4);
  expect(sent[3]).toEqual({ method: "PUT", path: "/api/events/9/sponsors/order", body: { ids: [2, 1] } });
  await shoot(page, "overlays-admin/logos", { clip: await panel.boundingBox() });
  expect(errors).toEqual([]);
});
