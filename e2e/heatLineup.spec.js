// The heat lineup board: who is on the line, before they have flown.
//
// The websocket is intercepted and answered with a fixture frame, so these never reach a
// timing source -- same reasoning as the other overlay specs. What this file exists for
// beyond "it renders" is the PRE-RACE state, which is the state the graphic is actually
// used in and the one no live feed will hold still for: a heat that is staged, where the
// event ranking has nothing to say about half the field yet.
const { test, expect } = require("@playwright/test");
const { buildFeedFrame } = require("./fixtures/buildFeedFrame");
const { openOnFrame } = require("./fixtures/openOverlay");
const { shoot } = require("./fixtures/shoot");

const openWithFeed = (page, route, frame) => openOnFrame(page, route, frame, ".lineup-card", 600);

// A heat of `size` pilots, named by pilot id so a test can pick pilots that do or do not
// have form. `displayOrder` is the roster the board reads -- see HeatLineupWidget.
function heatOf(pilotIds, session = {}) {
  const frame = buildFeedFrame();
  frame.normalized.derived.displayOrder = pilotIds.map(String);
  frame.normalized.session = { ...frame.normalized.session, ...session };
  return frame;
}

test("draws one card per pilot on the roster, in one row", async ({ page }) => {
  // Five, which is the field size both real events in the design notes actually ran, and
  // the case a fixed 4-up or 6-up layout gets wrong.
  const frame = heatOf([21, 22, 23, 24, 25], { information: "Heat 3/6", round: 6 });
  await openWithFeed(page, "/overlay/solo/heat-lineup", frame);

  await shoot(page, "heat-lineup-five");

  await expect(page.locator(".lineup-card")).toHaveCount(5);

  // One row, not two. The cards divide the canvas exactly, so a rounding error puts the
  // last one on a second line -- which is what happened before the width carried its 1px
  // of slack, and which no assertion on the card COUNT would have caught.
  const tops = await page
    .locator(".lineup-card")
    .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);

  // The board is the width of the canvas and stays inside it.
  const boxes = await page
    .locator(".lineup-card")
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect()));
  expect(Math.min(...boxes.map((b) => b.left))).toBeGreaterThanOrEqual(0);
  expect(Math.max(...boxes.map((b) => b.right))).toBeLessThanOrEqual(1920);
});

test("keeps the form row inside the plinth at every field size", async ({ page }) => {
  // The card width changes by a factor of two across the field sizes -- 278px at six
  // pilots, 570px at three -- so the plinth's padding, gaps and type scale with it. This
  // is the check that the scaling actually holds: three race times sit side by side on
  // every card, and "1:35.916" is the widest thing on the board.
  //
  // Six is the binding case. Three is here because it is the one that looked STARVED
  // rather than broken, which no overflow assertion would ever have caught.
  for (const size of [6, 5, 4, 3]) {
    const roster = [21, 22, 23, 24, 25, 26].slice(0, size);
    await openWithFeed(page, "/overlay/solo/heat-lineup", heatOf(roster));

    await shoot(page, `heat-lineup-${size}`);

    const overflows = await page.locator(".lineup-card").evaluateAll((cards) =>
      cards.map((card) => {
        const plate = card.querySelector(".lineup-card__plate").getBoundingClientRect();
        // Every part of the block, whatever kind it is -- the headline figure, the
        // best-lap row, the trace and its legend all have to sit inside the plinth.
        const cells = [...card.querySelectorAll(".lineup-form > *")].map((cell) =>
          cell.getBoundingClientRect()
        );
        return {
          left: Math.min(...cells.map((c) => c.left)) - plate.left,
          right: plate.right - Math.max(...cells.map((c) => c.right)),
        };
      })
    );
    // Every cell sits inside its plinth with real padding either side, not flush to the
    // edge and not spilling over it.
    for (const box of overflows) {
      expect(box.left, `field of ${size}`).toBeGreaterThan(4);
      expect(box.right, `field of ${size}`).toBeGreaterThan(4);
    }
  }
});

test("shows the heat the feed has loaded", async ({ page }) => {
  const frame = heatOf([21, 22, 23, 24], { information: "A-Main", round: 2, lapCount: 3 });
  await openWithFeed(page, "/overlay/solo/heat-lineup", frame);

  // `session.information` is the heat identity -- "Heat 3/6", "A-Main" -- and is the line
  // the board is titled with. Not `session.name`, which is the race CLASS.
  await expect(page.locator(".ov-board-head__detail")).toHaveText("A-Main");
  await expect(page.locator(".lineup-head__round")).toContainText("Round 2");
});

