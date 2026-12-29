// Sharing an event's track with pilots: the Share window on the Track page, and what a pilot sees when they open the
// link (docs/design/track-page.md, 16 and 17). The website shows that page; the app has it at /pilot-view.
//
// The track's routes are answered here, so nothing is written. Each test writes a PNG to .screenshots/track-share/.
const { test, expect } = require("@playwright/test");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");
const { shoot } = require("./fixtures/shoot");

const SIZE = { width: 40, gate: 1.5 };
const gate = (id, at, orientation, over = {}) => ({ id, kind: "gate", name: "", at, orientation, high: 1, raised: 0, ...over });
const pass = (obstacle, level = 1, flown = "through") => ({ obstacle, level, flown });
const TRACK = {
  course: [pass("start"), { controlPoint: [0.2, 0.8] }, pass("tower"), pass("tower", 2), pass("flag", 1, "clockwise")],
  obstacles: [gate("start", [0.5, 0.8], 180, { name: "Start gate" }), gate("tower", [0.2, 0.3], 0, { high: 2 }), { ...gate("flag", [0.8, 0.4], 0), kind: "flag" }],
  loneTimingPoints: [],
  timedPoints: [],
  points: [],
  aspect: 1.6,
  size: SIZE,
  layout: false,
};

const button = (page, name) => page.getByRole("button", { name, exact: true });
const said = (page) => page.getByRole("region", { name: "Flying the course" });

// Opens the Track page on `track`. Gives the last track it saved, as `saved.track`.
async function openTrack(page, track) {
  const saved = {};
  await signInAsAdmin(page);
  await page.route("**/api/events", (route) => route.fulfill({ json: { data: [{ id: 7, name: "Winter Open", isActive: 1 }], error: null } }));
  await page.route("**/api/events/7/track", (route) => {
    if (route.request().method() === "PUT") saved.track = route.request().postDataJSON();
    return route.fulfill({ json: { data: { ...track, ...saved.track }, error: null } });
  });
  await page.goto("/track/7");
  await expect(button(page, "Share")).toBeVisible();
  return saved;
}

// Opens the Share window's link as a pilot does: in a browser that isn't signed in, on a phone. Gives that page and
// what it asked a server for.
async function openAsPilot(page, browser, { width = 390, height = 760 } = {}) {
  const [preview] = await Promise.all([page.waitForEvent("popup"), button(page, "See what pilots see").click()]);
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
  const phone = await context.newPage();
  const asked = [];
  phone.on("request", (request) => request.url().includes("/api/") && asked.push(request.url()));
  await phone.goto(preview.url());
  return { phone, asked, context };
}

test("a pilot opens the link and goes round the course", async ({ page, browser }) => {
  await openTrack(page, TRACK);
  await button(page, "Share").click();
  await expect(page.getByRole("img", { name: "Code for the track's link" }).first()).toBeVisible();
  await shoot(page, "track-share/window");

  const { phone, asked, context } = await openAsPilot(page, browser);
  const errors = trackConsoleErrors(phone);
  await expect(phone.getByRole("heading", { name: "Winter Open" })).toBeVisible();
  await expect(said(phone)).toContainText("3 obstacles, about");
  await expect(phone.getByText("S/F · 1", { exact: true })).toBeVisible();
  await shoot(phone, "track-share/whole");

  await button(phone, "Next").click();
  await expect(said(phone)).toContainText("1 of 4: Start gate");
  await button(phone, "Next").click();
  await expect(said(phone)).toContainText("2 of 4: Double gate, bottom");
  await button(phone, "Next").click();
  await expect(said(phone)).toContainText("Fly straight through the top gate.");
  await shoot(phone, "track-share/obstacle");
  await button(phone, "Next").click();
  await expect(said(phone)).toContainText(/keeping the flag on your (left|right)/);
  await button(phone, "Next").click();
  await button(phone, "Back").click();
  await expect(said(phone)).toContainText("4 of 4: Flag");

  await button(phone, "Fly the lap").click();
  await expect(said(phone)).toContainText("1 of 4: Start gate");
  await expect(button(phone, "Normal")).toHaveAttribute("aria-pressed", "true");
  await button(phone, "Fast").click();
  await expect(button(phone, "Fast")).toHaveAttribute("aria-pressed", "true");
  await button(phone, "Pause").click();
  await expect(button(phone, "Fly the lap")).toBeVisible();
  await button(phone, "See the whole course").click();
  await expect(said(phone)).toContainText("3 obstacles, about");

  // The website has no server behind it.
  expect(asked).toEqual([]);
  expect(errors).toEqual([]);
  await context.close();
});

