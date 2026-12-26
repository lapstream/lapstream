const { toSafeNumber, lapsByHeatPilot } = require("./utils");
// Best-N-consecutive comes from the shared scoring module so the event-wide figures here
// and the per-race figures the overlays read cannot drift. The lap-number contiguity rule
// that used to live only in this file now lives there, and applies to both.
const { bestConsecutiveWindow, trapsAndStopsByPilot, trapsAndStopsRow } = require("../raceDeltas");
const { adjustPilot, countedLaps, countedLapCount, penaltyOn, fastestScore } = require("../judgedScoring");
const { onStretchesOf } = require("../sectorStretches");

// How far off their own best a lap can be and still count as "on pace", for the
// consistency figure below. 10% is what separates a pilot holding a rhythm from one having
// a moment -- at 5% the whole field looks scrappy, at 15% a third of them score 100% and
// the figure stops discriminating. Both were measured on a real event's laps.
const CONSISTENCY_BAND = 0.1;

// The same question drawn as a distribution rather than answered with one number: ten
// bands, each 5% of the pilot's own best lap wide, counting how many laps landed in each.
//
// 5% is measured, not picked. Across 1032 timed laps of the two events in the database the
// median lap is 15.4% off its pilot's best and the 90th percentile is 47%, so 5% bands put
// 16/16/17/11/9/8/6/3/4/2 percent of the field's laps across the ten -- a shape with
// something in every band. 10% bands pile 57% of all laps into the two on the right and
// stop discriminating, which is the same failure the single figure had.
const CONSISTENCY_BAND_WIDTH = 0.05;
const CONSISTENCY_BAND_COUNT = 10;

const RANKING_MODES = new Set(["consecutive", "fastest_laps", "race_result"]);
const DEFAULT_SCORING_LAPS = 3;

function normalizeRankingMode(value) {
  return RANKING_MODES.has(value) ? value : "consecutive";
}

function positiveIntOrNull(value) {
  return Number.isInteger(value) && value > 0 ? value : null;
}

// A pilot's best figures from any one race at the window N, from their laps by heat and the
// event's judged adjustments: the best window with the laps it is made of, and the best
// average of the N fastest laps. Neither may span races, so each heat is scored on its own
// and the best taken. When N is 1 the window is the pilot's best lap by another name, which
// is the correct reading of a one-lap window.
function bestRaceFigures(byHeat, pilotId, adjustments, scoringLaps) {
  let bestConsecMs = null;
  // Kept rather than reduced away: a record graphic breaks the window down lap by lap, and
  // reconstructing it later would mean running the window search a second time elsewhere.
  let bestConsecLaps = [];
  let bestFastestAvgMs = null;
  (byHeat || new Map()).forEach((laps, heatId) => {
    const adjustment = adjustments.get(`${heatId}:${pilotId}`);
    const addedMs = adjustment?.addedMs || 0;
    const { fastestAvgMs } = fastestScore(laps.filter((lap) => lap?.timed), { rankingMode: adjustment?.rankingMode, scoringLaps }, addedMs);
    if (fastestAvgMs !== null && (bestFastestAvgMs === null || fastestAvgMs < bestFastestAvgMs)) bestFastestAvgMs = fastestAvgMs;
    const sorted = laps
      // Timed only. A voided lap leaves a hole in the numbering, which correctly denies a
      // window (see the contiguity rule in bestConsecutiveWindow), and an awarded lap has no
      // time to put in one.
      .filter((lap) => lap?.timed && Number.isFinite(lap?.lapNumber))
      .sort((a, b) => a.lapNumber - b.lapNumber);
    const best = bestConsecutiveWindow(sorted, scoringLaps);
    // A judged race's seconds go on the figure it ranks on; its laps stay as flown.
    const windowMs = Number.isFinite(best?.totalMs) ? best.totalMs + penaltyOn({ rankingMode: adjustment?.rankingMode }, "consecutive", addedMs) : null;
    if (windowMs !== null && (!Number.isFinite(bestConsecMs) || windowMs < bestConsecMs)) {
      bestConsecMs = windowMs;
      bestConsecLaps = best.laps.map((lap) => ({ lapNumber: lap.lapNumber, lapTimeMs: lap.lapTimeMs }));
    }
  });
  return { bestConsecMs, bestConsecLaps, bestFastestAvgMs };
}

