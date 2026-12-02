// The Events page: the list of events down the right, and the chosen one's views on the left
// (Details, Branding, Track map: the last in trackEditor.spec.js). Every write is answered in the
// test, never sent.
const { test, expect } = require("@playwright/test");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { shoot } = require("./fixtures/shoot");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");

const EVENT = { id: 1, name: "BDRA Champs", spokenName: "B D R A Champs", organiser: "BDRA", location: "Buckminster", spokenOrganiser: null, spokenLocation: null, isActive: 1, scoringLaps: 3, trackPoints: 0, createdAt: "2026-10-31" };
const CLUB_NIGHT = { id: 9, name: "Club night", isActive: 1, overlayTheme: "green-and-gold", overlayThemeValues: {}, createdAt: "2026-11-20" };

// Answers the page's list of events with `events`.
const serveEvents = (page, events) => page.route("**/api/events", (route) => route.fulfill({ json: { data: events, error: null } }));

// A card on the Branding view, by its title.
const card = (page, title) => page.locator("[data-slot=card]", { has: page.locator("[data-slot=card-title]", { hasText: title }) });

test.beforeEach(({ page }) => signInAsAdmin(page));

test("the bare address opens the active event, and choosing another in the list keeps the view", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const other = { ...CLUB_NIGHT, id: 2, name: "Spring Cup", isActive: 0 };
  await serveEvents(page, [other, EVENT]);
  await page.route(/\/api\/events\/\d+\/(branding|overlay-css)$/, (route) => route.fulfill({ json: { data: { logo: null, sponsors: [], css: "" }, error: null } }));
  await page.goto("/events");
  await expect(page).toHaveURL(/\/events\/1$/, { timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "BDRA Champs" })).toBeVisible();
  await expect(page.getByLabel("Event name")).toHaveValue("BDRA Champs");

  await page.getByRole("navigation", { name: "Event settings" }).getByRole("link", { name: "Branding" }).click();
  await expect(page).toHaveURL(/\/events\/1\/branding$/);
  await page.getByRole("navigation", { name: "Events" }).getByRole("link", { name: /Spring Cup/ }).click();
  await expect(page).toHaveURL(/\/events\/2\/branding$/);
  await expect(page.getByRole("heading", { name: "Spring Cup" })).toBeVisible();
  await expect(page.getByText("once it is the active event")).toBeVisible();
  await shoot(page, "events/branding");

  await page.goto("/events/2/nonsense");
  await expect(page).toHaveURL(/\/events\/2$/);
  expect(errors).toEqual([]);
});

