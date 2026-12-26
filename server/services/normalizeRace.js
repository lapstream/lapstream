const {
  computeBattles,
  computeThroughGap,
  computeDisplayOrder,
  computeFinishByPilot,
  computeLapProgress,
  computePaceByPilot,
  computePositionByPilot,
  computeRaceDeltas,
  computeSectorBoard,
  computeMarkerSplits,
  computeSectorTiming,
  computeSectorRecords,
  computeRaceGaps,
  computeGapHistory,
  computeTotalRaceTime,
  raceLapOf,
  resolveDisplayDistance,
  resolveTrackAxis,
  toneLaps,
} = require("./raceDeltas");
const {
  buildCrossingsByPilot,
  crossingTimesByPilot,
  groupLapsByPilot,
} = require("./lapModel");
const { maxCrossingMs } = require("./raceAnchor");
const { createMarkerTrail } = require("./markerTrail");
const { buildBoards } = require("./boards");
const { judgeLiveRace } = require("./judgedScoring");
// What the figures show when the source isn't on a race: nothing racing, no one entered.
const NO_RACE = { roundNumber: null, heatInRound: null, label: null, className: null, state: "idle", startedAtMs: null };

// The figures name an entrant by our pilot id, or by the source's own for one nobody matched.
const figureIdOf = (entrant) => entrant.pilotId ?? entrant.ref;

// A race's entrants in the order the figures list them: by the source's own positions,
// unplaced last, keeping the source's order between equals.
function inPositionOrder(entrants) {
  return [...entrants].sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity));
}

// A lap's share of an entrant's speed traps or pit stops: the ones starting on it (or, with no
// start, finishing on it). `lapCount` is how many laps the entrant has listed; a span on a lap
// past them belongs to none.
function spansOnLap(spans, lapNumber, lapCount) {
  return (spans || []).filter((span) => {
    const on = Number(span.lapStart ?? span.lapFinish);
    return Number.isFinite(on) && on >= 1 && on <= lapCount && on === lapNumber;
  });
}

// One entrant's laps as the figures read them, in ms, each with its sectors, speed traps and
// pit stops. A lap with no time is the one in progress, with the sectors banked so far. A sector
// with no time stays without one: a split was missed.
function lapsOf(entrant, pilotId) {
  const listed = entrant.laps || [];
  return listed.map((lap) => {
    const lapIdx = lap.number ?? 0;
    return {
      pilotId,
      idx: lapIdx,
      lapTimeMs: Number.isFinite(lap.seconds) ? lap.seconds * 1000 : null,
      valid: lap.counts,
      flags: null,
      sectors: lap.sectors.map((s, sIdx) => ({
        idx: sIdx + 1,
        lapIdx,
        sectorTimeMs: Number.isFinite(s.seconds) ? s.seconds * 1000 : null,
        intoLapMs: Number.isFinite(s.intoLapSeconds) ? s.intoLapSeconds * 1000 : null,
        sectorNumber: s.number ?? sIdx + 1,
      })),
      speedTraps: spansOnLap(entrant.speedTraps, lap.number, listed.length).map((t) => ({
        trapNumber: t.number ?? null,
        lapStart: t.lapStart ?? lap.number,
        lapFinish: t.lapFinish ?? lap.number,
        speedKph: t.kph ?? null,
      })),
      pitStops: spansOnLap(entrant.pitStops, lap.number, listed.length).map((stop) => ({
        stopNumber: stop.number ?? null,
        lapStart: stop.lapStart ?? lap.number,
        lapFinish: stop.lapFinish ?? lap.number,
        timeMs: typeof stop.seconds === "number" ? stop.seconds * 1000 : null,
      })),
    };
  });
}

