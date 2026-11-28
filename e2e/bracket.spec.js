// The bracket: a double or single elimination drawn as the rule books draw it.
//
// What is worth pinning is that it stays READABLE at the canvas size, because a 16-pilot
// bracket is fourteen boxes and sixty names on one screen and a 32 does not fit at all: two
// boxes on top of each other, or a name shrunk below what a stream can carry, would go
// unnoticed by any assertion about the data. The brackets come from the format engine's own
// node group and dry run, through the real boards code (see buildFeedFrame).
const { test, expect } = require("@playwright/test");
const { hits } = require("./fixtures/boxes");
const { buildFeedFrame } = require("./fixtures/buildFeedFrame");
const { openOnFrame } = require("./fixtures/openOverlay");
const { shoot } = require("./fixtures/shoot");

// `pilotCount` sizes the field the bracket is seeded from; the fixture's own has 30.
async function openWithBracket(page, bracket, query = "", pilotCount = undefined) {
  const frame = buildFeedFrame({ bracket, pilotCount });
  await openOnFrame(page, `/overlay/solo/bracket${query}`, frame, ".bracket-race");
  return frame.normalized.derived.brackets[0];
}

// Every box, the drawing area, the key and the sponsor row, in page coordinates.
async function geometry(page) {
  return page.evaluate(() => {
    const rect = (el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    };
    const sponsors = document.querySelector(".scene-sponsors");
    return {
      boxes: [...document.querySelectorAll(".bracket-race")].map((el) => ({
        code: el.querySelector(".bracket-race__code").textContent,
        ...rect(el),
      })),
      plot: rect(document.querySelector(".bracket__plot")),
      key: rect(document.querySelector(".bracket__key")),
      sponsorsTop: sponsors ? sponsors.getBoundingClientRect().top : 1080,
      names: [...document.querySelectorAll(".bracket-seat__name")].map((el) => ({
        text: el.textContent,
        size: parseFloat(getComputedStyle(el).fontSize),
        ...rect(el),
        seat: rect(el.closest(".bracket-seat")),
      })),
    };
  });
}

// The checks every bracket has to pass: no box on another, every box inside the drawing
// area, nothing under the sponsor row, every name inside its seat and no smaller than 14px.
async function expectReadable(page, name) {
  await shoot(page, `bracket-${name}`);
  const { boxes, plot, key, sponsorsTop, names } = await geometry(page);

  const clashes = [];
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      if (hits(boxes[i], boxes[j])) clashes.push(`${boxes[i].code}/${boxes[j].code}`);
    }
  }
  expect(clashes).toEqual([]);

  const outside = boxes.filter((b) => b.left < plot.left || b.right > plot.right || b.top < plot.top || b.bottom > plot.bottom);
  expect(outside.map((b) => b.code)).toEqual([]);
  expect(plot.bottom).toBeLessThanOrEqual(key.top);
  expect(key.bottom).toBeLessThanOrEqual(sponsorsTop);

  expect(names.length).toBeGreaterThan(0);
  expect(names.filter((n) => n.size < 14).map((n) => n.text)).toEqual([]);
  expect(names.filter((n) => n.left < n.seat.left || n.right > n.seat.right + 0.5).map((n) => n.text)).toEqual([]);
  return { boxes };
}

test("FAI 16 part-way through: both sides and the final on one screen, the next race marked", async ({ page }) => {
  const bracket = await openWithBracket(page, { settings: { bracket: "fai16" }, size: 16, races: 9 });
  const { boxes } = await expectReadable(page, "fai16");
  expect(boxes).toHaveLength(bracket.races.length + 1);

  await expect(page.locator(".bracket-race--next")).toHaveCount(1);
  await expect(page.locator(".bracket-race--next .bracket-race__code")).toHaveText("R10");
  await expect(page.locator(".bracket__detail")).toContainText("Race 10 up next");
  // Run races show what each place means; races still to come say where their seats come from.
  await expect(page.locator(".bracket-seat--through")).not.toHaveCount(0);
  await expect(page.locator(".bracket-seat--drop")).not.toHaveCount(0);
  await expect(page.locator(".bracket-seat--open")).not.toHaveCount(0);
});

