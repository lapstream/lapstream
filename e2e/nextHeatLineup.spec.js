// The next-heat board: who is up AFTER the heat the feed has loaded.
//
// Same cards and layout as the heat lineup (both render lineupBoard.jsx), so the geometry
// checks there cover this too. What is worth pinning here is what makes it a different
// graphic:
//
//   - its roster arrives as pilot OBJECTS on `derived.nextHeat`, not as ids, because the
//     draw knows who is racing before they race -- in round 1 none of them is in any
//     feed-derived list, so a board resolving ids would print bare numbers;
//   - it renders NOTHING when the server cannot say what is next, rather than showing
//     anonymous placeholder cards on air.
const { test, expect } = require("@playwright/test");
const { buildFeedFrame } = require("./fixtures/buildFeedFrame");
const { openOnFrame } = require("./fixtures/openOverlay");
const { shoot } = require("./fixtures/shoot");

const openWithFeed = (page, frame, { expectCards = true } = {}) =>
  openOnFrame(page, "/overlay/solo/next-heat-lineup", frame, expectCards ? ".lineup-card" : null, 600);

// A frame carrying a next heat, shaped exactly as `raceStore.getNextHeat` publishes it.
function withNextHeat(pilots, overrides = {}) {
  const frame = buildFeedFrame();
  frame.normalized.derived.nextHeat = {
    slot: "qualifying:7:3",
    label: "Heat 4",
    roundNumber: 7,
    source: "order",
    pilots,
    ...overrides,
  };
  return frame;
}

test("draws a card per pilot on the draw, naming pilots the feed has never seen", async ({ page }) => {
  // Ids far outside the fixture's pilot set, so nothing about these pilots can be resolved
  // from the feed. This is the round-1 case, and the reason identity is published with the
  // heat rather than looked up: resolved against `standings.pilots` these would render as
  // bare numbers.
  // `headshotId` is a separate id from the pilot's, and here it points at portraits that
  // DO exist -- which is the real round-1 shape: a pilot on the club's books, with a photo,
  // who has not raced this event yet. It also keeps the screenshot worth looking at.
  const frame = withNextHeat([
    { id: "9001", pilotId: "9001", headshotId: 21, name: "NEWCOMER ONE", code: "NC1", nickname: "", team: "", color: "#e11d48" },
    { id: "9002", pilotId: "9002", headshotId: 22, name: "NEWCOMER TWO", code: "NC2", nickname: "", team: "", color: "#2563eb" },
    { id: "9003", pilotId: "9003", headshotId: 23, name: "NEWCOMER THREE", code: "NC3", nickname: "", team: "", color: "#16a34a" },
    { id: "9004", pilotId: "9004", headshotId: 24, name: "NEWCOMER FOUR", code: "NC4", nickname: "", team: "", color: "#f59e0b" },
    { id: "9005", pilotId: "9005", headshotId: 25, name: "NEWCOMER FIVE", code: "NC5", nickname: "", team: "", color: "#a855f7" },
  ]);
  await openWithFeed(page, frame);

  await shoot(page, "next-heat-lineup-five");

  await expect(page.locator(".lineup-card")).toHaveCount(5);
  const names = await page.locator(".lineup-card__name").allTextContents();
  expect(names).toContain("NEWCOMER ONE");
  expect(names.join(" ")).not.toMatch(/\b900\d\b/);

  // The header names the heat and the round the DRAW says it belongs to -- which may be a
  // round ahead of the one the feed is showing, and that is the point of the graphic.
  await expect(page.locator(".ov-board-head__title")).toHaveText(/up next/i);
  await expect(page.locator(".ov-board-head__detail")).toHaveText("Heat 4");
  await expect(page.locator(".lineup-head__round")).toContainText("Round 7");

  // One row, and inside the canvas -- the same constraint the heat lineup has, checked
  // here because this board reaches the shared layout by a different route.
  const tops = await page
    .locator(".lineup-card")
    .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
  const boxes = await page
    .locator(".lineup-card")
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect()));
  expect(Math.min(...boxes.map((b) => b.left))).toBeGreaterThanOrEqual(0);
  expect(Math.max(...boxes.map((b) => b.right))).toBeLessThanOrEqual(1920);
});

