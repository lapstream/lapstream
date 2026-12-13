const fs = require("node:fs");
const path = require("node:path");
const { buildFeedFrame } = require("./buildFeedFrame");
const { progressSummary, readinessSummary } = require("./readiness");
const { readSettings } = require("../../server/services/settings");
const { timersOnCourse } = require("../../server/services/timing/timers");
const { MEASURE_MS } = require("../../server/services/timing/timerSetup");

// Lets a test open an admin page, which needs a sign-in (docs/design/logins.md), without a
// password: the dev server the tests attach to has its own, which they can't know. Answers the
// page's session check as a signed-in admin, and the admin-only reads the tested pages make:
// /api/feed with the fixture frame, GET /api/settings with the server's own settings (source
// stopped) and race control's timers from them, the Dashboard's readiness and progress with the
// fixture's, no feed names to match (the navigation's count), the active event's overlay CSS and
// logos as none and its track as untraced; and every headshot as the app's transparent
// placeholder, as a pilot without one would log a 404. Anything else admin-only is still refused,
// and the refusal logs a console error, so a page that needs one more fails its test until it is
// answered here. A test's own route for one of these, added after, wins.
async function signInAsAdmin(page) {
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({ json: { data: { signedIn: { name: "E2E", level: "admin" }, setupRequired: false }, error: null } })
  );
  const { normalized } = buildFeedFrame();
  await page.route("**/api/feed", (route) => route.fulfill({ json: { data: normalized, error: null } }));
  await page.route("**/api/readiness", (route) => route.fulfill({ json: { data: readinessSummary(), error: null } }));
  await page.route("**/api/event-progress", (route) => route.fulfill({ json: { data: progressSummary(), error: null } }));
  await page.route(
    (url) => url.pathname === "/api/pilot-aliases" && url.searchParams.get("needsReview") === "true",
    (route) => route.fulfill({ json: { data: [], error: null } })
  );
  const placeholder = fs.readFileSync(path.join(__dirname, "../../frontend/public/assets/pilot-placeholder.svg"));
  await page.route("**/media/headshot*", (route) => route.fulfill({ contentType: "image/svg+xml", body: placeholder }));
  await page.route("**/api/events/*/track", (route) =>
    route.request().method() === "GET" ? route.fulfill({ json: { data: { points: [], sectorTimers: [], aspect: null, layout: false }, error: null } }) : route.continue()
  );
  await page.route("**/api/events/*/overlay-css", (route) =>
    route.request().method() === "GET" ? route.fulfill({ json: { data: { css: "" }, error: null } }) : route.continue()
  );
  await page.route("**/api/events/*/branding", (route) => route.fulfill({ json: { data: { logo: null, sponsors: [] }, error: null } }));
  await page.route("**/api/settings", (route) =>
    route.request().method() === "GET" ? route.fulfill({ json: { data: readSettings(), error: null } }) : route.continue()
  );
  await page.route("**/api/race-control/timers", (route) => {
    const { raceControlTimers, raceControlTimerSetups } = readSettings();
    route.fulfill({ json: { data: { timers: timersOnCourse(raceControlTimers, (key) => raceControlTimerSetups[key] ?? null), measureMs: MEASURE_MS }, error: null } });
  });
}

module.exports = { signInAsAdmin };
