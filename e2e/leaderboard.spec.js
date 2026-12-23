// The leaderboard at the field sizes a real event brings.
//
// The board measures its groups and steps to a tighter layout when they do not fit (see
// useFitStep in LeaderboardWidget.jsx), so what can go wrong is geometric: a field that runs
// under the sponsor row, a table cut off at its right edge, or type shrunk below what a phone
// stream can read. The websocket is answered with a fixture frame, as in the other specs.
const { test, expect } = require("@playwright/test");
const { buildFeedFrame } = require("./fixtures/buildFeedFrame");
const { openOnFrame } = require("./fixtures/openOverlay");
const { shoot } = require("./fixtures/shoot");

// Opens the leaderboard alone, which carries the sponsor row: the tightest space the board
// is drawn in. Returns a function that sends the page another frame.
async function openWithField(page, pilotCount) {
  let socket = null;
  await page.routeWebSocket(/^ws:\/\//, (ws) => {
    socket = ws;
    ws.send(JSON.stringify(buildFeedFrame({ pilotCount })));
  });
  await page.goto("/overlay/solo/leaderboard");
  await expect(page.locator(".leaderboard-row")).toHaveCount(pilotCount, { timeout: 15_000 });
  return (count) => socket.send(JSON.stringify(buildFeedFrame({ pilotCount: count })));
}

// The board's layout as drawn: its fit step, how far down the panels reach against the
// space the board gives them (which ends 20px above the sponsor row), whether any table
// overflows its panel, and the size of the data.
function measure(page) {
  return page.evaluate(() => {
    const groups = document.querySelector(".leaderboard-groups");
    const panels = [...groups.querySelectorAll(".leaderboard-group__panel")];
    return {
      fit: groups.dataset.fit,
      panelsBottom: Math.max(...panels.map((p) => p.getBoundingClientRect().bottom)),
      roomBottom: groups.getBoundingClientRect().bottom,
      tooWide: panels.filter((p) => p.scrollWidth > p.clientWidth).length,
      dataPx: parseFloat(getComputedStyle(document.querySelector(".leaderboard-callsign")).fontSize),
      headPx: parseFloat(getComputedStyle(document.querySelector(".leaderboard-table thead th")).fontSize),
    };
  });
}

test("fits every field up to 54 above the sponsor row, at 16px or larger", async ({ page }) => {
  // Either side of each step: 27 is the most the full layout holds in groups of six, 36
  // the most two columns hold at all, 54 the most three columns hold.
  const expected = { 24: "full", 27: "full", 28: "compact", 36: "compact", 37: "wide", 48: "wide", 54: "wide" };
  for (const [count, fit] of Object.entries(expected)) {
    await openWithField(page, Number(count));
    await shoot(page, `leaderboard-${count}`);

    const board = await measure(page);
    expect(board.fit, `${count} pilots`).toBe(fit);
    expect(board.panelsBottom, `${count} pilots`).toBeLessThanOrEqual(board.roomBottom);
    expect(board.tooWide, `${count} pilots`).toBe(0);
    expect(board.dataPx, `${count} pilots`).toBeGreaterThanOrEqual(16);
    // The column headers hold 14px at every step; the steps above are measured with them.
    expect(board.headPx, `${count} pilots`).toBe(14);
  }
});

// The headings of the figure columns, the ones after the callsign.
function figureHeads(page) {
  return page.evaluate(() => {
    const heads = [...document.querySelector(".leaderboard-table thead tr").children].map((th) => th.textContent.trim());
    return heads.slice(heads.indexOf("Callsign") + 1);
  });
}

// Opens the board on `cols` with a field of `pilotCount`, every pilot given a top speed
// and pit stops unless `trapsAndStops` is false.
async function openWithColumns(page, cols, pilotCount, trapsAndStops = true) {
  const frame = buildFeedFrame({ pilotCount, trapsAndStops });
  await openOnFrame(page, `/overlay/solo/leaderboard?cols=${cols}`, frame, ".leaderboard-row");
}

