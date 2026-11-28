// Colour helpers for overlays that draw a pilot's team colour as a thin accent.

// Team colours are chosen to look good on a team logo, not to survive being drawn as a
// 3px ring on a dark badge. A near-black navy is a perfectly good team colour and an
// invisible marker outline.
//
// Deliberately NOT solved with a glow: a box-shadow glow renders the same colour blurred
// outward, so a dark colour produces a dark halo -- invisible against a dark badge on a
// dark background. It amplifies colours that are already legible and does nothing for the
// ones that are not, which is precisely backwards.
//
// Raising lightness while holding hue and saturation keeps the colour recognisably the
// pilot's. Only colours below the floor are touched; anything already bright is returned
// unchanged, so most of the field looks exactly as the team defined it.
//
// The FLOOR IS PERCEIVED LUMINANCE, not HSL lightness. HSL lightness is a bad proxy for
// how bright a colour looks: every fully saturated hue sits at l = 0.5, so pure yellow and
// pure blue score identically when one is dazzling and the other nearly disappears on a
// dark background. Thresholding on lightness needlessly rewrote colours that were already
// perfectly readable (a bright cyan) while under-correcting ones that were not.
const MIN_LUMINANCE = 0.18;

// Parse #rgb / #rrggbb into 0..1 channels. Returns null for anything else -- callers fall
// back rather than rendering a mangled colour.
function parseHex(value) {
  if (typeof value !== "string") return null;
  let hex = value.trim().replace(/^#/, "");
  if (hex.length === 3) hex = hex.split("").map((c) => c + c).join("");
  if (!/^[0-9a-f]{6}$/i.test(hex)) return null;
  return {
    r: parseInt(hex.slice(0, 2), 16) / 255,
    g: parseInt(hex.slice(2, 4), 16) / 255,
    b: parseInt(hex.slice(4, 6), 16) / 255,
  };
}

// The colour `fraction` (0..1) of the way along `stops` (#rrggbb, evenly spaced), mixed channel
// by channel, as #rrggbb: a ramp drawn along a line.
export function colourAlong(stops, fraction) {
  const at = Math.min(1, Math.max(0, fraction)) * (stops.length - 1);
  const i = Math.min(Math.floor(at), stops.length - 2);
  const [a, b] = [parseHex(stops[i]), parseHex(stops[i + 1])];
  const w = at - i;
  const channel = (k) => Math.round((a[k] + (b[k] - a[k]) * w) * 255).toString(16).padStart(2, "0");
  return `#${channel("r")}${channel("g")}${channel("b")}`;
}

function rgbToHsl({ r, g, b }) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;
  return { h, s, l };
}

function hslToHex({ h, s, l }) {
  const f = (n) => {
    const k = (n + h * 12) % 12;
    const a = s * Math.min(l, 1 - l);
    const v = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(v * 255).toString(16).padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

// WCAG relative luminance: how bright a colour actually looks, weighted for human vision
// (green dominates, blue barely registers) and with the sRGB transfer curve undone first.
function relativeLuminance({ r, g, b }) {
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

// A pilot's colour, guaranteed bright enough to read as a thin accent on a dark badge.
//
// Returns the input untouched when it already clears the luminance floor, and `fallback`
// when it is not a colour we can parse. A fully desaturated input (black, near-black) has
// no hue to preserve, so it simply becomes grey -- the honest answer, not a bug.
//
// The lift is a binary search on HSL lightness rather than a fixed bump, because how much
// lightness a colour needs to reach a given luminance depends entirely on its hue: a blue
// has to travel much further than a green. Twenty iterations is far more precision than a
// hex value can hold, and it runs once per pilot per roster change, not per frame.
export function readableAccent(color, fallback = "#94a3b8") {
  const rgb = parseHex(color);
  if (!rgb) return fallback;
  if (relativeLuminance(rgb) >= MIN_LUMINANCE) return color;

  const { h, s } = rgbToHsl(rgb);
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 20; i += 1) {
    const mid = (lo + hi) / 2;
    const candidate = parseHex(hslToHex({ h, s, l: mid }));
    if (relativeLuminance(candidate) < MIN_LUMINANCE) lo = mid;
    else hi = mid;
  }
  return hslToHex({ h, s, l: hi });
}