test("an event's say-it-as words show, fit on the row and save", async ({ page }) => {
  let saved = null;
  await page.route("**/api/events", (route) => route.fulfill({ json: { data: [{ ...EVENT, ...saved }], error: null } }));
  await page.route("**/api/events/1", async (route) => {
    saved = route.request().postDataJSON();
    await route.fulfill({ json: { data: { ...EVENT, ...saved }, error: null } });
  });
  await page.goto("/events/1");

  const name = page.getByLabel("Say the name as");
  const organiser = page.getByLabel("Say the organiser as");
  const location = page.getByLabel("Say the location as");
  await expect(name).toHaveValue("B D R A Champs", { timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();
  await organiser.fill("B D R A");
  await location.fill("Buck Minster");

  const boxes = await Promise.all([name, organiser, location].map((input) => input.boundingBox()));
  expect(new Set(boxes.map((box) => box.y)).size, "one row").toBe(1);
  boxes.forEach((box) => expect(box.width).toBeGreaterThan(120));
  await shoot(page, "events/details");

  await page.getByRole("button", { name: "Save" }).click();
  await expect.poll(() => saved).toMatchObject({ spokenName: "B D R A Champs", spokenOrganiser: "B D R A", spokenLocation: "Buck Minster" });
  await expect(page.getByText("Not saved yet")).toHaveCount(0);
});

test("Duplicate makes a copy of the event and opens its Details to rename it", async ({ page }) => {
  const copy = { ...EVENT, id: 2, name: "BDRA Champs (copy)", isActive: 0 };
  let duplicated = false;
  await page.route("**/api/events", (route) => route.fulfill({ json: { data: duplicated ? [EVENT, copy] : [EVENT], error: null } }));
  await page.route("**/api/events/1/duplicate", async (route) => {
    duplicated = route.request().method() === "POST";
    await route.fulfill({ json: { data: copy, error: null } });
  });
  await page.goto("/events/1");
  await page.getByRole("button", { name: "Duplicate" }).click();

  await expect(page).toHaveURL(/\/events\/2$/);
  await expect(page.getByLabel("Event name")).toHaveValue("BDRA Champs (copy)");
  await expect(page.getByRole("navigation", { name: "Events" }).getByRole("link")).toHaveCount(2);
});

// The event's overlay CSS override: an uploaded file saves on the event.
test("the overlay CSS override saves an uploaded file on the event", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await serveEvents(page, [CLUB_NIGHT]);
  const puts = [];
  await page.route("**/api/events/9/overlay-css", async (route) => {
    if (route.request().method() === "PUT") puts.push(route.request().postDataJSON());
    await route.fulfill({ json: { data: { css: puts.at(-1)?.css || "" }, error: null } });
  });
  await page.goto("/events/9/branding");

  const panel = card(page, /^Overlay CSS override$/);
  await expect(panel.getByText("No override file")).toBeVisible({ timeout: 15_000 });
  await panel.getByLabel("Overlay CSS file").setInputFiles({ name: "club.css", mimeType: "text/css", buffer: Buffer.from(".overlay-root { --accent: red; }") });
  await expect.poll(() => puts).toEqual([{ css: ".overlay-root { --accent: red; }" }]);
  await expect(panel.getByText("Override uploaded")).toBeVisible();
  expect(errors).toEqual([]);
});

// The theme card: the event's theme, the values starting from it, a pick saved as the event's
// own, a warning when a pick fails the contrast rules, a reset to the theme, and a new theme.
test("the theme card starts from the event's theme, saves a pick, warns of poor contrast, and changes theme", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await serveEvents(page, [CLUB_NIGHT]);
  const puts = [];
  await page.route("**/api/events/9", async (route) => {
    puts.push(route.request().postDataJSON());
    await route.fulfill({ json: { data: CLUB_NIGHT, error: null } });
  });
  await page.route(/\/api\/events\/9\/(branding|overlay-css)$/, (route) => route.fulfill({ json: { data: { logo: null, sponsors: [], css: "" }, error: null } }));
  await page.goto("/events/9/branding");

  const panel = card(page, /^Theme$/);
  await expect(panel.getByLabel("Theme")).toHaveValue("green-and-gold", { timeout: 15_000 });
  await expect(panel.getByText("Contrast passes")).toBeVisible();

  // Each value says where it shows.
  await panel.getByRole("button", { name: "About Accent" }).focus();
  await expect(page.getByRole("tooltip")).toContainText("keyline");
  await shoot(page, "events/theme-help");

  // An accent as dark as the panel: drawn as text on it, it can no longer be read.
  const accent = panel.getByLabel("Accent", { exact: true });
  const themeAccent = await accent.inputValue();
  await accent.fill("#1a2a24");
  await expect(panel.getByText(/contrast problem/)).toBeVisible();
  await shoot(page, "events/theme");
  await expect.poll(() => puts.at(-1)).toEqual({ overlayThemeValues: { accent: "#1a2a24" } });

  await panel.getByRole("button", { name: "Reset all to the theme" }).click();
  await expect.poll(() => puts.at(-1)).toEqual({ overlayThemeValues: {} });
  await expect(accent).toHaveValue(themeAccent);
  await expect(panel.getByText("Contrast passes")).toBeVisible();

  // Another theme saves at once, and the values start from it.
  await panel.getByLabel("Theme").selectOption("light");
  await expect.poll(() => puts.at(-1)).toEqual({ overlayTheme: "light" });
  await expect(accent).not.toHaveValue(themeAccent);
  expect(errors).toEqual([]);
});

// The event's logo and sponsors: each chosen image is scaled down in the browser and sent as a
// PNG, a sponsor is named from its file, and dragging one by its grip, or its grip's arrow keys,
// sends the new order.
test("the logos card scales a chosen logo down to a PNG, names a sponsor from its file, and reorders", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await serveEvents(page, [CLUB_NIGHT]);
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
  await page.goto("/events/9/branding");

  const panel = card(page, /^Logos$/);
  await expect(panel.getByLabel("Name of Alpha")).toHaveValue("Alpha", { timeout: 15_000 });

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
  await shoot(page, "events/logos-dragging", { clip: await panel.boundingBox() });
  await page.mouse.up();
  await expect.poll(() => sent.length).toBe(3);
  expect(sent[2]).toEqual({ method: "PUT", path: "/api/events/9/sponsors/order", body: { ids: [2, 1] } });
  await expect(panel.locator("li[aria-hidden=true]")).toHaveCount(0);

  // The same from the keyboard: Alpha's grip, the right arrow.
  await panel.getByRole("button", { name: /^Move Alpha/ }).press("ArrowRight");
  await expect.poll(() => sent.length).toBe(4);
  expect(sent[3]).toEqual({ method: "PUT", path: "/api/events/9/sponsors/order", body: { ids: [2, 1] } });
  await shoot(page, "events/logos", { clip: await panel.boundingBox() });
  expect(errors).toEqual([]);
});
