// Colour helpers for the overlays.

// The inline style an `.overlay-identity` element needs: the pilot's or team's raw colours,
// which the stylesheet turns into `--identity-color` (primitives.css). `teamColor` is a
// team's own colour, null with no team; `color` is the feed's display colour, the team's or
// else the video channel's. Left unset when missing, so the stylesheet's fallbacks apply.
//
// Made readable in CSS, not here: the theme sets the lightness a team colour is held to, so
// only the stylesheet knows what reads on its ground.
export function identityStyle({ teamColor = null, color = null } = {}) {
  return {
    "--team-color": teamColor || undefined,
    "--pilot-color": color || undefined,
  };
}

// A feed pilot's two colours, as an overlay's own entry carries them to `identityStyle()`.
export function pilotColours(pilot) {
  return { teamColor: pilot.teamColor || null, color: pilot.color || null };
}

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
