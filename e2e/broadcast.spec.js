// The /broadcast admin page: the only place overlay URLs are built.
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

// The surface the page's tabs head, which holds the view they switch.
const viewPanel = (page) => page.locator("section", { has: page.getByRole("navigation", { name: "Broadcast" }) });

test("both groups render with every launcher", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await page.goto("/broadcast");
  await page.waitForSelector("text=Scenes", { timeout: 15_000 });

  for (const name of [...SCENES, ...OVERLAYS]) {
    await expect(launcher(page, name)).toHaveCount(1);
  }
  expect(errors).toEqual([]);
});

// The overlays' index, for OBS on another computer: open on purpose (docs/design/logins.md, "The overlays'
// index"), so nobody is signed in here, and any refusal the page met would log an error. Its boards come from the
// open feed, and its address differs from the Broadcast page's own, as it would on that computer.
test("the overlays' index has every launcher with nobody signed in, and copies addresses as it was opened", async ({ page, baseURL }) => {
  await page.unrouteAll();
  const errors = trackConsoleErrors(page);
  const asked = [];
  page.on("request", (request) => request.url().includes("/api/") && asked.push(new URL(request.url()).pathname));
  await page.routeWebSocket(/^ws:\/\//, (ws) => ws.send(JSON.stringify(buildFeedFrame())));
  const site = `http://127.0.0.1:${new URL(baseURL).port}`;
  await page.goto(`${site}/overlay/`);
  for (const name of [...SCENES, ...OVERLAYS]) await expect(launcher(page, name)).toHaveCount(1, { timeout: 15_000 });
  await expect(page.getByRole("banner").getByRole("link")).toHaveCount(0);
  await shoot(page, "broadcast/overlay-index");

  await launcher(page, "Leaderboard").click();
  const board = page.getByRole("dialog").getByLabel("Board");
  await expect.poll(() => board.locator("option").count()).toBeGreaterThan(1);
  expect(await page.getByLabel("Overlay URL").inputValue()).toContain(`${site}/overlay/solo/leaderboard`);
  expect(asked.filter((path) => path !== "/api/status")).toEqual([]);
  expect(errors).toEqual([]);
});

// The overlays' stylesheet takes the admin's borders away, and loads with every page under /overlay/ but the index.
test("the overlays' index keeps the admin's look, which the overlays' stylesheet would break", async ({ page }) => {
  const borderDrawn = () =>
    page.evaluate(() => {
      const probe = document.body.appendChild(Object.assign(document.createElement("div"), { className: "border-b-[3px]" }));
      const width = getComputedStyle(probe).borderBottomWidth;
      probe.remove();
      return width;
    });
  await page.goto("/overlay/");
  await expect(launcher(page, "Leaderboard")).toBeVisible({ timeout: 15_000 });
  expect(await borderDrawn()).toBe("3px");
  await page.goto("/overlay/solo/leaderboard");
  await expect.poll(borderDrawn, { timeout: 15_000 }).toBe("0px");
});

test("the Broadcast page gives the index's address on the network, though it was opened on localhost", async ({ page, baseURL }) => {
  await page.goto("/broadcast");
  await expect(page.getByText(`http://192.0.2.10:${new URL(baseURL).port}/overlay/`, { exact: true })).toBeVisible({ timeout: 15_000 });
  await shoot(page, "broadcast/index-link", { clip: { x: 0, y: 0, width: 1920, height: 420 } });
});

// The leaderboard's figure columns: picked in order, written as `cols` only once they differ
// from the defaults, and no more selects than the cap.
test("the leaderboard's column picker writes the columns in order, up to three", async ({ page }) => {
  await page.goto("/broadcast");
  await page.waitForSelector("text=Scenes", { timeout: 15_000 });
  await launcher(page, "Leaderboard").click();
  const url = page.locator("input[readonly]").first();
  const column = (n) => page.getByLabel(`Column ${n}`);

  expect(new URL(await url.inputValue()).searchParams.has("cols")).toBe(false);
  await column(3).selectOption("speed");
  await expect(column(4)).toHaveCount(0);
  await shoot(page, "broadcast/leaderboard-columns");
  expect(new URL(await url.inputValue()).searchParams.get("cols")).toBe("score,behind,speed");

  await column(1).selectOption("");
  expect(new URL(await url.inputValue()).searchParams.get("cols")).toBe("behind,speed");
});

// Every overlay with a Board choice can be given to one category, and only where there are categories.
test("a board overlay can show one category's pilots, which its address names", async ({ page }) => {
  const frame = buildFeedFrame();
  frame.normalized.derived.categories = [{ id: 7, name: "Club Members" }];
  await page.routeWebSocket(/^ws:\/\//, (ws) => ws.send(JSON.stringify(frame)));
  for (const name of ["Leaderboard", "Timing Tower", "Pace Spread", "Form Chart"]) {
    await page.goto("/broadcast");
    await launcher(page, name).click();
    await page.getByRole("combobox", { name: "Pilots", exact: true }).selectOption("Club Members");
    if (name === "Leaderboard") await shoot(page, "broadcast/leaderboard-category");
    const url = await page.locator("input[readonly]").first().inputValue();
    expect(new URL(url).searchParams.get("category")).toBe("7");
  }
});

test("the race recap's column picker takes a fourth column", async ({ page }) => {
  await page.goto("/broadcast");
  await page.waitForSelector("text=Scenes", { timeout: 15_000 });
  await launcher(page, "Race Recap").click();
  await page.getByLabel("Column 4").selectOption("pits");
  await expect(page.getByLabel("Column 5")).toHaveCount(0);
  await shoot(page, "broadcast/race-recap-columns");
  const url = await page.locator("input[readonly]").first().inputValue();
  expect(new URL(url).searchParams.get("cols")).toBe("best,avg,score,pits");
});

// A preview is a file named by the launcher's key, so a launcher added or renamed without running
// `npm run overlay:previews` shows a broken image, which nothing else would notice. In order too.
test("every launcher has a preview image, and each group is in alphabetical order", async ({ page }) => {
  await page.goto("/broadcast");
  await page.waitForSelector("text=Scenes", { timeout: 15_000 });
  // The launcher groups only, inside the view: the race bar and the view's own surface are
  // sections too.
  const groups = viewPanel(page).locator("section").filter({ has: page.locator("[data-slot=launcher-title]") });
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
  await shoot(page, "broadcast/launchers");
});

// The ticker's two options: written only where they differ from the page's own defaults, so an
// untouched copy is a bare URL, with the background on like every other overlay.
test("the commentary ticker writes its lines and clear time", async ({ page }) => {
  await page.goto("/broadcast");
  await page.waitForSelector("text=Scenes", { timeout: 15_000 });
  await launcher(page, "Commentary Ticker").click();
  const params = async () => new URL(await page.locator("input[readonly]").first().inputValue()).searchParams;

  await expect(page.getByLabel("Show background image")).toBeChecked();
  expect(Object.fromEntries(await params())).toEqual({});
  await page.getByLabel("Lines shown").selectOption("3");
  await page.getByLabel("Clear after (seconds)").fill("0");
  await shoot(page, "broadcast/commentary-ticker");
  expect(Object.fromEntries(await params())).toEqual({ lines: "3", clear: "0" });
});

// Every launcher must open a configurator that produces a copyable URL. A launcher wired
// to the wrong setter opens the wrong modal, which looks fine until someone copies a URL
// for an overlay they did not pick.
for (const name of [...SCENES, ...OVERLAYS]) {
  test(`${name} opens a configurator with a URL`, async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await page.goto("/broadcast");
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
  await page.goto("/broadcast/commentary");

  const panel = viewPanel(page);
  await expect(panel.getByText("Voice: 1 listening")).toBeVisible({ timeout: 15_000 });
  await expect(panel.getByText(/Speech file: C:\\Users\\Organiser/)).toBeVisible();
  await expect(panel.getByText("up-next · said 0.4s after")).toBeVisible();
  await expect(panel.getByText("race-start · not said: too old by its turn")).toBeVisible();
  await expect(panel.getByText("consec-record · waiting to be said")).toBeVisible();
  await panel.scrollIntoViewIfNeeded();
  await shoot(page, "broadcast/commentary-speech", { clip: await panel.boundingBox() });
  expect(errors).toEqual([]);
});

// The page's views as tabs heading the surface they switch: Graphics at /broadcast, the rest each
// at an address of its own, which the Dashboard's commentary links open directly.
test("the Broadcast page's views are tabs: graphics, video wall and commentary", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await page.goto("/broadcast");
  const views = page.getByRole("navigation", { name: "Broadcast" });
  await expect(views.getByRole("link")).toHaveText(["Graphics", "Video wall", "Commentary"], { timeout: 15_000 });
  await expect(views.getByRole("link", { name: "Graphics" })).toHaveAttribute("aria-current", "page");
  await expect(viewPanel(page).getByRole("heading", { name: "Scenes" })).toBeVisible();
  await shoot(page, "broadcast/graphics");

  await views.getByRole("link", { name: "Video wall" }).click();
  await expect(page).toHaveURL(/\/broadcast\/video-wall$/);
  await expect(viewPanel(page).getByText(/^Assign each channel to its cell/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Scenes" })).toHaveCount(0);
  await shoot(page, "broadcast/video-wall");

  await expect(page.getByRole("banner").getByRole("link", { name: "Broadcast", exact: true })).toHaveAttribute("aria-current", "page");

  await page.goto("/broadcast/nonsense");
  await expect(page).toHaveURL(/\/broadcast$/);
  expect(errors).toEqual([]);
});
