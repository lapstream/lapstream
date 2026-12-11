const { toSafeNumber, lapsByHeatPilot, flownRace } = require("./utils");
const { bestConsecutiveWindow, formatRaceTime, lapBandsOf, trapsAndStopsByPilot, trapsAndStopsRow } = require("../raceDeltas");
const { rankRace } = require("../raceRanking");
const { adjustPilot, published, countedLaps, countedLapCount, penaltyOn, fastestScore } = require("../judgedScoring");
const { raceBoard, roundBoard } = require("../boards");
const { finalDecided } = require("../finals");

// The best lap and the best window of `scoringLaps` among timed laps, with the window's laps.
function lapFigures(timed, scoringLaps) {
  const bestLap = timed.reduce(
    (best, lap) => (best === null || lap.lapTimeMs < best.lapTimeMs ? lap : best),
    null
  );
  const window = scoringLaps
    ? bestConsecutiveWindow(
        timed.filter((lap) => Number.isFinite(lap.lapNumber)).sort((a, b) => a.lapNumber - b.lapNumber),
        scoringLaps
      )
    : null;
  return { bestLap, windowMs: Number.isFinite(window?.totalMs) ? window.totalMs : null, windowLaps: window?.laps || [] };
}

// The recap's caption for the figure a race was scored on.
function recapScoringLabel(format) {
  if (format.rankingMode === "race_result") return "Race time";
  if (format.rankingMode === "fastest_laps") return `Average of ${format.scoringLaps} fastest`;
  return `Best ${format.scoringLaps} consecutive`;
}

// One pilot's row of a race's results, from their result row and laps, before ranking. In a
// judged race `adjustment` is their penalties applied (judgedScoring.js): the figures are the
// judged ones, with the timing system's alongside in `adjustments`. With no `format` (a race in
// no slot) the figures a rule decides -- the window, the average of the fastest -- are null.
function resultEntry(row, laps, adjustment, format) {
  const timed = laps.filter((lap) => lap.timed);
  const lapsTimed = timed.length;
  const lapsCredited = toSafeNumber(row.scoredLaps, null);

  // As in `getStandings`: the scored count, never lower than the laps we hold, since the
  // feed cannot say which lap a reduced count voided; else the laps we hold.
  const lapCount = Number.isFinite(lapsCredited) ? Math.max(lapsCredited, laps.length) : laps.length;

  // Time from the lap rows, falling back to the heat's official total when the pilot
  // has no rows at all -- otherwise a credited-result pilot scores as if they never flew.
  const timingTotalMs = lapsTimed
    ? timed.reduce((sum, lap) => sum + lap.lapTimeMs, 0)
    : Number.isFinite(row.totalTime)
      ? row.totalTime * 1000
      : null;
  const timing = lapFigures(timed, format?.scoringLaps);

  // Judged: struck laps out of the best lap, the window and the averages; seconds on the
  // total, and on the figure a lap-scored race ranks on. A struck lap's time stays in the
  // total, which is time flown.
  const counted = countedLaps(laps, adjustment).filter((lap) => lap.timed);
  const figures = adjustment ? lapFigures(counted, format.scoringLaps) : timing;
  const addedMs = adjustment?.addedMs ?? 0;
  const disqualified = Boolean(adjustment?.disqualified);

  // The badge: the scored count and the laps we hold a time for disagree.
  let discrepancy = null;
  if (Number.isFinite(lapsCredited) && lapsCredited !== lapsTimed) {
    discrepancy = lapsCredited > lapsTimed ? "credited" : "voided";
  }

  return {
    pilotId: String(row.pilotId),
    name: row.name || `Pilot ${row.pilotId}`,
    code: row.code || null,
    nickname: row.nickname || null,
    teamName: row.teamName || null,
    teamColor: row.teamColor || null,
    laps: countedLapCount(lapCount, adjustment),
    lapsTimed,
    lapsCredited,
    discrepancy,
    totalTimeMs: disqualified || timingTotalMs === null ? null : timingTotalMs + addedMs,
    bestLapMs: figures.bestLap ? figures.bestLap.lapTimeMs : null,
    bestLapNumber: figures.bestLap?.lapNumber ?? null,
    bestConsecMs: figures.windowMs !== null ? figures.windowMs + penaltyOn(format, "consecutive", addedMs) : null,
    // `fastestAvgMs` and the lap times it is drawn from, fastest first: what a `fastest_laps`
    // race ranks on, and what a group pools across its races (formatEngine/rank.js).
    ...(format ? fastestScore(counted, format, addedMs) : { fastestAvgMs: null, fastestLapsMs: [] }),
    // Which laps the N-fastest average is made of, for the view to mark as it marks the window.
    fastestLapNumbers: format
      ? counted
          .slice()
          .sort((a, b) => a.lapTimeMs - b.lapTimeMs)
          .slice(0, format.scoringLaps)
          .map((lap) => lap.lapNumber)
      : [],
    // Which laps the scoring window is made of, so the view can mark them. Kept
    // rather than reduced away for the same reason `getStandings` keeps it: the
    // alternative is running the window search a second time in the browser.
    bestConsecLapNumbers: figures.windowLaps.map((lap) => lap.lapNumber),
    // Over the TIMED laps that count -- a credited lap adds no time, so dividing by it
    // would report a pace nobody flew. This is what the official scoring does.
    avgLapMs: counted.length ? counted.reduce((sum, lap) => sum + lap.lapTimeMs, 0) / counted.length : null,
    // Listed last and scores nothing (raceRanking.js). The feed's own flag,
    // or the result this heat is scored from.
    didNotStart: Boolean(row.didNotStart),
    // Below even them, scoring nothing: a judged race's `dq` penalty.
    disqualified,
    // The position the timing system or the published result gave this pilot, for the
    // ties our own figures can't break. Null for a race typed in by hand.
    sourcePosition: toSafeNumber(row.sourcePosition, null),
    // What a judged race's penalties changed, with the timing system's own figures. Null for
    // a pilot with none, and in a race that isn't judged.
    // Only built for a pilot with penalties, which only a race with rules can have.
    adjustments: adjustment && published(adjustment, {
      laps: lapCount,
      totalTimeMs: timingTotalMs,
      bestLapMs: timing.bestLap ? timing.bestLap.lapTimeMs : null,
      bestConsecMs: timing.windowMs,
      fastestAvgMs: fastestScore(timed, format).fastestAvgMs,
    }),
    // Every lap, credited ones (no time) included, `struck` when a penalty says it doesn't count.
    lapList: laps.map((lap) => ({ ...lap, struck: Boolean(adjustment?.struck.has(lap)) })),
  };
}

