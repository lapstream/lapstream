// Every shipped theme's colours, resolved in the browser and checked for contrast: text 4.5:1
// on every surface, and a mark whose colour is the message 3:1 on a panel (WCAG's figures
// for text and for graphics). The derived tokens are color-mix()es of a theme's own, so
// only a browser can say what a theme's surfaces and dimmer text come to.
//
// The default theme is tokens.css alone; the others are frontend/styles/overlays/themes/,
// each chosen by `data-overlay-theme` on the root, as an event's theme is.
const fs = require("node:fs");
const path = require("node:path");
const { test, expect } = require("@playwright/test");

const THEME_DIRECTORY = path.resolve(__dirname, "../frontend/styles/overlays/themes");
const THEMES = [
  "default",
  ...fs
    .readdirSync(THEME_DIRECTORY)
    .filter((file) => file.endsWith(".css"))
    .map((file) => file.slice(0, -".css".length)),
];

const SURFACES = ["ground", "surface-1", "surface-2", "surface-3"];
// Drawn as text on any surface.
const TEXT = ["text", "text-muted", "text-dim", "accent", "positive", "warning", "danger", "state-staging", "state-finished"];
// Text on a fill: [text, fill].
const ON_FILLS = [
  ["text", "position-background"],
  ["text", "position-leader-background"],
  ["text", "timing-tower-leader-background"],
  ["text", "empty-background"],
  ["text-inverse", "accent"],
  ["penalty-text", "penalty"],
  ["penalty-text", "penalty-pending"],
  ["personal-best-text", "personal-best-background"],
  ["record-text", "record-background"],
  ["regular-text", "regular-background"],
];
// Marks read by colour alone, against the surfaces a graphic draws them on. Not the regular
// result, which says nothing a viewer must notice, nor the channel colours, which follow
// Betaflight's LED colours in every theme and are validated as their own set.
const MARK_SURFACES = ["surface-1", "surface-2"];
const MARKS = [
  "accent",
  "positive",
  "warning",
  "danger",
  "personal-best-background",
  "record-background",
  ...["c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8", "none"].map((group) => `pace-group-${group}`),
];
// Team colours a theme's lightness range must make readable, at either end of it: the
// darkest and lightest greys, and the saturated hues hardest to lift or darken (pure blue
// is the darkest for its lightness, pure green the brightest). Probed as
// `team:<colour>`, through `.overlay-identity`, on every surface a tile or row can sit on.
const TEAM_COLOURS = ["#000000", "#0b1a4a", "#0000ff", "#00ff00", "#ffff00", "#ffe4e1", "#ffffff"].map((hex) => `team:${hex}`);

// Relative luminance of an 8-bit sRGB colour.
function luminance([r, g, b]) {
  const linear = (c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrast(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

const label = (name) => (name.startsWith("team:") ? `team colour ${name.slice(5)}` : `--overlay-${name}`);

// Each named token as the RGBA it paints, on an `.overlay-root` of the test's own in `theme`,
// and each `team:<colour>` as `.overlay-identity` draws it. A canvas does the conversion, since
// a mixed colour comes back from getComputedStyle as oklab().
async function resolveTokens(page, theme, names) {
  return page.evaluate(([theme, names]) => {
    const root = document.createElement("div");
    root.className = "overlay-root";
    root.dataset.overlayTheme = theme;
    const probe = document.createElement("div");
    root.append(probe);
    document.body.append(root);
    const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    const out = {};
    for (const name of names) {
      const team = name.startsWith("team:") ? name.slice(5) : null;
      probe.className = team ? "overlay-identity" : "";
      probe.style.setProperty("--team-color", team);
      probe.style.color = team ? "var(--identity-color)" : `var(--overlay-${name})`;
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = getComputedStyle(probe).color;
      context.fillRect(0, 0, 1, 1);
      out[name] = [...context.getImageData(0, 0, 1, 1).data];
    }
    root.remove();
    return out;
  }, [theme, names]);
}

async function openOverlay(page) {
  await page.route(/:3001\/|\/api\//, (route) => route.fulfill({ status: 404, body: "" }));
  await page.goto("/overlay/solo/session-title?bg=0");
  await expect
    .poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--overlay-panel").trim()))
    .not.toBe("");
}

// Every pair below `minimum`, as lines for the assertion's message.
function failures(colours, pairs, minimum) {
  const out = [];
  for (const [foreground, background] of pairs) {
    for (const name of [foreground, background]) {
      if (colours[name][3] !== 255) out.push(`${label(name)} is not opaque, so its contrast can't be known`);
    }
    const ratio = contrast(colours[foreground], colours[background]);
    if (ratio < minimum) out.push(`${label(foreground)} on ${label(background)}: ${ratio.toFixed(2)}:1`);
  }
  return [...new Set(out)];
}

const pairsOf = (foregrounds, backgrounds) => foregrounds.flatMap((f) => backgrounds.map((b) => [f, b]));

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
  test(`${theme} theme: text clears 4.5:1 on every surface and fill`, async ({ page }) => {
    await openOverlay(page);
    const pairs = [...pairsOf(TEXT, SURFACES), ...ON_FILLS];
    const colours = await resolveTokens(page, theme, [...new Set(pairs.flat())]);
    expect(failures(colours, pairs, 4.5)).toEqual([]);
  });

  test(`${theme} theme: marks clear 3:1 on a panel, and team colours on every surface`, async ({ page }) => {
    await openOverlay(page);
    const pairs = [...pairsOf(MARKS, MARK_SURFACES), ...pairsOf(TEAM_COLOURS, SURFACES)];
    const colours = await resolveTokens(page, theme, [...new Set(pairs.flat())]);
    expect(failures(colours, pairs, 3)).toEqual([]);
  });
}
