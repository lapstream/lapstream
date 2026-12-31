const normalizeRace = require("./normalizeRace");
const { createCalloutTracker } = require("./adapters/calloutTracker");
const { enrichPilots } = require("./adapters/adapterUtils");
const { createRaceAnchor } = require("./raceAnchor");
const { createMarkerTrail } = require("./markerTrail");

// Whether any entrant has scored a lap: a race under way, or one we joined part way through.
const lapsFlown = (entrants) => (entrants || []).some((entrant) => (entrant.scoredLaps ?? 0) > 0);

// The race on the feed as the format places it (raceStore's liveRaceSlot), or null between
// races: race control's own slot, else its row, the label and numbers its timing system sent,
// and the pilots matched on it, which its checkered will be placed by too. `timingPoints` is where its split
// timers stand, null for another timing system's, which standings compare its sectors by.
function liveRaceOf(race) {
  if (!race) return null;
  const { heatId = null, sessionId = null, slotKey = null, label = null, roundNumber = null, heatInRound = null, timingPoints = null } = race.race;
  const pilotIds = race.entrants.filter((entrant) => entrant.pilotId != null).map((entrant) => entrant.pilotId);
  return { id: heatId, sessionId, slotKey, label: label || null, roundNumber, heatInRound, pilotIds, timingPoints };
}

// Where the race sits in the event: its session, standings and boards, the event's lap
// estimate, and the race's penalties when it is judged. `liveRace` (liveRaceOf) says which race
// of the format is running. Reads only.
function raceContext(raceStore, progressHeat, liveRace) {
  // The session is the active event's active session -- the one the operator made active,
  // never derived from the feed's RoundType fields.
  let sessionRecord = progressHeat?.sessionId ? raceStore.getSession(progressHeat.sessionId) : null;
  if (!sessionRecord) {
    const activeEvent = raceStore.getActiveEvent();
    if (activeEvent?.id) {
      sessionRecord = raceStore.getSession(raceStore.sessionForFeedRace(activeEvent.id, liveRace));
    }
  }
  // The rules of the session being raced, or of the active one between races, which the
  // boards and the warnings read too.
  const standings = raceStore.getStandings(null, sessionRecord?.id, liveRace);
  // The same moment's format, for the boards. They are also evaluated WITHOUT the
  // movement heat, which is what the overlays' "places gained" figure is measured
  // against: this heat while one is running, else the last to finish, so a heat's
  // movement holds until the next one starts.
  const movementHeatId = raceStore.getMovementHeatId(progressHeat?.id ?? null);
  const boardInputs = raceStore.getBoardInputs({ sessionId: sessionRecord?.id, movementHeatId, liveRace });
  // Last resort of the live-graphics pace cascade, used only until someone has
  // flown a lap.
  const estimatedLapTimeMs = standings?.eventId
    ? raceStore.getEvent(standings.eventId)?.estimatedLapTimeMs ?? null
    : null;
  // The timing points on the event's track map, which markers move by when they match the
  // timing's sectors.
  const timingPoints = (standings?.eventId && raceStore.timingPointIds(standings.eventId)) || [];
  // What a judged race is scored with on top of the feed (judgedScoring.js); null for a race
  // that isn't judged, which the feed alone scores.
  const penalties = standings?.judging === "judged" && progressHeat ? raceStore.listPenalties(progressHeat.id) : null;
  return { sessionRecord, sessionName: titleOf(raceStore, sessionRecord), standings, boardInputs, estimatedLapTimeMs, timingPoints, penalties };
}

// The name of the session on air (databaseState.js, `sessionState`), null for none: that of `sessionRecord`, the race's,
// unless another has been made active since the race started.
function titleOf(raceStore, sessionRecord) {
  if (!sessionRecord) return null;
  const isActive = raceStore.activeSessionIds(sessionRecord.eventId).includes(sessionRecord.id);
  return (isActive ? sessionRecord : raceStore.getActiveSession(sessionRecord.eventId))?.name ?? null;
}

// The race format as the session block carries it, off the resolved standings, not the session
// row: it is resolved once in raceStore.resolveSessionFormat() and nothing may re-derive it
// (startType in particular is derived there and is not a stored column).
function formatOf(standings) {
  const format = standings || {};
  return {
    rankingMode: format.rankingMode || "consecutive",
    startType: format.startType || "lap_only",
    scoringLaps: format.scoringLaps ?? 3,
    raceDistance: format.raceDistance ?? null,
    distanceOpen: format.distanceOpen ?? true,
    judging: format.judging || "off",
  };
}

// The session block the overlays read: the feed's, plus our session and the race format.
// `heatDbId` is the race being recorded, null between races; `slotKey` the slot of the race on
// the feed (getBoardInputs' `raceSlot`).
function sessionBlock(feedSession, { sessionRecord, sessionName, standings, boardInputs }, progressHeat) {
  const ours = sessionRecord || {};
  return {
    ...(feedSession || {}),
    dbId: ours.id || null,
    ...(sessionName && { sessionName }),
    heatDbId: progressHeat?.id ?? null,
    slotKey: boardInputs?.raceSlot ?? null,
    raceType: ours.raceType || "individual",
    ...formatOf(standings),
  };
}

