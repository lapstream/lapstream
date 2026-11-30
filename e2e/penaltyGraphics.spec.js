// The penalty graphics of a judged race (docs/design/judging-penalties.md): the chips beside
// the pilot grid's lap counter, the disqualified tile, the recap's chips after a name, and the
// penalties screen. Fed a race scored by the server's own judging (fixtures/judgedFrame.js).
//
// Geometry, as in pilotGridScenes.spec.js: a chip that leaves its tile or lands on the
// headshot reads fine in the source and wrong on air. Each test writes a PNG to look at.
const { test, expect } = require("@playwright/test");
const { judgedFrame, DISTANCE } = require("./fixtures/judgedFrame");
const { openOnFrame } = require("./fixtures/openOverlay");
const { shoot } = require("./fixtures/shoot");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");

const openWithFeed = (page, route, frame, readySelector) => openOnFrame(page, route, frame, readySelector, 900);

const inside = (inner, outer) =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height;

const overlapping = (a, b) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

// The tile carrying a pilot's name.
const tileOf = (page, name) =>
  page.locator(".pilot-tile", { has: page.locator(".pilot-tile__name-inner", { hasText: name.toUpperCase() }) });

for (const route of ["/overlay/pilot-grid-6", "/overlay/pilot-grid-4"]) {
  test(`${route}: penalty chips sit beside the lap counter, inside the tile and clear of the rest`, async ({ page }) => {
    const errors = trackConsoleErrors(page);
    const { frame } = judgedFrame();
    await openWithFeed(page, route, frame, ".pilot-tile__name-inner");
    await shoot(page, `judging/penalties-${route.split("/").pop()}`);

    const chips = page.locator(".pilot-tile__lap-counter-penalty");
    expect(await chips.count()).toBeGreaterThan(0);
    for (const tile of await page.locator(".pilot-tile:not(.pilot-tile--empty)").all()) {
      const line = tile.locator(".pilot-tile__lap-counter-line");
      if ((await line.count()) === 0) continue;
      const tileBox = await tile.boundingBox();
      const lineBox = await line.boundingBox();
      expect(inside(lineBox, tileBox), "the counter line leaves its tile").toBe(true);
      for (const selector of [".pilot-tile__identity-pill", ".pilot-tile__deltas", ".pilot-tile__hero", ".pilot-tile__lap-list", ".pilot-tile__channel"]) {
        const other = tile.locator(selector);
        if ((await other.count()) === 0) continue;
        const otherBox = await other.first().boundingBox();
        if (!otherBox) continue;
        expect(overlapping(lineBox, otherBox), `${selector} is under the counter line`).toBe(false);
      }
    }
    expect(errors).toEqual([]);
  });
}

test("the grid says what each penalty did, and the disqualified pilot's tile says so", async ({ page }) => {
  const { frame, raceOrder, judged, names } = judgedFrame();
  await openWithFeed(page, "/overlay/pilot-grid-6", frame, ".pilot-tile__name-inner");
  const [struck, , lapsOff, seconds, , dq] = raceOrder.map(names);

  // First on the circuit, but the badge states the judged place.
  const judgedPlace = String(judged.placeByPilot[raceOrder[0]]);
  expect(judgedPlace).not.toBe("1");
  await expect(tileOf(page, struck).locator(".pilot-tile__position-inner")).toHaveText(new RegExp(`^${judgedPlace}`));

  await expect(tileOf(page, struck).locator(".pilot-tile__lap-counter-penalty")).toHaveText(["−1"]);
  await expect(tileOf(page, lapsOff).locator(".pilot-tile__lap-counter-penalty")).toHaveText(["−2"]);
  const pending = tileOf(page, seconds).locator(".pilot-tile__lap-counter-penalty");
  await expect(pending).toHaveText(["+30s"]);
  await expect(pending).toHaveClass(/overlay-penalty--pending/);

  // The struck lap is still listed, crossed through.
  const struckRow = tileOf(page, struck).locator(".pilot-tile__lap--struck .pilot-tile__lap-time");
  await expect(struckRow).toHaveCount(1);
  expect(await struckRow.evaluate((el) => getComputedStyle(el).textDecorationLine)).toBe("line-through");

  const dqTile = tileOf(page, dq);
  await expect(dqTile.locator(".pilot-tile__finish-title")).toHaveText("Disqualified");
  await expect(dqTile.locator(".pilot-tile__finish-label")).toHaveText(/^\d+ laps flown$/);
  await expect(dqTile.locator(".pilot-tile__position-inner")).toHaveText("DQ");
  await expect(dqTile.locator(".pilot-tile__lap-counter-line")).toHaveCount(0);
});

