// The race timeline with split timers (docs/design/split-timing.md, decision 5): one timer worked on at a
// time, the others behind it, and a split's crossings changed as laps are. The race is made up, two split
// timers of other types than the start/finish timer's; each change is checked by what the page sends.
const { test, expect } = require("@playwright/test");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");
const { openRaceControl } = require("./fixtures/raceControlPage");
const { shoot } = require("./fixtures/shoot");

const SPLITS = [{ timer: "fpvgate", share: 0.36 }, { timer: "naetime", share: 0.69 }];
const open = (page, options = {}) => openRaceControl(page, { count: 3, racedMs: 120_000, splits: SPLITS, ...options });
const timer = (page, name) => page.getByRole("group", { name: "The timer to work on" }).getByRole("button", { name });
const lane = (page, seat) => page.locator(`[data-lane='${seat}']`);
const passOf = (race, split, seat, lap) => race.page.splits[split - 1].score.pilots[seat - 1].passes.find((pass) => pass.lap === lap);

// Where `atMs` is across a seat's lane, going by the lane's flags at two moments of its timer.
async function placeOf(page, race, seat, atMs) {
  const plot = await lane(page, seat).locator("[data-plot]").boundingBox();
  const [first, last] = [race.page.score.pilots[seat - 1].passes[0], race.page.score.pilots[seat - 1].passes.at(-1)];
  const middle = async (label) => {
    const box = await lane(page, seat).locator(`[data-other-mark='0:${label}'] rect`).boundingBox();
    return box.x + box.width / 2;
  };
  const from = await middle("HS");
  const to = await middle(`L${race.page.score.pilots[seat - 1].passes.length - 1}`);
  return { x: from + ((atMs - first.atMs) / (last.atMs - first.atMs)) * (to - from), y: plot.y + plot.height / 2 };
}

test("one timer is worked on at a time: chosen by its button, a crossing in a lane, or a number key", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const { race } = await open(page);
  await expect(timer(page, "Start/finish")).toHaveAttribute("aria-pressed", "true");
  await expect(lane(page, 1).locator("[data-flag='L1']")).toBeVisible();
  await expect(lane(page, 1).locator("[data-other-mark='1:S1']").first()).toBeVisible();
  await expect(lane(page, 1).locator("[data-other-line]")).toHaveCount(2);

  await lane(page, 1).locator("[data-other-mark='2:S2']").first().click();
  await expect(timer(page, "Split 2")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Changes on Split 2 alter only sector times.")).toBeVisible();
  await expect(page.getByText("Split 2 on lap 1 at")).toBeVisible();
  const { seconds } = race.page.sectors.find(({ pilotId, lap }) => pilotId === 100 && lap === 1);
  const shown = page.getByLabel("Lap 1's sectors").locator("dd");
  await expect(shown).toHaveText(seconds.map((value) => value.toFixed(2)));
  await expect(lane(page, 1)).toContainText(seconds[1].toFixed(2));
  await shoot(page, "race-control/split-chosen-1280");

  await page.keyboard.press("1");
  await expect(timer(page, "Start/finish")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Split 2 on lap 1 at")).toHaveCount(0);
  await lane(page, 1).locator("[data-flag='L1']").click();
  await expect(shown).toHaveText(seconds.map((value) => value.toFixed(2)));
  expect(errors).toEqual([]);
});

test("a split's crossing is taken away, dragged and nudged as a lap is, and the change says which split", async ({ page }) => {
  const { race, sent } = await open(page);
  const pass = passOf(race, 1, 2, 2);
  await timer(page, "Split 1").click();
  const flag = lane(page, 2).locator("[data-flag='S1']").nth(1);
  await flag.click();
  await page.keyboard.press("Delete");
  await expect.poll(() => sent).toEqual([{ ops: [{ op: "stop", crossingId: pass.crossingId, split: 1 }] }]);

  await page.keyboard.press("n");
  const box = await flag.locator("rect").first().boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + 8);
  await page.mouse.down();
  // Far past the end of its lap, which holds it.
  await page.mouse.move(box.x + 200, box.y + 8, { steps: 6 });
  await page.mouse.move(box.x + 900, box.y + 8, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => sent.length).toBe(2);
  const [stop, add] = sent[1].ops;
  expect([stop.split, add.split, add.op, add.pilotId, add.how]).toEqual([1, 1, "add-lap", 101, "hand"]);
  expect(add.atMs).toBeGreaterThan(pass.atMs);
  expect(add.atMs, "still before the lap's second split").toBeLessThan(passOf(race, 2, 2, 2).atMs);

  await flag.click();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => sent.length).toBe(3);
  expect(sent[2].ops[1]).toMatchObject({ op: "add-lap", split: 1, atMs: expect.any(Number) });
});

