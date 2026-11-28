// The stat cards -- fastest lap, fastest N laps, battle for position, sector records.
//
// Same approach as paceSpread.spec.js: the websocket is intercepted and answered with one
// fixture frame built by the server's own scoring code, so these render the same field
// every run and never reach a timing source.
//
// What is worth asserting here is not the numbers -- those are the server's, and the unit
// tests own them -- but that the card renders the record the frame published, and that the
// geometry holds: a card sizes to its content rather than stretching to the canvas, and
// the battle bar stays inside its track.
const { test, expect } = require("@playwright/test");
const { buildFeedFrame } = require("./fixtures/buildFeedFrame");
const { openOnFrame } = require("./fixtures/openOverlay");
const { shoot } = require("./fixtures/shoot");
const { computeSectorRecords } = require("../server/services/raceDeltas");

// The battle bar eases to width; nothing else here animates.
const openWithFeed = (page, route, frame) => openOnFrame(page, route, frame, ".stat-card", 800);

const shootCard = (page, name) => shoot(page, name, { clip: { x: 0, y: 0, width: 900, height: 300 } });

test("fastest lap card names the event record holder", async ({ page }) => {
  const frame = buildFeedFrame();
  await openWithFeed(page, "/overlay/solo/fastest-lap", frame);
  await shootCard(page, "stat-fastest-lap");

  const record = frame.normalized.derived.eventRecords.fastestLap;
  const holder = frame.normalized.pilots.find((p) => p.id === record.pilotId);

  await expect(page.locator(".stat-card__label")).toHaveText("Fastest Lap");
  await expect(page.locator(".stat-card__headline")).toHaveText(holder.name);
  await expect(page.locator(".stat-card__value")).toHaveText(record.display);
  await expect(page.locator(".stat-card__meta")).toHaveText(`Lap ${record.lapNumber}`);
  // Not the placeholder: a ghosted card would satisfy every check above with the holding
  // state's own text if the record never arrived.
  await expect(page.locator(".stat-card")).toHaveAttribute("data-placeholder", "off");
});

test("fastest laps card breaks the window into the laps that made it", async ({ page }) => {
  const frame = buildFeedFrame();
  await openWithFeed(page, "/overlay/solo/fastest-laps", frame);
  await shootCard(page, "stat-fastest-laps");

  const record = frame.normalized.derived.eventRecords.fastestConsec;
  await expect(page.locator(".stat-card__label")).toHaveText(`Fastest ${record.count} Laps`);
  await expect(page.locator(".stat-card__value")).toHaveText(record.display);
  await expect(page.locator(".stat-card__lap")).toHaveCount(record.laps.length);

  // Every lap of the window, in order, exactly as published. A breakdown that dropped or
  // reordered one would make the total look like it came from laps it did not.
  const indexes = await page.locator(".stat-card__lap-index").allTextContents();
  const times = await page.locator(".stat-card__lap-time").allTextContents();
  expect(indexes).toEqual(record.laps.map((lap) => `L${lap.lapNumber}`));
  expect(times).toEqual(record.laps.map((lap) => lap.display));
});

test("battle card follows the closest fight by default", async ({ page }) => {
  const frame = buildFeedFrame();
  await openWithFeed(page, "/overlay/solo/battle", frame);
  await shootCard(page, "stat-battle");

  // The fixture's tightest gap is at the front, so "closest" must land on P1 rather than
  // on whichever battle happens to be first in the array.
  const closest = frame.normalized.derived.battles.reduce((best, b) =>
    b.gapMs < best.gapMs ? b : best
  );
  const nameOf = (id) => frame.normalized.pilots.find((p) => p.id === id).name;

  await expect(page.locator(".stat-card__label")).toHaveText(`Battle for P${closest.position}`);
  await expect(page.locator(".stat-card__headline")).toContainText(nameOf(closest.aheadPilotId));
  await expect(page.locator(".stat-card__headline")).toContainText(nameOf(closest.behindPilotId));
  await expect(page.locator(".stat-card__value")).toHaveText(closest.gapDisplay);

  // The bar fills as the gap closes and must stay inside its track at both ends -- a fill
  // computed from a gap wider than the scale used to render a bar longer than its own box.
  const track = await page.locator(".stat-card__bar").boundingBox();
  const fill = await page.locator(".stat-card__bar-fill").boundingBox();
  expect(fill.width).toBeGreaterThan(0);
  expect(fill.width).toBeLessThanOrEqual(track.width + 0.5);
});

