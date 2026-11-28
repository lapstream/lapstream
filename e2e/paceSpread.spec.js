// The pace spread rendering a real 30-pilot field.
//
// The websocket is intercepted and answered with a fixture frame, so these never reach a
// timing source. That matters for three reasons: the overlay renders the same field every
// run (the live feed is an NDJSON capture on a shifted clock, or a mock with a random
// seed), `server/config.json` is never touched to arrange it, and fields the live feed
// cannot produce on demand -- a full grid, a pilot with no time -- are just a parameter.
const { test, expect } = require("@playwright/test");
const { buildFeedFrame } = require("./fixtures/buildFeedFrame");
const { openOnFrame, settle } = require("./fixtures/openOverlay");
const { shoot } = require("./fixtures/shoot");

const openWithFeed = (page, route, frame) => openOnFrame(page, route, frame, ".pace-spread__dot", 800);

test("renders a full field in its pace groups", async ({ page }) => {
  const frame = buildFeedFrame();
  await openWithFeed(page, "/overlay/solo/pace-spread", frame);

  await shoot(page, "pace-spread-full-field");

  // Every pilot on the board gets a row, and every pilot with a time gets a dot.
  const clusters = frame.normalized.derived.liveBoard.paceClusters;
  await expect(page.locator(".pace-spread__row")).toHaveCount(30);
  await expect(page.locator(".pace-spread__group")).toHaveCount(clusters.length);

  // The labels come from the server, so this checks the overlay renders what it was given
  // rather than re-deciding anything about the field.
  const labels = await page.locator(".pace-spread__group-name").allTextContents();
  expect(labels).toEqual(clusters.map((c) => c.label));

  // Dots are ordered left to right down the board: the rows are ranked by the same figure
  // the axis is drawn on, so a dot further down that sits further left means the scale and
  // the ordering disagree.
  const xs = await page.locator(".pace-spread__dot").evaluateAll((els) =>
    els.map((el) => el.getBoundingClientRect().x)
  );
  expect(xs.length).toBe(30);
  for (let i = 1; i < xs.length; i += 1) expect(xs[i]).toBeGreaterThanOrEqual(xs[i - 1] - 0.5);
});

test("keeps every time label inside the plot", async ({ page }) => {
  await openWithFeed(page, "/overlay/solo/pace-spread", buildFeedFrame());

  // The slowest pilots sit hard against the right-hand end of the axis, where a label
  // printed to the right of its dot would run under the group labels and off the graphic.
  // The widget flips those to the left of the dot; this is the check that it flips soon
  // enough, which is a judgement call no amount of reading the CSS settles.
  const plot = await page.locator(".pace-spread__gridlines").boundingBox();
  const labels = await page.locator(".pace-spread__value").evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.x, right: r.x + r.width, text: el.textContent };
    })
  );
  expect(labels.length).toBeGreaterThan(0);
  for (const label of labels) {
    expect(label.left, `"${label.text}" starts left of the plot`).toBeGreaterThanOrEqual(plot.x - 0.5);
    expect(label.right, `"${label.text}" runs past the plot`).toBeLessThanOrEqual(plot.x + plot.width + 0.5);
  }
});

test("gives pilots with no time a row but no dot", async ({ page }) => {
  // A pilot who has flown but never strung a valid window together still has a place on
  // the board. They cannot be plotted, and they must not stretch the axis.
  const frame = buildFeedFrame({ pilotCount: 12 });
  frame.normalized.derived.liveBoard.rows.slice(-2).forEach((row) => {
    row.achieved = false;
    row.scoringMs = null;
    row.scoringDisplay = null;
    row.clusterId = "none";
  });
  frame.normalized.derived.liveBoard.paceClusters = [
    ...frame.normalized.derived.liveBoard.paceClusters.map((c) => ({
      ...c,
      pilotIds: c.pilotIds.filter((id) => !["11", "12"].includes(id)),
    })).filter((c) => c.pilotIds.length),
    { id: "none", index: 9, label: "No time", count: 2, minMs: null, maxMs: null, rangeDisplay: null, pilotIds: ["11", "12"] },
  ];

  await openWithFeed(page, "/overlay/solo/pace-spread", frame);
  await shoot(page, "pace-spread-no-time");

  await expect(page.locator(".pace-spread__row")).toHaveCount(12);
  await expect(page.locator(".pace-spread__dot")).toHaveCount(10);
  await expect(page.locator(".pace-spread__no-time")).toHaveCount(2);
  await expect(page.locator(".pace-spread__group-name").last()).toHaveText("No time");
});

test("group labels do not collide when groups are one pilot deep", async ({ page }) => {
  // A pace group can legitimately hold a single pilot -- a runaway leader, or someone
  // stranded between packs -- and its label is two lines tall while its row is one. Two
  // such groups next to each other are the case where the right-hand column runs out of
  // room, and it is invisible in the CSS because nothing overlaps until the data says so.
  await openWithFeed(page, "/overlay/solo/pace-spread", buildFeedFrame({ pilotCount: 12 }));

  const labels = await page.locator(".pace-spread__group-label").evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { top: r.y, bottom: r.y + r.height, text: el.textContent };
    })
  );
  expect(labels.length).toBeGreaterThan(2);
  for (let i = 1; i < labels.length; i += 1) {
    expect(
      labels[i].top,
      `"${labels[i - 1].text}" overlaps "${labels[i].text}"`
    ).toBeGreaterThanOrEqual(labels[i - 1].bottom);
  }
});

test("holds its layout before any data arrives", async ({ page }) => {
  // What an operator sees while lining the scene up in OBS, before a race starts. It has
  // to render at a believable height and in bands that could really occur -- a placeholder
  // advertising a band the server cannot publish teaches the wrong thing.
  await page.routeWebSocket(/^ws:\/\//, () => {});
  await page.goto("/overlay/solo/pace-spread");
  await page.waitForSelector(".pace-spread__dot", { timeout: 15_000 });
  await settle(page, ".pace-spread__dot", { maxMs: 500 });

  const labels = await page.locator(".pace-spread__group-name").allTextContents();
  expect(labels).toEqual(["Leaders", "Front runners", "Contenders"]);
  await expect(page.locator(".pace-spread__row")).toHaveCount(7);
});