// Every pick of three figures, with the widest values a column holds: three-digit speeds and
// seven stops at ~147s. One test each, as a field size takes a page load.
for (const cols of ["score,behind,speed", "score,behind,pits", "score,speed,pits", "behind,speed,pits"]) {
  test(`fits ${cols}, and the first two of them three groups across`, async ({ page }) => {
    // Either side of each step, as above.
    const expected = { 27: "full", 36: "compact", 37: "wide", 54: "wide" };
    for (const [count, fit] of Object.entries(expected)) {
      await openWithColumns(page, cols, Number(count));
      await shoot(page, `leaderboard-cols/${cols.replaceAll(",", "-")}-${count}`);

      const label = `${cols}, ${count} pilots`;
      const board = await measure(page);
      expect(board.fit, label).toBe(fit);
      expect(board.panelsBottom, label).toBeLessThanOrEqual(board.roomBottom);
      expect(board.tooWide, label).toBe(0);
      expect(board.dataPx, label).toBeGreaterThanOrEqual(16);
      // A callsign that wraps is a column too many: it doubles its row rather than widening
      // the table, so the overflow check above can't see it.
      const heights = await page.locator(".leaderboard-row").evaluateAll((rows) => rows.map((r) => r.offsetHeight));
      expect(Math.max(...heights) - Math.min(...heights), label).toBeLessThanOrEqual(1);
      expect((await figureHeads(page)).length, label).toBe(fit === "wide" ? 2 : 3);
    }
  });
}

test("draws no more than three figures, in the order picked", async ({ page }) => {
  await openWithColumns(page, "pits,speed,score,behind", 24);
  expect(await figureHeads(page)).toEqual(["Pits", "Top speed", "2 LAP"]);
});

test("holds a speed or pit column back until someone on the board has a reading", async ({ page }) => {
  await openWithColumns(page, "speed,score,pits", 24, false);
  expect(await figureHeads(page)).toEqual(["2 LAP"]);

  // Three across the speed column is still one of the two the layout draws, so nothing takes
  // its place while it waits.
  await openWithColumns(page, "speed,score,behind", 48, false);
  expect((await measure(page)).fit).toBe("wide");
  expect(await figureHeads(page)).toEqual(["2 LAP"]);
});

test("goes back to the roomiest layout when the field shrinks", async ({ page }) => {
  // A new event on the same OBS source: the 48-pilot layout must not stick.
  const send = await openWithField(page, 48);
  expect((await measure(page)).fit).toBe("wide");

  send(24);
  await expect(page.locator(".leaderboard-row")).toHaveCount(24);
  expect((await measure(page)).fit).toBe("full");
});

// Each group's letter and how many pilots it has, "" for one with no letter.
function groupsDrawn(page) {
  return page.locator(".leaderboard-group").evaluateAll((groups) =>
    groups.map((group) => [group.querySelector(".leaderboard-group__letter")?.textContent ?? "", group.querySelectorAll(".leaderboard-row").length])
  );
}

test("is grouped by the finals its board seeds, at their own sizes, with nobody else lettered", async ({ page }) => {
  const seeding = buildFeedFrame({ pilotCount: 16, finals: { names: ["A", "B"], seats: 4 } });
  await openOnFrame(page, "/overlay/solo/leaderboard", seeding, ".leaderboard-row");
  expect(await groupsDrawn(page)).toEqual([["A", 4], ["B", 4], ["", 6], ["", 2]]);
  await shoot(page, "leaderboard-finals-of-four");

  const seedsNothing = buildFeedFrame({ pilotCount: 8 });
  seedsNothing.normalized.derived.liveBoard.seededInto = [];
  await openOnFrame(page, "/overlay/solo/leaderboard?group=4", seedsNothing, ".leaderboard-row");
  expect(await groupsDrawn(page)).toEqual([["", 4], ["", 4]]);
});

test("a class's final, with two letters, has them beside its group", async ({ page }) => {
  const frame = buildFeedFrame({ pilotCount: 12, finals: { names: ["OA", "OB"], seats: 6 } });
  await openOnFrame(page, "/overlay/solo/leaderboard", frame, ".leaderboard-row");
  expect(await groupsDrawn(page)).toEqual([["OA", 6], ["OB", 6]]);
  await shoot(page, "leaderboard-class-finals");
});