module.exports = (ctx) => {
  const { query, get } = ctx.db;

  // The format of the race running in a session -- the single place it is resolved, for the
  // standings and everything downstream of them (raceDeltas, the figures, every
  // overlay). Nothing else may re-derive any of it.
  //
  // The rules are the event format's: the group of the slot the race on the feed (`liveRace`)
  // fills, as its checkered will fill it, else of the race the running order says is next in
  // the session (`liveScoring`). A session the format doesn't run, or an event without a
  // format, gets the defaults: a consecutive window at the event's scoring laps, open
  // distance. `rulesFrom` says which: the session's name, the group (`{ id, title }`, null
  // for the defaults), whether the event has a format, and why it couldn't be evaluated if
  // it couldn't -- for the warning an operator sees when a race is scored by the defaults.
  // Falls back to the event's first session when no id is given.
  //
  // `startType` is DERIVED here and only here. A race scored on consecutive laps is always
  // a self-start window; one scored on race result always runs from a common tone. It is
  // not stored, so the two cannot drift -- but it stays a distinct value because the code
  // that consumes it is asking a timing question ("does this race have a common start
  // instant?"), not a ranking one. See docs/design/ranking-modes.md.
  function resolveSessionFormat(eventId, sessionId = null, liveRace = null) {
    let session = sessionId ? ctx.store.getSession(sessionId) : null;
    if (!session) {
      const sessions = ctx.store.listSessions(eventId);
      session = sessions[0] || null;
    }
    if (!session) return { sessionId: null, ...formatFrom(eventId, null), rulesFrom: null };
    const { group, hasFormat, fault } = ctx.store.liveScoring(session, liveRace);
    return {
      sessionId: session.id,
      ...formatFrom(eventId, group),
      rulesFrom: { session: session.name, group: group ? { id: group.id, title: group.title || group.code || group.id } : null, hasFormat, fault },
    };
  }

  // The same format for a format graph's ranking group, which carries its own rules. The two
  // share `formatFrom`, so the defaults can't drift apart.
  function resolveGroupFormat(eventId, group) {
    return { sessionId: null, ...formatFrom(eventId, group) };
  }

  // Ranking mode, scoring window, race distance and judging mode from a group's rules with
  // the defaults filled in, or the defaults alone for a race no group scores (`rules` null):
  // a race outside the format is never judged.
  function formatFrom(eventId, rules) {
    const rankingMode = normalizeRankingMode(rules?.rankingMode);
    // The rules' own window, else the event default, else the club standard. The chain always
    // ends in a usable number -- there is no "no window" state.
    const event = eventId ? ctx.store.getEvent(eventId) : null;
    const scoringLaps =
      positiveIntOrNull(rules?.scoringLaps) ??
      positiveIntOrNull(event?.scoringLaps) ??
      DEFAULT_SCORING_LAPS;
    const raceDistance = positiveIntOrNull(rules?.raceDistance);
    return {
      rankingMode,
      startType: rankingMode === "race_result" ? "heads_up" : "lap_only",
      scoringLaps,
      raceDistance,
      // No fixed lap count: a time-limited window. The track bar grows with the leader
      // instead of drawing a finish line.
      distanceOpen: raceDistance === null,
      judging: rules?.judging === "advisory" || rules?.judging === "judged" ? rules.judging : "off",
    };
  }

  // How often a pilot hits their own pace: the share of their laps within
  // `CONSISTENCY_BAND` of their best, as a percentage. 100 means every lap was on it.
  //
  // This is the third measure tried here and the reasoning for each step is worth keeping,
  // because the first two both looked right and were not:
  //
  //   Standard deviation in seconds. Not comparable across pace -- a pilot on 43-second
  //   laps varying by 4.5s is steadier than one on 20-second laps varying by the same, and
  //   the raw figure calls them equal. Unreadable too: "±4.46" invites the wrong guess.
  //
  //   Best divided by median, as a percentage. Fixed both of those, but it is bounded at
  //   100 and a competent pilot's median lap is naturally within 10-15% of their best, so
  //   the whole field compressed into the 80s and 90s. Measured across a real event it
  //   spread 32 points with a standard deviation of 8.5 -- and a bar drawn from it looked
  //   full for everybody, which is the opposite of a comparison.
  //
  //   This one. Counting laps rather than averaging them spreads the same field across 80
  //   points with a standard deviation of 24.5, because it separates a pilot who is quick
  //   in bursts from one who is quick repeatedly. It also describes them better: a pilot
  //   with a tight core and a scrappy tail scored 98% on the median and 60% here, and 60
  //   is the truer number.
  //
  // Counting also means crash laps need no special handling. They simply fall outside the
  // band and are not counted, where a mean would have been dragged down by them.
  //
  // Three laps minimum. With two the pilot's best is one of them, so the answer can only
  // be 50% or 100% -- and 50% for a pilot with two wildly different laps reads as mid-table
  // rather than as bad.
  function consistencyPct(values) {
    const list = (values || []).filter((v) => Number.isFinite(v) && v > 0);
    if (list.length < 3) return null;
    const best = Math.min(...list);
    const limit = best * (1 + CONSISTENCY_BAND);
    const onPace = list.filter((v) => v <= limit).length;
    return (onPace / list.length) * 100;
  }

  // The consistency figure as a shape. Where `consistencyPct` answers "how often were you
  // on your own pace", this says how far off you were the rest of the time -- which is what
  // the single number could not: a pilot with every lap 12% off scored 0 and read as wild,
  // where they are merely a fraction outside the line that was drawn.
  //
  // Published LEFT TO RIGHT AS DRAWN: index 0 is the worst band, index 9 the tightest
  // (within 5% of their best). The overlay lays them out in array order and reverses
  // nothing. The two right-hand bands together ARE `consistencyPct`, so the chart and the
  // figure cannot disagree about the same pilot.
  //
  // The leftmost band is OPEN-ENDED -- 45% off or worse. About 9% of real laps are crash and
  // recovery laps running out to three times the pilot's best, and a chart that dropped them
  // off its left edge would report a pilot as steadier than they flew.
  //
  // `ratio` is the drawn height, against this pilot's own tallest band rather than against
  // the field: pilots have flown different numbers of laps, so a shared scale would compare
  // volume where the chart is about shape. Decided here for the same reason `lapsRatio` is
  // -- a bar height is a calculation, and overlays do not calculate (see AGENTS.md).
  //
  // Three laps minimum, the same floor as the figure: below that the shape is noise.
  function consistencyBands(values) {
    const list = (values || []).filter((v) => Number.isFinite(v) && v > 0);
    if (list.length < 3) return null;
    const best = Math.min(...list);
    const counts = new Array(CONSISTENCY_BAND_COUNT).fill(0);
    list.forEach((value) => {
      const band = Math.floor((value / best - 1) / CONSISTENCY_BAND_WIDTH);
      const index = Math.min(Math.max(band, 0), CONSISTENCY_BAND_COUNT - 1);
      counts[CONSISTENCY_BAND_COUNT - 1 - index] += 1;
    });
    const tallest = Math.max(...counts);
    return counts.map((count) => ({ count, ratio: tallest > 0 ? count / tallest : 0 }));
  }

  // Every timed lap of the event as "heatId:pilotId:lapNumber": the laps a split or a trap
  // reading may count from. A credited lap has no time, so it isn't one.
  function timedLapKeys(lapsByKey) {
    const timedLaps = new Set();
    lapsByKey.forEach((laps, key) => {
      laps.forEach((lap) => {
        if (lap.timed) timedLaps.add(`${key}:${lap.lapNumber}`);
      });
    });
    return timedLaps;
  }

  // The stored splits of the laps the event is scored from, by `heatId:pilotId:lapNumber`: a
  // lap a typed-in or imported result left out has none. Each is `{ pilotId, ms }`, `ms` in
  // sector order (sector indexes are positions within the lap, as the live sector board
  // numbers them), null where a split is missing. In heat, then lap number order.
  //
  // The sectors are the live race's, or between races the last race timed through any, and a lap
  // flown with the split timers elsewhere has times only for the stretches they share (sectorStretches.js).
  function splitsOf(eventId, lapsByKey, liveRace) {
    const timedLaps = timedLapKeys(lapsByKey);
    const byLap = new Map();
    const rows = query(
      `
        SELECT l.heatId, l.pilotId, l.lapNumber, s.sectorIndex, s.timeMs, h.timingPointsJson
        FROM lap_sectors s
        JOIN laps l ON l.id = s.lapId
        JOIN heats h ON h.id = l.heatId
        WHERE h.eventId = @eventId AND s.timeMs IS NOT NULL
        ORDER BY l.heatId, l.lapNumber, s.sectorIndex
      `,
      { eventId }
    );
    rows.forEach((row) => {
      const key = `${row.heatId}:${row.pilotId}:${row.lapNumber}`;
      if (!timedLaps.has(key)) return;
      if (!byLap.has(key)) byLap.set(key, { pilotId: String(row.pilotId), ms: [], timingPoints: JSON.parse(row.timingPointsJson) });
      byLap.get(key).ms[row.sectorIndex - 1] = row.timeMs;
    });
    const live = liveRace?.timingPoints;
    const asNow = onStretchesOf(live === null || live?.length ? live : JSON.parse(rows.at(-1)?.timingPointsJson ?? null));
    byLap.forEach((lap, key) => {
      const ms = asNow(Array.from(lap.ms, (time) => time ?? null), lap.timingPoints);
      if (ms) byLap.set(key, { pilotId: lap.pilotId, ms });
      else byLap.delete(key);
    });
    return byLap;
  }

  // The event's fastest split per sector and who set it, `{ [sectorIndex]: { ms, pilotId } }`.
  // Strictly faster wins, so the first to set a time keeps it.
  function bestSectorsOf(splits) {
    const best = {};
    splits.forEach(({ pilotId, ms }) =>
      ms.forEach((timeMs, i) => {
        if (Number.isFinite(timeMs) && !(timeMs >= best[i + 1]?.ms)) best[i + 1] = { ms: timeMs, pilotId };
      })
    );
    return best;
  }

  // Each pilot's top speed and pit stops across the event's finished races, from the stored
  // readings (`trapsAndStopsByPilot` in raceDeltas.js). A reading on a lap the event isn't
  // scored from doesn't count, as for the sector records above.
  function eventTrapsAndStops(eventId, lapsByKey) {
    const timedLaps = timedLapKeys(lapsByKey);
    const readings = (table, columns) =>
      query(`SELECT r.pilotId, r.heatId, r.lapStart, r.lapFinish, ${columns} FROM ${table} r JOIN heats h ON h.id = r.heatId WHERE h.eventId = @eventId`, { eventId });
    return trapsAndStopsByPilot({
      speedTraps: readings("speed_traps", "r.speedKph"),
      pitStops: readings("pit_stops", "r.timeMs"),
      timedLap: (reading, lapNumber) => timedLaps.has(`${reading.heatId}:${reading.pilotId}:${lapNumber}`),
    });
  }

  // The adjustments of each pilot penalised in a judged race of the event (judgedScoring.js; a race
  // in no slot isn't judged, so its penalties wait until it is in one),
  // by "heatId:pilotId", from the laps as flown (`lapsByKey`), each with its race's
  // `rankingMode`, which says which figure its seconds go on (penaltyOn). A race's format is
  // only resolved when it has a penalty, which is rare.
  function judgedAdjustments(eventId, lapsByKey) {
    const rows = query(
      `
        SELECT pe.*, h.eventId, h.sessionId,
               (h.finishedAt IS NOT NULL OR EXISTS (SELECT 1 FROM v_official_results o WHERE o.heatId = h.id)) AS finished
          FROM penalties pe
          JOIN heats h ON h.id = pe.heatId
         WHERE h.eventId = @eventId AND pe.withdrawnAt IS NULL
      `,
      { eventId }
    );
    const formats = new Map();
    const byKey = new Map();
    rows.forEach((row) => {
      if (!formats.has(row.heatId)) {
        formats.set(row.heatId, ctx.store.resolveHeatFormat({ id: row.heatId, eventId: row.eventId, sessionId: row.sessionId }));
      }
      const format = formats.get(row.heatId);
      if (format?.judging !== "judged") return;
      const key = `${row.heatId}:${row.pilotId}`;
      if (!byKey.has(key)) byKey.set(key, { penalties: [], finished: Boolean(row.finished), rankingMode: format.rankingMode });
      byKey.get(key).penalties.push(row);
    });
    const adjustments = new Map();
    byKey.forEach(({ penalties, finished, rankingMode }, key) => {
      const adjustment = adjustPilot(lapsByKey.get(key) || [], penalties, { finished });
      if (adjustment) adjustments.set(key, { ...adjustment, rankingMode });
    });
    return adjustments;
  }

  // The race being flown: the event's newest timed race, until it finishes. A race fills its slot
  // at the checkered, so this is how the race in progress counts in the event's figures as it
  // runs. A race left unfinished stops counting once a later one starts, as a restart does.
  // Typed-in races are passed over: one saved during a live race would otherwise be the newest,
  // and the live race would stop counting until it ended. A race marked Not a race isn't passed
  // over: it has finished, so a race left unfinished before it stays out. Null when the newest
  // timed race has finished or is already in a slot.
  function raceBeingFlown(eventId) {
    const newest = get(
      "SELECT id, finishedAt FROM heats WHERE eventId = @eventId AND source IS NOT 'manual' ORDER BY id DESC LIMIT 1",
      { eventId }
    );
    if (!newest || newest.finishedAt) return null;
    return get("SELECT 1 AS filled FROM slot_races WHERE heatId = @heatId", { heatId: newest.id }) ? null : newest.id;
  }

  // Every pilot's figures across the event: laps, best lap and best window, lap times and
  // consistency, at the scoring window of the race in progress. What counts is each slot's
  // result and the race being flown; a race in no slot counts for nothing. Not a ranking -- the format's
  // groups rank pilots (services/boards.js). The records, the personal-best deltas and the
  // consistency charts read these, so they stay event-wide whichever board is on screen.
  // `liveRace` is the race on the feed, whose slot's rules score it (resolveSessionFormat).
  function getStandings(eventId = null, sessionId = null, liveRace = null) {
    const resolvedEventId = ctx.store.resolveEventId(eventId);
    if (!resolvedEventId) {
      return {
        eventId: null,
        sessionId: null,
        rankingMode: "consecutive",
        startType: "lap_only",
        scoringLaps: DEFAULT_SCORING_LAPS,
        raceDistance: null,
        distanceOpen: true,
        judging: "off",
        rulesFrom: null,
        pilots: [],
        totalsByPilot: {},
        lastLapsByPilot: {},
        timedLapsByPilot: {},
        bestSectors: {},
      };
    }

    const {
      sessionId: scoringSessionId,
      rankingMode,
      startType,
      scoringLaps,
      raceDistance,
      distanceOpen,
      judging,
      rulesFrom,
    } = resolveSessionFormat(resolvedEventId, sessionId, liveRace);

    const counted = { eventId: resolvedEventId, flownId: raceBeingFlown(resolvedEventId) };
    const rows = query(
      `
        SELECT
          l.pilotId,
          l.heatId,
          l.slotKey,
          h.sessionId,
          h.source,
          l.lapTime,
          l.lapNumber,
          p.name,
          p.code,
          p.nickname,
          p.teamId,
          p.teamName,
          p.teamColor,
          t.logoExt
        FROM (
          SELECT pilotId, heatId, slotKey, lapTime, lapNumber FROM v_slot_laps WHERE eventId = @eventId
          UNION ALL
          SELECT pilotId, heatId, NULL, lapTime, lapNumber FROM laps WHERE heatId = @flownId
        ) l
        LEFT JOIN heats h ON h.id = l.heatId
        JOIN pilots p ON p.id = l.pilotId
        LEFT JOIN teams t ON t.id = p.teamId
        ORDER BY h.source IS NOT 'manual', l.heatId, l.pilotId, l.lapNumber
      `,
      counted
    );
    // A counted race's session is the one its slot runs in, which the format says; only the race
    // being flown, in no slot yet, goes by its own.
    if (rows.some((row) => row.slotKey != null)) {
      const sessions = ctx.store.slotSessions(resolvedEventId);
      rows.forEach((row) => {
        if (row.slotKey != null) row.sessionId = sessions.get(row.slotKey) ?? null;
      });
    }

    // The per-heat RESULT rows, which carry two things the lap rows cannot.
    //
    //  - `scoredLaps`: the official count from the feed. The race director can credit a
    //    pilot a lap the timing system missed, and no lap object is ever published for
    //    it -- so counting lap rows undercounts exactly the pilots who were corrected.
    //  - `totalTime`: the pilot's race time as the feed stated it. Needed when a heat
    //    produced no lap rows at all but still has an official time and placing.
    //
    // Written at the checkered flag only (`recordResult`), so the heat in progress has
    // no row here and falls back to the lap rows below. See migration 21.
    const resultRows = query(
      `
        SELECT
          r.pilotId,
          r.heatId,
          r.slotKey,
          r.totalTime,
          r.scoredLaps,
          p.name,
          p.code,
          p.nickname,
          p.teamId,
          p.teamName,
          p.teamColor,
          t.logoExt
        FROM (
          SELECT pilotId, heatId, slotKey, totalTime, scoredLaps FROM v_slot_results WHERE eventId = @eventId
          UNION ALL
          SELECT pilotId, heatId, NULL, totalTime, scoredLaps FROM results WHERE heatId = @flownId
        ) r
        JOIN pilots p ON p.id = r.pilotId
        LEFT JOIN teams t ON t.id = p.teamId
        ORDER BY r.heatId, r.slotKey, r.pilotId
      `,
      counted
    );

    if (!rows.length && !resultRows.length) {
      return {
        eventId: resolvedEventId,
        sessionId: scoringSessionId,
        rankingMode,
        startType,
        scoringLaps,
        raceDistance,
        distanceOpen,
        judging,
        rulesFrom,
        pilots: [],
        totalsByPilot: {},
        lastLapsByPilot: {},
        timedLapsByPilot: {},
        bestSectors: {},
      };
    }

    const pilotsById = new Map();
    const lapsByPilot = new Map();
    // pilotId -> race -> { creditedLaps, totalTimeMs }
    const resultsByPilot = new Map();

    // Both queries select the same pilot columns, so either can be the row that first
    // introduces a pilot to the list. A pilot whose heat produced no lap rows at all --
    // credited a result with `LapsData` empty -- is only ever seen by the results query,
    // and before this existed they were absent from the standings entirely.
    const ensurePilotEntry = (row, pilotId) => {
      if (pilotsById.has(pilotId)) return;
      pilotsById.set(pilotId, {
        id: pilotId,
        // Headshots are addressed by pilot id (see the display block in index.js), so
        // event pilots not in the current heat resolve one the same way those in it do.
        headshotId: pilotId,
        name: row.name || `Pilot ${pilotId}`,
        code: row.code || null,
        // Selected for the same reason `code` is: this list is the whole EVENT, and an
        // overlay set to show nicknames resolves most of its rows from here rather than
        // from the current heat's pilots. Left off, `pilotDisplayName` fell back to the
        // full name for every pilot not in the heat on screen -- so the timing tower
        // showed four nicknames and the rest full names, in one column, at once.
        nickname: row.nickname || null,
        team: row.teamName || null,
        teamId: row.teamId || null,
        teamColor: row.teamColor || null,
        logoExt: row.logoExt || null,
      });
    };

    resultRows.forEach((row) => {
      const pilotId = String(row.pilotId);
      ensurePilotEntry(row, pilotId);
      if (!resultsByPilot.has(pilotId)) resultsByPilot.set(pilotId, new Map());
      resultsByPilot.get(pilotId).set(row.heatId, {
        creditedLaps: toSafeNumber(row.scoredLaps, null),
        totalTimeMs: Number.isFinite(row.totalTime) ? row.totalTime * 1000 : null,
      });
    });

    rows.forEach((row) => ensurePilotEntry(row, String(row.pilotId)));

    // Grouped as getHeatResults groups them, so the event's figures and each race's agree.
    const lapsByKey = lapsByHeatPilot(rows);
    // The laps the event's figures count: a judged race's struck laps are out, and a pilot it
    // disqualified has none from it -- that race counts for nothing.
    const adjustments = judgedAdjustments(resolvedEventId, lapsByKey);
    const countedByKey = new Map();
    lapsByKey.forEach((laps, key) => {
      const adjustment = adjustments.get(key);
      if (!adjustment?.disqualified) countedByKey.set(key, countedLaps(laps, adjustment));
    });

    countedByKey.forEach((laps) => {
      const pilotId = String(laps[0].pilotId);
      if (!lapsByPilot.has(pilotId)) {
        lapsByPilot.set(pilotId, { all: [], byHeat: new Map() });
      }
      const bucket = lapsByPilot.get(pilotId);
      bucket.all.push(...laps);
      bucket.byHeat.set(laps[0].heatId, laps);
    });

    const splits = splitsOf(resolvedEventId, countedByKey, liveRace);
    const bestSectors = bestSectorsOf(splits);
    const trapsAndStops = eventTrapsAndStops(resolvedEventId, countedByKey);

    const totalsByPilot = {};
    const lastLapsByPilot = {};
    // Every timed lap the pilot has flown this event, kept rather than reduced away, with
    // the heat, session and lap number it was, and its splits. Oldest race first, typed-in races
    // ahead of every timed one, as when they flew isn't known. The query above already loads
    // these rows; the live-graphics pace estimator weighs recent heats more, leaves lap 1 out of
    // a pilot's usual lap, measures each session's lap 1 and splits a lap into sectors.
    const timedLapsByPilot = {};

    pilotsById.forEach((pilot, pilotId) => {
      const lapsEntry = lapsByPilot.get(pilotId);
      const resultsForPilot = resultsByPilot.get(pilotId) || new Map();
      const races = new Set([
        ...(lapsEntry?.byHeat ? lapsEntry.byHeat.keys() : []),
        ...resultsForPilot.keys(),
      ]);

      // TIMED laps only: a credited lap has no time to contribute. Everything time-derived
      // below is built from this list.
      const allLaps = (lapsEntry?.all || []).filter((lap) => lap?.timed && Number.isFinite(lap?.lapTimeMs));
      // Laps we hold a TIME for. Everything time-derived divides by this -- average lap,
      // and the pace figures downstream of it -- because a credited lap contributes no
      // time and must not dilute them. This is what the official scoring does: in
      // Bracket (Losers) 2-2, Zap's published average is 42.993 = 85.986 / 2, over the
      // two timed laps, not 85.986 / 3 over the credited three.
      const lapsTimed = allLaps.length;

      // Laps that COUNT, per heat: the scored count, never lower than the laps we hold --
      // the feed cannot say WHICH lap a reduced count voided, so acting on it downwards would
      // drop a real lap at random; a typed-in or imported result says which. Without a
      // scored count, the laps we hold. Less a judged race's adjustments.
      //
      // Time is summed from the laps, falling back to the heat's official total only when a
      // heat produced no laps at all.
      let totalLaps = 0;
      let totalTimeMs = 0;
      races.forEach((race) => {
        const key = `${race}:${pilotId}`;
        const adjustment = adjustments.get(key);
        if (adjustment?.disqualified) return;
        const flown = lapsByKey.get(key)?.length ?? 0;
        const heatLaps = lapsEntry?.byHeat?.get(race) || [];
        const timedLaps = heatLaps.filter((lap) => lap.timed);
        const result = resultsForPilot.get(race);
        const credited = result?.creditedLaps;
        totalLaps += countedLapCount(Number.isFinite(credited) ? Math.max(credited, flown) : flown, adjustment);

        totalTimeMs += timedLaps.length
          ? timedLaps.reduce((sum, lap) => sum + (lap.lapTimeMs || 0), 0)
          : Number.isFinite(result?.totalTimeMs)
            ? result.totalTimeMs
            : 0;
      });

      // The lap itself, not just its figure: an event-record graphic names the lap it
      // was, and only the row it came from can say. Strictly better wins, so the first
      // of two identical laps keeps the record.
      const bestLap = allLaps.reduce(
        (best, lap) => (best === null || lap.lapTimeMs < best.lapTimeMs ? lap : best),
        null
      );

      const { bestConsecMs, bestConsecLaps, bestFastestAvgMs } = bestRaceFigures(lapsEntry?.byHeat, pilotId, adjustments, scoringLaps);

      timedLapsByPilot[pilotId] = allLaps.map(({ heatId, sessionId, lapNumber, lapTimeMs }) => ({
        heatId,
        sessionId,
        lapNumber,
        lapTimeMs,
        sectorsMs: splits.get(`${heatId}:${pilotId}:${lapNumber}`)?.ms || null,
      }));
      const lapTimes = allLaps.map((lap) => lap.lapTimeMs);

      totalsByPilot[pilotId] = {
        laps: totalLaps,
        // Laps we hold a time for, alongside the laps that count. They differ only when
        // the race director credited a lap the timing system never recorded, which makes
        // the pair the cheapest correction signal there is -- a race's results flag a pilot on
        // exactly this (`discrepancy`).
        lapsTimed,
        bestLapMs: bestLap ? bestLap.lapTimeMs : null,
        bestLapNumber: bestLap?.lapNumber ?? null,
        bestConsecMs,
        bestConsecLaps,
        bestFastestAvgMs,
        scoringLaps,
        // Over TIMED laps, never credited ones -- a credited lap adds no time, so
        // dividing by it would report a pace nobody flew.
        avgLapMs: lapsTimed ? totalTimeMs / lapsTimed : null,
        // How repeatable the pilot is, 0-100: the share of their laps flown on their own
        // pace. See `consistencyPct` for why it counts laps rather than averaging them.
        //
        // Over the SAME laps the other figures use, so it cannot disagree with them:
        // `allLaps` already has voided laps removed and credited laps (which carry no
        // time) absent.
        lapConsistencyPct: consistencyPct(lapTimes),
        // The same laps as a distribution, for the graphics that draw the spread instead
        // of printing the figure. See `consistencyBands` for the band width and the order.
        lapConsistencyBands: consistencyBands(lapTimes),
        // Top speed and pit stops, for the leaderboard's columns.
        ...trapsAndStopsRow(trapsAndStops[pilotId]),
      };

      // The pilot's most recent lap: the highest lap number of the latest heat they flew.
      // `allLaps` spans the whole event, so lap number alone would pick their longest heat
      // rather than their last one. Heat ids ascend with creation, which is the simplest
      // honest ordering available here -- no lap carries a time of its own.
      //
      // This used to compare a per-lap `timestamp` first. That was a heat-level write time,
      // so every lap of a heat tied on it, the comparison never fired, and the reduce kept
      // lap 1 of the latest heat and called it the pilot's last. The column is gone.
      //
      // A typed-in race ranks below every timed one: its id says when it was saved, not flown.
      const flownOrder = (lap) => (lap.source === "manual" ? 0 : toSafeNumber(lap.heatId, 0));
      const lastLap = allLaps.reduce((latest, lap) => {
        if (!latest) return lap;
        const lapHeat = flownOrder(lap);
        const latestHeat = flownOrder(latest);
        if (lapHeat !== latestHeat) return lapHeat > latestHeat ? lap : latest;
        return toSafeNumber(lap.lapNumber, 0) > toSafeNumber(latest.lapNumber, 0) ? lap : latest;
      }, null);
      if (lastLap) {
        lastLapsByPilot[pilotId] = {
          idx: lastLap.lapNumber,
          lapTimeMs: lastLap.lapTimeMs,
          valid: true,
          sectors: [],
          speedTraps: [],
          pitStops: [],
        };
      }
    });

    return {
      eventId: resolvedEventId,
      sessionId: scoringSessionId,
      rankingMode,
      startType,
      scoringLaps,
      raceDistance,
      distanceOpen,
      judging,
      rulesFrom,
      pilots: Array.from(pilotsById.values()).sort((a, b) => a.name.localeCompare(b.name)),
      totalsByPilot,
      lastLapsByPilot,
      timedLapsByPilot,
      bestSectors,
    };
  }

  // The two resolvers are exported so the per-heat results view and the format service
  // resolve a format through the same functions rather than re-deriving it. `formatFrom`
  // stays the only place the chain (group rules -> event default -> club standard) is walked.
  return { getStandings, resolveSessionFormat, resolveGroupFormat };
};