test("at the finish the seconds are added, in red", async ({ page }) => {
  const { frame, raceOrder, names } = judgedFrame({ finished: true });
  await openWithFeed(page, "/overlay/pilot-grid-6", frame, ".pilot-tile__name-inner");
  await shoot(page, "judging/penalties-pilot-grid-6-finished");

  const added = tileOf(page, names(raceOrder[3])).locator(".pilot-tile__lap-counter-penalty");
  await expect(added).toHaveText(["+30s"]);
  await expect(added).not.toHaveClass(/overlay-penalty--pending/);
  await expect(tileOf(page, names(raceOrder[5])).locator(".pilot-tile__finish-label")).toHaveText(`${DISTANCE} laps flown`);
});

test("the recap puts a pilot's penalties under their name, and only the penalty's name gives way", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const { frame } = judgedFrame();
  await openWithFeed(page, "/overlay/solo/race-recap", frame, ".recap-row__name");
  await shoot(page, "judging/penalties-recap");

  const rows = page.locator(".recap-grid .recap-row:not(.recap-row--header)");
  const penaltiesOf = (row) => rows.nth(row).locator(".recap-row__penalty");
  await expect(penaltiesOf(2)).toHaveText(["+5sJump start"]);
  await expect(penaltiesOf(4)).toHaveText(["−1 LAPCut a gate", "+5sJump start"]);
  await expect(penaltiesOf(0)).toHaveCount(0);

  for (const row of await rows.all()) {
    const idBox = await row.locator(".recap-row__identity").boundingBox();
    for (const chip of await row.locator(".recap-row__penalty").all()) {
      const chipBox = await chip.boundingBox();
      expect(inside(chipBox, idBox), "a penalty chip runs out of the name column").toBe(true);
      const effect = await chip.locator(".recap-row__penalty-effect").boundingBox();
      expect(inside(effect, chipBox), "a penalty's effect is cut short").toBe(true);
    }
    // The pilot's name is never cut short for a chip.
    const name = row.locator(".recap-row__name");
    expect(await name.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  }
  const struck = rows.nth(4).locator(".recap-lap--struck");
  await expect(struck).toHaveCount(1);
  expect(await struck.evaluate((el) => getComputedStyle(el).textDecorationLine)).toBe("line-through");
  expect(errors).toEqual([]);
});

test("the penalties screen lists the field in its judged order, with what came off", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const { frame, judged, names } = judgedFrame();
  await openWithFeed(page, "/overlay/solo/penalties", frame, ".penalties__row");
  await shoot(page, "judging/penalties-screen");

  const body = page.locator(".penalties__row:not(.penalties__row--header)");
  const judgedOrder = Object.entries(judged.placeByPilot)
    .sort(([, a], [, b]) => a - b)
    .map(([pilotId]) => names(pilotId).toUpperCase());
  expect((await body.locator(".penalties__pilot").allInnerTexts()).map((t) => t.trim())).toEqual(judgedOrder);

  const last = body.last();
  await expect(last.locator(".penalties__position")).toHaveText("–");
  await expect(last.locator(".penalties__chip")).toHaveText("DQ");
  await expect(last.locator(".penalties__counted")).toHaveText("–");
  await expect(page.locator(".penalties__chip.overlay-penalty--pending")).toHaveText("+30s");

  // 14px headers, each on one line in its column.
  const heads = await page.locator(".penalties__row--header > span").evaluateAll((els) =>
    els.map((el) => ({ size: getComputedStyle(el).fontSize, fits: el.scrollWidth <= el.clientWidth + 1 }))
  );
  heads.slice(1).forEach((head) => expect(head).toEqual({ size: "14px", fits: true }));
  expect(errors).toEqual([]);
});