test("a pass a split timer missed is put back at the top of its signal, and one placed on a lap that has one moves it", async ({ page }) => {
  const { race, sent } = await open(page, { skipped: { split: 2, seat: 1, lap: 2 } });
  const [holeshot, , , last] = race.page.score.pilots[1].passes;
  expect(last.atMs).toBeGreaterThan(holeshot.atMs);
  await timer(page, "Split 2").click();
  const [, from, to] = race.page.score.pilots[1].passes;
  const missedAtMs = Math.round(from.atMs + (to.atMs - from.atMs) * SPLITS[1].share);
  const missed = await placeOf(page, race, 2, missedAtMs);
  await page.mouse.dblclick(missed.x + 2, missed.y);
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].ops).toHaveLength(1);
  expect(sent[0].ops[0]).toMatchObject({ op: "add-lap", split: 2, pilotId: 101, how: "peak" });
  expect(Math.abs(sent[0].ops[0].atMs - missedAtMs)).toBeLessThan(30);

  await page.keyboard.press("n");
  const taken = passOf(race, 2, 1, 2);
  const beside = await placeOf(page, race, 1, taken.atMs + 3000);
  await page.mouse.dblclick(beside.x, beside.y);
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].ops.map(({ op, split }) => [op, split])).toEqual([["stop", 2], ["add-lap", 2]]);

  const before = await placeOf(page, race, 1, passOf(race, 1, 1, 2).atMs - 2000);
  await page.mouse.dblclick(before.x, before.y);
  await expect(page.getByRole("alert").filter({ hasText: "out of order" })).toBeVisible();
  expect(sent).toHaveLength(2);
});

test("a threshold is sent for the timer worked on, in its own scale, and one that sets its own has none to send", async ({ page }) => {
  const { race, sent } = await open(page);
  const threshold = page.getByRole("button", { name: /^KPV's threshold/ });
  await threshold.click();
  await timer(page, "Split 1").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const { defaultThreshold } = race.page.customThresholds.find(({ split, pilotId }) => split === 1 && pilotId === 100);
  await threshold.click();
  await page.getByRole("button", { name: "Raise" }).click();
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect.poll(() => sent).toEqual([{ kind: "threshold", split: 1, pilotId: 100, value: defaultThreshold + race.page.race.splits[0].levels.threshold.step }]);
  await timer(page, "Split 2").click();
  await expect(lane(page, 1)).toContainText("auto");
  await threshold.click();
  await expect(page.getByRole("dialog")).toContainText("NaeTime sets its own thresholds. To set them yourself, choose Manual on the Timing page.");
  await expect(page.getByRole("dialog").getByRole("button", { name: "Send" })).toHaveCount(0);
});

test("the other timers' lines can be left out, and their labels go when they would crowd", async ({ page }) => {
  await open(page, { count: 2, racedMs: 600_000, state: "ended", rules: { laps: null, timeLimitMs: 600_000, windowMs: 30_000, minLapMs: 3000 } });
  const marks = lane(page, 1).locator("[data-other-mark]");
  await expect(marks.locator("text")).toHaveCount(0);
  await expect.poll(() => marks.count()).toBeGreaterThan(20);
  for (let step = 0; step < 8; step += 1) await page.getByRole("button", { name: "Zoom in" }).click();
  await expect(marks.locator("text").first()).toBeVisible();
  await page.getByRole("button", { name: "Other timers: lines" }).click();
  await expect(page.locator("[data-other-line]")).toHaveCount(0);
  await expect(marks.first()).toBeVisible();
  await shoot(page, "race-control/split-marks-1280");
});

test("with one timer the timeline is as it was, and the table has the laps whichever timer was chosen", async ({ page }) => {
  await openRaceControl(page, { count: 2 });
  await expect(page.getByRole("group", { name: "The timer to work on" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Other timers/ })).toHaveCount(0);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await open(page);
  await timer(page, "Split 1").click();
  await lane(page, 1).locator("[data-flag='S1']").first().click();
  await page.getByRole("button", { name: "Table" }).click();
  await expect(page.getByText("Split 1 on lap 1 at")).toHaveCount(0);
  await page.getByRole("button", { name: "Timeline", exact: true }).click();
  await expect(timer(page, "Split 1")).toHaveAttribute("aria-pressed", "true");
});