test("holds the form block for a pilot who has not flown", async ({ page }) => {
  // Every cell must render whoever is in the heat. A block that appeared once someone had
  // flown would resize a board already keyed into an OBS scene -- and the first heat of an
  // event has a whole field in exactly that state.
  //
  // NOTE: this used to claim the fixture gave the tail of the field no race progress. It
  // does not -- all 30 of its ranking rows carry `achieved: true` and a full event of
  // laps, so these pilots DO have form. The genuinely formless case is covered in nextHeatLineup.spec.js,
  // which builds a pilot with no ranking row at all. What this test guards is the block's
  // SHAPE, which is the same either way.
  const frame = heatOf([26, 27, 28, 29]);
  await openWithFeed(page, "/overlay/solo/heat-lineup", frame);

  await shoot(page, "heat-lineup-no-form");

  await expect(page.locator(".lineup-card")).toHaveCount(4);

  // Five rows per card, whatever the pilot has done -- every figure on this block is about
  // their EVENT, not this race, so all of them apply to a pilot who has not raced yet.
  await expect(page.locator(".lineup-form__row")).toHaveCount(20);

  const labels = await page
    .locator(".lineup-card")
    .first()
    .locator(".lineup-form__label")
    .allTextContents();
  expect(labels).toEqual(["2 LAP", "To P1", "Best lap", "Total laps flown", "Consistency"]);

  // The standing, and the direction it is heading, both on their own row above the block.
  // Present on every card even when there is nothing to say -- the cards bottom-align, so
  // anything that collapsed would lift its cutout out of the row of heads.
  await expect(page.locator(".lineup-rank")).toHaveCount(4);
});

test("reads the roster from displayOrder, not from who is scoring", async ({ page }) => {
  // The bug this guards against. The live board's `inCurrentRace` only turns true once a pilot
  // has a time IN the race, so keying the roster on it drew an EMPTY board for the whole of
  // staging -- the one moment this graphic is on screen -- and then filled it in as pilots
  // crossed the line. The fixture's ranking marks nobody as in the current race, so a board
  // built that way renders placeholder cards here instead of these pilots.
  const frame = heatOf([21, 22, 23]);
  expect(frame.normalized.derived.liveBoard.rows.some((row) => row.inCurrentRace)).toBe(false);

  await openWithFeed(page, "/overlay/solo/heat-lineup", frame);

  await expect(page.locator(".lineup-card")).toHaveCount(3);
  const names = await page.locator(".lineup-card__name").allTextContents();
  const expected = frame.normalized.pilots
    .filter((pilot) => ["21", "22", "23"].includes(String(pilot.id)))
    .map((pilot) => pilot.name);
  expect(names.sort()).toEqual(expected.sort());
});

// What the two boards share lives in one place (lineupBoard.jsx), so it is checked on both:
// the URL's card options, and the standing held back in a heads-up session, where a place is
// decided race by race and a number before the final has raced would mean nothing.
const LINEUP_ROUTES = ["/overlay/solo/heat-lineup", "/overlay/solo/next-heat-lineup"];
const SHARED_CASES = [
  { label: "by default shows the team, the form and the standing", query: "", team: true, form: true, rank: true },
  { label: "?team=0&form=0 drops the team and the form", query: "?team=0&form=0", team: false, form: false, rank: false },
  { label: "a heads-up session holds back the standing", query: "", headsUp: true, team: true, form: true, rank: false },
];
for (const route of LINEUP_ROUTES) {
  for (const { label, query, headsUp, team, form, rank } of SHARED_CASES) {
    test(`${route}: ${label}`, async ({ page }) => {
      const frame = buildFeedFrame();
      frame.normalized.pilots.forEach((pilot) => {
        pilot.teamName = "Fixture Racing";
      });
      if (headsUp) frame.normalized.standings.rankingMode = "race_result";
      await openWithFeed(page, `${route}${query}`, frame);

      const cards = await page.locator(".lineup-card").count();
      expect(cards).toBeGreaterThan(0);
      await expect(page.locator(".lineup-card__team")).toHaveCount(team ? cards : 0);
      await expect(page.locator(".lineup-form")).toHaveCount(form ? cards : 0);
      await expect(page.locator(".lineup-rank")).toHaveCount(rank ? cards : 0);
    });
  }
}
