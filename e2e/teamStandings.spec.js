// The team standings board and corner card, at the sizes they are built for: 4 to 8 teams of
// 2 to 4 pilots.
//
// The frame's team board is scored by the server's own format engine (buildFeedFrame's
// `teams`), so what is worth asserting here is geometry -- the board fits above the sponsor
// row at 8 teams, cutouts stay in their rows, nothing clips -- and that the graphics show the
// server's places, totals and counting pilots rather than working any out.
const { test, expect } = require("@playwright/test");
const { buildFeedFrame } = require("./fixtures/buildFeedFrame");
const { openOnFrame } = require("./fixtures/openOverlay");
const { shoot } = require("./fixtures/shoot");

// Eight teams of two to four, by qualifying place (pilot id = place in the fixture). The last
// has two pilots where three count, so it is short and ranks below every full team.
const EIGHT_TEAMS = [
  [2, 5, 16, 24],
  [1, 12, 18, 25],
  [3, 9, 22],
  [4, 11, 20, 27],
  [6, 8, 26],
  [7, 14, 21, 23],
  [10, 13, 19],
  [15, 17],
];

async function openWithTeams(page, route, teams) {
  const frame = buildFeedFrame({ teams });
  await openOnFrame(page, route, frame, "[data-placeholder='off']");
  return frame.normalized.derived.teamBoards.teams;
}

// The board as drawn: the table against the space it is given and the sponsor row, every row
// and cutout, any text clipped by its own box, and the smallest type a viewer must read.
function measureBoard(page) {
  return page.evaluate(() => {
    const box = (el) => el.getBoundingClientRect();
    const table = document.querySelector(".team-board__table");
    const sponsors = document.querySelector(".scene-sponsors");
    const rows = [...document.querySelectorAll(".team-board__row:not(.team-board__row--header)")];
    const sizes = [".team-board__pilot-name", ".team-board__pilot-figure", ".team-board__short", ".team-board__row--header"]
      .flatMap((sel) => [...document.querySelectorAll(sel)])
      .map((el) => parseFloat(getComputedStyle(el).fontSize));
    return {
      tableBottom: box(table).bottom,
      roomBottom: box(document.querySelector(".team-board__body")).bottom,
      sponsorsTop: sponsors ? box(sponsors).top : 1080,
      rowHeights: rows.map((r) => box(r).height),
      cutsOutsideRow: rows.flatMap((r) =>
        [...r.querySelectorAll(".team-board__cutout")].filter((c) => box(c).top < box(r).top - 0.5 || box(c).bottom > box(r).bottom + 0.5)
      ).length,
      cutHeights: [...document.querySelectorAll(".team-board__cutout")].map((c) => box(c).height),
      pilotsOverflowing: [...document.querySelectorAll(".team-board__pilots")].filter((p) => p.scrollWidth > p.clientWidth).length,
      smallestText: Math.min(...sizes),
    };
  });
}

test("the board fits eight teams above the sponsor row, every pilot shown", async ({ page }) => {
  const board = await openWithTeams(page, "/overlay/solo/team-standings", { members: EIGHT_TEAMS });
  await shoot(page, "team-standings-8");

  const m = await measureBoard(page);
  expect(m.rowHeights).toHaveLength(8);
  expect(m.tableBottom).toBeLessThanOrEqual(m.roomBottom + 0.5);
  expect(m.tableBottom).toBeLessThanOrEqual(m.sponsorsTop);
  // Rows share out the space evenly, and stay big enough for a cutout to read.
  expect(Math.max(...m.rowHeights) - Math.min(...m.rowHeights)).toBeLessThan(1);
  expect(Math.min(...m.cutHeights)).toBeGreaterThanOrEqual(70);
  expect(m.cutsOutsideRow).toBe(0);
  expect(m.pilotsOverflowing).toBe(0);
  expect(m.smallestText).toBeGreaterThanOrEqual(14);

  // The server's order, totals and counting pilots, as published.
  await expect(page.locator(".team-board__name")).toHaveText(board.rows.map((r) => r.name));
  await expect(page.locator(".team-board__total-value")).toHaveText(board.rows.map((r) => String(r.total)));
  const benched = board.rows.flatMap((r) => r.pilots).filter((p) => !p.counts).length;
  await expect(page.locator(".team-board__pilot[data-counts='no']")).toHaveCount(benched);
  await expect(page.locator(".team-board__short")).toHaveText(["2 of 3"]);
});

test("the board gives four teams taller rows, up to its limit", async ({ page }) => {
  await openWithTeams(page, "/overlay/solo/team-standings", { members: EIGHT_TEAMS.slice(0, 4) });
  await shoot(page, "team-standings-4");

  const m = await measureBoard(page);
  expect(m.rowHeights.every((h) => Math.abs(h - 120) < 1)).toBe(true);
  expect(m.cutsOutsideRow).toBe(0);
  expect(m.tableBottom).toBeLessThanOrEqual(m.sponsorsTop);
});

test("a points board heads its total Points and gives each pilot's points", async ({ page }) => {
  const board = await openWithTeams(page, "/overlay/solo/team-standings", {
    members: EIGHT_TEAMS.slice(0, 6),
    scoring: "points",
    points: [25, 21, 18, 16, 14, 12, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1],
  });
  await shoot(page, "team-standings-points");

  await expect(page.locator(".team-board__row--header .team-board__total")).toHaveText("Points");
  await expect(page.locator(".team-board__total-value")).toHaveText(board.rows.map((r) => String(r.total)));
  const top = board.rows[0].pilots[0];
  await expect(page.locator(".team-board__pilot-figure").first()).toContainText(`${top.points} pts`);
});

test("the corner card lists every team with its colour and total", async ({ page }) => {
  const board = await openWithTeams(page, "/overlay/solo/team-standings-card?chrome=0", { members: EIGHT_TEAMS });
  const card = await page.locator(".stat-card").boundingBox();
  await shoot(page, "team-standings-card", {
    clip: { x: 0, y: 0, width: Math.ceil(card.x + card.width + 20), height: Math.ceil(card.y + card.height + 20) },
  });

  await expect(page.locator(".team-card__name")).toHaveText(board.rows.map((r) => r.name));
  await expect(page.locator(".team-card__total")).toHaveText(board.rows.map((r) => String(r.total)));
  await expect(page.locator(".team-card__short").last()).toHaveText("2/3");
  // Content-sized, and its long names clip inside the card rather than widening it.
  expect(card.width).toBeLessThanOrEqual(400);
  const clipped = await page.$$eval(".team-card__name", (els) => els.filter((el) => el.getBoundingClientRect().right > el.closest(".stat-card").getBoundingClientRect().right).length);
  expect(clipped).toBe(0);
  const swatches = await page.$$eval(".team-card__swatch", (els) => els.map((el) => getComputedStyle(el).backgroundColor));
  expect(new Set(swatches).size).toBe(8);
});

test("with no team standings in the format, both hold their placeholders", async ({ page }) => {
  await page.routeWebSocket(/^ws:\/\//, (ws) => ws.send(JSON.stringify(buildFeedFrame())));
  await page.goto("/overlay/solo/team-standings");
  await expect(page.locator(".team-board")).toHaveAttribute("data-placeholder", "on", { timeout: 15_000 });
  await expect(page.locator(".overlay-board-header__detail")).toHaveText("No team standings in the format");

  await page.goto("/overlay/solo/team-standings-card");
  await expect(page.locator(".stat-card")).toHaveAttribute("data-placeholder", "on", { timeout: 15_000 });
});
