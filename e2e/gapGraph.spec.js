// The gap graph: each entrant's gap to the leader against lap, a name at each line's end.
//
// Fed real races through the server's own gap function (fixtures/headsUpFrame.js). What is
// worth pinning is that it stays readable: a name on another name reads as neither, a name
// off the canvas is a pilot nobody can identify, and a crasher who is clipped must still be
// named, with how far back they are.
const { test, expect } = require("@playwright/test");
const { box, hits } = require("./fixtures/boxes");
const { buildFeedFrame } = require("./fixtures/buildFeedFrame");
const { buildHeadsUpFrame } = require("./fixtures/headsUpFrame");
const { openOnFrame } = require("./fixtures/openOverlay");
const { shoot } = require("./fixtures/shoot");

async function open(page, frame, shot) {
  await openOnFrame(page, "/overlay/solo/gap-graph", frame, ".gap-graph__plot");
  await shoot(page, `gap-graph-${shot}`);
}

// The names, the plot and the zero line, in page coordinates.
async function layout(page) {
  const names = [];
  for (const label of await page.locator(".gap-graph__label").all()) {
    names.push({ text: await label.textContent(), ...(await box(label)) });
  }
  return {
    names,
    lines: await page.locator(".gap-graph__plot g").count(),
    plot: await box(page.locator(".gap-graph__plot")),
    zero: await box(page.locator(".gap-graph__zero")),
  };
}

// Every name apart from every other, and on the canvas.
function expectReadable({ names }) {
  const clashes = [];
  names.forEach((a, i) => names.slice(i + 1).forEach((b) => hits(a, b) && clashes.push(`${a.text}/${b.text}`)));
  expect(clashes).toEqual([]);
  names.forEach((name) => {
    expect(name.left).toBeGreaterThanOrEqual(0);
    expect(name.right).toBeLessThanOrEqual(1920);
  });
}

test("names every entrant of a bracket, the crasher pinned above the scale", async ({ page }) => {
  await open(page, buildHeadsUpFrame({ race: "bracket" }), "bracket");
  const shown = await layout(page);
  expect(shown.lines).toBe(4);
  expect(shown.names.map((n) => n.text)).toEqual(["KING ROBBO", "NINE_LIVES", "FPV_MIKEY▲ +88.0", "THECOOK"]);
  expectReadable(shown);

  // Zero at the foot: the winner, at 0, is named at the bottom of the plot and the crasher
  // at the top.
  expect(shown.zero.top).toBeGreaterThan(shown.plot.bottom - 20);
  const [winner, , crasher] = shown.names;
  expect(winner.bottom).toBeGreaterThan(shown.plot.bottom - 40);
  expect(crasher.top).toBeLessThan(shown.plot.top + 40);
  await expect(page.locator(".gap-graph__foot")).toContainText("more than");
});

test("draws a relay mid-race without clipping anyone", async ({ page }) => {
  await open(page, buildHeadsUpFrame({ race: "relay", atMs: 700_000 }), "relay-mid");
  const shown = await layout(page);
  expect(shown.lines).toBe(4);
  expectReadable(shown);
  expect(shown.names.some((n) => n.text.includes("▲"))).toBe(false);
  await expect(page.locator(".gap-graph__line--pinned")).toHaveCount(0);
});

test("names a relay's finish apart, three teams ending level", async ({ page }) => {
  await open(page, buildHeadsUpFrame({ race: "relay" }), "relay-end");
  expectReadable(await layout(page));
});

test("plots sector timers, with a dot only at each lap line", async ({ page }) => {
  const frame = buildHeadsUpFrame({ race: "bracket", sectors: true, atMs: 50_000 });
  await open(page, frame, "sectors");
  // 50s in, every lap line anyone has crossed is on the scale.
  const lapLines = Object.values(frame.normalized.derived.gapHistory.byPilot)
    .flat()
    .filter((p) => p.point === 3);
  await expect(page.locator(".gap-graph__dot")).toHaveCount(lapLines.length);
  await expect(page.locator(".gap-graph__foot")).toContainText("timing point");
  expectReadable(await layout(page));
});

test("says it is for heads-up races in qualifying", async ({ page }) => {
  await open(page, buildFeedFrame(), "qualifying");
  await expect(page.locator(".gap-graph__notice")).toHaveText("Heads-up races only");
  await expect(page.locator(".gap-graph__line")).toHaveCount(0);
});