test("MultiGP 16 played out: the final counts wins and names the winner", async ({ page }) => {
  const bracket = await openWithBracket(page, { settings: { bracket: "multigp16" }, size: 16, races: null });
  await expectReadable(page, "multigp16");
  await expect(page.locator(".bracket-race--final .bracket-race__stage")).toContainText("First to 2 wins");
  await expect(page.locator(".bracket-seat--win")).toHaveCount(1);
  const winner = bracket.pilots.find((p) => Number(p.pilotId) === bracket.final.winner);
  await expect(page.locator(".bracket__detail")).toContainText(`${winner.name} wins`);
});

// Seed 16's made-up results keep the top qualifier unbeaten to the final and then win it
// the first race, so the same bracket shows Ironman on and won.
test("MultiGP 16 with Ironman on: the top qualifier is starred in every box they are in", async ({ page }) => {
  const bracket = await openWithBracket(page, { settings: { bracket: "multigp16", ironman: true }, size: 16, races: 13, seed: 16 });
  expect(bracket.final.ironman.state).toBe("on");
  await expectReadable(page, "multigp16-ironman");
  const topId = bracket.final.ironman.pilotId;
  const top = bracket.pilots.find((p) => Number(p.pilotId) === topId);
  const boxes = bracket.races.filter((r) => r.seats.some((s) => s.pilotId === topId)).length + 1;
  await expect(page.locator(".bracket-seat--ironman .bracket-seat__name")).toHaveText(Array(boxes).fill(top.name));
  await expect(page.locator(".bracket-race--final .bracket-seat--ironman")).toHaveCount(1);
  await expect(page.locator(".bracket__key")).toContainText("Ironman");
});

test("MultiGP 16 with Ironman won: the star and its key entry are gone", async ({ page }) => {
  const bracket = await openWithBracket(page, { settings: { bracket: "multigp16", ironman: true }, size: 16, races: null, seed: 16 });
  expect(bracket.final.ironman.state).toBe("won");
  await expect(page.locator(".bracket-seat--ironman")).toHaveCount(0);
  await expect(page.locator(".bracket__key")).not.toContainText("Ironman");
});

test("heads-up 8: a grand final the losers'-side pilot won says the reset is needed", async ({ page }) => {
  const bracket = await openWithBracket(page, { settings: { bracket: "headsUp8", reset: true }, size: 8, races: 14, seed: 3 });
  expect(bracket.final.resetNeeded).toBe(true);
  await expectReadable(page, "heads-up8");
  await expect(page.locator(".bracket-race--final .bracket-race__stage")).toHaveText("Reset needed");
  await expect(page.locator(".bracket-race--final .bracket-seat__extra")).toHaveText(["L", "W"]);
});

// FAI's single elimination: one side, no side captions, the small final under the final.
const SINGLE = { bracket: "fai16", doubleElimination: false, smallFinal: true };

test("FAI 16 single elimination with the small final up next: one side, the small final under the final", async ({ page }) => {
  const bracket = await openWithBracket(page, { settings: SINGLE, size: 16, races: 6 });
  const { boxes } = await expectReadable(page, "fai16-single");
  expect(boxes).toHaveLength(bracket.races.length + 2);
  const [final, small] = ["F", "SF"].map((code) => boxes.find((b) => b.code === code));
  expect(small.left).toBe(final.left);
  expect(small.top).toBeGreaterThan(final.bottom);

  await expect(page.locator(".bracket-race--next .bracket-race__code")).toHaveText("SF");
  await expect(page.locator(".bracket__detail")).toContainText("FAI, 16 pilots, single elimination");
  await expect(page.locator(".bracket__caption")).toHaveText(["Final", "Small final"]);
  // The semi-finals' 3rds and 4ths go down to the small final; the first round's are out.
  await expect(page.locator(".bracket-seat--drop")).toHaveCount(4);
  await expect(page.locator(".bracket-seat--out")).toHaveCount(8);
  await expect(page.locator(".bracket__key")).toContainText("to the small final");
  await expect(page.locator(".bracket__key")).not.toContainText("losers");
});

