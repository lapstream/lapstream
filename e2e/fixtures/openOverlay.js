const { routeLogos } = require("./logos");

// Opens an overlay and waits for it to settle.
//
// The websocket delivers the first frame well after the page reports itself loaded, so a
// check that runs on load alone measures the placeholder state instead of the real one.
// Waiting on a selector, then until it stops moving, covers both the connect and the entry
// animations.
async function openOverlay(page, route, readySelector) {
  await page.goto(route);
  await page.waitForSelector(readySelector, { timeout: 15_000 });
  await settle(page, readySelector);
}

// Waits until the elements matching `selector` have stopped moving: their boxes unchanged for
// a run of frames, with no finite Web Animation still playing. framer-motion moves boxes from
// requestAnimationFrame, which getAnimations() cannot see, so the boxes are compared too.
// Gives up quietly after `maxMs`, the fixed pause this replaced: a graphic that never stops
// moving (a race clock, the track markers) is measured as it was before.
async function settle(page, selector, { maxMs = 1500 } = {}) {
  await page.evaluate(
    ({ selector, maxMs }) =>
      new Promise((resolve) => {
        const STILL_FRAMES = 6;
        const started = performance.now();
        let last = "";
        let still = 0;
        const tick = () => {
          const boxes = [...document.querySelectorAll(selector)]
            .map((el) => {
              const r = el.getBoundingClientRect();
              return `${r.x},${r.y},${r.width},${r.height}`;
            })
            .join("|");
          const playing = document
            .getAnimations()
            .some((a) => a.playState === "running" && a.effect?.getComputedTiming().endTime !== Infinity);
          still = boxes === last && !playing ? still + 1 : 0;
          last = boxes;
          if (still >= STILL_FRAMES || performance.now() - started > maxMs) resolve();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    { selector, maxMs }
  );
}

// Paints the dark backdrop the overlays are checked against when `?bg=0` makes the page
// transparent, which a screenshot saves as white: white text and marks would vanish on it.
async function darken(page) {
  await page.addStyleTag({ content: "html,body{background:#1b1b1b !important;}" });
}

// Waits for the first frame to reach the page. A widget mounts on a placeholder that matches
// the same selectors as the real thing (`.lineup-card`, `.stat-card`), so waiting on a widget
// selector alone can measure the placeholder under load. The canvas drops "Awaiting data" in
// the same render the frame arrives in; both conditions, as before React mounts neither is there.
async function waitForFrame(page) {
  await page.waitForFunction(
    () => document.querySelector(".overlay-root") && !document.querySelector(".overlay-status"),
    null,
    { timeout: 15_000 }
  );
}

// Answers the page's feed here with `frame`, and where the feed is with it, as a test may answer
// 404 to the rest of the API. Call it after any such route: the last one registered is asked first.
async function answerFeed(page, frame) {
  await page.route("**/api/status", (route) => route.fulfill({ json: { data: { connection: { wsPort: "3001" } }, error: null } }));
  await page.routeWebSocket(/^ws:\/\//, (ws) => ws.send(JSON.stringify(frame)));
}

// Opens an overlay fed one fixture frame on whatever socket it opens (never upstream), waits
// for the frame, then for `readySelector` when given, and for it (or with none, everything on
// the overlay) to settle, and darkens it.
async function openOnFrame(page, route, frame, readySelector, settleMs = 500) {
  await routeLogos(page);
  await answerFeed(page, frame);
  await page.goto(route);
  await waitForFrame(page);
  if (readySelector) await page.waitForSelector(readySelector, { timeout: 15_000 });
  await settle(page, readySelector || ".overlay-root *", { maxMs: settleMs });
  await darken(page);
}

// Passes the live feed through with its event's theme set back to the default and no overlay
// CSS, picked values or scene picture, for a test measuring the shipped layout on whatever the dev server
// runs: an event's theme and picks change the keyline, and with it where the scene sits.
async function liveFeedInDefaultTheme(page) {
  await page.routeWebSocket(/^ws:\/\//, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((message) => server.send(message));
    server.onMessage((message) => {
      const frame = JSON.parse(message);
      const event = frame.normalized?.event;
      if (event) frame.normalized.event = { ...event, id: null, overlayTheme: "default", overlayThemeValues: {}, sceneImage: null };
      ws.send(JSON.stringify(frame));
    });
  });
}

module.exports = { answerFeed, darken, liveFeedInDefaultTheme, openOnFrame, openOverlay, settle, waitForFrame };