test("shows the form of a pilot who HAS flown, and placeholders for one who has not", async ({ page }) => {
  // The mixed case, which is most of an event: some of the next heat has raced this event
  // and some has not. Form comes off `derived.liveBoard` either way, so a pilot with no
  // row draws dashes rather than the board dropping their stat block and changing height.
  const frame = buildFeedFrame();
  const known = String(frame.normalized.derived.liveBoard.rows[0].pilotId);
  frame.normalized.derived.nextHeat = {
    slot: "qualifying:3:1",
    label: "Heat 2",
    roundNumber: 3,
    source: "pinned",
    pilots: [
      { id: known, pilotId: known, headshotId: Number(known), name: "HAS FLOWN", code: "HAS", nickname: "", team: "", color: "#e11d48" },
      { id: "9101", pilotId: "9101", headshotId: 9101, name: "HAS NOT", code: "HNT", nickname: "", team: "", color: "#2563eb" },
    ],
  };
  await openWithFeed(page, frame);

  await expect(page.locator(".lineup-card")).toHaveCount(2);
  const cards = page.locator(".lineup-card");
  await expect(cards.nth(0).locator(".lineup-form__value").first()).not.toHaveText("-");
  // Every figure on the unflown pilot's card is a dash, and the block is still there.
  // Four figures, not five: consistency is a chart rather than a number, and it holds its
  // place the way the meters do -- rendered and hidden, never dropped.
  const unflown = await cards.nth(1).locator(".lineup-form__value").allTextContents();
  expect(unflown).toHaveLength(4);
  expect(unflown.every((value) => value === "-")).toBe(true);
  await expect(cards.nth(0).locator(".lineup-bands--empty")).toHaveCount(0);
  await expect(cards.nth(1).locator(".lineup-bands--empty")).toHaveCount(1);

  // The standing badge is painted for the pilot who has flown and PRESENT but blank for
  // the one who has not -- it may never be dropped, because the cards bottom-align and a
  // card that collapsed would lift its cutout above its neighbour's.
  await expect(cards.nth(0).locator(".lineup-rank--empty")).toHaveCount(0);
  await expect(cards.nth(1).locator(".lineup-rank--empty")).toHaveCount(1);

  const heights = await cards.evaluateAll((els) =>
    els.map((el) => Math.round(el.getBoundingClientRect().height))
  );
  expect(heights[0]).toBe(heights[1]);
});

test("renders nothing at all when the server cannot say what is next", async ({ page }) => {
  // The operator's call, and the one this board must get right: a gap on air beats six
  // anonymous cards. `derived.nextHeat` is null when no running order is built for the
  // active session, or a non-wrapping one has run out.
  const frame = buildFeedFrame();
  frame.normalized.derived.nextHeat = null;
  await openWithFeed(page, frame, { expectCards: false });

  await expect(page.locator(".lineup-card")).toHaveCount(0);
  await expect(page.locator(".lineup")).toHaveCount(0);
});

// A bracket race's stakes, shaped as `stakesOf` (server/services/bracketBoards.js) publishes
// them: FAI race 1, where 3rd and 4th drop to two different losers' races.
const FAI_RACE_1 = {
  places: [
    { places: [1, 2], outcome: "through", to: { code: "R7", title: "Race 7", side: "winners" } },
    { places: [3], outcome: "drop", to: { code: "R6", title: "Race 6", side: "losers" } },
    { places: [4], outcome: "drop", to: { code: "R5", title: "Race 5", side: "losers" } },
  ],
  final: null,
  smallFinal: null,
};

const bracketPilots = (count) =>
  Array.from({ length: count }, (_, i) => ({
    id: String(9201 + i),
    pilotId: String(9201 + i),
    headshotId: 21 + i,
    name: `BRACKET ${i + 1}`,
    code: `BR${i + 1}`,
    nickname: "",
    team: "",
    color: ["#e11d48", "#2563eb", "#16a34a", "#f59e0b"][i],
  }));

// Where the band sits: below the header, above every cutout, and the cards still on the
// canvas above the sponsor row. The cutouts give the band its height, so this is the check
// that they still do.
async function bandGeometry(page) {
  return page.evaluate(() => {
    const box = (el) => el.getBoundingClientRect();
    const band = box(document.querySelector(".lineup-stakes"));
    const head = box(document.querySelector(".lineup-head"));
    const cuts = [...document.querySelectorAll(".lineup-card__cutout")].map(box);
    const cards = [...document.querySelectorAll(".lineup-card")].map(box);
    const sponsors = document.querySelector(".scene-sponsors");
    return {
      band,
      headBottom: head.bottom,
      cutTop: Math.min(...cuts.map((b) => b.top)),
      cardsBottom: Math.max(...cards.map((b) => b.bottom)),
      floor: sponsors ? box(sponsors).top : 1080,
      tops: new Set(cards.map((b) => Math.round(b.top))).size,
    };
  });
}