module.exports = (ctx) => {
  const { query } = ctx.db;

  // One heat, lap by lap, in finishing order -- the results Race control shows for a race that
  // ran, and Judging's decision panel, and the only read path that exposes individual laps
  // over HTTP.
  //
  // The point of it is `discrepancy`. `lapsCredited` is the official scored count the feed
  // published (`results.scoredLaps`); `lapsTimed` is how many laps we actually hold a time
  // for. They differ only when the race director corrected the pilot, which makes the pair
  // the cheapest correction signal there is -- see migration 21 and "Voids and awards" in
  // docs/normalized-schema.md.
  //
  //   `credited`  the count exceeds our laps: a lap was awarded that the timing system
  //               missed, and no time for it exists anywhere. Officially it counts toward
  //               position and toward nothing else -- not the average, not the best lap,
  //               not the consecutive window.
  //   `voided`    the count is BELOW our laps: a lap was voided. Position cannot say
  //               which one, so nothing here guesses; the row is flagged for a human.
  //
  // Read-only. Ranked by the rules of the heat's slot (resolveHeatFormat); a race in no slot has
  // none, so `format` is null and nothing is ranked. A `format` passed in overrides the slot's,
  // for evaluating a format edit not saved yet.
  function getHeatResults(heatId, format = null) {
    const id = toSafeNumber(heatId, null);
    if (!id) return null;
    const heat = ctx.store.getHeat(id);
    if (!heat) return null;

    format = format || ctx.store.resolveHeatFormat(heat);
    const { results, penalties, official } = rankedResults(heat, format);

    return {
      heat,
      format,
      results,
      // Whether this heat is scored from a result typed in by hand rather than the live capture,
      // how old it is, and any rows of it matched to nobody.
      official,
      // Every version of the race's result, newest first, and the timing feed's own changes.
      history: ctx.store.getResultHistory(id),
      // What the head judge decided in this race, withdrawn penalties included.
      penalties,
    };
  }

  // The rows race `heatId` shows (`v_laps`, `v_results`) ranked as `format` counts them, a judged
  // race's `penalties` applied once it has `finished`. With no `format` (a race in no slot) nothing
  // ranks them: no place, listed by callsign so the order doesn't read as one.
  function rankedRows(heatId, format, { penalties = [], finished = true } = {}) {
    // Grouped as getStandings groups them, so a race's figures and the event's agree.
    const lapsByPilot = new Map();
    lapsByHeatPilot(
      query("SELECT l.pilotId, l.heatId, l.lapNumber, l.lapTime FROM v_laps l WHERE l.heatId = @heatId", { heatId })
    ).forEach((laps) => lapsByPilot.set(String(laps[0].pilotId), laps));

    // LEFT JOIN from results, then union in any pilot who has laps but no result row --
    // the heat in progress has no results written yet (`recordResult` runs at the
    // checkered), and a pilot credited a result may have no laps at all.
    const resultRows = query(
      `
        SELECT
          p.id as pilotId,
          p.name,
          p.code,
          p.nickname,
          COALESCE(t.color, p.teamColor) as teamColor,
          COALESCE(t.name, p.teamName) as teamName,
          r.totalTime,
          r.bestLap,
          r.scoredLaps,
          r.sourcePosition,
          r.didNotStart
        FROM pilots p
        LEFT JOIN v_results r ON r.pilotId = p.id AND r.heatId = @heatId
        LEFT JOIN teams t ON t.id = p.teamId
        WHERE r.heatId = @heatId
           OR p.id IN (SELECT DISTINCT l.pilotId FROM v_laps l WHERE l.heatId = @heatId)
      `,
      { heatId }
    );

    const adjustmentOf = (pilotId, laps) =>
      format?.judging === "judged"
        ? adjustPilot(laps, penalties.filter((penalty) => String(penalty.pilotId) === pilotId), { finished })
        : null;
    const entries = resultRows.map((row) => {
      const laps = lapsByPilot.get(String(row.pilotId)) || [];
      return resultEntry(row, laps, adjustmentOf(String(row.pilotId), laps), format);
    });
    if (format) return rankRace(entries, format);
    const callsign = (entry) => entry.nickname || entry.name;
    return entries.map((entry) => ({ ...entry, position: null })).sort((a, b) => callsign(a).localeCompare(callsign(b)));
  }

  // A heat's results ranked as they count: its laps and result rows, a judged race's penalties
  // applied. The core of getHeatResults, without the heat's statistics and result history, which
  // cost most of its time. `heat` needs its id and finishedAt.
  function rankedResults(heat, format) {
    const id = heat.id;
    // A judged race's penalties change its figures; seconds wait until it has run, by the
    // checkered or by an official result.
    const penalties = ctx.store.listPenalties(id);
    const official = ctx.store.getOfficialSummary(id);
    const finished = Boolean(heat.finishedAt) || Boolean(official);
    const results = rankedRows(id, format, { penalties, finished });
    return { results, penalties, official };
  }

  // Each heat's finishing order as it counts now, by heat id: `{ fullName, rankingMode, pilots:
  // [{ pilotId, name, nickname }] }`, best first, with the race in full (raceNames.js). What
  // commentary checks the results it announced against, so it reads only the order:
  // getHeatResults would take seconds over an event's heats. A race in no slot has no order, so
  // it isn't listed.
  function heatOrders(heatIds) {
    const ids = heatIds.map(Number).filter(Number.isInteger);
    if (!ids.length) return new Map();
    const heats = query(`SELECT id, eventId, sessionId, label, startedAt, finishedAt FROM heats WHERE id IN (${ids.join(", ")})`);
    const names = new Map();
    [...new Set(heats.map((heat) => heat.eventId))].forEach((eventId) =>
      ctx.store.nameRaces(eventId, heats.filter((heat) => heat.eventId === eventId)).forEach((named, id) => names.set(id, named))
    );
    return new Map(
      heats
        .map((heat) => [heat, ctx.store.resolveHeatFormat(heat)])
        .filter(([, format]) => format)
        .map(([heat, format]) => {
          const { results } = rankedResults(heat, format);
          const pilots = results.map((r) => ({ pilotId: String(r.pilotId), name: r.name, nickname: r.nickname || null }));
          return [heat.id, { fullName: names.get(heat.id).fullName, rankingMode: format.rankingMode, pilots }];
        })
    );
  }

  // Each of `rows` (by `pilotId`) with its pilot's name and nickname. A format need not list its
  // entrants, so the pilots are looked up rather than read from the format.
  function withNames(rows) {
    const pilots = new Map(ctx.store.pilotIdentities(rows.map((row) => Number(row.pilotId))).map((p) => [p.pilotId, p]));
    return rows.map((row) => ({ ...row, name: pilots.get(row.pilotId)?.name ?? null, nickname: pilots.get(row.pilotId)?.nickname ?? null }));
  }


  // The most recently FINISHED heat of an event, chronologically.
  //
  // Two things make this the right question to ask rather than "the heat before the
  // current one". `finishedAt` is stamped inside `recordRaceFinish`, in the same transaction
  // that writes the `results` and `laps` rows, so a heat that is still running has no
  // stamp and excludes itself with no special case -- and there is never a window where
  // a heat reads as finished but has no results behind it.
  //
  // Ordered on that stamp rather than on running order (session, round, heat number).
  // A race frame states no finish time at all, so the stamp is ingest
  // wall-clock and therefore genuinely chronological.
  // Running order would show the wrong race the moment a round is run out of sequence or
  // a re-fly is slotted in, and it deliberately crosses session boundaries: the last race
  // flown is the last race flown, even if the next session has already been activated.
  //
  // Only a flown race counts (flownRace): a typed-in race wasn't flown at a time we know, and
  // its `finishedAt` is when it was saved. With `inSlot`, only a race in a slot: the recap's
  // question, as a race in no slot has no ranking to show.
  function getLastFinishedHeatId(eventId = null, { inSlot = false } = {}) {
    let resolvedEventId = ctx.store.resolveEventId(eventId);
    if (!resolvedEventId) {
      const active = ctx.store.ensureActiveEvent();
      resolvedEventId = active?.id || null;
    }
    if (!resolvedEventId) return null;

    const row = ctx.db.get(
      `
        SELECT id
        FROM heats
        WHERE eventId = @eventId AND finishedAt IS NOT NULL AND ${flownRace("heats")}
          ${inSlot ? "AND EXISTS (SELECT 1 FROM slot_races sr WHERE sr.heatId = heats.id)" : ""}
        ORDER BY finishedAt DESC, id DESC
        LIMIT 1
      `,
      { eventId: resolvedEventId }
    );
    return row?.id ?? null;
  }

  // The heat whose movement on the boards the overlays report -- the "+4 places" on the
  // timing tower and the pace cards. Passed to getBoardInputs, which names its slot as the
  // one the boards are measured without.
  //
  // The heat running now, when there is one; otherwise the last heat to finish. The
  // fallback is what keeps a heat's movement on the board through the gap after it. The
  // adapters only have a live heat while one is green or has laps, and a race director
  // stages the next heat promptly -- a staged heat has neither -- so without it the chips
  // cleared the moment the next heat was loaded, which is usually straight after the
  // previous one finished, rather than when it started. With it they hold until the next
  // heat goes green; from then on they measure that heat, starting from nothing.
  function getMovementHeatId(liveHeatId = null, eventId = null) {
    return Number.isFinite(liveHeatId) ? liveHeatId : getLastFinishedHeatId(eventId);
  }

  // Whether a race of the event after this one has started. Heat rows are made at the green
  // flag, so a later id is a later race; one set up in advance has no start until its green.
  // Not a time comparison: `startedAt` is the timing system's clock, `finishedAt` the server's.
  // Only a flown race counts (flownRace): a typed-in race's row is made when it is saved, not
  // at a green.
  function laterRaceStarted(heat) {
    return Boolean(
      ctx.db.get(
        `SELECT 1 AS n FROM heats WHERE eventId = @eventId AND id > @id AND ${flownRace("heats")}
            AND (startedAt IS NOT NULL OR finishedAt IS NOT NULL) LIMIT 1`,
        { eventId: heat.eventId, id: heat.id }
      )
    );
  }

  // Whether a race's result can still change: `final` once the next race has started and, in
  // advisory mode, judging is done with it. A judged race stays `provisional` until the head
  // judge signs it off, which is not built yet (TODO.md, Judging).
  function resultStatusOf(heat, judging) {
    if (judging === "judged" || !laterRaceStarted(heat)) return "provisional";
    if (judging === "advisory" && !ctx.store.advisoryJudgingDone(heat.id)) return "provisional";
    return "final";
  }

  // The last finished heat, shaped for the recap overlay and ready to render.
  //
  // Everything the board shows is decided here, INCLUDING each lap chip's `status` --
  // the overlay maps a status onto a colour token and does not work out which lap was
  // anybody's best. That is the rule in AGENTS.md: a classification is a calculation.
  //
  // Built on `getHeatResults`, so a heat counts exactly as it does in its results on Race
  // control, and a new version of its result changes the board with it.
  //
  // The last race in a slot: one in no slot has no ranking to show. Returns null when none has
  // finished yet -- the normal state before the first race of an event, which the overlay
  // renders as nothing at all rather than an empty frame.
  function getLastRaceRecap(eventId = null) {
    const heatId = getLastFinishedHeatId(eventId, { inSlot: true });
    if (!heatId) return null;

    const detail = getHeatResults(heatId);
    if (!detail) return null;

    const { heat, format, results } = detail;

    // Each pilot's figures across the event, judged races' adjustments applied, and the
    // event's fastest lap among them, for the record chip.
    const eventTotals = ctx.store.getStandings(heat.eventId)?.totalsByPilot || {};
    const eventBestMs = Object.values(eventTotals).reduce(
      (best, totals) => (Number.isFinite(totals.bestLapMs) && (best === null || totals.bestLapMs < best) ? totals.bestLapMs : best),
      null
    );

    // The fastest lap of THIS race. Worth publishing separately from the per-lap flags
    // because a graphic wants to name the pilot who set it, and because it is usually
    // somebody other than the winner.
    let fastest = null;
    results.forEach((entry) => {
      if (!Number.isFinite(entry.bestLapMs)) return;
      if (!fastest || entry.bestLapMs < fastest.ms) {
        fastest = {
          pilotId: entry.pilotId,
          name: entry.name,
          ms: entry.bestLapMs,
          display: formatRaceTime(entry.bestLapMs),
          lapNumber: entry.bestLapNumber,
        };
      }
    });

    const leader = results[0] || null;
    const leaderScoringMs = Number.isFinite(leader?.scoringMs) ? leader.scoringMs : null;

    // Where this heat leaves each pilot on the board it counted towards: the ranking of the
    // group whose slot it fills, measured against the same group without it. A qualifying
    // heat is one of several a pilot flies, so their rank within it depends largely on who
    // they were drawn against -- the group's standing is what means something. A heat that
    // fills no slot counted towards nothing, and has no board.
    //
    // Measured on the recap's own heat rather than read off the live board, whose movement
    // heat switches when the next heat goes green while this board is still showing the
    // last one. Heavy reads, deliberately taken on this path: the recap is rebuilt when a
    // heat finishes, when its result changes and when a source changes, never per frame.
    // See the publishing note on `derived.lastRace` in docs/normalized-schema.md.
    const boardInputs = ctx.store.getBoardInputs({ eventId: heat.eventId, movementHeatId: heat.id });
    const board = raceBoard(boardInputs);
    const roundEnd = roundBoard(boardInputs);
    const decided = finalDecided(boardInputs);
    const boardRows = new Map((board ? board.rows : []).map((row) => [String(row.pilotId), row]));

    // In a heads-up race a pilot short of the leader's laps is ranked on laps, not time,
    // and their total is SHORTER than the winner's -- the D1 final's "+null" was that
    // negative gap. Their gap is stated in laps instead.
    const leaderLaps = format?.rankingMode === "race_result" ? leader?.laps ?? null : null;

    // Each pilot's top speed and pit stops in this race, worked out as the leaderboard's
    // event-wide figures are: a reading on a lap with no time doesn't count.
    const timedLaps = new Set(results.flatMap((entry) => (entry.lapList || []).filter((lap) => lap.timed).map((lap) => `${entry.pilotId}:${lap.lapNumber}`)));
    const trapsAndStops = trapsAndStopsByPilot({
      speedTraps: query("SELECT pilotId, lapStart, lapFinish, speedKph FROM speed_traps WHERE heatId = @heatId", { heatId }),
      pitStops: query("SELECT pilotId, lapStart, lapFinish, timeMs FROM pit_stops WHERE heatId = @heatId", { heatId }),
      timedLap: (reading, lapNumber) => timedLaps.has(`${reading.pilotId}:${lapNumber}`),
    });

    // The heat map ranks every pilot's laps together, so a pilot who was quicker all race has
    // a greener row than the rest. A lap that doesn't count is left out, as it is from a best.
    const lapBand = lapBandsOf(
      results.flatMap((entry) => (entry.lapList || []).filter((lap) => !lap.struck).map((lap) => lap.lapTimeMs))
    );

    const pilots = results.map((entry) => {
      const lapsDown =
        leaderLaps !== null && entry.position !== 1 && Number.isFinite(entry.laps)
          ? leaderLaps - entry.laps
          : 0;
      const gapMs =
        lapsDown <= 0 &&
        leaderScoringMs !== null &&
        Number.isFinite(entry.scoringMs) &&
        entry.position !== 1
          ? entry.scoringMs - leaderScoringMs
          : null;
      const gapTime = formatRaceTime(gapMs);
      let gapDisplay = null;
      if (lapsDown > 0 && Number.isFinite(entry.scoringMs)) {
        gapDisplay = `+${lapsDown} ${lapsDown === 1 ? "lap" : "laps"}`;
      } else if (gapTime) {
        gapDisplay = `+${gapTime}`;
      }

      const totals = eventTotals[entry.pilotId] || null;
      // Whether this heat produced the pilot's best scored figure of the event so far: their
      // best window, or in a `fastest_laps` race their best one-race average. The
      // standings figure INCLUDES this heat, so matching it means the heat set it.
      // Compared with a half-millisecond tolerance because the two figures are summed by
      // different code paths off the same floats; lap times are published to 1ms, so no
      // genuine difference can hide under that.
      const heatScoringMs = entry.scoringMs;
      // NOT `eventBestMs` -- that name already belongs to the event's best single LAP,
      // in the enclosing scope. This is the pilot's best WINDOW across the event, a
      // different figure by an order of magnitude, and shadowing the one with the other
      // silently made every lap on the board an event record.
      const eventBestScore = format?.rankingMode === "fastest_laps" ? totals?.bestFastestAvgMs : totals?.bestConsecMs;
      const eventBestScoreMs = Number.isFinite(eventBestScore) ? eventBestScore : null;
      const isPersonalBest =
        Number.isFinite(heatScoringMs) && eventBestScoreMs !== null
          ? heatScoringMs <= eventBestScoreMs + 0.5
          : false;

      return {
        position: entry.position,
        // Position on that board AFTER this heat. Null when the heat counted towards none.
        boardPosition: boardRows.get(String(entry.pilotId))?.position ?? null,
        isPersonalBest,
        // Places this heat moved them on that board, and whether it put them on it for
        // the first time -- the same pair the timing tower's chip reads.
        placesGained: boardRows.get(String(entry.pilotId))?.placesGained ?? null,
        enteredBoard: Boolean(boardRows.get(String(entry.pilotId))?.enteredBoard),
        pilotId: entry.pilotId,
        name: entry.name,
        nickname: entry.nickname,
        code: entry.code,
        teamName: entry.teamName,
        teamColor: entry.teamColor,
        lapsCounted: entry.laps,
        lapsTimed: entry.lapsTimed,
        // Whatever the session is scored on: the best-N window or the N-fastest average in
        // qualifying, total race
        // time in a heads-up heat. The label below says which, so a graphic never has to
        // branch on the ranking mode to caption its own headline figure.
        scoringMs: Number.isFinite(entry.scoringMs) ? entry.scoringMs : null,
        scoringDisplay: formatRaceTime(entry.scoringMs) || "-",
        // Over every lap flown: the time a pilot short of the scoring window has, with no score.
        totalTimeMs: Number.isFinite(entry.totalTimeMs) ? entry.totalTimeMs : null,
        // A magnitude, like every other gap in the feed -- the sign is not meaningful and
        // the display carries the leading "+".
        gapMs: gapTime ? gapMs : null,
        lapsDown: Math.max(lapsDown, 0),
        gapDisplay,
        bestLapMs: entry.bestLapMs,
        bestLapDisplay: formatRaceTime(entry.bestLapMs) || "-",
        bestLapNumber: entry.bestLapNumber,
        avgLapMs: entry.avgLapMs,
        avgLapDisplay: formatRaceTime(entry.avgLapMs) || "-",
        ...trapsAndStopsRow(trapsAndStops[String(entry.pilotId)]),
        // Flagged for a human in the race's results; carried here so a board can choose to
        // mark a result that is still under question rather than showing it as settled.
        discrepancy: entry.discrepancy,
        // A judged race's penalties: the pilot's adjustments and timing figures, null for none.
        disqualified: entry.disqualified,
        adjustments: entry.adjustments,
        laps: (entry.lapList || []).map((lap) => {
          const ms = Number.isFinite(lap.lapTimeMs) ? lap.lapTimeMs : null;
          // One status per lap, decided once, here. A lap that doesn't count is no record.
          const record = ms !== null && !lap.struck && eventBestMs !== null && ms <= eventBestMs;

          return {
            lapNumber: lap.lapNumber,
            ms,
            display: formatRaceTime(ms),
            timed: lap.timed,
            struck: lap.struck,
            // Whether this lap is one of the ones the pilot's score is actually made of.
            inScoringWindow: (entry.bestConsecLapNumbers || []).includes(lap.lapNumber),
            status: record ? "event-record" : "regular",
            lapBand: lap.struck ? null : lapBand(ms),
          };
        }),
      };
    });

    return {
      heatId: heat.id,
      eventId: heat.eventId,
      sessionId: heat.sessionId,
      sessionName: heat.sessionName || null,
      // `raceName` is the CLASS, not the heat: a frame's `className`.
      className: heat.raceName || null,
      roundName: heat.roundName || null,
      // What the race is called: `name` on its own, `fullName` for commentary, `nameInRound` for
      // a graphic beside `roundName` (raceNames.js).
      ...ctx.store.nameRaces(heat.eventId, [heat]).get(heat.id),
      heatNumber: heat.heatNumber ?? null,
      finishedAt: heat.finishedAt || null,
      resultStatus: resultStatusOf(heat, format.judging),
      // The board at the end of the round this race completed (boards.roundBoard), and the
      // final it decided (finals.finalDecided), or null.
      roundEnd: roundEnd && { ...roundEnd, rows: withNames(roundEnd.rows) },
      finalDecided: decided && { ...decided, pilots: withNames(decided.pilots) },
      // How this race is judged. Not `session.judging`, which is the race on the feed: the two
      // differ once the next race is on it, or when this result was typed in or imported.
      judging: format.judging,
      rankingMode: format.rankingMode,
      scoringLaps: format.scoringLaps,
      // Pre-captioned, for the same reason the figures are pre-formatted.
      scoringLabel: recapScoringLabel(format),
      fastestLap: fastest,
      // Whether anyone in the race has a reading, so the recap's columns stay hidden until
      // someone does.
      hasTopSpeed: pilots.some((p) => p.topSpeedKph !== null),
      hasPitStops: pilots.some((p) => p.pitStopCount > 0),
      pilots,
    };
  }

  return {
    getHeatResults,
    heatOrders,
    getLastFinishedHeatId,
    getMovementHeatId,
    getLastRaceRecap,
  };
};
