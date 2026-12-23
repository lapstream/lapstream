// The race recap's figure columns: the operator picks up to four, and they share the row's
// width with the lap grid, so what can go wrong is a lap time or a figure wider than its box.
const { test, expect } = require("@playwright/test");
const { buildFeedFrame } = require("./fixtures/buildFeedFrame");
const { openOnFrame } = require("./fixtures/openOverlay");
const { shoot } = require("./fixtures/shoot");

// Opens the recap on `cols` (none: its defaults), its pilots given `recapLaps` laps, and a top
// speed and pit stops unless `trapsAndStops` is false.
async function openRecap(page, cols, { recapLaps = null, trapsAndStops = true } = {}) {
  const frame = buildFeedFrame({ trapsAndStops, recapLaps });
  const query = cols === null ? "" : `?cols=${cols}`;
  await openOnFrame(page, `/overlay/solo/race-recap${query}`, frame, ".recap-row__name");
}

// The headings over the figure columns, and every lap time or figure drawn wider than its box.
function measure(page) {
  return page.evaluate(() => {
    const range = document.createRange();
    const widthOf = (el) => {
      range.selectNodeContents(el);
      return range.getBoundingClientRect().width;
    };
    const head = document.querySelector(".recap-row--header");
    const chips = [...document.querySelectorAll(".recap-lap:not(.recap-lap--none)")];
    const figures = [...document.querySelectorAll(".recap-row__stat > *")];
    return {
      heads: [...head.querySelectorAll(".recap-row__stat-header")].map((el) => el.textContent.trim()),
      lapsOver: chips.filter((chip) => widthOf(chip) > chip.clientWidth).length,
      figuresOver: figures.filter((el) => widthOf(el) > el.parentElement.clientWidth + 0.5).map((el) => el.textContent),
    };
  });
}

test("fits four figures beside sixteen laps", async ({ page }) => {
  // The scoring figure's wide column is the costliest pick, and pits the widest value.
  for (const cols of ["best,avg,score,pits", "best,score,speed,pits"]) {
    await openRecap(page, cols, { recapLaps: 16 });
    await shoot(page, `race-recap-cols/${cols.replaceAll(",", "-")}-16`);
    const recap = await measure(page);
    expect(recap.heads, cols).toHaveLength(4);
    expect(recap.lapsOver, cols).toBe(0);
    expect(recap.figuresOver, cols).toEqual([]);
  }
});

test("shows best, average and scoring time unless told otherwise, and no more than four", async ({ page }) => {
  await openRecap(page, null);
  expect((await measure(page)).heads).toEqual(["Best lap", "Avg lap", "Best 2 consecutive"]);

  await openRecap(page, "pits,speed,score,avg,best");
  expect((await measure(page)).heads).toEqual(["Pits", "Top speed", "Best 2 consecutive", "Avg lap"]);
});

test("holds a speed or pit column back until someone in the race has a reading", async ({ page }) => {
  await openRecap(page, "speed,best,pits", { trapsAndStops: false });
  expect((await measure(page)).heads).toEqual(["Best lap"]);
});

// A relay's 52 laps (GOTF, Dec 2025) are too many for a time in every chip: the chips stay,
// coloured as before, without times, and only some laps are headed.
test("a long race keeps its chips and drops the times", async ({ page }) => {
  await openRecap(page, null, { recapLaps: 52 });
  await shoot(page, "race-recap-cols/long-race-52");
  const grid = await page.evaluate(() => {
    const row = document.querySelector(".recap-row:not(.recap-row--header)");
    const chips = [...row.querySelectorAll(".recap-lap")];
    return {
      chipText: chips.map((chip) => chip.textContent).join(""),
      chipCount: chips.length,
      narrowest: Math.min(...chips.map((chip) => chip.getBoundingClientRect().width)),
      lapsRight: row.querySelector(".recap-row__laps").getBoundingClientRect().right,
      lastChipRight: chips[chips.length - 1].getBoundingClientRect().right,
      heads: [...document.querySelectorAll(".recap-lap-columns__header")].map((el) => el.textContent).filter(Boolean),
      counted: row.querySelectorAll(".recap-lap--counted").length,
    };
  });
  expect(grid.chipCount).toBe(52);
  expect(grid.chipText).toBe("");
  expect(grid.narrowest).toBeGreaterThan(12);
  expect(grid.lastChipRight).toBeLessThanOrEqual(grid.lapsRight + 0.5);
  expect(grid.heads).toEqual(["1", "5", "10", "15", "20", "25", "30", "35", "40", "45", "50", "52"]);
  expect(grid.counted).toBe(2);
});

// Up to the limit for its columns a race keeps its times, and they fit; one lap more is chips.
test("a race keeps its lap times as long as they fit", async ({ page }) => {
  for (const [cols, fit] of [["best", 25], ["best,score", 22], ["best,avg,score", 19], ["best,avg,score,pits", 16]]) {
    await openRecap(page, cols, { recapLaps: fit });
    expect((await measure(page)).lapsOver, cols).toBe(0);
    expect(await page.locator(".recap--chips").count(), cols).toBe(0);
    await openRecap(page, cols, { recapLaps: fit + 1 });
    expect(await page.locator(".recap--chips").count(), cols).toBe(1);
  }
});

// The heat map ranks every pilot's laps together: a pilot quicker all race has the greener
// row, and the one exception to the greens is the event record, in violet.
test("the heat map shades every lap against the whole field", async ({ page }) => {
  await openRecap(page, null, { recapLaps: 12 });
  await shoot(page, "race-recap-cols/heat-map-12");
  const rows = await page.evaluate(() =>
    [...document.querySelectorAll(".recap-row:not(.recap-row--header)")].map((row) =>
      [...row.querySelectorAll(".recap-lap")].map((chip) => {
        const band = chip.className.match(/recap-lap--band-(\d)/);
        return { band: band ? Number(band[1]) : null, record: chip.classList.contains("recap-lap--record") };
      })
    )
  );
  const meanBand = (row) => {
    const banded = row.filter((chip) => !chip.record);
    return banded.reduce((sum, chip) => sum + chip.band, 0) / banded.length;
  };
  expect(meanBand(rows[0])).toBeLessThan(meanBand(rows[rows.length - 1]));
  expect(rows.flat().filter((chip) => chip.record)).toHaveLength(1);
  expect(rows.flat().every((chip) => chip.record || chip.band !== null)).toBe(true);
  await expect(page.locator(".recap-key__swatch")).toHaveCount(6);
});

test("the winner's callsign is sized to stay in one piece", async ({ page }) => {
  // How many lines the name takes, and its size, for a winner called `nickname`.
  const drawn = async (nickname) => {
    const frame = buildFeedFrame();
    const winner = frame.normalized.derived.lastRace.pilots[0];
    Object.assign(winner, { name: nickname, nickname });
    await openOnFrame(page, "/overlay/solo/race-recap", frame, ".recap-win__name");
    return page.locator(".recap-win__name").evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return { lines: new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size, px: parseFloat(getComputedStyle(el).fontSize) };
    });
  };
  const short = await drawn("Havoc");
  const long = await drawn("NINE_LIVES");
  expect([short.lines, long.lines]).toEqual([1, 1]);
  expect(long.px).toBeLessThan(short.px);
  expect((await drawn("Night Owl")).px, "a name of two words wraps between them").toBeGreaterThan(long.px);
});