// An entrant's totals as the source scored them: its lap count, its total, and its best and
// average lap over the completed laps within the scored count (all of them when it gives
// none). The window is worked out later, from the laps, as every other source's is.
function sourceTotals(entrant) {
  const completed = (entrant.laps || []).filter((lap) => Number.isFinite(lap.seconds));
  const scored = (entrant.scoredLaps ?? 0) > 0 ? completed.slice(0, entrant.scoredLaps) : completed;
  const seconds = scored.map((lap) => lap.seconds);
  const fastest = seconds.length ? Math.min(...seconds) : null;
  const average = seconds.length ? seconds.reduce((sum, value) => sum + value, 0) / seconds.length : null;
  return {
    laps: entrant.scoredLaps || 0,
    bestLapMs: fastest ? fastest * 1000 : null,
    bestConsecMs: null,
    avgLapMs: average ? average * 1000 : null,
    points: null,
    position: entrant.position ?? null,
    totalTimeMs: entrant.totalSeconds ? entrant.totalSeconds * 1000 : null,
  };
}

// What an operator has to know about how the race on the feed is scored, for the admin's
// warning banner and the Format page's checks: `[{ code, level, text, node }]`, a check's
// shape. A race in a session the format doesn't run gets the default rules (`rulesFrom`,
// from resolveSessionFormat). And the feed shows how the timing system is really starting
// the race: in qualifying every pilot has a start time of their own, in a heads-up race no
// pilot ever does (captures, 7 Oct 2026), which can contradict the rules scoring it. Warns
// only; the rules stay as the format says.
function scoringProblems({ rulesFrom, rankingMode, startType, scoringLaps, entrants, ownStartByPilot }) {
  const problems = [];
  if (!rulesFrom) return problems;
  const { session, group, hasFormat, fault } = rulesFrom;
  const defaults = `the default rules (best ${scoringLaps} consecutive laps)`;
  if (!hasFormat) {
    problems.push({ code: "no-format", level: "warn", node: null, text: `The event has no format, so ${session}'s races are scored by ${defaults}. Build one on the Format page.` });
  } else if (fault) {
    problems.push({ code: "format-fault", level: "bad", node: null, text: `The event's format can't be worked out (${fault}), so ${session}'s races are scored by ${defaults}.` });
  } else if (!group) {
    problems.push({ code: "not-in-format", level: "warn", node: null, text: `${session} isn't in the event's format, so its races are scored by ${defaults}. Put it in the format on the Format page.` });
  }
  const rules = group ? `${group.title}'s rules` : "the default rules";
  const node = group ? group.id : null;
  const ownStart = (p) => Number.isFinite(ownStartByPilot[String(p.pilotId)]);
  if (startType === "lap_only" && entrants.some((p) => (p.laps ?? 0) > 0 && !ownStart(p))) {
    problems.push({
      code: "heads-up-scored-as-qualifying",
      level: "bad",
      node,
      text: `The timing system is running this race heads-up, from one start, but ${rules} score it as qualifying (${
        rankingMode === "fastest_laps" ? `average of the ${scoringLaps} fastest laps` : `best ${scoringLaps} consecutive laps`
      }).`,
    });
  }
  if (startType === "heads_up" && entrants.some(ownStart)) {
    problems.push({
      code: "qualifying-scored-as-heads-up",
      level: "bad",
      node,
      text: `The timing system is running this race as qualifying, each pilot starting their own run, but ${rules} score it as a race from the start tone.`,
    });
  }
  return problems;
}