test("a battle pinned to a position shows that pair, and holds when it does not exist", async ({
  page,
}) => {
  const frame = buildFeedFrame();
  await openWithFeed(page, "/overlay/solo/battle?pos=3", frame);

  const battle = frame.normalized.derived.battles.find((b) => b.position === 3);
  const nameOf = (id) => frame.normalized.pilots.find((p) => p.id === id).name;
  await expect(page.locator(".stat-card__label")).toHaveText("Battle for P3");
  await expect(page.locator(".stat-card__headline")).toContainText(nameOf(battle.aheadPilotId));

  // A position nobody is contesting holds the placeholder rather than inventing a pair or
  // rendering an empty card.
  await page.goto("/overlay/solo/battle?pos=20");
  await page.waitForSelector(".stat-card", { timeout: 15_000 });
  await expect(page.locator(".stat-card")).toHaveAttribute("data-placeholder", "on");
});

test("sector records card lists each sector's record, marks this heat's, and adds the ideal lap", async ({
  page,
}) => {
  const frame = buildFeedFrame();
  const [a, b] = frame.normalized.pilots.map((p) => p.id);
  const lap = (...splits) => [{ idx: 1, sectors: splits.map((ms, k) => ({ idx: k + 1, sectorTimeMs: ms })) }];
  // b holds sector 1 from an earlier heat; the race on screen sets sectors 2 and 3.
  const records = computeSectorRecords({
    pilotIds: [a, b],
    lapsByPilot: { [a]: lap(5200, 6000, 4000), [b]: lap(5300, 6100, 4100) },
    standings: { bestSectors: { 1: { ms: 4900, pilotId: b } } },
  });
  frame.normalized.derived.sectorRecords = records;
  await openWithFeed(page, "/overlay/solo/sector-records", frame);
  await shootCard(page, "stat-sector-records");

  const nameOf = (id) => frame.normalized.pilots.find((p) => p.id === id).name;
  await expect(page.locator(".stat-card__label")).toHaveText("Sector Records");
  await expect(page.locator(".stat-card")).toHaveAttribute("data-placeholder", "off");
  await expect(page.locator(".sector-records__sector")).toHaveText(["S1", "S2", "S3"]);
  await expect(page.locator(".sector-records__time")).toHaveText(records.sectors.map((s) => s.display));
  await expect(page.locator(".sector-records__holder")).toHaveText(records.sectors.map((s) => nameOf(s.pilotId)));
  await expect(page.locator(".sector-records__mark--on")).toHaveCount(2);
  await expect(page.locator(".stat-card__value")).toHaveText(records.idealLap.display);

  // The times line up in one column, whatever the holder's name or the mark beside it.
  const lefts = await page.locator(".sector-records__time").evaluateAll((els) => els.map((el) => el.getBoundingClientRect().left));
  expect(new Set(lefts).size).toBe(1);
});

test("sector records card holds a faded placeholder until there are records", async ({ page }) => {
  await openWithFeed(page, "/overlay/solo/sector-records", buildFeedFrame());
  await expect(page.locator(".stat-card")).toHaveAttribute("data-placeholder", "on");
  await expect(page.locator(".sector-records__sector")).toHaveText(["S1", "S2", "S3"]);
  await expect(page.locator(".sector-records__mark--on")).toHaveCount(0);
});

test("a card sizes to its content rather than stretching to the canvas", async ({ page }) => {
  const frame = buildFeedFrame();
  await openWithFeed(page, "/overlay/solo/fastest-lap", frame);

  // These are small sources dropped into a corner of a scene, not panels. A card that
  // filled the 1920x1080 solo canvas would put its text in the middle of an acre of
  // surface and cover the video behind it.
  const card = await page.locator(".stat-card").boundingBox();
  expect(card.width).toBeLessThan(700);
  expect(card.height).toBeLessThan(300);
  expect(card.x).toBeLessThan(10);
  // Top-left, but starting below the show's title block rather than underneath it.
  const title = await page.locator(".scene-title").boundingBox();
  const titleBottom = title.y + title.height;
  expect(card.y).toBeGreaterThanOrEqual(titleBottom - 1);
  expect(card.y).toBeLessThan(titleBottom + 10);
});
