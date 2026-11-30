// The lanes: one rail per pilot, a dot and a fill in their colour. Pinned here: a pilot not
// racing (on the grid, lost, or waiting at the line for the timing) is greyed. The lane's
// colour comes from an inline `--pilot-color` so the class rule can override it; set inline
// itself, the colour outranked the rule and no lane ever greyed.
const { test, expect } = require("@playwright/test");
const { buildFeedFrame } = require("./fixtures/buildFeedFrame");

const NOW = Date.parse("2026-10-18T12:00:00Z");

test("a pilot not racing is greyed, and the others keep their colour", async ({ page }) => {
  const built = buildFeedFrame({ nowMs: NOW });
  built.normalized.derived.displayOrder.forEach((id) => {
    built.normalized.pilots.find((p) => p.id === id).teamColor = "#2563eb";
  });
  await page.clock.install({ time: NOW - 60_000 });
  await page.routeWebSocket(/^ws:\/\//, (ws) => ws.send(JSON.stringify(built)));
  await page.goto("/overlay/solo/track-lanes");
  await page.waitForSelector(".track-lanes__dot", { timeout: 15_000 });
  await page.clock.pauseAt(NOW - 2000);
  await page.clock.runFor(2000);

  const dots = await page.evaluate(() =>
    [...document.querySelectorAll(".track-lanes__dot")].map((dot) => getComputedStyle(dot).backgroundColor)
  );
  // The fixture's last pilot is still on the grid.
  const racing = dots.slice(0, -1);
  racing.forEach((colour) => expect(colour).toBe(racing[0]));
  expect(dots[dots.length - 1]).not.toBe(racing[0]);
});

// The lap line labels sit in a row of their own, which must span the rails exactly: with full
// names the label columns are widest, and the labels once sat up to 126px off their lines.
test("each lap line label sits over its gridline", async ({ page }) => {
  const built = buildFeedFrame({ nowMs: NOW });
  await page.routeWebSocket(/^ws:\/\//, (ws) => ws.send(JSON.stringify(built)));
  for (const query of ["", "?label=full", "?labelpos=left"]) {
    await page.goto(`/overlay/solo/track-lanes${query}`);
    await page.waitForSelector(".track-lanes__gridline", { timeout: 15_000 });
    const { lines, labels } = await page.evaluate(() => ({
      lines: [...document.querySelectorAll(".track-lanes__gridline")].map((el) => el.getBoundingClientRect().left),
      labels: [...document.querySelectorAll(".track-lanes__lap-line-label")].map((el) => {
        const box = el.getBoundingClientRect();
        return box.left + box.width / 2;
      }),
    }));
    expect(labels).toHaveLength(lines.length);
    labels.forEach((x, idx) => expect(Math.abs(x - lines[idx]), `${query} lap line ${idx}`).toBeLessThan(2));
  }
});