// What every source does with a resolved race (docs/design/timing-paths.md): records it as it runs,
// publishes the normalized feed, and records the result when told the race has finished. A resolved
// race is in our terms already -- our pilots, our heat and the slot it fills -- so nothing here
// looks anything up by a source's names or numbers. Delegated timing reaches it through the
// cross-reference (adapters/frameIngest.js). One per source: it holds the running measures across
// races.
// eslint-disable-next-line max-lines-per-function -- a closure over per-race state; its methods are measured on their own
function createRaceIngest({ normalizedStore, raceStore, ws, state }) {
  let status = { state: "idle", lastUpdateMs: null, lastError: null };
  // The last race processed, for `refresh`.
  let last = null;
  const calloutTracker = createCalloutTracker({ ttlMs: 5000 });
  // Race start anchor, stateful across ticks so it can converge when the feed does not
  // state a start time of its own. One per source; it resets itself on a heat change.
  const raceAnchor = createRaceAnchor();
  // How late crossings reach us, for the track markers' trail; stateful in the same way. Made
  // with the first race, whose source sets the trail until one is measured.
  let markerTrail = null;

  // Records the source's status and hands it to the normalized store.
  function setStatus(next) {
    status = next;
    normalizedStore.setStatus(status);
  }

  // Back to idle when the source stops.
  function stop() {
    calloutTracker.reset();
    setStatus({ state: "idle", lastUpdateMs: null, lastError: null });
  }

  // Records the race's laps while it is under way. Returns the heat being raced, or null
  // between races.
  function recordProgress(race) {
    if (!race || (race.race.state !== "racing" && !lapsFlown(race.entrants))) return null;
    raceStore.recordRaceProgress(race);
    return race.race.heatId ? { id: race.race.heatId, sessionId: race.race.sessionId } : null;
  }

  // Our records of the race's matched pilots, for their codes, teams and logos.
  function pilotRecords(race) {
    return (race?.entrants || []).filter((entrant) => entrant.pilotId != null).map((entrant) => raceStore.getPilot(entrant.pilotId)).filter(Boolean);
  }

  // Turns one race into the normalized state, with `finish` (the finish's result) in the
  // same update. A null race (the source on no race) publishes an idle race with no one in it.
  function processRace(race, { lastUpdateMs, isActive, adapterMeta, producedAt }, finish = null) {
    const progressHeat = recordProgress(race);
    const context = raceContext(raceStore, progressHeat, liveRaceOf(race));
    const statusState = isActive ? "connected" : "stale";
    const normalizedRaw = normalizeRace(race, {
      producedAt,
      standings: context.standings,
      boardInputs: context.boardInputs,
      rankingMode: context.standings?.rankingMode,
      scoringLaps: context.standings?.scoringLaps,
      raceDistance: context.standings?.raceDistance ?? null,
      rulesFrom: context.standings?.rulesFrom ?? null,
      estimatedLapTimeMs: context.estimatedLapTimeMs,
      timingPoints: context.timingPoints,
      liveHeatId: progressHeat?.id ?? null,
      penalties: context.penalties,
      raceAnchor,
      markerTrail,
      adapterMeta,
      lastUpdateMs,
      statusState,
    });
    normalizedStore.setState({
      ...normalizedRaw,
      session: sessionBlock(normalizedRaw.session, context, progressHeat),
      pilots: enrichPilots(normalizedRaw.pilots, pilotRecords(race)),
      standings: context.standings,
      derived: {
        ...(normalizedRaw.derived || {}),
        calloutsByPilot: calloutTracker.update(normalizedRaw),
      },
    }, finish);
    setStatus({ state: statusState, lastUpdateMs, lastError: null });
  }

  // Sends the race just processed to every client, and keeps it as the latest.
  function publish(broadcastStatus) {
    const message = { status: broadcastStatus, normalized: normalizedStore.getState() };
    state.setLatest(message);
    ws.broadcast(message);
  }

  // A poll that found the feed unchanged: only its age and liveness move.
  function heartbeat(feedStatus) {
    setStatus({
      state: feedStatus?.isActive ? "connected" : "stale",
      lastUpdateMs: feedStatus?.lastUpdate || Date.now(),
      lastError: null,
    });
    ws.broadcast({
      status: { ageMs: feedStatus?.ageMs, isActive: feedStatus?.isActive },
      normalized: normalizedStore.getState(),
    });
  }

  // The finish: records the result, and returns the recap board's heat and the next heat to
  // publish with the race. Both change only here, and the database owns them rather than the
  // race, so nothing else on this path would refresh them.
  function finishRace(race) {
    const heat = raceStore.recordRaceFinish(race);
    if (!heat) return null;
    return {
      derived: {
        lastRace: raceStore.getLastRaceRecap(),
        nextHeat: heat.sessionId ? raceStore.getNextHeat(heat.sessionId) : null,
      },
    };
  }

  // One resolved race from any source, or null when the source is on no race. `finishing`
  // records its result, before the race is processed, so its standings already include it, and
  // the result goes out in the same update as the race: published apart, a listener saw the new
  // result beside the boards from before it.
  function race(resolved, { finishing = false, ...options }) {
    if (resolved && !markerTrail) markerTrail = createMarkerTrail({ source: resolved.source.kind });
    const finish = finishing && resolved ? finishRace(resolved) : null;
    // When it arrived, which a refresh keeps rather than restamping.
    const raceOptions = { ...options, producedAt: Date.now() };
    last = { resolved, raceOptions };
    processRace(resolved, raceOptions, finish);
  }

  // Scores the last race again and sends it: something the race is scored with has changed in
  // the database (a judged race's penalty), and a source with nothing new sends no race to pick
  // it up -- after the finish, none at all.
  function refresh() {
    if (!last) return;
    processRace(last.resolved, last.raceOptions);
    const refreshed = { ...state.getLatest(), normalized: normalizedStore.getState() };
    state.setLatest(refreshed);
    ws.broadcast(refreshed);
  }

  return { setStatus, getStatus: () => status, stop, race, publish, heartbeat, refresh };
}

module.exports = { createRaceIngest, lapsFlown };
