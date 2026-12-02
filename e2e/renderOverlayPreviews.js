// Renders the preview images on the Broadcast page's launchers, into
// frontend/public/img/overlay-previews/<launcher key>.jpg. Run it after changing how an overlay
// looks, or adding one, with the dev server up:
//
//   npm run overlay:previews               every one
//   npm run overlay:previews -- quad tower  just these launchers
//
// Drawn from the same fixture frames as the geometry specs. The API is answered 404, so nothing
// comes from or goes to the database the dev server runs on. Not a spec: nothing should fail
// when a picture goes out of date.
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("@playwright/test");
const { buildFeedFrame } = require("./fixtures/buildFeedFrame");
const { buildHeadsUpFrame } = require("./fixtures/headsUpFrame");
const { judgedFrame } = require("./fixtures/judgedFrame");
const { openOnFrame } = require("./fixtures/openOverlay");
const { computeSectorRecords } = require("../server/services/raceDeltas");

const OUT_DIR = path.resolve(__dirname, "../frontend/public/img/overlay-previews");
const BASE_URL = "http://localhost:3000";
const CANVAS = { width: 1920, height: 1080 };
// Twice the size the page shows them, for a high-resolution screen.
const PREVIEW = { width: 320, height: 180 };
// Long enough for the entry animations to finish.
const SETTLE_MS = 1200;
// Space kept around a cropped graphic.
const CROP_MARGIN = 24;

const TEAMS = {
  members: [
    [2, 5, 16, 24],
    [1, 12, 18, 25],
    [3, 9, 22],
    [4, 11, 20, 27],
  ],
};
const BRACKET = { settings: { bracket: "multigp16" }, size: 16, races: 9 };
// Far enough into a long race that the pilots are spread along the rails.
const MID_RACE = { raceLaps: 6, lapsFlown: 2 };

const feed = (options) => () => buildFeedFrame(options);

// The usual frame, with a record in every sector: the fixture's race has no sector timers.
function sectorFrame() {
  const frame = buildFeedFrame();
  const [a, b] = frame.normalized.pilots.map((p) => p.id);
  const lap = (...splits) => [{ idx: 1, sectors: splits.map((ms, k) => ({ idx: k + 1, sectorTimeMs: ms })) }];
  frame.normalized.derived.sectorRecords = computeSectorRecords({
    pilotIds: [a, b],
    lapsByPilot: { [a]: lap(5200, 6000, 4000), [b]: lap(5300, 6100, 4100) },
  });
  return frame;
}

