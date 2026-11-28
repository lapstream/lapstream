// Which of a pilot's names an overlay shows, and how to resolve it.
//
// Three overlays offer this choice -- the pilot grid, the track lanes and the pace spread
// -- and each used to answer it in its own way: the grid with an inline chain of `||`, the
// lanes with a private `laneLabel()` that fell back differently. Two spellings of "show
// the nickname" is how one of them ends up showing something else after a pilot record
// changes shape. This is presentation, not calculation (see AGENTS.md), but the same
// argument applies: one answer, in one place.
//
// Hiding the name is deliberately NOT a mode here. Every overlay that offers this already
// has its own control for it -- a `showName` toggle, or the lane label position -- and two
// controls that can both mean "off" is one more than can be kept in agreement. The pilot
// grid is the exception and passes `off` of its own accord, because there the mode IS the
// only control.
export const PILOT_NAME_MODES = ["full", "nickname", "code"];

// What an overlay calls a pilot unless its settings say otherwise: the name they race under,
// which falls back to the full name for a pilot with no nickname. Not the full name, which at an
// event can be a real person's name the pilot never chose to race under.
export const DEFAULT_PILOT_NAME_MODE = "nickname";

// What a name field shows before there is a pilot to name.
//
// Deliberately a single dash rather than words. A placeholder row exists to hold the
// layout while a scene is lined up in OBS, so the one thing it has to be is the SIZE of
// the real thing -- and "Awaiting data" is longer than most callsigns, which is exactly
// how it broke the layouts it was there to protect: it overflowed fixed-width name
// columns and stretched the cards that size to their own content, making the holding
// state wider than the live overlay it stands in for. A dash cannot.
//
// This is NOT the "Awaiting data" status badge (`.overlay-status`, and each overlay's own
// notice). That is a deliberate message about the FEED, shown once, in a place sized for
// it -- it says why the overlay is empty, which a dash in a name column cannot. Those
// stay as they are.
export const PLACEHOLDER_NAME = "-";

// Resolve a pilot's name for a mode.
//
// ONE explicit fallback per mode, never a chain. Nickname and short code are only present when the
// source supplies them -- the mock with real pilots does, a race frame needn't -- and a blank label
// is worse than the wrong length of one, so both fall back to the full name. An overlay with a
// fixed-width column trims what it cannot fit rather than letting a long name push its own row out
// of line with its neighbours.
export function pilotDisplayName(pilot, mode) {
  if (!pilot) return "";
  if (mode === "code") return pilot.code || pilot.name || "";
  if (mode === "nickname") return pilot.nickname || pilot.name || "";
  return pilot.name || "";
}

// Three letters for a marker or a dot with no room for a name: the pilot's short code, or the
// start of the name they race under when they have none, the full name only without a nickname.
// The full name first gave every demo pilot "DEM", from "Demo pilot 1" and on.
export function shortCode(pilot) {
  if (!pilot) return "";
  return (pilot.code || (pilot.nickname || pilot.name || "").slice(0, 3)).toUpperCase();
}

// Coerce a URL parameter to a mode, falling back to the caller's default.
export function resolvePilotNameMode(value, fallback = DEFAULT_PILOT_NAME_MODE) {
  return PILOT_NAME_MODES.includes(value) ? value : fallback;
}