test("FAI 16 single elimination without a small final, played out: nothing drops, so the key has no ↓", async ({ page }) => {
  const bracket = await openWithBracket(page, { settings: { ...SINGLE, smallFinal: false }, size: 16, races: null });
  const { boxes } = await expectReadable(page, "fai16-single-no-small-final");
  expect(boxes).toHaveLength(bracket.races.length + 1);
  await expect(page.locator(".bracket-seat--drop")).toHaveCount(0);
  await expect(page.locator(".bracket__key-mark--drop")).toHaveCount(0);
  await expect(page.locator(".bracket-seat--win")).toHaveCount(1);
});

test("FAI 32 single elimination fits whole, and a side asked for makes no difference", async ({ page }) => {
  const bracket = await openWithBracket(page, { settings: { ...SINGLE, bracket: "fai32" }, size: 32, races: 10 }, "?side=losers");
  await expectReadable(page, "fai32-single");
  await expect(page.locator(".bracket-race")).toHaveCount(bracket.races.length + 2);
});

test("heads-up 8 single elimination: a final and a race for 3rd", async ({ page }) => {
  const bracket = await openWithBracket(page, { settings: { ...SINGLE, bracket: "headsUp8" }, size: 8, races: null });
  await expectReadable(page, "heads-up8-single");
  expect(bracket.smallFinal.seats).toHaveLength(2);
  await expect(page.locator(".bracket-race--final .bracket-race__code")).toHaveText("F");
});

test("FAI 32 doesn't fit both sides, so it shows the side the next race is on", async ({ page }) => {
  const bracket = await openWithBracket(page, { settings: { bracket: "fai32" }, size: 32, races: 4 });
  await expectReadable(page, "fai32");
  await expect(page.locator(".bracket__detail")).toContainText("Winners' side");
  const winners = bracket.races.filter((r) => r.side === "winners");
  await expect(page.locator(".bracket-race")).toHaveCount(winners.length + 1);
});

test("FAI 32's losers' side on its own", async ({ page }) => {
  const bracket = await openWithBracket(page, { settings: { bracket: "fai32" }, size: 32, races: 20 }, "?side=losers");
  await expectReadable(page, "fai32-losers");
  await expect(page.locator(".bracket-race")).toHaveCount(bracket.races.filter((r) => r.side === "losers").length + 1);
});