test("a bracket race says where each place goes, in a band just above the heads", async ({ page }) => {
  const frame = withNextHeat(bracketPilots(4), { label: "Race 1", roundNumber: 1, stakes: FAI_RACE_1 });
  await openWithFeed(page, frame);
  await shoot(page, "next-heat-lineup-stakes");

  const ways = await page.locator(".lineup-stakes__way").allInnerTexts();
  // The arrow between places and destination is drawn by the stylesheet, so not in the text.
  expect(ways.map((w) => w.replace(/\s+/g, " ").trim())).toEqual(["1ST & 2ND R7", "3RD LOSERS R6", "4TH LOSERS R5"]);

  const g = await bandGeometry(page);
  expect(g.band.top).toBeGreaterThanOrEqual(g.headBottom);
  expect(g.band.bottom).toBeLessThanOrEqual(g.cutTop);
  // A short gap, not a band adrift in the sky above the row.
  expect(g.cutTop - g.band.bottom).toBeLessThan(30);
  expect(g.tops).toBe(1);
  expect(g.cardsBottom).toBeLessThanOrEqual(g.floor);
});

test("a final says how it is won, and a heads-up race fits its band over two cards", async ({ page }) => {
  const final = { places: null, final: { kind: "wins", winsNeeded: 2, resetIfWonBy: null }, smallFinal: null };
  await openWithFeed(page, withNextHeat(bracketPilots(4), { label: "Final", roundNumber: 1, stakes: final }));
  await shoot(page, "next-heat-lineup-final");
  await expect(page.locator(".lineup-stakes__final")).toHaveText(/first to two wins takes the title/i);

  const headsUp = {
    places: [
      { places: [1], outcome: "through", to: { code: "R5", title: "Race 5", side: "winners" } },
      { places: [2], outcome: "drop", to: { code: "R8", title: "Race 8", side: "losers" } },
    ],
    final: null,
    smallFinal: null,
  };
  await openWithFeed(page, withNextHeat(bracketPilots(2), { label: "Race 1", roundNumber: 1, stakes: headsUp }));
  await shoot(page, "next-heat-lineup-stakes-two");
  const g = await bandGeometry(page);
  expect(g.band.bottom).toBeLessThanOrEqual(g.cutTop);
  expect(g.cardsBottom).toBeLessThanOrEqual(g.floor);
});

test("a single elimination's semi-final drops to the small final, which says the places it decides", async ({ page }) => {
  const semi = {
    places: [
      { places: [1, 2], outcome: "through", to: { code: "F", title: "Final", side: "final" } },
      { places: [3, 4], outcome: "drop", to: { code: "SF", title: "Small final", side: "small-final" } },
    ],
    final: null,
    smallFinal: null,
  };
  await openWithFeed(page, withNextHeat(bracketPilots(4), { label: "Semi 1", roundNumber: 1, stakes: semi }));
  const ways = await page.locator(".lineup-stakes__way").allInnerTexts();
  expect(ways.map((w) => w.replace(/\s+/g, " ").trim())).toEqual(["1ST & 2ND FINAL", "3RD & 4TH SMALL FINAL"]);

  const small = { places: null, final: null, smallFinal: { from: 5, to: 8 } };
  await openWithFeed(page, withNextHeat(bracketPilots(4), { label: "Small final", roundNumber: 1, stakes: small }));
  await shoot(page, "next-heat-lineup-small-final");
  await expect(page.locator(".lineup-stakes__final")).toHaveText(/for 5th to 8th place/i);
  const g = await bandGeometry(page);
  expect(g.band.bottom).toBeLessThanOrEqual(g.cutTop);
});

test("a race outside a bracket has no band", async ({ page }) => {
  await openWithFeed(page, withNextHeat(bracketPilots(4), { stakes: null }));
  await expect(page.locator(".lineup-stakes")).toHaveCount(0);
});
