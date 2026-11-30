// The track bar on a long race: one lap, the lead lap beside it, and each pilot's lap on their
// badge, since a lapped pilot can sit ahead of the leader on the rail.
const { test, expect } = require("@playwright/test");
const { buildFeedFrame } = require("./fixtures/buildFeedFrame");
const { darken } = require("./fixtures/openOverlay");
const { shoot } = require("./fixtures/shoot");

const NOW = Date.parse("2026-10-21T12:00:00Z");

// Opens an overlay on a frame at the frozen moment NOW, with its markers run to rest.
async function openAt(page, route, frame, readySelector) {
  await page.clock.install({ time: NOW - 60_000 });
  await page.routeWebSocket(/^ws:\/\//, (ws) => ws.send(JSON.stringify(frame)));
  await page.goto(route);
  await page.waitForSelector(readySelector, { timeout: 15_000 });
  await page.clock.pauseAt(NOW - 2000);
  await page.clock.runFor(2000);
  await darken(page);
}

test("a long race draws one lap, with the lead lap and each pilot's lap", async ({ page }) => {
  // Leader 36.8 laps into 80, the rest a fifth of a lap apart behind.
  const frame = buildFeedFrame({ raceLaps: 80, lapsFlown: 34, nowMs: NOW });
  await openAt(page, "/overlay/solo/track-bar", frame, ".track-bar__badge-lap");
  await shoot(page, "track-bar/long-race-80");
  const bar = await page.evaluate(() => {
    const rail = document.querySelector(".track-bar__track").getBoundingClientRect();
    const readout = document.querySelector(".track-bar__race-lap");
    const markers = [...document.querySelectorAll(".track-bar__marker")];
    return {
      lapLines: [...document.querySelectorAll(".track-bar__lap-line-label")].map((el) => el.textContent),
      readout: readout.textContent,
      readoutClear: readout.getBoundingClientRect().right < rail.left,
      laps: markers.map((m) => m.querySelector(".track-bar__badge-lap")?.textContent),
      at: markers.map((m) => (m.getBoundingClientRect().left + m.getBoundingClientRect().width / 2 - rail.left) / rail.width),
    };
  });
  expect(bar.lapLines).toEqual(["LINE", "LINE"]);
  expect(bar.readout).toBe("LAP 37/80");
  expect(bar.readoutClear).toBe(true);
  // The roster is the fixture's race order: 36.8, 36.6, 36.4, 36.2, 36.0, and one on the grid at 35.8.
  expect(bar.laps).toEqual(["37", "37", "37", "37", "37", "36"]);
  expect(bar.at[0]).toBeGreaterThan(0.7);
  expect(bar.at[0]).toBeLessThan(0.9);
  bar.at.forEach((x) => expect(x).toBeGreaterThanOrEqual(-0.01));
});

test("the final lap says so", async ({ page }) => {
  const frame = buildFeedFrame({ raceLaps: 40, lapsFlown: 37, nowMs: NOW });
  await openAt(page, "/overlay/solo/track-bar", frame, ".track-bar__race-lap");
  await expect(page.locator(".track-bar__race-lap")).toHaveText("FINAL LAP");
});

test("a short race keeps a segment per lap", async ({ page }) => {
  await openAt(page, "/overlay/solo/track-bar", buildFeedFrame({ nowMs: NOW }), ".track-bar__marker");
  await expect(page.locator(".track-bar__lap-line-label")).toHaveText(["START", "L1", "L2", "FINISH"]);
  expect(await page.locator(".track-bar__race-lap, .track-bar__badge-lap").count()).toBe(0);
});

test("the lanes draw one lap too, each lane ending in its pilot's lap", async ({ page }) => {
  const frame = buildFeedFrame({ raceLaps: 80, lapsFlown: 34, nowMs: NOW });
  await openAt(page, "/overlay/solo/track-lanes", frame, ".track-lanes__lap");
  await shoot(page, "track-lanes/long-race-80");
  const lanes = await page.evaluate(() => {
    const lines = [...document.querySelectorAll(".track-lanes__gridline")].map((el) => el.getBoundingClientRect().left);
    const labels = [...document.querySelectorAll(".track-lanes__lap-line-label")].map((el) => {
      const box = el.getBoundingClientRect();
      return box.left + box.width / 2;
    });
    const readout = document.querySelector(".track-lanes__race-lap").getBoundingClientRect();
    return {
      laps: [...document.querySelectorAll(".track-lanes__lap")].map((el) => el.textContent),
      readout: document.querySelector(".track-lanes__race-lap").textContent,
      readoutMid: readout.left + readout.width / 2,
      lines,
      labels,
    };
  });
  expect(lanes.laps).toEqual(["37", "37", "37", "37", "37", "36"]);
  expect(lanes.readout).toBe("LAP 37/80");
  // The labels over their gridlines, and the readout midway between them.
  lanes.labels.forEach((x, idx) => expect(Math.abs(x - lanes.lines[idx])).toBeLessThan(2));
  expect(Math.abs(lanes.readoutMid - (lanes.lines[0] + lanes.lines[1]) / 2)).toBeLessThan(2);
});