// The follow view draws the bracket larger than the screen, so what is pinned is the other
// way round from the whole bracket: not that everything fits, but that every box the
// bracket's focus frames is wholly on screen with every name in it whole. Run with motion
// off, so the camera is where it is aimed, and on Playwright's clock, to skip the opening
// shot's hold.
test.describe("the follow view", () => {
  const OPENING_HOLD_MS = 3000; // BracketWidget's

  async function openFollow(page, bracket) {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.clock.install();
    return openWithBracket(page, bracket, "?view=follow", Math.max(30, bracket.size));
  }

  // The codes of the boxes `ids` names.
  const codesOf = (bracket, ids) =>
    ids.map((id) => [bracket.final, bracket.smallFinal, ...bracket.races].find((b) => b && b.id === id).code);

  // The boxes wholly inside the drawing area, each with its names' sizes and whether one is cut short.
  async function inFrame(page) {
    return page.evaluate(() => {
      const plot = document.querySelector(".bracket__plot").getBoundingClientRect();
      const inside = (r) => r.left >= plot.left - 0.5 && r.right <= plot.right + 0.5 && r.top >= plot.top - 0.5 && r.bottom <= plot.bottom + 0.5;
      return [...document.querySelectorAll(".bracket-race")]
        .filter((el) => inside(el.getBoundingClientRect()))
        .map((el) => ({
          code: el.querySelector(".bracket-race__code").textContent,
          names: [...el.querySelectorAll(".bracket-seat__name")].map((n) => ({
            text: n.textContent,
            size: parseFloat(getComputedStyle(n).fontSize),
            cut: n.scrollWidth > n.clientWidth,
          })),
        }));
    });
  }

  // Every box in `codes` is in frame, and no name in frame is cut short or under 18px.
  async function expectFramed(page, codes, name) {
    await shoot(page, `bracket-follow-${name}`);
    const boxes = await inFrame(page);
    expect(boxes.map((b) => b.code)).toEqual(expect.arrayContaining(codes));
    const names = boxes.flatMap((b) => b.names);
    expect(names.filter((n) => n.cut).map((n) => n.text)).toEqual([]);
    expect(names.filter((n) => n.size < 18).map((n) => n.text)).toEqual([]);
  }

  test("FAI 16 part-way: opens on the race just run, then frames the race up next and the races around it", async ({ page }) => {
    const bracket = await openFollow(page, { settings: { bracket: "fai16" }, size: 16, races: 9 });
    expect(codesOf(bracket, [bracket.focus.last])).toEqual(["R9"]);
    await expectFramed(page, ["R9"], "fai16-opening");

    await page.clock.runFor(OPENING_HOLD_MS + 100);
    expect(codesOf(bracket, bracket.focus.races).sort()).toEqual(["R10", "R11", "R5", "R6"]);
    await expectFramed(page, codesOf(bracket, bracket.focus.races), "fai16");
    await expect(page.locator(".bracket__detail")).toContainText("Losers round 2 · Race 10 up next");
    // The pilots who dropped in from the winners' side say where from; R5 and R6 are lines.
    await expect(page.locator(".bracket-race--next .bracket-seat__from")).toHaveText(["from R7", "from R8"]);
    await expect(page.locator(".bracket-race--next .bracket-seat__name")).toHaveCount(4);
  });

  test("OBS putting its scene on air plays the opening shot again", async ({ page }) => {
    // The winners' final ran last, well away from the losers' final up next.
    const bracket = await openFollow(page, { settings: { bracket: "fai16" }, size: 16, races: 12 });
    const framed = async () => (await inFrame(page)).map((b) => b.code);
    expect(codesOf(bracket, [bracket.focus.race, bracket.focus.last])).toEqual(["R13", "R12"]);
    await page.clock.runFor(OPENING_HOLD_MS + 100);
    expect(await framed()).not.toContain("R12");
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("obsSourceActiveChanged", { detail: { active: true } })));
    await expect.poll(framed).toContain("R12");
    await page.clock.runFor(OPENING_HOLD_MS + 100);
    expect(await framed()).toEqual(expect.arrayContaining(["R11", "R13", "F"]));
    expect(await framed()).not.toContain("R12");
  });

  test("the final up next: its races don't all fit across, so the final is kept whole", async ({ page }) => {
    const bracket = await openFollow(page, { settings: { bracket: "fai16" }, size: 16, races: 13 });
    expect(bracket.focus.race).toBe(bracket.final.id);
    await page.clock.runFor(OPENING_HOLD_MS + 100);
    await expectFramed(page, ["F", "R13"], "fai16-final");
  });

  test("FAI 16 single elimination: the small final up next is framed whole", async ({ page }) => {
    const bracket = await openFollow(page, { settings: SINGLE, size: 16, races: 6 });
    expect(codesOf(bracket, [bracket.focus.race])).toEqual(["SF"]);
    await page.clock.runFor(OPENING_HOLD_MS + 100);
    await expectFramed(page, ["SF"], "fai16-single-small-final");
  });

  test("FAI 64 single elimination: the race up next framed with every name whole", async ({ page }) => {
    const bracket = await openFollow(page, { settings: { ...SINGLE, bracket: "fai64" }, size: 64, races: 20 });
    await page.clock.runFor(OPENING_HOLD_MS + 100);
    await expectFramed(page, codesOf(bracket, bracket.focus.races), "fai64-single");
    await expect(page.locator(".bracket-race--next")).toHaveCount(1);
  });

  for (const [size, races] of [
    [32, 20],
    [64, 40],
  ]) {
    test(`FAI ${size}: the race up next framed with every name whole, however big the bracket`, async ({ page }) => {
      const bracket = await openFollow(page, { settings: { bracket: `fai${size}` }, size, races });
      await page.clock.runFor(OPENING_HOLD_MS + 100);
      await expectFramed(page, codesOf(bracket, bracket.focus.races), `fai${size}`);
      await expect(page.locator(".bracket-race--next")).toHaveCount(1);
    });
  }
});