test("the link that is copied is the website's, with the track in it", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openTrack(page, TRACK);
  await button(page, "Share").click();
  await button(page, "Copy the link").click();
  await expect(page.getByText("Link copied")).toBeVisible();
  const [preview] = await Promise.all([page.waitForEvent("popup"), button(page, "See what pilots see").click()]);
  const { search } = new URL(preview.url());
  expect(search).toMatch(/^\?t=1/);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`https://lapstream.org/track/${search}`);
});

test("only the code is printed", async ({ page }) => {
  await openTrack(page, TRACK);
  await button(page, "Share").click();
  await expect(button(page, "Print the code")).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("heading", { name: "Winter Open" })).toHaveCount(1);
  await expect(page.getByText("Scan this with your phone to learn the track in 3D")).toBeVisible();
  await expect(page.getByRole("img", { name: "Code for the track's link" })).toHaveCount(1);
});

test("a track with no real size is asked for one before it is shared", async ({ page }) => {
  const saved = await openTrack(page, { ...TRACK, size: null });
  await button(page, "Share").click();
  await page.getByLabel(/Width of the map/).fill("40");
  await button(page, "Next").click();
  await expect(button(page, "Copy the link")).toBeVisible();
  await expect.poll(() => saved.track?.size).toEqual(SIZE);
});

test("a track with no line yet can't be shared, and one too big for a code has only its link", async ({ page }) => {
  await openTrack(page, { ...TRACK, course: [], obstacles: [] });
  await expect(button(page, "Share")).toBeDisabled();

  // Names no two alike, so that it doesn't pack small.
  const obstacles = Array.from({ length: 250 }, (_, idx) => gate(`g${idx}`, [((idx * 61) % 97) / 97, ((idx * 37) % 89) / 89], (idx * 35) % 360, { name: `${(idx * 7919).toString(36)} ${idx}` }));
  await openTrack(page, { ...TRACK, obstacles, course: obstacles.map(({ id }) => pass(id)) });
  await button(page, "Share").click();
  await expect(page.getByText("This track is too big to fit in a code")).toBeVisible();
  await expect(button(page, "Copy the link")).toBeVisible();
  await expect(button(page, "Print the code")).toHaveCount(0);
});

test("a link that isn't whole says so, and a good one put in its place opens", async ({ page, browser }) => {
  await openTrack(page, TRACK);
  await button(page, "Share").click();
  // The smallest phone still has everything on its screen.
  const { phone, context } = await openAsPilot(page, browser, { width: 320, height: 568 });
  await button(phone, "Next").click();
  await expect(said(phone)).toBeInViewport({ ratio: 1 });
  await expect(button(phone, "Night")).toBeInViewport({ ratio: 1 });

  const { href, searchParams } = new URL(phone.url());
  await phone.goto(href.slice(0, -10));
  await expect(phone.getByRole("heading", { name: "This link is broken" })).toBeVisible();

  // As links from 0.5.0 have it.
  const good = `#${searchParams.get("t")}`;
  await phone.goto(`/pilot-view${good}`);
  await expect(phone.getByRole("heading", { name: "Winter Open" })).toBeVisible();
  await phone.evaluate((hash) => window.location.replace(hash.slice(0, -10)), good);
  await expect(phone.getByRole("heading", { name: "This link is broken" })).toBeVisible();
  await phone.evaluate((hash) => window.location.replace(hash), good);
  await expect(phone.getByRole("heading", { name: "Winter Open" })).toBeVisible();
  await phone.goto("/pilot-view");
  await phone.reload();
  await expect(phone.getByRole("heading", { name: "No track here" })).toBeVisible();
  await context.close();
});
