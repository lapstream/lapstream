// The event logo and sponsors the fixture feed carries (buildFeedFrame.js), drawn from the demo's
// logos (server/assets/demo-logos), and the route that answers their images from those
// files, so the overlays draw them without the dev server's database.
const fs = require("node:fs");
const path = require("node:path");
const { pngSize } = require("../../server/routes/imageFiles");

const DEMO = path.resolve(__dirname, "../../server/assets/demo-logos");
const { logo, sponsors } = JSON.parse(fs.readFileSync(path.join(DEMO, "logos.json"), "utf8"));
const png = (file) => fs.readFileSync(path.join(DEMO, file));

// The feed's `{ src, alt, w, h }` for a demo file, with its natural size read from it.
function entry(kind, id, { file, name }) {
  const { width, height } = pngSize(png(file));
  return { src: `/media/${kind}?id=${id}`, alt: name, w: width, h: height };
}

// Eight sponsors, the demo's four twice over: the most the six-pilot grid's row is sized for, so
// the overlays' geometry checks measure the tightest row.
const SPONSOR_COUNT = 8;
const sponsorFile = (id) => sponsors[(id - 1) % sponsors.length];

const FIXTURE_LOGO = entry("eventLogo", 1, logo);
const FIXTURE_SPONSORS = Array.from({ length: SPONSOR_COUNT }, (_, idx) => entry("sponsorLogo", idx + 1, sponsorFile(idx + 1)));

// Answers the overlays' requests for the fixture's logos from the demo's files.
async function routeLogos(page) {
  await page.route(/\/media\/eventLogo\?/, (route) => route.fulfill({ contentType: "image/png", body: png(logo.file) }));
  await page.route(/\/media\/sponsorLogo\?/, (route) => {
    const id = Number(new URL(route.request().url()).searchParams.get("id"));
    route.fulfill({ contentType: "image/png", body: png(sponsorFile(id).file) });
  });
}

module.exports = { FIXTURE_LOGO, FIXTURE_SPONSORS, routeLogos };
