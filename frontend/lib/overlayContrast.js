// The overlays' contrast rules, shared by the theme contrast test (e2e/themeContrast.spec.js)
// and the theme customiser on the Events page's Branding view, so both hold a theme to the same figures:
// text 4.5:1 on every surface and fill, a mark whose colour is the message 3:1 on a panel
// (WCAG's figures for text and for graphics). Names are tokens without `--overlay-`; a
// `team:<colour>` is that colour as `.overlay-identity` draws it.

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
// is the darkest for its lightness, pure green the brightest).
const TEAM_COLOURS = ["#000000", "#0b1a4a", "#0000ff", "#00ff00", "#ffff00", "#ffe4e1", "#ffffff"].map((hex) => `team:${hex}`);

const pairsOf = (foregrounds, backgrounds) => foregrounds.flatMap((f) => backgrounds.map((b) => [f, b]));

// Each rule: the pairs it checks and the ratio they must reach.
export const CONTRAST_RULES = [
  { minimum: 4.5, pairs: [...pairsOf(TEXT, SURFACES), ...ON_FILLS] },
  { minimum: 3, pairs: [...pairsOf(MARKS, MARK_SURFACES), ...pairsOf(TEAM_COLOURS, SURFACES)] },
];

// Every name a rule mentions, to be resolved to RGBA before checking.
export const CONTRAST_NAMES = [...new Set(CONTRAST_RULES.flatMap((rule) => rule.pairs.flat()))];

// Relative luminance of an 8-bit sRGB colour.
function luminance([r, g, b]) {
  const linear = (c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrast(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

// Each name's colour as [r, g, b, a], drawn inside `root`, an `.overlay-root` carrying the theme
// to check: a token by its name, a `team:<colour>` through `.overlay-identity`. A canvas does the
// conversion, since a mixed colour comes back from getComputedStyle as oklab(). Self-contained,
// so the contrast test can hand its source to the page it checks.
export function resolveColours(root, names) {
  const probe = document.createElement("div");
  root.append(probe);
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
  probe.remove();
  return out;
}

export const contrastLabel = (name) => (name.startsWith("team:") ? `team colour ${name.slice(5)}` : `--overlay-${name}`);

// Every pair below its rule's minimum, as { foreground, background, ratio, minimum }, from
// `colours`, each name's [r, g, b, a]. A colour that isn't opaque can't be checked, so it
// fails with a ratio of null.
export function contrastFailures(colours, rules = CONTRAST_RULES) {
  const out = [];
  for (const { minimum, pairs } of rules) {
    for (const [foreground, background] of pairs) {
      const opaque = colours[foreground][3] === 255 && colours[background][3] === 255;
      const ratio = opaque ? contrast(colours[foreground], colours[background]) : null;
      if (ratio === null || ratio < minimum) out.push({ foreground, background, ratio, minimum });
    }
  }
  return out;
}