// A resolved race (docs/normalized-schema.md, "The resolved race") as the normalized feed:
// every figure the overlays show, worked out here and published ready to render. `options` is
// the race's context from the store (its format, standings and boards) and the ingest's running
// measures.
function normalizeRace(resolved, options = {}) {
  const now = Date.now();
  const race = resolved?.race || NO_RACE;
  // Race format, resolved by raceStore.resolveSessionFormat() and passed in by the
  // ingest. These defaults are for direct calls (and the tests), so they still
  // carry something sane -- `consecutive` / an open distance is the conservative choice.
  // See docs/design/ranking-modes.md.
  const rankingMode = ["race_result", "fastest_laps"].includes(options.rankingMode) ? options.rankingMode : "consecutive";
  const startType = rankingMode === "race_result" ? "heads_up" : "lap_only";
  const scoringLaps =
    Number.isInteger(options.scoringLaps) && options.scoringLaps > 0 ? options.scoringLaps : 3;
  const raceDistance =
    Number.isInteger(options.raceDistance) && options.raceDistance > 0
      ? options.raceDistance
      : null;
  const distanceOpen = raceDistance === null;
  const entrants = inPositionOrder(resolved?.entrants || []).map((entrant) => ({ entrant, id: String(figureIdOf(entrant)) }));
  const producedAt = options.producedAt || now;
  const flagState = race.state;
  const hasLaps = entrants.some(({ entrant }) => (entrant.scoredLaps ?? 0) > 0);

  const pilots = entrants.map(({ entrant, id }) => ({
    id,
    name: entrant.callsign || entrant.name || `Pilot ${id}`,
    number: entrant.number ?? null,
    team: null,
    videoFrequency: entrant.frequencyMhz ?? null,
    color: null,
  }));

  const lapsByEntrant = entrants.map(({ entrant, id }) => lapsOf(entrant, id));
  const laps = lapsByEntrant.flat();
  const hasSectors = laps.some((lap) => lap.sectors.length);

  const lastLapsByPilot = {};
  lapsByEntrant.forEach((entrantLaps, idx) => {
    const last = entrantLaps.findLast((lap) => lap.lapTimeMs !== null);
    if (!last) return;
    const { idx: lapIdx, lapTimeMs, valid, sectors, speedTraps, pitStops } = last;
    lastLapsByPilot[entrants[idx].id] = { idx: lapIdx, lapTimeMs, valid, sectors, speedTraps, pitStops };
  });

  const feedTotalsByPilot = {};
  entrants.forEach(({ entrant, id }) => {
    feedTotalsByPilot[id] = sourceTotals(entrant);
  });

  // Grouped from the flat list above rather than mapped a second time. These used to
  // be two near-identical passes over the same `lapsData`, producing two shapes that
  // differed only in the fields one of them forgot -- see services/lapModel.js.
  const lapsByPilot = groupLapsByPilot(laps);

  const statusState = options.statusState || "connected";
  const sessionStart = race.startedAtMs ?? null;
  const inProgress =
    flagState === "racing" ||
    flagState === "arming" ||
    (hasLaps && flagState !== "finished");
  const finished = flagState === "finished";

  const pilotIds = pilots.map((p) => String(p.id));
  const displayOrder = computeDisplayOrder(pilots);

  const hasProgressByPilot = {};

  pilotIds.forEach((pilotId) => {
    const totals = feedTotalsByPilot[pilotId] || {};
    const pilotLaps = lapsByPilot[pilotId] || [];
    const lastLap = lastLapsByPilot[pilotId] || null;
    const lapHasSector = (lap) =>
      Array.isArray(lap?.sectors) &&
      lap.sectors.some((sector) => Number.isFinite(sector?.sectorTimeMs));
    const hasSector = pilotLaps.some(lapHasSector) || lapHasSector(lastLap);
    hasProgressByPilot[pilotId] = (totals.laps ?? 0) > 0 || hasSector;
  });

  // Every boundary each pilot has crossed, as cumulative race time: the track graphics' and,
  // judged, the gaps'. Built once so the two cannot disagree about where a pilot is.
  const crossingsByPilot = buildCrossingsByPilot(lapsByPilot);
  // Judged mode: the race's penalties applied to the feed's figures, and the field ranked on
  // them (judgedScoring.js). `options.penalties` is null when the race isn't judged, and the
  // feed's figures come back as they are. From here on the race is scored from these.
  const judged = judgeLiveRace({
    totalsByPilot: feedTotalsByPilot,
    lapsByPilot,
    crossingsByPilot,
    penalties: options.penalties ?? null,
    format: { rankingMode, scoringLaps, raceDistance },
    finished,
  });
  const { totalsByPilot } = judged;

  const sectorBoard = computeSectorBoard({ pilotIds, lapsByPilot, finished, standings: options.standings || null });
  const sectorRecords = computeSectorRecords({ pilotIds, lapsByPilot: judged.lapsByPilot, standings: options.standings || null });
  const timingPoints = options.timingPoints ?? [];
  const raceTimingPoints = race.timingPoints ?? null;
  const sectorTiming = computeSectorTiming({ sectorBoard, standings: options.standings || null, timingPoints, raceTimingPoints });
  const markerSplits = computeMarkerSplits({ entrants: entrants.map(({ entrant, id }) => ({ id, workingSplits: entrant.workingSplits })), sectorTiming, timingPoints, raceTimingPoints });
  // TWO different lap counts, deliberately. They were briefly one field and that was
  // wrong: an open, time-limited heat has no distance to count toward, but the track bar
  // still has to draw *some* number of lap lines.
  //
  //  - `totalLaps` is the RACE DISTANCE, and stays null when the session is open. It is
  //    the denominator of the lap counter and the trigger for `finished`. A timed heat
  //    must read "LAP 3", never "LAP 3/3" -- inventing a denominator that chases the
  //    leader shows every leader permanently on the final lap.
  //  - `trackLaps` is how many LAPS the distance graphics lay out, and is always a
  //    number. On an open distance it grows with the leader; see resolveDisplayDistance.
  //
  // Neither comes from the feed. A feed may state a distance, but the club formats seen so far
  // only ever stated a time cap, never a lap count, so the old inference produced null on
  // every real race and left the track bar silently drawing its 3-lap placeholder.
  // See docs/design/ranking-modes.md.
  const leaderLaps = Object.values(totalsByPilot).reduce(
    (max, t) => Math.max(max, t?.laps ?? 0),
    0
  );
  const totalLaps = raceDistance;
  const trackLaps = resolveDisplayDistance({ raceDistance, scoringLaps, leaderLaps });
  const lapProgressByPilot = computeLapProgress({ pilotIds, totalsByPilot, totalLaps });

  // Running order for gap purposes: whoever the feed has given a position to (judged: every
  // pilot, by the judged ranking).
  const positioned = Object.entries(totalsByPilot)
    .filter(([, totals]) => Number.isFinite(totals.position))
    .sort((a, b) => a[1].position - b[1].position)
    .map(([pilotId]) => pilotId);
  // Each pilot's FIRST SCORED CROSSING, in wall-clock ms -- the instant their lap 1
  // timing began. Only 'lap_only' (qualifying) reports it, per pilot, as
  // `Drivers[].StartDateTimeUTC`; the offset from the race start is the pilot's own
  // choice of when to start a run and means nothing. This is NOT a holeshot / reaction
  // time -- the feed exposes no such figure in either format. Heads-up carries no
  // per-pilot start field; lap 1 there runs from the common tone (`resolvedStart`).
  // Read whatever the scoring, because the feed sending one says how the timing system is
  // really starting the race (scoringProblems).
  const ownStartByPilot = {};
  entrants.forEach(({ entrant, id }) => {
    if (Number.isFinite(entrant.startedAtMs)) ownStartByPilot[id] = entrant.startedAtMs;
  });
  const firstCrossingAtByPilot = startType === "lap_only" ? ownStartByPilot : {};

  // A feed sends each pilot's first crossing (an entrant's `startedAtMs`) in qualifying and
  // never in a heads-up race (captures, 7 Oct 2026).
  const firstCrossingSupported = startType === "lap_only";

  // Passing crossings to computeRaceGaps is what makes the gap EXACT -- two pilots are
  // compared at the last boundary they have both crossed. Without them it falls back
  // to differencing totalTimeMs, which is a difference between two unrelated points on
  // track.
  const gapsByPilot = computeRaceGaps({
    order: positioned,
    totalsByPilot,
    hasProgressByPilot,
    crossingTimesByPilot: crossingTimesByPilot(judged.crossingsByPilot),
  });
  // The same gaps, paired up by contested position -- see computeBattles.
  const battles = computeBattles({
    order: positioned,
    gapsByPilot,
    hasProgressByPilot,
  });

  // The heat on the feed: round and heat number, which `session.id` publishes.
  const heatKey = `${race.roundNumber ?? "r"}-${race.heatInRound ?? "h"}`;

  // Race start anchor. The race's own start wins when it has one; otherwise it is
  // derived from how much race time pilots have demonstrably flown, so a missing start
  // costs accuracy rather than switching the live graphics off entirely.
  // `options.raceAnchor` is stateful and owned by the ingest -- without one (direct calls,
  // most tests) this is the race's start.
  const resolvedStart = options.raceAnchor
    ? options.raceAnchor.resolve({
        // The HEAT, not the class. `race.name` is the class label ("Pro") and is
        // identical for every heat in it, so keying on it means the anchor never sees a
        // heat change and carries the previous heat's start into the next one's grid.
        // This is the same identity `session.id` below is built from.
        sessionId: heatKey,
        feedStartMs: sessionStart,
        maxCrossingMs: maxCrossingMs(crossingsByPilot),
        nowMs: now,
        inProgress: flagState === "racing",
        staged: flagState === "staging",
      })
    : sessionStart;

  // How late crossings are reaching us, for the marker trail. Only against a start the feed
  // stated: one inferred from the crossings would measure its own inference. Without an
  // adapter's running measure (direct calls, most tests) a fresh one gives the default.
  const markerTrail = options.markerTrail || createMarkerTrail({ source: "race-frame" });
  markerTrail.observe({
    key: heatKey,
    crossingsByPilot,
    startOf: (pilotId) => firstCrossingAtByPilot[pilotId] ?? resolvedStart,
    nowMs: now,
    measurable: options.raceAnchor ? options.raceAnchor.diagnostics().source === "feed" : Number.isFinite(sessionStart),
  });

  // Live track graphics: the estimate each marker moves at, and where each marker is.
  // Both are published ready to render -- overlays must not derive either.
  const paceByPilot = computePaceByPilot({
    pilotIds,
    eventLapsByPilot: options.standings?.timedLapsByPilot || {},
    raceLapsByPilot: lapsByPilot,
    liveHeatId: options.liveHeatId ?? null,
    sessionId: options.standings?.sessionId ?? null,
    directorEstimateMs: options.estimatedLapTimeMs ?? null,
    markerSplits,
  });
  const positionByPilot = computePositionByPilot({
    pilotIds,
    crossingsByPilot,
    paceByPilot,
    sectorBoard,
    lapProgressByPilot,
    raceStartMs: resolvedStart,
    startType,
    firstCrossingAtByPilot,
    firstCrossingSupported,
    nowMs: now,
    placeByPilot: judged.placeByPilot,
    markerSplits,
  });
  // Heads-up only: each pilot's total time from the common start tone (empty for lap_only).
  const totalRaceTimeByPilot = computeTotalRaceTime({ totalsByPilot, startType, raceDistance });
  // Heads-up only, likewise: each entrant's gap to the leader at every timing point.
  const gapHistory = computeGapHistory({
    crossingsByPilot: judged.crossingsByPilot,
    startType,
    sectorCount: sectorBoard.sectorCount,
    paceByPilot,
  });

  // Deltas, bests and statuses come from the shared scoring module so every source
  // computes them identically. The benchmark is event-wide when `options.standings`
  // is supplied, falling back to this race. See services/raceDeltas.js.
  const {
    pilotBestConsecutive,
    pilotFastestLaps,
    pilotBest,
    pilotDelta,
    pilotFlags,
    eventBest,
    eventRecords,
  } = computeRaceDeltas({
    pilotIds,
    totalsByPilot,
    lapsByPilot: judged.lapsByPilot,
    standings: options.standings || null,
    rankingMode,
    scoringLaps,
    scorePenaltyMsByPilot: judged.scorePenaltyMsByPilot,
  });
  // The boards, with this race joined to the one it counts towards. `boardInputs` come from
  // raceStore.getBoardInputs; without them (no format) there are none.
  const { liveBoard, boards, brackets, teamBoards, seeding, throughPlaces } = buildBoards({
    inputs: options.boardInputs || null,
    standings: options.standings || null,
    live: { pilotBestConsecutive, pilotFastestLaps, pilotBest, totalsByPilot },
  });
  const throughGap = computeThroughGap({
    order: positioned,
    places: throughPlaces,
    startType,
    totalsByPilot,
    hasProgressByPilot,
    crossingTimesByPilot: crossingTimesByPilot(judged.crossingsByPilot),
  });
  const finishByPilot = computeFinishByPilot({
    pilotIds,
    rankingMode,
    sessionFinished: finished,
    scoringLaps,
    lapProgressByPilot,
    positionByPilot,
    totalRaceTimeByPilot,
    pilotBestConsecutive,
    pilotFastestLaps,
    adjustmentsByPilot: judged.adjustmentsByPilot,
  });

  // Best-N-consecutive comes from the shared scoring module, exactly as it does for the
  // mock. It used to be computed a SECOND time by a feed's own parser and written straight
  // onto totals, so `totalsByPilot.bestConsecMs` and `derived.pilotBestConsecutive[..]`
  // were two independent answers to the same question over two different lap sets. They
  // agreed on every fixture by luck, and diverged the moment an unscored lap was quick --
  // which showed the pilot as holding a "record" window at a 0.000 delta off a lap the
  // timing system had not scored.
  pilotIds.forEach((pilotId) => {
    const totals = totalsByPilot[pilotId];
    if (!totals) return;
    const best = pilotBestConsecutive[pilotId]?.bestConsecMs;
    totals.bestConsecMs = Number.isFinite(best) ? best : null;
    totals.scoringLaps = scoringLaps;
  });

  // No `source` block: the adapter manager says which source is running.
  return {
    status: {
      state: statusState,
      lastUpdateMs: options.lastUpdateMs || producedAt,
      lastError: statusState === "error" ? options.lastError || "Adapter error" : null,
    },
    clock: {
      now,
      latencyMs: options.latencyMs ?? null,
    },
    capabilities: {
      laps: true,
      rounds: true,
      teams: true,
      channels: false,
      sectors: hasSectors,
      speedTraps: laps.some((lap) => lap.speedTraps.length),
      pitStops: laps.some((lap) => lap.pitStops.length),
    },
    // No `event` block on purpose: `event` is the database's event (name, organiser,
    // location, judgingEnabled), built by eventState in server/index.js. The
    // feed's `Race.Name` is the race/class, not the event, so emitting it here would
    // overwrite the real event name on every tick. Race identity lives on `session`.
    pilots,
    session: {
      id: heatKey,
      startTime: resolvedStart,
      inProgress,
      finished,
      timingMode: "live",
      round: race.roundNumber ?? null,
      heat: race.heatInRound ?? null,
      heatId: race.heatInRound ? String(race.heatInRound) : null,
      rankingMode,
      startType,
      scoringLaps,
      raceDistance,
      distanceOpen,
      // Lap count for the distance graphics only -- NOT the lap counter's denominator.
      trackLaps,
      trackAxis: resolveTrackAxis(trackLaps),
      // The class ("FPV"), and the race's own label, the identity the overlays want
      // ("Bracket (Winners) 1-1", "Semi-Final A").
      name: race.className || null,
      information: race.label || null,
      lapCount: totalLaps,
      scoringProblems: scoringProblems({
        rulesFrom: options.rulesFrom,
        rankingMode,
        startType,
        scoringLaps,
        entrants: entrants.map(({ id }) => ({ pilotId: id, laps: feedTotalsByPilot[id].laps })),
        ownStartByPilot,
      }),
    },
    laps: toneLaps(laps, eventBest.lapMs, judged.struck),
    lastLapsByPilot,
    totalsByPilot,
    derived: {
      displayOrder,
      hasProgressByPilot,
      gapsByPilot,
      sectorBoard,
      sectorRecords,
      sectorTiming,
      lapProgressByPilot,
      raceLap: raceLapOf(lapProgressByPilot),
      paceByPilot,
      positionByPilot,
      markerTrailMs: markerTrail.trailMs(),
      totalRaceTimeByPilot,
      gapHistory,
      finishByPilot,
      adjustmentsByPilot: judged.adjustmentsByPilot,
      pilotBestConsecutive,
      eventBest,
      eventRecords,
      pilotBest,
      pilotDelta,
      pilotFlags,
      liveBoard,
      boards,
      brackets,
      teamBoards,
      seeding,
      battles,
      throughGap,
    },
    raceFlags: { state: flagState },
    announcements: [],
    meta: {
      adapterMeta: {
        path: options.adapterMeta?.path || null,
        producedAt,
      },
    },
  };
}

module.exports = normalizeRace;