// Each launcher's picture: the page it is drawn from and the frame that gives it something to
// show. A graphic too small to tell apart on the whole canvas is framed alone: `crop` around
// its own element, or `clip` to part of it where all of it would be too small to read (a band
// the width of the canvas). Either way without the show's chrome, whose edge would show.
const PREVIEWS = [
  { key: "battle", route: "/overlay/solo/battle", crop: true },
  { key: "bracket", route: "/overlay/solo/bracket", frame: feed({ bracket: BRACKET }) },
  { key: "commentaryTicker", route: "/overlay/solo/commentary-ticker?clear=0", clip: { x: 0, y: 880, width: 900, height: 200 } },
  { key: "fastestLap", route: "/overlay/solo/fastest-lap", crop: true },
  { key: "fastestLaps", route: "/overlay/solo/fastest-laps", crop: true },
  { key: "formChart", route: "/overlay/solo/form-chart" },
  { key: "gapGraph", route: "/overlay/solo/gap-graph", frame: () => buildHeadsUpFrame({ race: "bracket" }) },
  { key: "heatLineup", route: "/overlay/solo/heat-lineup" },
  { key: "leaderboard", route: "/overlay/solo/leaderboard" },
  { key: "nextHeatLineup", route: "/overlay/solo/next-heat-lineup" },
  { key: "paceCards", route: "/overlay/solo/pace-cards", clip: { x: 12, y: 887, width: 482, height: 157 } },
  { key: "paceSpread", route: "/overlay/solo/pace-spread" },
  { key: "penalties", route: "/overlay/solo/penalties", frame: () => judgedFrame().frame },
  { key: "pilotGrid4", route: "/overlay/pilot-grid-4" },
  { key: "pilotGrid6", route: "/overlay/pilot-grid-6" },
  { key: "quad", route: "/overlay/quad" },
  { key: "raceProgress", route: "/overlay/solo/track-bar", frame: feed(MID_RACE), clip: { x: 960, y: 0, width: 960, height: 210 } },
  { key: "raceRecap", route: "/overlay/solo/race-recap" },
  { key: "raceStatus", route: "/overlay/solo/race-status", crop: true },
  { key: "sectorRecords", route: "/overlay/solo/sector-records", frame: sectorFrame, crop: true },
  { key: "sessionTitle", route: "/overlay/solo/session-title", clip: { x: 0, y: 450, width: 640, height: 180 } },
  { key: "teamStandings", route: "/overlay/solo/team-standings", frame: feed({ teams: TEAMS }) },
  { key: "teamStandingsCard", route: "/overlay/solo/team-standings-card", frame: feed({ teams: TEAMS }), crop: true },
  { key: "tower", route: "/overlay/solo/timing-tower", clip: { x: 0, y: 130, width: 700, height: 394 } },
  { key: "trackLanes", route: "/overlay/solo/track-lanes", frame: feed(MID_RACE), clip: { x: 960, y: 0, width: 960, height: 237 } },
  { key: "trackMap", route: "/overlay/solo/track-map" },
];

// The area of the canvas a preview shows: the graphic and a margin, or the whole canvas.
async function clipFor(page, { crop, clip }) {
  if (clip) return clip;
  if (!crop) return { x: 0, y: 0, ...CANVAS };
  const box = await page.locator(".overlay-solo > *").first().boundingBox();
  const x = Math.max(0, box.x - CROP_MARGIN);
  const y = Math.max(0, box.y - CROP_MARGIN);
  return {
    x,
    y,
    width: Math.min(CANVAS.width - x, box.width + 2 * CROP_MARGIN),
    height: Math.min(CANVAS.height - y, box.height + 2 * CROP_MARGIN),
  };
}

// A picture scaled to fit the preview, centred on the graphics' dark ground, as a JPEG.
async function shrink(page, png, file) {
  await page.setViewportSize(PREVIEW);
  await page.setContent(
    `<body style="margin:0;background:#1b1b1b"><img style="display:block;width:100vw;height:100vh;object-fit:contain" src="data:image/png;base64,${png.toString("base64")}"></body>`
  );
  await page.locator("img").evaluate((img) => img.decode());
  await page.screenshot({ path: file, type: "jpeg", quality: 82 });
}

// Draws one launcher's preview.
async function render(browser, entry) {
  const context = await browser.newContext({ viewport: CANVAS, baseURL: BASE_URL });
  const page = await context.newPage();
  await page.route(/:3001\/|\/api\//, (route) => route.fulfill({ status: 404, body: "" }));
  const frame = (entry.frame || feed())();
  const framedAlone = entry.crop || entry.clip;
  const route = `${entry.route}${entry.route.includes("?") ? "&" : "?"}bg=0&live=0${framedAlone ? "&chrome=0" : ""}`;
  await openOnFrame(page, route, frame, null, SETTLE_MS);
  const png = await page.screenshot({ clip: await clipFor(page, entry), animations: "disabled", caret: "hide" });
  await shrink(page, png, path.join(OUT_DIR, `${entry.key}.jpg`));
  await context.close();
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const browser = await chromium.launch();
  try {
    const keys = process.argv.slice(2);
    for (const entry of PREVIEWS.filter(({ key }) => !keys.length || keys.includes(key))) {
      await render(browser, entry);
      console.log(`${entry.key}.jpg`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
