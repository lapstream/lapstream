// The track map: the event's traced track as a loop, a dot per pilot going round it with their
// code beside it (docs/track-map-calculations.md, "The graphics").
//
// What is worth pinning is that a dot is ON the line -- the curve the markers follow is the
// curve drawn -- that a pilot who has finished leaves it, and that a code never runs off the
// canvas. Each test writes a PNG to .screenshots/track-map/.
const { test, expect } = require("@playwright/test");
const { buildFeedFrame } = require("./fixtures/buildFeedFrame");
const { darken, settle, waitForFrame } = require("./fixtures/openOverlay");
const { shoot } = require("./fixtures/shoot");

const NOW = Date.parse("2026-10-18T12:00:00Z");
const COLOURS = ["#e11d48", "#2563eb", "#16a34a", "#f59e0b", "#a855f7", "#2563eb"];

// The fixture's frame, its six pilots in team colours.
function frame(edit = () => {}) {
  const built = buildFeedFrame({ nowMs: NOW });
  built.normalized.derived.displayOrder.forEach((id, idx) => {
    built.normalized.pilots.find((p) => p.id === id).teamColor = COLOURS[idx];
  });
  edit(built.normalized);
  return built;
}

// Opens the map at `route` on `built` with the clock stopped at NOW and the markers run to rest.
// The markers must be there, and the line fitted round them, before the clock stops: after that
// nothing moves a marker off the start line.
async function open(page, built, route = "/overlay/solo/track-map") {
  await page.clock.install({ time: NOW - 60_000 });
  await page.routeWebSocket(/^ws:\/\//, (ws) => ws.send(JSON.stringify(built)));
  await page.goto(route);
  await waitForFrame(page);
  await page.waitForSelector(".track-map__marker, .track-map__notice", { state: "attached", timeout: 15_000 });
  await page.evaluate(() => document.fonts.ready);
  await settle(page, ".track-line__edge");
  await page.clock.pauseAt(NOW - 2000);
  await page.clock.runFor(2000);
  await darken(page);
}

// Each marker: its code, whether it is greyed, whether its dot's centre is on the drawn line,
// and its label's box.
function markers(page) {
  return page.evaluate(() => {
    const svg = document.querySelector(".track-map__svg");
    const edge = document.querySelector(".track-line__edge");
    const origin = svg.getBoundingClientRect();
    const shown = [...document.querySelectorAll(".track-map__marker")].filter((el) => el.style.display !== "none");
    return shown.map((el) => {
      const dot = el.querySelector(".track-map__dot").getBoundingClientRect();
      const label = el.querySelector(".track-map__label").getBoundingClientRect();
      const point = new DOMPoint(dot.left + dot.width / 2 - origin.left, dot.top + dot.height / 2 - origin.top);
      return {
        code: el.querySelector(".track-map__label").textContent,
        stale: el.classList.contains("track-map__marker--stale"),
        onLine: edge.isPointInStroke(point),
        label: { left: label.left, right: label.right, top: label.top, bottom: label.bottom },
      };
    });
  });
}

const codesOf = (normalized) =>
  normalized.derived.displayOrder.map((id) => normalized.pilots.find((p) => p.id === id).code);

test("every pilot's dot sits on the line, with their code on the canvas", async ({ page }) => {
  const built = frame();
  await open(page, built);
  await shoot(page, "track-map/race");

  const drawn = await markers(page);
  expect(drawn.map((m) => m.code)).toEqual(codesOf(built.normalized));
  drawn.forEach((m) => {
    expect(m.onLine, `${m.code} off the line`).toBe(true);
    expect(m.label.left).toBeGreaterThanOrEqual(0);
    expect(m.label.right).toBeLessThanOrEqual(1920);
    expect(m.label.bottom).toBeLessThanOrEqual(1080);
  });
  // The fixture's last pilot is still on the grid: greyed, and nobody else is.
  expect(drawn.map((m) => m.stale)).toEqual([false, false, false, false, false, true]);
  // No panel of its own: the image or video behind the map shows through.
  const surface = await page.locator(".track-map").evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(surface).toBe("rgba(0, 0, 0, 0)");
});

test("each timing point is drawn across the line where it was placed", async ({ page }) => {
  const built = frame();
  await open(page, built);
  const timingPoints = await page.evaluate(() => {
    const svg = document.querySelector(".track-map__svg");
    const edge = document.querySelector(".track-line__edge");
    const origin = svg.getBoundingClientRect();
    return [...document.querySelectorAll(".track-line__timing-point")].map((point) => {
      const r = point.getBoundingClientRect();
      return edge.isPointInStroke(new DOMPoint(r.left + r.width / 2 - origin.left, r.top + r.height / 2 - origin.top));
    });
  });
  expect(timingPoints).toEqual(built.normalized.event.track.timingPoints.map(() => true));
});

test("a pilot who has finished leaves the map once their marker reaches the line", async ({ page }) => {
  // The leader crossed the finish half a second ago, and markers run 2s behind at the line.
  const built = frame((normalized) => {
    const leader = normalized.derived.displayOrder[0];
    Object.assign(normalized.derived.positionByPilot[leader], {
      completedLaps: 3,
      lapStartAtMs: NOW - 500,
      previousLapStartAtMs: NOW - 30_500,
      finished: true,
    });
    normalized.derived.lapProgressByPilot[leader].finished = true;
    normalized.derived.markerTrailMs = 2000;
  });
  await open(page, built);
  expect((await markers(page)).map((m) => m.code)).toEqual(codesOf(built.normalized));
  await page.clock.runFor(5000);
  expect((await markers(page)).map((m) => m.code)).toEqual(codesOf(built.normalized).slice(1));
});

test("markers run on the server's clock, not the overlay PC's", async ({ page, browser }) => {
  // The leader's dot where the two clocks agree, and where the server's runs 15s behind this
  // PC's (the message says it was sent 15s before this page's clock reads): the leader is then
  // placed 15s earlier, half a lap back.
  const leaderDot = async (p) =>
    p.evaluate(() => {
      const r = document.querySelector(".track-map__marker .track-map__dot").getBoundingClientRect();
      return [r.left + r.width / 2, r.top + r.height / 2];
    });
  await open(page, frame());
  const agreed = await leaderDot(page);

  const behind = await browser.newPage({ viewport: page.viewportSize() });
  await open(behind, { ...frame(), sentAtMs: NOW - 60_000 - 15_000 });
  const moved = await leaderDot(behind);
  expect(Math.hypot(moved[0] - agreed[0], moved[1] - agreed[1])).toBeGreaterThan(100);
  await behind.close();
});

test("a marker waiting at the line for the timing is greyed", async ({ page }) => {
  // The leader is 10% over their predicted lap and the timing has reported no crossing.
  const built = frame((normalized) => {
    const leader = normalized.derived.displayOrder[0];
    Object.assign(normalized.derived.positionByPilot[leader], { lapStartAtMs: NOW - 33_000, previousLapStartAtMs: NOW - 63_000 });
  });
  await open(page, built);
  const drawn = await markers(page);
  expect(drawn.map((m) => m.stale)).toEqual([true, false, false, false, false, true]);
  expect(drawn[0].onLine).toBe(true);
});

// The leader started lap 2 twenty seconds ago, corrected at the timing points `ids`, each five seconds
// from the last, and the timing has reported no crossing since. Opens the map on it, and answers how far
// their dot is from each of the fixture's three points as drawn.
async function waitingLeader(page, ids, picture) {
  const built = frame((normalized) => {
    const leader = normalized.derived.displayOrder[0];
    Object.assign(normalized.derived.positionByPilot[leader], { timingPoints: ids, recentCrossings: [{ atMs: NOW - 20_000, laps: 1, point: 0 }] });
    normalized.derived.paceByPilot[leader].sectorEstimatesMs = [...ids, "line"].map(() => 5000);
  });
  await open(page, built);
  await shoot(page, picture);
  expect((await markers(page))[0].stale).toBe(true);
  return page.evaluate(() => {
    const centre = (el) => {
      const r = el.getBoundingClientRect();
      return [r.left + r.width / 2, r.top + r.height / 2];
    };
    const [x, y] = centre(document.querySelector(".track-map__marker .track-map__dot"));
    return [...document.querySelectorAll(".track-line__timing-point")].map((point) => Math.hypot(...centre(point).map((v, i) => v - [x, y][i])));
  });
}

test("with the timing points in use, a marker waits for the timing at the next point as drawn, greyed", async ({ page }) => {
  const [first] = await waitingLeader(page, ["a", "b", "c"], "track-map/timing-point-wait");
  expect(first).toBeLessThan(6);
});

test("a marker runs past a timing point with no working timer, and waits at the next one", async ({ page }) => {
  const [first, second] = await waitingLeader(page, ["b", "c"], "track-map/timing-point-passed");
  expect(second).toBeLessThan(6);
  expect(first).toBeGreaterThan(50);
});

test("full names sit beside their dots as codes do", async ({ page }) => {
  const built = frame();
  await open(page, built, "/overlay/solo/track-map?pilotname=full");
  await shoot(page, "track-map/names");
  const drawn = await markers(page);
  expect(drawn[0].code).toBe(built.normalized.pilots.find((p) => p.id === built.normalized.derived.displayOrder[0]).name);
  drawn.forEach((m) => expect(m.label.right).toBeLessThanOrEqual(1920));
});

test("the four-pilot scene's rail carries a dots-only map under the tower", async ({ page }) => {
  const built = frame();
  await open(page, built, "/overlay/pilot-grid-4");
  await shoot(page, "track-map/rail");

  const rail = await page.locator(".overlay-rail").boundingBox();
  const map = await page.locator(".overlay-rail .track-map").boundingBox();
  const tower = await page.locator(".overlay-rail .timing-tower__body").boundingBox();
  expect(map.y).toBeGreaterThanOrEqual(tower.y + tower.height);
  expect(map.y + map.height).toBeLessThanOrEqual(rail.y + rail.height);

  // No labels, arrows or centre line; the timing points stay.
  await expect(page.locator(".overlay-rail .track-map__label")).toHaveCount(0);
  await expect(page.locator(".overlay-rail .track-line__chevron")).toHaveCount(0);
  await expect(page.locator(".overlay-rail .track-line__centre")).toHaveCount(0);
  await expect(page.locator(".overlay-rail .track-line__timing-point")).toHaveCount(built.normalized.event.track.timingPoints.length);

  // Every dot on the line, and wholly inside the map.
  const dots = await page.evaluate(() => {
    const origin = document.querySelector(".overlay-rail .track-map__svg").getBoundingClientRect();
    const edge = document.querySelector(".overlay-rail .track-line__edge");
    return [...document.querySelectorAll(".overlay-rail .track-map__marker")]
      .filter((el) => el.style.display !== "none")
      .map((el) => {
        const r = el.querySelector(".track-map__dot").getBoundingClientRect();
        const point = new DOMPoint(r.left + r.width / 2 - origin.left, r.top + r.height / 2 - origin.top);
        return { onLine: edge.isPointInStroke(point), left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      });
  });
  expect(dots).toHaveLength(built.normalized.derived.displayOrder.length);
  dots.forEach((dot) => {
    expect(dot.onLine).toBe(true);
    expect(dot.left).toBeGreaterThanOrEqual(map.x);
    expect(dot.right).toBeLessThanOrEqual(map.x + map.width);
    expect(dot.top).toBeGreaterThanOrEqual(map.y);
    expect(dot.bottom).toBeLessThanOrEqual(map.y + map.height);
  });
});

test("an event with no track says so instead of drawing", async ({ page }) => {
  const built = frame((normalized) => {
    normalized.event.track = null;
  });
  await open(page, built);
  await expect(page.locator(".track-map__notice")).toHaveText("No track map traced for this event");
  await expect(page.locator(".track-map__marker")).toHaveCount(0);
});
