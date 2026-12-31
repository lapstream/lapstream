// The form chart: every pilot placed by event position against how repeatable they are.
//
// What is worth pinning here is not that it renders but that it stays READABLE, because
// the whole graphic is thirty marks and thirty three-letter codes in one box. A code that
// lands on a neighbour's dot reads as that neighbour's code -- a wrong answer, not a messy
// one -- and no assertion about the data would ever catch it. So the geometry checks below
// are the point of this file, and they are what the placement search in FormChartWidget
// exists to satisfy.
const { test, expect } = require("@playwright/test");
const { hits } = require("./fixtures/boxes");
const { buildFeedFrame } = require("./fixtures/buildFeedFrame");
const { openOnFrame } = require("./fixtures/openOverlay");
const { shoot } = require("./fixtures/shoot");

const openWithFeed = (page, frame) => openOnFrame(page, "/overlay/solo/form-chart", frame, ".form-chart__dot");

// Every box on the plot: the dots and the codes, in page coordinates.
async function marks(page) {
  return page.evaluate(() => {
    const rect = (el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    };
    return {
      dots: [...document.querySelectorAll(".form-chart__dot")].map(rect),
      codes: [...document.querySelectorAll(".form-chart__code")].map((el) => ({
        text: el.textContent,
        ...rect(el),
      })),
      plot: rect(document.querySelector(".form-chart__plot")),
    };
  });
}

test("places one named mark per pilot without any of them colliding", async ({ page }) => {
  const frame = buildFeedFrame();
  await openWithFeed(page, frame);

  await shoot(page, "form-chart");

  const plotted = frame.normalized.derived.liveBoard.rows.filter((row) =>
    Number.isFinite(row.lapConsistencyPct)
  );
  expect(plotted.length).toBeGreaterThan(10);

  const { dots, codes, plot } = await marks(page);
  expect(dots).toHaveLength(plotted.length);
  expect(codes).toHaveLength(plotted.length);

  // No code on another code.
  const clashes = [];
  for (let i = 0; i < codes.length; i += 1) {
    for (let j = i + 1; j < codes.length; j += 1) {
      if (hits(codes[i], codes[j])) clashes.push(`${codes[i].text}/${codes[j].text}`);
    }
  }
  expect(clashes).toEqual([]);

  // No code on somebody else's dot. Its own is fine -- nothing is hidden by that.
  let onNeighboursDot = 0;
  codes.forEach((code, i) =>
    dots.forEach((dot, j) => {
      if (i !== j && hits(code, dot)) onNeighboursDot += 1;
    })
  );
  expect(onNeighboursDot).toBe(0);

  // Every dot inside its own frame, including the pilot at each end of the field -- they
  // sit on the axis extremes and are the two the padding exists for.
  const outside = dots.filter(
    (dot) =>
      dot.left < plot.left ||
      dot.right > plot.right ||
      dot.top < plot.top ||
      dot.bottom > plot.bottom
  );
  expect(outside).toHaveLength(0);
});

test("names its quadrants and says what the figure is", async ({ page }) => {
  // The captions and the foot line are not decoration: the same figure ran on the lineup
  // boards for a whole event with nothing on screen saying what it counted, which is the
  // fault this board was built not to repeat.
  await openWithFeed(page, buildFeedFrame());

  await expect(page.locator(".form-chart__quadrant")).toHaveCount(4);
  await expect(page.locator(".form-chart__quadrant--top-left")).toHaveText(/fast and repeatable/i);
  await expect(page.locator(".form-chart__foot")).toContainText("within 10%");

  // Both dividers drawn -- the horizontal one only because the server published a median.
  await expect(page.locator(".form-chart__split")).toHaveCount(2);
});

