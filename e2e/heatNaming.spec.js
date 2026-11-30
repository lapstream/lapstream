// Every header that names the race on screen -- the title block, the round-heat card and the
// heat line-up board -- names its round and heat the same way. They share one set of helpers
// (frontend/lib/overlayUtils.js), and this is what keeps a header from growing its own rule
// again: the same session must read the same in all three.
//
// The websocket is intercepted and answered with a fixture frame, as in the other specs.
const { test, expect } = require("@playwright/test");
const { buildFeedFrame } = require("./fixtures/buildFeedFrame");
const { openOnFrame } = require("./fixtures/openOverlay");

async function openWithSession(page, route, session, readySelector) {
  const frame = buildFeedFrame();
  frame.normalized.session = { ...frame.normalized.session, programName: "Qualifying", ...session };
  await openOnFrame(page, route, frame, readySelector, 600);
}

// The widget's own line: a solo page also draws the scene frame's title block.
const TITLE_DETAIL = ".overlay-widget--session-title .session-title__detail";

// `name` is the feed's class, set on every case to prove no header falls back to it.
const CASES = [
  {
    label: "a qualifying heat",
    session: { round: 6, heat: 3, information: "Heat 6/6", name: "Pro" },
    phrase: "Heat 6/6",
    identity: "6/6",
  },
  {
    label: "a bracket race",
    session: { round: 13, heat: 1, information: "Bracket (Winners) 1-1", name: "Pro" },
    phrase: "Bracket (Winners) 1-1",
    identity: "Bracket (Winners) 1-1",
  },
  {
    label: "a feed with no heat name",
    session: { round: 6, heat: 902, information: null, name: "Pro" },
    phrase: "Heat 902",
    identity: "902",
  },
];

for (const { label, session, phrase, identity } of CASES) {
  test(`${label} is named the same by the title block, the card and the line-up`, async ({ page }) => {
    await openWithSession(page, "/overlay/solo/session-title", session, TITLE_DETAIL);
    await expect(page.locator(TITLE_DETAIL)).toHaveText(
      `Qualifying - Round ${session.round} - ${phrase} - 3 Laps`
    );

    await openWithSession(page, "/overlay/solo/round-heat", session, ".stat-card--round-heat");
    await expect(page.locator(".stat-card--round-heat .stat-card__headline")).toHaveText(identity);
    await expect(page.locator(".stat-card--round-heat .stat-card__value")).toHaveText(String(session.round));

    await openWithSession(page, "/overlay/solo/heat-lineup", session, ".lineup-card");
    await expect(page.locator(".overlay-board-header__detail")).toHaveText(phrase);
    await expect(page.locator(".lineup-header__round")).toHaveText(`Qualifying - Round ${session.round} - 3 Laps`);
  });
}

// An event is always active unless something has gone wrong; then the title's event line
// drops out like its other lines, rather than showing a made-up name.
test("with no active event the title block has no event line", async ({ page }) => {
  const frame = buildFeedFrame();
  frame.normalized.event = null;
  await page.routeWebSocket(/^ws:\/\//, (ws) => ws.send(JSON.stringify(frame)));
  await page.goto("/overlay/solo/session-title");
  await page.waitForSelector(".session-title__detail", { timeout: 15_000 });
  await expect(page.locator(".session-title__event")).toHaveCount(0);
});
