const { colorForFrequency } = require("../channelColor");

const defaultStatus = { state: "idle", lastUpdateMs: null, lastError: null };

function mergeStatus(prev = defaultStatus, patch = {}) {
  return {
    ...prev,
    ...patch,
    lastUpdateMs: patch.lastUpdateMs ?? prev.lastUpdateMs,
  };
}

function makeNotConfiguredAdapter(name, reason = "Not configured") {
  const status = { ...defaultStatus, state: "error", lastError: reason };
  return {
    name,
    capabilities: () => ({}),
    start: async () => ({
      stop: async () => {},
    }),
    stop: async () => {},
    getStatus: () => status,
  };
}

// Attach canonical pilot details (full name, short code, nickname, team) to normalized pilots,
// from `records`: our records of the race's matched pilots. The record's name replaces the feed's,
// which is the callsign, so `name` is the full name here as on every other list the feed
// publishes, and an overlay's name setting picks the same name for every pilot
// (frontend/lib/pilotName.js). An unmatched entrant keeps the source's.
//
// A matched pilot's `id` is our database id; an unmatched one keeps the source's own id (an
// entrant's `ref`), and the two id spaces are unrelated -- database ids are autoincrement, refs
// come from the timing system. So enrichment must only use pilots the race resolved. Looking
// every id up in the store would, for an unmatched entrant whose ref
// happens to equal some pilot's row id, attach a completely different pilot's code, nickname,
// team colour and logo -- silently, and to a real person on screen. Both 30 and 31 collided
// that way against the December capture's DriverLIDs.
function enrichPilots(pilots, records) {
  const byCanonicalId = new Map();
  (records || []).forEach((stored) => {
    if (stored?.id !== undefined && stored?.id !== null) byCanonicalId.set(String(stored.id), stored);
  });

  return (pilots || []).map((pilot) => {
    const stored = byCanonicalId.get(String(pilot.id)) || null;
    // The team's colour, or null when the pilot has no team. Deliberately NOT backfilled
    // from the channel below: a team colour is a fact about a team, and overlays that
    // render team identity must not be handed a colour for a team that does not exist.
    const teamColor = pilot.color || stored?.teamColor || pilot.teamColor || null;
    return {
      ...pilot,
      name: stored?.name || pilot.name,
      code: stored?.code || pilot.code || null,
      nickname: stored?.nickname || pilot.nickname || null,
      teamColor,
      // The pilot's display colour: their team's when they have one, otherwise their
      // video channel's. Resolved once here rather than in each overlay so every graphic
      // agrees — see AGENTS.md, "the server calculates". Because it is derived from the
      // live frequency each tick, reseating a pilot onto a different channel between
      // heats changes their colour with no stored state to go stale, and assigning them
      // to a team later takes over automatically.
      color: teamColor || colorForFrequency(pilot.videoFrequency) || null,
      teamId: pilot.teamId || stored?.teamId || null,
      teamName: pilot.team || stored?.teamName || null,
      logoExt: pilot.logoExt || stored?.logoExt || null,
    };
  });
}

module.exports = {
  enrichPilots,
  mergeStatus,
  makeNotConfiguredAdapter,
};
