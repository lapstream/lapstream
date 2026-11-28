"use strict";

const { createFlagWindow } = require("./flagWindow");

// One flag as the judging queues show it. It points at the race recording it happened during
// (if any -- recording may be disabled, or the flag may have landed between races) plus the
// precomputed offset into it; the client resolves that into a playable URL via
// GET /api/recordings/:id rather than this building one directly.
function queueEntry(entry) {
  return {
    id: entry.id,
    heatId: entry.heatId ?? null,
    pilotId: entry.pilotId ?? null,
    lapIdx: entry.lapIdx ?? null,
    timestamp: entry.timestamp ?? null,
    reason: entry.reason ?? null,
    status: entry.status ?? null,
    createdBy: entry.createdBy ?? null,
    createdBySessionId: entry.createdBySessionId ?? null,
    resolvedBy: entry.resolvedBy ?? null,
    resolvedAt: entry.resolvedAt ?? null,
    note: entry.note ?? null,
    recordingId: entry.recordingId ?? null,
    markerOffsetMs: entry.markerOffsetMs ?? null,
  };
}

// Every flag in the order raised. The live feed sends each connection only the flags its
// sign-in may see (services/feedView.js).
function buildJudgingQueueAll(events) {
  return (events || []).map(queueEntry);
}

// A finite number, or null.
function toNumberMaybe(value) {
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

// Group relay stints by team, ordered by their start instant; end is derived from the next
// stint, so the last stint of a team runs open-ended.
function buildRelayStintsByTeam(stints) {
  const stintsByTeam = new Map();
  (stints || []).forEach((stint) => {
    const teamId = stint?.teamId;
    const pilotId = stint?.pilotId;
    const start = toNumberMaybe(stint?.effectiveAt);
    if (!teamId || !pilotId || !Number.isFinite(start)) return;
    const key = String(teamId);
    if (!stintsByTeam.has(key)) stintsByTeam.set(key, []);
    stintsByTeam.get(key).push({
      start,
      end: null,
      pilotId: String(pilotId),
    });
  });

  stintsByTeam.forEach((entries) => {
    entries.sort((a, b) => a.start - b.start);
    entries.forEach((entry, idx) => {
      const next = entries[idx + 1];
      entry.end = next ? next.start : null;
    });
  });

  return stintsByTeam;
}

// Choose the active relay pilot at a given instant; returns null when outside any stint.
//
// Only ever asked about NOW (`clock.now`), which is all the data supports: laps carry no
// wall-clock time from any source, so "which team member flew this lap" is not a question
// that can be answered here.
function selectRelayPilot(stints, anchor) {
  if (!Number.isFinite(anchor)) return null;
  let chosen = null;
  stints.forEach((entry) => {
    if (anchor < entry.start) return;
    if (!Number.isFinite(entry.end) || anchor < entry.end) {
      chosen = entry;
    }
  });
  return chosen;
}

// Keeps the judging state on the live feed: when a flag counts (`flagWindow`), the queue of
// flags (`syncJudgingQueue`), which pilots are under review, and each relay team shown under
// the pilot flying its stint (`syncRelayDisplay`). It follows the feed through its own store
// subscriptions; the routes call the two syncs after changing a flag or a stint.
// `broadcast` pushes the store out to the WebSocket clients.
function createJudgingService({ raceStore, normalizedStore, broadcast }) {
  // When a flag counts: while a race runs, and for a few seconds after (services/flagWindow.js).
  const flagWindow = createFlagWindow();
  normalizedStore.subscribe((state) => flagWindow.observe(state));

  // Whether the race on the feed is a team race: the feed's word, else its session's, else the
  // active event's first session's; individual when none of them says.
  function resolveRaceType(snapshot) {
    const fromFeed = snapshot?.session?.raceType;
    if (fromFeed === "team" || fromFeed === "individual") return fromFeed;
    const sessionId = snapshot?.session?.dbId ?? null;
    if (sessionId) {
      const session = raceStore.getSession(sessionId);
      if (session?.raceType === "team" || session?.raceType === "individual") return session.raceType;
    }
    const activeEventId = raceStore.resolveEventId();
    if (activeEventId) {
      const sessions = raceStore.listSessions(activeEventId);
      const fallback = sessions?.[0];
      if (fallback?.raceType === "team" || fallback?.raceType === "individual") return fallback.raceType;
    }
    return "individual";
  }

  // The relay name each team on the feed should show now, by feed id: the pilot flying its
  // current stint. A pilot with no name to show is left out. Needs clock.now; never guesses
  // from lap counts.
  function relayDisplays(pilots, stints, snapshot) {
    const displays = new Map();
    const clockNow = toNumberMaybe(snapshot?.clock?.now);
    if (!stints.length || !Number.isFinite(clockNow) || resolveRaceType(snapshot) !== "team") return displays;
    const stintsByTeam = buildRelayStintsByTeam(stints);
    pilots.forEach((pilot) => {
      const teamStints = pilot?.teamId ? stintsByTeam.get(String(pilot.teamId)) : null;
      const chosen = teamStints ? selectRelayPilot(teamStints, clockNow) : null;
      const flying = chosen ? raceStore.getPilot(Number(chosen.pilotId)) : null;
      if (!flying) return;
      displays.set(String(pilot.id), {
        name: flying.name || pilot.name,
        nickname: flying.nickname || null,
        code: flying.code || null,
        headshotId: String(flying.id),
      });
    });
    return displays;
  }

  // Whether two relay names are the same; either may be missing.
  function sameDisplay(a, b) {
    if (!a || !b) return !a && !b;
    return a.name === b.name && a.nickname === b.nickname && a.code === b.code && a.headshotId === b.headshotId;
  }

  // `list` with each entry's relay name set from `displays`, and removed where it has none;
  // the same array when nothing changed.
  function withDisplays(list, displays) {
    let changed = false;
    const next = list.map((pilot) => {
      const display = displays.get(String(pilot?.id)) || null;
      if (sameDisplay(display, pilot?.display)) return pilot;
      changed = true;
      const updated = { ...pilot };
      if (display) updated.display = display;
      else delete updated.display;
      return updated;
    });
    return changed ? next : list;
  }

  // The feed's pilot list as last seen or published here, so the watcher below can tell a new
  // frame from the relay names this service put on.
  let lastRelayPilots = null;

  // Shows each relay team under the pilot flying its current stint, on the feed's pilots and the
  // standings' alike, and takes the name off wherever no stint applies. Only at a judging event,
  // where the stints are recorded. The feed and the standings are checked separately: a new frame
  // never carries relay names, so the feed alone can't tell when the standings still show one.
  function syncRelayDisplay(eventId = null) {
    const snapshot = normalizedStore.getState() || {};
    const pilots = Array.isArray(snapshot?.pilots) ? snapshot.pilots : [];
    const sessionDbId = snapshot?.session?.dbId ?? null;
    const stints = snapshot?.event?.judgingEnabled
      ? raceStore.listRelayStints(eventId ? { eventId, sessionId: sessionDbId } : { sessionId: sessionDbId })
      : [];
    const displays = relayDisplays(pilots, stints || [], snapshot);
    const patch = {};
    const nextPilots = withDisplays(pilots, displays);
    if (nextPilots !== pilots) patch.pilots = nextPilots;
    const standingsPilots = snapshot?.standings?.pilots;
    if (Array.isArray(standingsPilots)) {
      const nextStandings = withDisplays(standingsPilots, displays);
      if (nextStandings !== standingsPilots) patch.standings = { ...snapshot.standings, pilots: nextStandings };
    }
    if (!patch.pilots && !patch.standings) return;
    if (patch.pilots) lastRelayPilots = patch.pilots;
    normalizedStore.setState(patch);
    broadcast();
  }

  // The race whose waiting flags the overlays mark as under review: the one on the feed, else the
  // last to finish, so the marks stay up while the head judge decides after the checkered.
  function reviewHeatId() {
    return raceStore.getMovementHeatId(normalizedStore.getState()?.session?.heatDbId ?? null);
  }

  // The event's flags and who is under review, as a store patch.
  function judgingQueueState(eventId = null) {
    const rows = raceStore.listJudgingEvents(eventId ? { eventId } : {});
    return {
      derived: {
        judgingQueueAll: buildJudgingQueueAll(rows),
        underReview: raceStore.underReviewPilotIds(reviewHeatId()),
      },
    };
  }

  // Publishes the event's flags and who is under review, with the last race, whose result a
  // flag decided can make final; the caller broadcasts.
  function syncJudgingQueue(eventId = null) {
    normalizedStore.setState(judgingQueueState(eventId), { derived: { lastRace: raceStore.getLastRaceRecap() } });
  }

  // A new race on the feed is a new race being judged, with its own pilots under review, and
  // can make the last race's result final.
  let lastFeedHeatId = normalizedStore.getState()?.session?.heatDbId ?? null;
  normalizedStore.subscribe((state) => {
    const heatId = state?.session?.heatDbId ?? null;
    if (heatId === lastFeedHeatId) return;
    lastFeedHeatId = heatId;
    normalizedStore.setState({
      derived: { underReview: raceStore.underReviewPilotIds(reviewHeatId()), lastRace: raceStore.getLastRaceRecap() },
    });
  });

  // Each frame brings the feed's own pilot list, without the relay names, so they go back on.
  normalizedStore.subscribe((state) => {
    const pilots = state?.pilots;
    if (!Array.isArray(pilots) || pilots === lastRelayPilots) return;
    lastRelayPilots = pilots;
    syncRelayDisplay(raceStore.resolveEventId());
  });

  return { flagWindow, judgingQueueState, syncJudgingQueue, syncRelayDisplay };
}

module.exports = { createJudgingService };