test("fades the field green to red down the order", async ({ page }) => {
  // Colour restates the x axis here, and the whole value of that is the DIRECTION being
  // unmistakable: green at the front, red at the back, no step out of order. A ramp that
  // ran the other way would still look like a ramp, which is why this is pinned.
  await openWithFeed(page, buildFeedFrame());

  // Read --dot-color rather than the painted fill: a hollow dot paints its colour on the
  // border instead, and this board is about where the pilot sits, not how thin the sample.
  const fills = await page.locator(".form-chart__dot").evaluateAll((dots) =>
    dots
      .map((dot) => ({
        left: dot.getBoundingClientRect().left,
        fill: getComputedStyle(dot).getPropertyValue("--dot-color").trim(),
      }))
      .sort((a, b) => a.left - b.left)
      .map((dot) => dot.fill)
  );
  expect(new Set(fills).size).toBeGreaterThan(1);
  expect(fills.every((fill) => /^#[0-9a-f]{6}$/i.test(fill))).toBe(true);

  // Red over green rises across the field and never falls back. The ramp climbs in
  // brightness through the amber middle, so neither channel is monotonic on its own --
  // their difference is what carries the direction, and it is the thing a viewer reads.
  // Ten steps under a larger field means neighbours may share a colour; none may go back.
  const channel = (hex, i) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  const warmth = fills.map((hex) => channel(hex, 0) - channel(hex, 1));
  for (let i = 1; i < warmth.length; i += 1) {
    expect(warmth[i]).toBeGreaterThanOrEqual(warmth[i - 1]);
  }
  expect(warmth[0]).toBeLessThan(0);
  expect(warmth[warmth.length - 1]).toBeGreaterThan(0);

  // The x axis is the only key the ramp gets, so both ends of it have to be named.
  await expect(page.locator(".form-chart__x-axis")).toContainText("P1");
});

test("draws a thin sample hollow rather than leaving the pilot off", async ({ page }) => {
  // A pilot with a handful of laps can score 100% by accident, so the figure is published
  // flagged. Leaving them off a board they are on reads as a fault; the ring says the
  // number is not earned yet. The server decides which pilots those are -- see
  // CONSISTENCY_SAMPLE_LAPS in services/raceDeltas.js.
  const frame = buildFeedFrame();
  const thin = frame.normalized.derived.liveBoard.rows
    .filter((row) => Number.isFinite(row.lapConsistencyPct))
    .slice(0, 3);
  thin.forEach((row) => {
    row.laps = 4;
    row.lapConsistencyProvisional = true;
  });
  await openWithFeed(page, frame);

  await expect(page.locator(".form-chart__dot--thin")).toHaveCount(thin.length);
  await expect(page.locator(".form-chart__foot")).toContainText("hollow");

  // And they can be dropped for an operator who wants the board to show only pilots with a
  // real sample behind them.
  await page.goto("/overlay/solo/form-chart?thin=0");
  await page.waitForSelector(".form-chart__dot", { timeout: 15_000 });
  await expect(page.locator(".form-chart__dot--thin")).toHaveCount(0);
});

// A title that names a board and a category can take several lines, which pushed the line under it into the chart.
for (const [graphic, plotSelector, readySelector] of [
  ["form-chart", ".form-chart__plot", ".form-chart__dot"],
  ["pace-spread", ".pace-spread", ".pace-spread__dot"],
  ["leaderboard", ".leaderboard-groups", ".leaderboard-row"],
]) {
  test(`a long board and category name in the title leaves the ${graphic} clear`, async ({ page }) => {
    const frame = buildFeedFrame();
    const { derived } = frame.normalized;
    derived.category = { id: 7, name: "Travelled from outside the region" };
    derived.boards.qualifying.title = "Pro and Sport Qualifying";
    await openOnFrame(page, `/overlay/solo/${graphic}?board=qualifying`, frame, readySelector);
    await expect(page.locator(".overlay-board-header__title")).toHaveText(/: Pro and Sport Qualifying, Travelled from outside the region$/);
    await shoot(page, `${graphic}-long-title`);
    const header = await page.locator(".overlay-board-header > :last-child").boundingBox();
    const plot = await page.locator(plotSelector).first().boundingBox();
    expect(header.y + header.height).toBeLessThanOrEqual(plot.y);
    expect(plot.y + plot.height).toBeLessThanOrEqual(page.viewportSize().height);
  });
}
