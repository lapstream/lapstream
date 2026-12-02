// Every shipped theme's colours, resolved in the browser and checked against the overlays'
// contrast rules (frontend/lib/overlayContrast.js). The derived tokens are color-mix()es of a
// theme's own, so only a browser can say what a theme's surfaces and dimmer text come to.
//
// The default theme is tokens.css alone; the others are frontend/styles/overlays/themes/,
// each chosen by `data-overlay-theme` on the root, as an event's theme is.
const fs = require("node:fs");
const path = require("node:path");
const { test, expect } = require("@playwright/test");
const { CONTRAST_NAMES, contrastFailures, contrastLabel, resolveColours } = require("../frontend/lib/overlayContrast.js");

const THEME_DIRECTORY = path.resolve(__dirname, "../frontend/styles/overlays/themes");
const THEMES = [
  "default",
  ...fs
    .readdirSync(THEME_DIRECTORY)
    .filter((file) => file.endsWith(".css"))
    .map((file) => file.slice(0, -".css".length)),
];

// Each name's RGBA on an `.overlay-root` of the test's own in `theme`, by the resolver the theme
// customiser uses, its source handed to the page.
async function resolveTokens(page, theme, names) {
  return page.evaluate(
    ([theme, names, resolver]) => {
      const root = document.createElement("div");
      root.className = "overlay-root";
      root.dataset.overlayTheme = theme;
      document.body.append(root);
      const out = new Function(`return (${resolver})`)()(root, names);
      root.remove();
      return out;
    },
    [theme, names, resolveColours.toString()]
  );
}

// An overlay page with no feed: an event's picked values on the live feed would land on the
// test's own `.overlay-root` too.
async function openOverlay(page) {
  await page.route(/:3001\/|\/api\//, (route) => route.fulfill({ status: 404, body: "" }));
  await page.routeWebSocket(/^ws:\/\//, () => {});
  await page.goto("/overlay/solo/session-title?bg=0");
  // The canvas, not a token: the admin's theme customiser loads the tokens too, so they can be
  // there before the overlays' stylesheet, whose `.overlay-identity` the team colours need.
  await page.waitForSelector(".overlay-root");
}

// The failures as lines for the assertion's message.
const describe = (failures) =>
  failures.map(({ foreground, background, ratio }) =>
    ratio === null ? `${contrastLabel(foreground)} or ${contrastLabel(background)} is not opaque` : `${contrastLabel(foreground)} on ${contrastLabel(background)}: ${ratio.toFixed(2)}:1`
  );

for (const theme of THEMES.filter((name) => name !== "default")) {
  // A sheet in themes/ but not imported by styles/overlays.css would leave the checks below
  // testing the default under another name.
  test(`${theme} theme is bundled with the overlays`, async ({ page }) => {
    await openOverlay(page);
    const { ground } = await resolveTokens(page, theme, ["ground"]);
    const { ground: defaultGround } = await resolveTokens(page, "default", ["ground"]);
    expect(ground).not.toEqual(defaultGround);
  });
}

for (const theme of THEMES) {
  test(`${theme} theme: text clears 4.5:1 and marks 3:1, on every surface they are drawn on`, async ({ page }) => {
    await openOverlay(page);
    const colours = await resolveTokens(page, theme, CONTRAST_NAMES);
    expect(describe(contrastFailures(colours))).toEqual([]);
  });
}
