const fs = require("node:fs");
const path = require("node:path");
const { progressSummary, readinessSummary } = require("./readiness");
const { readSettings, readTiming } = require("../../server/services/settings");
const { answerCustomThresholds, answerProfiles, answerYourTimers } = require("./timingPage");
const { MEASURE_MS } = require("../../server/services/timing/timerSetup");
const { STARTER_LOOK } = require("../../server/shared/looks.mjs");

// Lets a test open an admin page, which needs a sign-in (docs/design/logins.md), without a
// password: the dev server the tests attach to has its own, which they can't know. Answers the
// page's session check as a signed-in admin, and the admin-only reads the tested pages make:
// the server's computer at one address on the network, GET /api/settings with this computer's own settings and an event
// with no timing chosen yet, race control's timers as none and no other event's to use, the one profile with no custom thresholds, the Dashboard's readiness and progress with the
// fixture's, no feed names to match (the navigation's count), the active event's overlay CSS and
// logos as none, its track as not drawn and no other to choose, no newer Lapstream known, and its lights' look as the one an event starts with, with no lights; and every headshot as the app's transparent
// placeholder, as a pilot without one would log a 404. Anything else admin-only is still refused,
// and the refusal logs a console error, so a page that needs one more fails its test until it is
// answered here. A test's own route for one of these, added after, wins.
async function signInAsAdmin(page) {
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({ json: { data: { signedIn: { name: "E2E", level: "admin" }, setupRequired: false }, error: null } })
  );
  await page.route("**/api/network-addresses", (route) => route.fulfill({ json: { data: ["192.0.2.10"], error: null } }));
  await page.route("**/api/readiness", (route) => route.fulfill({ json: { data: readinessSummary(), error: null } }));
  await page.route("**/api/event-progress", (route) => route.fulfill({ json: { data: progressSummary(), error: null } }));
  await page.route(
    (url) => url.pathname === "/api/pilot-aliases" && url.searchParams.get("needsReview") === "true",
    (route) => route.fulfill({ json: { data: [], error: null } })
  );
  const placeholder = fs.readFileSync(path.join(__dirname, "../../frontend/public/assets/pilot-placeholder.svg"));
  await page.route("**/media/headshot*", (route) => route.fulfill({ contentType: "image/svg+xml", body: placeholder }));
  await page.route("**/api/events/*/track", (route) =>
    route.request().method() === "GET" ? route.fulfill({ json: { data: { course: [], obstacles: [], loneTimingPoints: [], points: [], aspect: null, layout: false, timedPoints: [] }, error: null } }) : route.continue()
  );
  await page.route("**/api/tracks", (route) => route.fulfill({ json: { data: [], error: null } }));
  await page.route("**/api/lights?event=*", (route) => route.fulfill({ json: { data: { lights: [], moment: "idle", shown: null }, error: null } }));
  await page.route("**/api/events/*/look", (route) =>
    route.request().method() === "GET" ? route.fulfill({ json: { data: STARTER_LOOK, error: null } }) : route.continue()
  );
  await page.route("**/api/events/*/overlay-css", (route) =>
    route.request().method() === "GET" ? route.fulfill({ json: { data: { css: "" }, error: null } }) : route.continue()
  );
  await page.route("**/api/events/*/branding", (route) => route.fulfill({ json: { data: { logo: null, sponsors: [] }, error: null } }));
  await page.route("**/api/settings", (route) =>
    route.request().method() === "GET" ? route.fulfill({ json: { data: { ...readSettings(), ...readTiming(null), eventId: 1 }, error: null } }) : route.continue()
  );
  await page.route("**/api/latest-release", (route) => route.fulfill({ json: { data: null, error: null } }));
  await answerYourTimers(page);
  await answerProfiles(page);
  await answerCustomThresholds(page);
  await page.route("**/api/race-control/timers", (route) => route.fulfill({ json: { data: { timers: [], measureMs: MEASURE_MS }, error: null } }));
  await page.route("**/api/race-control/timers/other-events", (route) => route.fulfill({ json: { data: [], error: null } }));
}

module.exports = { signInAsAdmin };
