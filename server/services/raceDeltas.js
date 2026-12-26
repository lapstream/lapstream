// Shared scoring maths — deltas and gaps — for every timing source.
//
// These used to be duplicated across an outside feed's figures, the mock's and `index.js`,
// which is how they drifted apart. Every source's figures now come from
// `normalizeRace.js`, which calls this -- see AGENTS.md, "Architecture rules": the
// server calculates, overlays only present.

const { buildCrossings } = require("./lapModel");
const { fastestLapTimes, averageOfFastest } = require("./raceRanking");

const EPSILON = 0.0001;

// Laps that count toward pace metrics.
//
// The laps with a time: every one of them, voided or not, because the live feed can't say which
// were voided. A feed publishes a scored COUNT (an entrant's `scoredLaps`), but a lap carries only
// its number and time. Excluding laps by position (assuming the unscored ones trail) was tried and
// removed: a void mid-list then drops a good lap and keeps the bad one, which is worse than not
// filtering at all. A void the feed can't place is put right after the race, by editing the result.
// See docs/normalized-schema.md, "Sources and the race frame".
function timedLaps(laps) {
  return (laps || []).filter((lap) => typeof lap?.lapTimeMs === "number");
}

// Smallest finite value in a list, or null when there are none.
function minOf(values) {
  return values
    .filter((v) => Number.isFinite(v))
    .reduce((min, v) => (min === null || v < min ? v : min), null);
}

// A single pilot's own best across the whole event, per count.
//
// Distinct from `computeEventRecords`, which takes the minimum across every pilot --
// that is the FIELD's best. This is the pilot's personal best, which is what a "TO PB"
// delta measures against.
//
// Like `computeEventRecords`, this is a minimum across what is recorded and what is being
// flown now -- for the same reason. A PB read from standings alone goes stale the moment
// the pilot improves on it, and the delta would read negative until the lap is persisted
// (never, under the mock). Including the race means "TO PB" is never negative: you cannot
// be faster than your own best when your best includes right now. 0.000 is the correct
// and expected reading for a pilot who has just set their personal best.
function pilotEventBests(standings, pilotId, raceBests) {
  const totals = standings?.totalsByPilot?.[pilotId] || null;
  return {
    lapMs: minOf([totals?.bestLapMs, raceBests?.lapMs]),
    consecMs: minOf([totals?.bestConsecMs, raceBests?.consecMs]),
    fastestAvgMs: minOf([totals?.bestFastestAvgMs, raceBests?.fastestAvgMs]),
  };
}

// Who holds the event's records, and what they are made of.
//
// `eventBest` says WHAT the benchmark is; this says WHO set it, and for the window WHICH
// laps it consists of. That is a different question -- the one a record graphic asks --
// and the two cannot drift, because the benchmark is read back off this rather than
// derived a second time (see computeRaceDeltas).
//
// Each record is the best of everything RECORDED across the event and everything
// happening in the race right now. Both halves are needed, and it must be a minimum
// rather than a preference: standings only move when laps are written to the database, so
// on their own they go stale the instant someone beats the record (and under the mock,
// which persists nothing live, they never move at all), while the race in progress covers
// only the pilots currently flying. Taking the minimum also keeps the first heat working,
// where nothing is recorded yet and the race is all there is.
//
// A lap number is only published when the source supplied the lap list the figure came
// from -- a feed that states a best lap as a bare aggregate cannot say which lap it was,
// and a guessed number would be worse than none.
function computeEventRecords({ standings = null, raceRecordsByPilot = {} } = {}) {
  const totals = standings?.totalsByPilot || {};
  const windowLaps =
    Number.isInteger(standings?.scoringLaps) && standings.scoringLaps > 0
      ? standings.scoringLaps
      : null;

  const ids = new Set([
    ...Object.keys(totals).map(String),
    ...Object.keys(raceRecordsByPilot).map(String),
  ]);

  let fastestLap = null;
  let fastestConsec = null;

  // Strictly better wins, so the first holder keeps a record another pilot merely equals.
  // Two pilots tying to the millisecond is not a case worth an ordering rule.
  ids.forEach((pilotId) => {
    const persisted = totals[pilotId] || {};
    const live = raceRecordsByPilot[pilotId] || {};

    [
      { ms: persisted.bestLapMs, lapNumber: persisted.bestLapNumber ?? null },
      { ms: live.lapMs, lapNumber: live.lapNumber ?? null },
    ].forEach((candidate) => {
      if (!Number.isFinite(candidate.ms)) return;
      if (fastestLap && candidate.ms >= fastestLap.ms) return;
      fastestLap = { pilotId, ms: candidate.ms, lapNumber: candidate.lapNumber };
    });

    [
      { ms: persisted.bestConsecMs, laps: persisted.bestConsecLaps || [] },
      { ms: live.consecMs, laps: live.consecLaps || [] },
    ].forEach((candidate) => {
      if (!Number.isFinite(candidate.ms)) return;
      if (fastestConsec && candidate.ms >= fastestConsec.ms) return;
      fastestConsec = { pilotId, ms: candidate.ms, laps: candidate.laps };
    });
  });

  return {
    fastestLap: fastestLap
      ? {
          pilotId: fastestLap.pilotId,
          ms: fastestLap.ms,
          display: formatRaceTime(fastestLap.ms),
          lapNumber: fastestLap.lapNumber,
        }
      : null,
    fastestConsec: fastestConsec
      ? {
          pilotId: fastestConsec.pilotId,
          ms: fastestConsec.ms,
          display: formatRaceTime(fastestConsec.ms),
          // The window actually flown, not the window asked for. They are the same
          // number in every normal case; they differ only for a source that published a
          // figure without the laps behind it, and then the count is all there is.
          count: fastestConsec.laps.length || windowLaps,
          laps: fastestConsec.laps.map((lap) => ({
            lapNumber: lapNumberOf(lap),
            ms: lap.lapTimeMs,
            display: formatRaceTime(lap.lapTimeMs),
          })),
        }
      : null,
  };
}

// Lap number for adjacency purposes. Feed-derived laps carry `idx`, laps read back from
// the database carry `lapNumber`; both mean the same thing.
function lapNumberOf(lap) {
  const n = lap?.idx ?? lap?.lapNumber;
  return Number.isFinite(n) && n > 0 ? n : null;
}

// Best window of `count` genuinely consecutive laps: its total, and the laps in it.
//
// "Consecutive" means flown back to back, so adjacency is checked on lap NUMBER, not on
// array position. If lap 7 is missing -- voided by the race director, dropped by the
// timing system, or simply absent from the rows we were handed -- then laps 6 and 8 are
// not consecutive, and summing them anyway invents a best-N that nobody flew. It is
// always too fast, so it wins, which is the worst way for it to be wrong.
//
// Laps without a usable number fall back to array order: some sources do not number laps,
// and refusing to score them at all would be worse than trusting the order they arrived
// in. Input is sorted defensively so callers need not guarantee order.
function bestConsecutiveWindow(completed, count) {
  if (!Array.isArray(completed) || completed.length < count) return null;
  const laps = completed
    .slice()
    .sort((a, b) => (lapNumberOf(a) ?? 0) - (lapNumberOf(b) ?? 0));

  let best = null;
  for (let i = 0; i <= laps.length - count; i += 1) {
    const window = laps.slice(i, i + count);
    if (!window.every((lap) => Number.isFinite(lap?.lapTimeMs))) continue;
    const numbers = window.map(lapNumberOf);
    const numbered = numbers.every((n) => n !== null);
    if (numbered && !numbers.every((n, j) => j === 0 || n === numbers[j - 1] + 1)) continue;
    const sum = window.reduce((acc, lap) => acc + lap.lapTimeMs, 0);
    if (best === null || sum < best.totalMs) best = { totalMs: sum, laps: window };
  }
  return best;
}

// The window's figure alone, for the callers that only want the number.
function bestConsecutive(completed, count) {
  const best = bestConsecutiveWindow(completed, count);
  return best ? best.totalMs : null;
}

// Classify a pilot's best N-consecutive against the event benchmark.
function bestStatus(value, benchmark) {
  if (!Number.isFinite(value)) return null;
  if (!Number.isFinite(benchmark)) return "personal-best";
  if (Math.abs(value - benchmark) < EPSILON) return "record";
  return value < benchmark ? "personal-best" : "regular";
}

// Classify a pilot's most recent N-consecutive window against the event benchmark,
// falling back to comparing with their own best when it isn't a record.
function latestStatus(value, benchmark, pilotBestValue) {
  if (!Number.isFinite(value)) return null;
  if (!Number.isFinite(benchmark)) return "personal-best";
  if (Math.abs(value - benchmark) < EPSILON) return "record";
  if (Number.isFinite(pilotBestValue) && Math.abs(value - pilotBestValue) < EPSILON) return "personal-best";
  if (Number.isFinite(pilotBestValue) && value < pilotBestValue) return "personal-best";
  return "regular";
}

// --- Pace bands ---------------------------------------------------------------------
//
// The field is split by how far off the leader each pilot is, on a fixed scale. Every
// band is a sentence a commentator can say -- "within two percent of the leader" -- and it
// means the same thing in every race, at every event, forever.
//
// This replaced a gap-finding clusterer, and the reason is worth recording because the
// gap version was not wrong, it was answering a question real fields do not have an answer
// to. It looked for unusually large gaps between neighbouring times and named the blocks
// between them. Measured against a real 37-pilot heat: median gap 0.2s, and the five
// largest gaps 7.4x, 3.6x, 3.2x, 3.0x, 2.8x of it -- a smooth decay with one isolated
// pilot at the back and no cliff anywhere. There are no groups in a single-class field;
// there is a continuum. The clusterer correctly reported one group of 36 and a straggler,
// which is true and useless.
//
// What made it look workable was the graphic it was modelled on, whose field ran 39s to
// 102s -- a 161% spread mixing wildly different ability levels, with gaps of 17.9x, 14.5x
// and 12.2x the median. Genuine cliffs, because that was an open event rather than a race
// class. Tuning to that data was tuning to an accident of it.
//
// Fixed bands also buy two things gap-finding could not. They are stable tick to tick, so
// nothing renames itself mid-race when one pilot improves by a tenth. And in a close heat
// the slow bands are simply empty -- nobody gets captioned a backmarker for being two
// percent off the pace, without needing a special case to prevent it.
//
// Thresholds are a fraction slower than the leader. The first four were tuned to a real
// single-class field (37 pilots, 61-72s, +16.8% spread), where they give groups of 6, 6,
// 12, 12 and 1 -- and a field that tight never reaches the wider bands, so they leave it
// untouched.
//
// The wider bands are for a mixed-ability championship field. The BDRA British
// Championships 2026 qualifying ran 46.8s to 2:11 (+180%): with the ladder stopping at 15%,
// everyone from third place down -- 21 of 23 pilots -- landed in one "Backmarkers" group.
// Roughly doubling steps (15, 30, 60, 100%) split that field 1 / 1 / 5 / 5 / 6 / 5.
//
// Eight bands is the ceiling: each has its own colour (tokens.css, --overlay-pace-group-c1..c8,
// validated as a set), and a categorical palette does not go past eight. To change the
// shape, move thresholds -- do not add a ninth band.
//
// Names say how close a band is to the leader's pace, never a place in the field: empty
// bands are dropped, so any band can be the second one shown, and a positional name ("Mid
// pack") read wrong the moment the one before it was empty.
//
// A pilot sitting on a threshold can flip bands tick to tick. Not seen on air (Oct 2026); if
// it is, make the band sticky rather than adding thresholds.
const PACE_BANDS = [
  { max: 0.02, label: "Leaders" },
  { max: 0.05, label: "Front runners" },
  { max: 0.1, label: "Contenders" },
  { max: 0.15, label: "Chase pack" },
  { max: 0.3, label: "Pursuit pack" },
  { max: 0.6, label: "Rear pack" },
  { max: 1.0, label: "Tail enders" },
  // More than double the leader's time.
  { max: Infinity, label: "Backmarkers" },
];

// Group a ranked board into pace bands, ready to render.
//
// The board is already sorted, so this only has to bucket it. Empty bands are dropped --
// that is what collapses a close heat to one or two groups -- but a band keeps its own
// position in `id` and `index` whether or not the ones before it are occupied, so a
// band's colour means the same thing in every race. The leader is always at 0% and so
// always occupies the first band; a field with one group is therefore always "Leaders".
//
// Pilots with no qualifying figure yet are not banded -- there is nothing to measure them
// against -- and are published as a trailing block of their own so an overlay can still
// give them a row without inventing a group for them.
function computePaceClusters(ranking) {
  const achieved = ranking.filter((entry) => entry.achieved);
  const leaderMs = achieved.length ? achieved[0].scoringMs : null;
  const clusters = [];

  if (Number.isFinite(leaderMs) && leaderMs > 0) {
    const banded = PACE_BANDS.map(() => []);
    achieved.forEach((entry) => {
      const deficit = entry.scoringMs / leaderMs - 1;
      const idx = PACE_BANDS.findIndex((band) => deficit <= band.max);
      banded[idx === -1 ? PACE_BANDS.length - 1 : idx].push(entry);
    });

    banded.forEach((members, idx) => {
      if (!members.length) return;
      const minMs = members[0].scoringMs;
      const maxMs = members[members.length - 1].scoringMs;
      clusters.push({
        id: `c${idx + 1}`,
        index: idx,
        label: PACE_BANDS[idx].label,
        count: members.length,
        minMs,
        maxMs,
        rangeDisplay: formatPaceRange(minMs, maxMs),
        pilotIds: members.map((entry) => entry.pilotId),
      });
    });
  }

  const noTime = ranking.filter((entry) => !entry.achieved);
  if (noTime.length) {
    clusters.push({
      id: "none",
      index: PACE_BANDS.length,
      label: "No time",
      count: noTime.length,
      minMs: null,
      maxMs: null,
      rangeDisplay: null,
      pilotIds: noTime.map((entry) => entry.pilotId),
    });
  }
  return clusters;
}

// Fewest laps behind a consistency figure before it describes a pilot rather than an
// accident.
//
// Measured on two real events. Across a full regional qualifier (23 pilots, 13-54 laps
// each) consistency tracks finishing position at r = -0.57 -- a real relationship with
// real scatter, which is the shape a chart of it is worth drawing. Across an event where
// most pilots had flown three or four laps the same correlation is -0.09: five of them
// scored 100% because their three laps happened to be close together, and they would sit
// at the top of any chart drawn from it.
//
// Ten is where a single lap stops moving the figure by a third. Below it a figure is
// published but flagged, so a graphic can draw it as provisional rather than either
// hiding a pilot who IS on the board or asserting something the laps cannot support.
const CONSISTENCY_SAMPLE_LAPS = 10;

// A pilot's consistency as a board row carries it, from their standings row and the laps they
// have flown. Event-wide figures, carried straight through: they describe the pilot's whole
// event rather than this race, so there is no live counterpart to reconcile with. The bands
// are the same figure as a distribution, already drawn-ready (see consistencyBands in
// raceStore/standings.js). `lapConsistencyProvisional` says whether enough laps stand behind
// it to mean anything yet, decided here so a graphic can draw the doubt rather than each
// picking its own threshold.
function consistencyOf(totalsRow = {}, laps = 0) {
  const pct = Number.isFinite(totalsRow.lapConsistencyPct) ? totalsRow.lapConsistencyPct : null;
  return {
    lapConsistencyPct: pct,
    lapConsistencyBands: Array.isArray(totalsRow.lapConsistencyBands) ? totalsRow.lapConsistencyBands : null,
    lapConsistencyProvisional: pct !== null && laps < CONSISTENCY_SAMPLE_LAPS,
  };
}

// Each pilot's speed-trap and pit-stop figures over a set of stored readings, for the
// leaderboard (the event) and the race recap (one race), so both work them out alike:
// `{ [pilotId]: { topSpeedKph, pitStopCount, pitStopMs } }`. The top speed is the fastest
// reading from any trap, however many a track has. A trap reading counts only when every lap
// it spans was timed (`timedLap(reading, lapNumber)`), as for lap records: a voided lap's
// readings are no more trustworthy than its time. Every pit stop counts. A pilot with no
// readings has no entry.
function trapsAndStopsByPilot({ speedTraps = [], pitStops = [], timedLap = () => true }) {
  const byPilot = {};
  const of = (pilotId) => {
    const id = String(pilotId);
    if (!byPilot[id]) byPilot[id] = { topSpeedKph: null, pitStopCount: 0, pitStopMs: 0 };
    return byPilot[id];
  };
  speedTraps.forEach((trap) => {
    if (!Number.isFinite(trap.speedKph) || ![trap.lapStart, trap.lapFinish].every((lap) => timedLap(trap, lap))) return;
    const figures = of(trap.pilotId);
    if (figures.topSpeedKph === null || trap.speedKph > figures.topSpeedKph) figures.topSpeedKph = trap.speedKph;
  });
  pitStops.forEach((stop) => {
    const figures = of(stop.pilotId);
    figures.pitStopCount += 1;
    if (Number.isFinite(stop.timeMs)) figures.pitStopMs += stop.timeMs;
  });
  return byPilot;
}

// One pilot's figures from `trapsAndStopsByPilot` as a row carries them, for a pilot with
// readings or none.
function trapsAndStopsRow(figures = {}) {
  return { topSpeedKph: figures.topSpeedKph ?? null, pitStopCount: figures.pitStopCount || 0, pitStopMs: figures.pitStopMs || 0 };
}

// Where the field's consistency sits, so a chart can divide it into "steadier than most"
// and "less steady than most" without every graphic deciding that for itself.
//
// The MEDIAN rather than a fixed line, because there is no fixed line to draw: the same
// figure spans 3-51% across a well-flown regional qualifier and 25-100% across an event of
// three-lap samples. A line at 50% would put almost all of the first field in the "scrappy"
// half and almost none of the second, and in both cases describe the event rather than the
// pilots.
//
// Computed over pilots with a real sample only -- a 100% off three laps would drag the
// line up and push half the field below it. When nobody has flown enough yet the whole
// field is used and `thin` says so, which is the honest answer early on: there is a line,
// and it is not worth much yet.
function computeConsistencySpread(ranking) {
  const withFigure = ranking.filter((entry) => Number.isFinite(entry.lapConsistencyPct));
  if (!withFigure.length) return null;
  const sampled = withFigure.filter((entry) => !entry.lapConsistencyProvisional);
  const source = sampled.length ? sampled : withFigure;
  const values = source.map((entry) => entry.lapConsistencyPct).sort((a, b) => a - b);
  const mid = Math.floor(values.length / 2);
  const medianPct =
    values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
  return {
    medianPct,
    sampleLaps: CONSISTENCY_SAMPLE_LAPS,
    // How many pilots the line was drawn from, and how many have a figure at all: a
    // caption saying what a chart is built on needs both numbers.
    sampled: source.length,
    plotted: withFigure.length,
    thin: !sampled.length,
  };
}

// Render a group's span the way a caption reads it: "~39s" for a group flying the same
// time, "50-61s" for one covering a range. Whole seconds on purpose -- this is the
// group's territory on the axis, not a pilot's time, and three decimals here would
// invite reading it as one.
function formatPaceRange(minMs, maxMs) {
  const minSec = minMs / 1000;
  const maxSec = maxMs / 1000;
  if (maxSec - minSec < 1.5) return `~${Math.round(minSec)}s`;
  return `${Math.round(minSec)}-${Math.round(maxSec)}s`;
}

// Dresses a ranked board for the overlays: position, gaps to the leader and to the pilot
// ahead, the gap's tone, movement in the movement heat, the laps bar, pace groups and the
// consistency line. `entries` come in board order, each with `pilotId`, `achieved`, `laps`
// and the figure it is ranked on: `scoringMs` on a time board, `points` on a points board,
// where gaps are points to make up and there are no pace groups, and `wins` on a wins board,
// which has no gaps: the pilots behind the winner rank on summed positions, which a count of
// wins does not measure. `baselineByPilot` is where
// each pilot stood before the movement heat, and `positions` gives each entry's place on a
// board with ties.
function dressBoard(entries, { figure = "time", baselineByPilot = new Map(), positions = null } = {}) {
  // The most laps anyone in the field has flown, so a lap count can be drawn as a bar.
  //
  // A bar is a comparison and a comparison needs something to compare against; working that
  // out in the overlay would mean every graphic deriving the field's range for itself and
  // them disagreeing the moment one showed a subset. So it is decided once, here.
  //
  // Consistency needs no equivalent: it is already a percentage of the pilot's own best, so
  // the number IS its own bar length. That is a better bar as well as less machinery --
  // normalising it against the field made the steadiest pilot full and the least steady
  // empty regardless of whether the field was tightly matched or all over the place.
  const mostLaps = entries.reduce((max, e) => Math.max(max, e.laps || 0), 0);

  const onPoints = figure === "points";
  const onTime = figure === "time";
  const leader = entries.find((entry) => entry.achieved) || null;
  const leaderMs = onTime && leader ? leader.scoringMs : null;

  // Gaps here are LEADERBOARD gaps, not race gaps: to the pilot one place above on this
  // board and to the pilot at the top of it, both on the scoring metric. A board's rows
  // are more than the current heat, so a gap measured inside it would compare a pilot
  // against someone standing nowhere near them on the board -- and would be blank for
  // everyone not flying.
  let aheadMs = null;
  let aheadPoints = null;

  const rows = entries.map((entry, idx) => {
    const deltaMs =
      onTime && entry.achieved && Number.isFinite(leaderMs) ? entry.scoringMs - leaderMs : null;
    const gapAheadMs =
      onTime && entry.achieved && Number.isFinite(aheadMs) ? entry.scoringMs - aheadMs : null;
    if (entry.achieved) aheadMs = entry.scoringMs;
    // On points a gap is the points to make up, to the leader and to the pilot ahead.
    const pointsBehind = onPoints && entry.achieved ? leader.points - entry.points : null;
    const pointsBehindAhead = onPoints && entry.achieved && Number.isFinite(aheadPoints) ? aheadPoints - entry.points : null;
    if (onPoints && entry.achieved) aheadPoints = entry.points;
    const isLeader = entry.achieved && idx === 0;
    const baseline = baselineByPilot.get(entry.pilotId) || null;
    const position = positions ? positions[idx] : idx + 1;
    // Places gained on the board in the movement heat. Positive is up.
    //
    // A number only for a pilot who HELD a place to move from -- one with a qualifying
    // figure before this heat. A pilot setting their first valid window of the event
    // vaults from the bottom of the board, and calling that "+23 places" would put the
    // day's biggest mover on someone who has simply arrived. They get null, and
    // `enteredBoard` below instead.
    const placesGained =
      baseline && baseline.achieved ? baseline.position - position : null;
    // This pilot has just ARRIVED on the board: no qualifying figure before this heat,
    // one now. Published as its own flag rather than left for an overlay to infer from
    // "placesGained is null but baselinePosition is not", which is a rule about two
    // fields that would have to be rediscovered by every graphic that wants it.
    //
    // It matters because such a pilot DISPLACES everyone they land above -- a pilot
    // entering at 4th from 27th pushed fifteen others down one place in Round 7 Heat 2/6,
    // each of whom correctly showed a loss while the pilot who caused it showed nothing
    // at all. The movement figures then visibly fail to add up, and the graphic looks
    // broken rather than informative. An overlay can now say so.
    const enteredBoard = Boolean(baseline) && !baseline.achieved && entry.achieved;
    const lapsRatio = mostLaps > 0 ? (entry.laps || 0) / mostLaps : null;
    // Gaps keep the leading "-" the overlays' gap columns have always used (see
    // formatGapDisplay); the metric column keeps its "+". Same magnitude, two long-
    // standing conventions, so neither column changes how it reads.
    const gapDisplay = (ms) => (isLeader ? "0.000" : formatGapDisplay(ms) || "-");
    const pointsDisplay = (n) => (isLeader || n === 0 ? "0" : Number.isFinite(n) ? `-${n}` : "-");
    const gapOf = (points, ms) => (onTime ? gapDisplay(ms) : onPoints ? pointsDisplay(points) : "-");
    const leaderGapDisplay = gapOf(pointsBehind, deltaMs);
    return {
      ...entry,
      position,
      // Null when there is no movement heat -- nothing has finished yet -- and when this
      // pilot had no board place before it. Never a zero standing in for "we don't know".
      placesGained,
      enteredBoard,
      // 0..1 against the rest of the field, for overlays that draw laps as a bar rather
      // than printing the count. Null when there is nothing to compare against.
      lapsRatio,
      baselinePosition: baseline?.position ?? null,
      deltaMs,
      gapAheadMs,
      pointsBehind,
      gapAheadDisplay: gapOf(pointsBehindAhead, gapAheadMs),
      leaderGapDisplay,
      // Tone for the delta, assigned here so no overlay has to decide what "holding the
      // event best" looks like. Only "record" and "regular" apply: this figure is the
      // pilot's own best by definition, so it can never sit against their personal best
      // the way a single race's figure can.
      status: !onTime || !entry.achieved ? null : Number.isFinite(deltaMs) && deltaMs <= 0 ? "record" : "regular",
      // Race-result sessions are scored on a total time, not a gap, and that is what
      // the leaderboard column has always shown. Published alongside the delta so the
      // overlay picks the one its ranking mode calls for rather than reformatting.
      scoringDisplay: onTime
        ? formatRaceTime(entry.scoringMs)
        : entry.achieved
          ? String(onPoints ? entry.points : entry.wins)
          : "-",
      // Formatted here so every overlay renders the same string. A leaderboard delta is
      // never negative -- nobody is ahead of the leader -- so `0.000` is P1, a positive
      // value is the gap to them, and `-` is a pilot with no qualifying figure yet.
      deltaDisplay: !onTime
        ? leaderGapDisplay
        : !Number.isFinite(deltaMs)
          ? "-"
          : deltaMs <= 0
            ? "0.000"
            : `+${(deltaMs / 1000).toFixed(3)}`,
      // Filled in below. Declared here so every row has the key whether or not it lands
      // in a group -- an overlay reading a missing property cannot tell "not clustered"
      // apart from "field not published by this server".
      clusterId: null,
    };
  });

  // Groups are stamped onto the rows rather than left for the caller to join, so the two
  // can never disagree about which pilots are in which group. Pace is a time, so only a time
  // board has them.
  const clusters = onTime ? computePaceClusters(rows) : [];
  const rowByPilot = new Map(rows.map((entry) => [entry.pilotId, entry]));
  clusters.forEach((cluster) => {
    cluster.pilotIds.forEach((pilotId) => {
      const row = rowByPilot.get(pilotId);
      if (row) row.clusterId = cluster.id;
    });
  });

  // Built from the finished board, so the line a chart draws across it is the line of the
  // same field the rows describe.
  return { rows, clusters, consistency: computeConsistencySpread(rows) };
}

// Build every delta/best/status figure the overlays consume, for one race.
//
// Per-pilot figures stay scoped to the current race (a pilot's best lap *this*
// race); only the benchmark they are compared against is event-wide. `lapsByPilot`
// values are lap objects with a numeric `lapTimeMs` for completed laps.
//
// `scoringLaps` is the race's consecutive-lap window, resolved by
// raceStore.resolveSessionFormat(). There is exactly one, so every figure below is a
// named scalar rather than a map keyed by lap count: the count is not a dimension the
// data varies over, and keying by it let two overlay rows read different counts and
// silently disagree. See docs/design/ranking-modes.md.
//
// `scorePenaltyMsByPilot` is what a judged race's seconds penalties add to the figure each
// pilot is scored on once it is over (judgedScoring.js): the window, or in a `fastest_laps`
// race the average. The laps stay as flown.
//
// The personal-best figures (`pbMs`, "TO PB") are of that scored figure: in a `fastest_laps`
// race this race's average against the pilot's best average of any one race this event.
function computeRaceDeltas({
  pilotIds,
  totalsByPilot = {},
  lapsByPilot = {},
  standings = null,
  rankingMode = "consecutive",
  scoringLaps = 3,
  scorePenaltyMsByPilot = {},
}) {
  const ids = (pilotIds || []).map(String);
  const window = Number.isInteger(scoringLaps) && scoringLaps > 0 ? scoringLaps : 3;
  const onFastest = rankingMode === "fastest_laps";
  const windowPenaltyOf = (pilotId) => (rankingMode === "consecutive" ? scorePenaltyMsByPilot[pilotId] || 0 : 0);

  const pilotBestConsecutive = {};
  const pilotFastestLaps = {};
  const pilotBest = {};
  const pilotDelta = {};
  const pilotFlags = {};
  const pilotLatestConsec = {};
  // What each pilot has set IN THIS RACE, with the laps behind it -- the live half of the
  // event records (see computeEventRecords). Kept separate from `pilotBest`, which is the
  // bare figures every delta is computed from and is read by name all over the app.
  const raceRecordsByPilot = {};

  // Pass 1 — per-pilot figures for this race.
  ids.forEach((pilotId) => {
    const totals = totalsByPilot[pilotId] || {};
    const bestLapMs = totals.bestLapMs;
    const completed = timedLaps(lapsByPilot[pilotId]);

    // "Latest" is the window ending on the most recent lap; "best" is the quickest
    // window anywhere in the race. Both need `window` laps in a row: a lap a judged race's
    // penalty struck leaves a hole neither spans.
    const hasWindow = completed.length >= window;
    const latestConsecMs = hasWindow ? bestConsecutiveWindow(completed.slice(-window), window)?.totalMs ?? null : null;
    const rawBest = hasWindow ? bestConsecutiveWindow(completed, window) : null;
    const bestConsecMs = Number.isFinite(rawBest?.totalMs) ? rawBest.totalMs + windowPenaltyOf(pilotId) : null;
    const fastestLapsMs = fastestLapTimes(completed);
    const rawAverage = averageOfFastest(fastestLapsMs, window);
    const fastestAvgMs = rawAverage === null ? null : rawAverage + (onFastest ? scorePenaltyMsByPilot[pilotId] || 0 : 0);
    if (fastestLapsMs.length) pilotFastestLaps[pilotId] = { averageMs: fastestAvgMs, lapsMs: fastestLapsMs };

    // Which lap the pilot's best was. Only the lap list can say -- `totals.bestLapMs` is
    // a bare figure -- so the number is published only when the fastest lap in the list
    // IS the figure. A feed whose aggregate disagrees with its own laps gets the figure
    // and no number, which is the honest reading of "we cannot tell which lap it was".
    let fastestLapEntry = null;
    completed.forEach((lap) => {
      if (!fastestLapEntry || lap.lapTimeMs < fastestLapEntry.lapTimeMs) fastestLapEntry = lap;
    });
    const lapNumberMatches =
      Number.isFinite(fastestLapEntry?.lapTimeMs) &&
      Number.isFinite(bestLapMs) &&
      Math.abs(fastestLapEntry.lapTimeMs - bestLapMs) <= EPSILON;
    raceRecordsByPilot[pilotId] = {
      lapMs: Number.isFinite(bestLapMs) ? bestLapMs : null,
      lapNumber: lapNumberMatches ? lapNumberOf(fastestLapEntry) : null,
      consecMs: bestConsecMs,
      consecLaps: rawBest?.laps || [],
    };

    if (Number.isFinite(bestConsecMs)) {
      pilotBestConsecutive[pilotId] = { bestConsecMs };
    }
    if (Number.isFinite(latestConsecMs)) {
      pilotLatestConsec[pilotId] = { latestConsecMs };
    }
    if (Number.isFinite(bestLapMs) || Number.isFinite(bestConsecMs)) {
      pilotBest[pilotId] = {
        lapMs: Number.isFinite(bestLapMs) ? bestLapMs : null,
        consecMs: bestConsecMs,
      };
    }
    pilotFlags[pilotId] = {
      hasLaps: (totals.laps ?? 0) > 0 || completed.length > 0,
      hasConsec: Number.isFinite(bestConsecMs),
    };
  });

  // The benchmark is read back off the records rather than derived a second time: the
  // record graphic and every delta then quote the same number by construction. A lap
  // shown as fastest of the event sitting beside a delta saying it is 3.6s off the
  // benchmark is not a formatting bug, it is two derivations of one figure.
  const eventRecords = computeEventRecords({ standings, raceRecordsByPilot });
  const eventBests = {
    lapMs: eventRecords.fastestLap?.ms ?? null,
    consecMs: eventRecords.fastestConsec?.ms ?? null,
  };

  // Pass 2 — deltas against those benchmarks.
  ids.forEach((pilotId) => {
    const bestLapMs = pilotBest[pilotId]?.lapMs;
    const bestConsecMs = pilotBest[pilotId]?.consecMs ?? null;
    const latestConsecMs = pilotLatestConsec[pilotId]?.latestConsecMs ?? null;

    const lapDeltaMs =
      Number.isFinite(bestLapMs) && Number.isFinite(eventBests.lapMs)
        ? bestLapMs - eventBests.lapMs
        : null;

    const consecDeltaMs =
      Number.isFinite(bestConsecMs) && Number.isFinite(eventBests.consecMs)
        ? bestConsecMs - eventBests.consecMs
        : null;
    const bestConsecStatus = bestStatus(bestConsecMs, eventBests.consecMs);

    const latestConsecDeltaMs =
      Number.isFinite(latestConsecMs) && Number.isFinite(eventBests.consecMs)
        ? latestConsecMs - eventBests.consecMs
        : null;
    const latestConsecStatus = latestStatus(latestConsecMs, eventBests.consecMs, bestConsecMs);

    // "TO PB": this race's best against this pilot's own best all event. Only a figure
    // the pilot has actually set in BOTH scopes produces a delta -- a pilot with no
    // prior heats has no PB yet, and the row must show "-" rather than a misleading
    // zero.
    //
    // At or inside the PB is an achievement, not an event record, so it gets its own
    // status rather than falling through to the record tone. A negative value is real
    // and transient: standings only include laps already persisted, so a pilot beating
    // their PB right now reads as ahead of it until the write catches up.
    const raceAverageMs = pilotFastestLaps[pilotId]?.averageMs ?? null;
    const eventPb = pilotEventBests(standings, pilotId, {
      lapMs: bestLapMs,
      consecMs: bestConsecMs,
      fastestAvgMs: raceAverageMs,
    });
    const pbOf = (raceValue, pbValue) => {
      if (!Number.isFinite(raceValue) || !Number.isFinite(pbValue)) {
        return { ms: null, deltaMs: null, status: null };
      }
      return {
        ms: pbValue,
        deltaMs: raceValue - pbValue,
        status: raceValue - pbValue <= EPSILON ? "personal-best" : "regular",
      };
    };
    const lapPb = pbOf(bestLapMs, eventPb.lapMs);
    const scorePb = onFastest ? pbOf(raceAverageMs, eventPb.fastestAvgMs) : pbOf(bestConsecMs, eventPb.consecMs);

    if (
      Number.isFinite(lapDeltaMs) ||
      Number.isFinite(consecDeltaMs) ||
      Number.isFinite(latestConsecDeltaMs) ||
      Number.isFinite(lapPb.deltaMs) ||
      Number.isFinite(scorePb.deltaMs) ||
      bestConsecStatus ||
      latestConsecStatus
    ) {
      pilotDelta[pilotId] = {
        lapDeltaMs,
        consecDeltaMs,
        latestConsecDeltaMs,
        latestConsecStatus,
        bestConsecStatus,
        // The PB of what the session is scored on: the N-window, or the N-fastest average.
        pbMs: scorePb.ms,
        pbDeltaMs: scorePb.deltaMs,
        pbStatus: scorePb.status,
        // The single-lap PB, always published: best lap is a universal stat, wanted
        // whatever the window is. Identical to the above when the window is 1.
        lapPbMs: lapPb.ms,
        lapPbDeltaMs: lapPb.deltaMs,
        lapPbStatus: lapPb.status,
      };
    }
  });

  return {
    pilotBestConsecutive,
    pilotFastestLaps,
    pilotBest,
    pilotDelta,
    pilotFlags,
    pilotLatestConsec,
    scoringLaps: window,
    eventBest: { lapMs: eventBests.lapMs, consecMs: eventBests.consecMs },
    eventRecords,
  };
}

// Gaps are displayed with a leading "-" by convention (e.g. "-1.234"), so the sign
// of the underlying millisecond value never reaches the screen.
function formatGapDisplay(ms) {
  if (!Number.isFinite(ms)) return null;
  return `-${Math.abs(ms / 1000).toFixed(3)}`;
}

// Cumulative race time at each timing boundary a pilot has crossed.
//
// Thin wrapper over `lapModel.buildCrossings()`, which also reports which lap and
// sector each crossing belongs to. Kept because the gap path only wants the bare
// times, and because it is the published name several callers already use.
function crossingTimesFromLaps(lapsArr) {
  return buildCrossings(lapsArr).times;
}

// How far one pilot is behind another, as computeRaceGaps describes; its sign is not meaningful.
// Null when either has no time to compare.
function gapBetween(behindId, aheadId, { totalsByPilot = {}, crossingTimesByPilot = null }) {
  if (!behindId || !aheadId) return null;
  if (crossingTimesByPilot) {
    const behind = crossingTimesByPilot[behindId];
    const ahead = crossingTimesByPilot[aheadId];
    if (!Array.isArray(behind) || !Array.isArray(ahead)) return null;
    // The last timing point both have a time at: either may have been missed at one.
    for (let i = Math.min(behind.length, ahead.length) - 1; i >= 0; i -= 1) {
      if (Number.isFinite(behind[i]) && Number.isFinite(ahead[i])) return behind[i] - ahead[i];
    }
    return null;
  }
  const behindMs = totalsByPilot[behindId]?.totalTimeMs;
  const aheadMs = totalsByPilot[aheadId]?.totalTimeMs;
  if (Number.isFinite(behindMs) && Number.isFinite(aheadMs)) return behindMs - aheadMs;
  return null;
}

// Gaps to the pilot ahead, the pilot behind, and the leader.
//
// `order` is the field in running order (leader first). When `crossingTimesByPilot`
// is supplied the gap is exact: two pilots are compared at the last timing boundary
// they have *both* crossed, which answers "how long after them did I reach the same
// point" and is always positive for the pilot genuinely behind. Without it we fall
// back to differencing `totals.totalTimeMs`, which is all a feed-driven source
// gives us. Comparing each pilot's own most recent boundary instead would be
// meaningless when they are at different points on track.
function computeRaceGaps({
  order = [],
  totalsByPilot = {},
  hasProgressByPilot = {},
  crossingTimesByPilot = null,
}) {
  const ids = order.map(String);
  const leaderId = ids[0] || null;
  const gapsByPilot = {};

  const gapMs = (behindId, aheadId) => gapBetween(behindId, aheadId, { totalsByPilot, crossingTimesByPilot });

  function display(ms, isLeader, hasProgress) {
    if (!hasProgress) return "-";
    if (isLeader) return "0.000";
    return formatGapDisplay(ms) || "-";
  }

  ids.forEach((pilotId, idx) => {
    const aheadId = ids[idx - 1] || null;
    const behindId = ids[idx + 1] || null;
    const hasProgress = hasProgressByPilot[pilotId] ?? false;
    const isLeader = hasProgress && pilotId === leaderId;

    const aheadMs = gapMs(pilotId, aheadId);
    const leaderMs = gapMs(pilotId, leaderId);
    const behindMs = gapMs(behindId, pilotId);

    const aheadDisplay = display(aheadMs, isLeader, hasProgress);
    // When the pilot ahead *is* the leader the two gaps are the same figure.
    const leaderDisplay =
      aheadId && aheadId === leaderId
        ? aheadDisplay
        : display(leaderMs, isLeader, hasProgress);

    gapsByPilot[pilotId] = {
      ahead: Number.isFinite(aheadMs) ? { ms: aheadMs, display: aheadDisplay } : { display: aheadDisplay },
      behind: Number.isFinite(behindMs) ? { ms: behindMs } : null,
      leader: Number.isFinite(leaderMs) ? { ms: leaderMs, display: leaderDisplay } : { display: leaderDisplay },
    };
  });

  return gapsByPilot;
}

// The gap graph clips at one of the leader's laps or this share of their race time so far,
// whichever is larger. Measured on the captures: a lap alone clipped a quarter
// to two fifths of each relay, where pit swaps put teams laps apart; the share alone clipped
// most of a 3-lap bracket, whose race time is short.
const GAP_CAP_RACE_SHARE = 0.2;

// Each entrant's gap to the leader at every timing point they have crossed, for the gap graph.
// A point is `{ lap, point, ms }`: point `pointsPerLap` is the lap line, and the points before
// it are sector timers on a track with sector timing. The leader at a timing point is whoever
// reached it first, so their gap there is 0; it can be a different entrant at each. Past `capMs` a
// line is clipped (see GAP_CAP_RACE_SHARE).
// Heads-up only (null otherwise): there every time runs from the start tone, so a gap is a
// measured distance on track. In qualifying each pilot is on their own stopwatch (see
// `buildCrossings` in lapModel.js). A relay's entrant is its team, as the feed times it.
// Sector timers join once someone has finished a lap: until then the sector board's count is
// provisional, and a point placed against it would move.
function computeGapHistory({ crossingsByPilot = {}, startType = "lap_only", sectorCount = 0, paceByPilot = {} }) {
  if (startType !== "heads_up") return null;
  const lapDone = Object.values(crossingsByPilot).some((c) => c?.lapLineMs?.length);
  const pointsPerLap = lapDone && sectorCount > 1 ? sectorCount : 1;
  const pointsByPilot = Object.entries(crossingsByPilot).map(([pilotId, c]) => [pilotId, gapGraphPoints(c, pointsPerLap)]);
  const first = new Map();
  pointsByPilot.forEach(([, points]) =>
    points.forEach(({ lap, point, ms }) => {
      const key = `${lap}:${point}`;
      if (!first.has(key) || ms < first.get(key)) first.set(key, ms);
    })
  );
  const byPilot = Object.fromEntries(
    pointsByPilot.map(([pilotId, points]) => [
      pilotId,
      points.map(({ lap, point, ms }) => ({ lap, point, ms: ms - first.get(`${lap}:${point}`) })),
    ])
  );
  return { pointsPerLap, capMs: gapCap(pointsByPilot, paceByPilot), byPilot };
}

// One entrant's crossings as gap graph points in track order, timed from the tone. A lap's
// last sector ends at its lap line, so lap lines come from `lapLineMs` and only the sector
// timers before it from the splits. A missed split is a sector timer with no point.
function gapGraphPoints(crossings, pointsPerLap) {
  const lines = crossings?.lapLineMs || [];
  const points = lines.map((ms, i) => ({ lap: i + 1, point: pointsPerLap, ms }));
  (crossings?.times || []).forEach((ms, i) => {
    const point = crossings.sectorOf[i];
    if (!(point >= 1 && point < pointsPerLap)) return;
    points.push({ lap: lines.filter((line) => line < ms).length + 1, point, ms });
  });
  return points.sort((a, b) => a.lap - b.lap || a.point - b.point);
}

// The largest gap the graph shows: the leader's lap, or GAP_CAP_RACE_SHARE of their time at
// the furthest timing point anyone has reached, whichever is larger. The leader is whoever
// reached that point first. Their lap is their pace estimate, which pools the event's laps, so a slow
// first lap off the grid does not set it.
function gapCap(pointsByPilot, paceByPilot) {
  const ahead = (a, b) => a.lap - b.lap || a.point - b.point || b.ms - a.ms;
  let front = null;
  pointsByPilot.forEach(([pilotId, points]) => {
    const last = points.at(-1);
    if (last && (!front || ahead(last, front) > 0)) front = { pilotId, ...last };
  });
  if (!front) return null;
  const lapMs = paceByPilot[front.pilotId]?.estimateMs;
  return Math.round(Math.max(Number.isFinite(lapMs) ? lapMs : 0, front.ms * GAP_CAP_RACE_SHARE));
}

// The position fights in the current race: for each place, who holds it, who is chasing
// it, and by how much.
//
// This is a RESHAPING of the gaps computed above, not a second calculation.
// `gapsByPilot[x].ahead` already answers "how far behind the pilot in front am I"; a
// battle is that same figure named from the contested position's point of view instead of
// the chasing pilot's. Publishing it means a battle graphic and a timing tower cannot
// quote different gaps between the same two pilots, and an overlay never has to walk a
// running order to find out who is fighting whom.
//
// `position` is the place being contested -- the one its holder occupies, with the
// challenger one place below. Pairs are listed only where BOTH pilots have progress: a
// pilot who has not started is not in a fight for anything, and a "battle" against them
// would be a graphic built on a gap that does not exist yet.
//
// `gapMs` is a MAGNITUDE, unlike the raw `ms` on a gap, whose sign is not meaningful
// (see computeRaceGaps). A battle graphic sizes a bar from it, so a value that could
// arrive negative is a bar that could arrive inverted. `gapDisplay` is how far the
// challenger trails told as the fight's gap, "+0.420"; the tower tells the same
// gap from the challenger's side, "-0.420".
function computeBattles({ order = [], gapsByPilot = {}, hasProgressByPilot = {} }) {
  const ids = order.map(String);
  const battles = [];
  ids.forEach((pilotId, idx) => {
    const aheadId = ids[idx - 1] || null;
    if (!aheadId) return;
    if (!hasProgressByPilot[pilotId] || !hasProgressByPilot[aheadId]) return;
    const gap = gapsByPilot[pilotId]?.ahead || null;
    const gapMs = Number.isFinite(gap?.ms) ? Math.abs(gap.ms) : null;
    battles.push({
      position: idx,
      aheadPilotId: aheadId,
      behindPilotId: pilotId,
      gapMs,
      gapDisplay: battleGapDisplay(gap),
      band: gapBandOf(gapMs),
    });
  });
  return battles;
}

// How far each pilot below the cut is from the last place that goes through, in a heads-up race
// whose top `places` go through (a bracket race; see bracketBoards' stakesOf): every pilot below
// it, so fourth's is to second as well as third's. Null when the race has no cut. `gapMs` is a
// magnitude, as on a battle. A pilot behind on laps has `lapsDown` too, when the gap is out of date.
function computeThroughGap({ order = [], places = null, startType = "lap_only", totalsByPilot = {}, hasProgressByPilot = {}, crossingTimesByPilot = null }) {
  if (startType !== "heads_up" || !places) return null;
  const ids = order.map(String);
  const holder = ids[places - 1];
  const byPilot = {};
  ids.slice(places).forEach((pilotId, i) => {
    if (!holder || !hasProgressByPilot[pilotId] || !hasProgressByPilot[holder]) return;
    const ms = gapBetween(pilotId, holder, { totalsByPilot, crossingTimesByPilot });
    const gapMs = Number.isFinite(ms) ? Math.abs(ms) : null;
    byPilot[pilotId] = {
      toPilotId: holder,
      position: places + i + 1,
      gapMs,
      gapDisplay: battleGapDisplay({ ms: gapMs }),
      band: gapBandOf(gapMs),
      lapsDown: Math.max(0, (totalsByPilot[holder]?.laps ?? 0) - (totalsByPilot[pilotId]?.laps ?? 0)),
    };
  });
  return { places, byPilot };
}

// How close a fight is, by its gap: under a second neck and neck, under two
// close, ten or more clear. Null in between, and without a gap.
const GAP_BANDS = [
  ["neck-and-neck", (ms) => ms < 1000],
  ["close", (ms) => ms < 2000],
  ["clear", (ms) => ms >= 10000],
];
function gapBandOf(gapMs) {
  if (gapMs === null) return null;
  return GAP_BANDS.find(([, within]) => within(gapMs))?.[0] ?? null;
}

// A battle's gap as the card shows it, "+0.420". Without a figure, the feed's own display is
// re-signed the same way.
function battleGapDisplay(gap) {
  if (Number.isFinite(gap?.ms)) return `+${(Math.abs(gap.ms) / 1000).toFixed(3)}`;
  if (typeof gap?.display === "string" && /^-\d/.test(gap.display)) return `+${gap.display.slice(1)}`;
  return gap?.display || "-";
}

// Display order for a pilot roster: video frequency first, then callsign, then id.
//
// This is roster order, NOT ranking — overlays use it to keep tiles in a stable
// place while positions churn. Pilots with no video frequency sort after those that
// have one (see AGENTS.md "Data quality": no inventing an order for missing data).
// Feeds seen so far and the mock seat every pilot on a channel, so the callsign tiebreak
// is a guard for a source that does not, not the path they take.
function computeDisplayOrder(pilots = []) {
  return pilots
    .slice()
    .sort((a, b) => {
      const aFreq = Number(a.videoFrequency);
      const bFreq = Number(b.videoFrequency);
      const aHas = Number.isFinite(aFreq);
      const bHas = Number.isFinite(bFreq);
      if (aHas && bHas && aFreq !== bFreq) return aFreq - bFreq;
      if (aHas && !bHas) return -1;
      if (!aHas && bHas) return 1;
      const aNick = (a.name || "").toUpperCase();
      const bNick = (b.name || "").toUpperCase();
      if (aNick && bNick && aNick !== bNick) return aNick.localeCompare(bNick);
      return String(a.id).localeCompare(String(b.id));
    })
    .map((p) => String(p.id));
}

// The race's laps, each with its tone as `status`, so overlays only pick a colour.
// `event-record` is at or inside the EVENT's fastest lap (`eventBest.lapMs`, which already
// counts this race), never the race's own: that would paint the heat's fastest lap purple
// when an earlier heat was quicker. `pilot-best` is the pilot's own fastest this race,
// `regular` anything else, null a lap with no time. The words and the tie rule are the
// sector board's and the recap board's: every lap equal to a best carries its tone.
//
// Every source must call this: a lap list published without it has no tones, and the grid
// shows every lap plain rather than failing.
//
// `struck` holds "pilotId:lapNumber" for each lap a judged race's penalty says doesn't count
// (judgedScoring.js): published `struck`, and never a best.
function toneLaps(laps, eventBestLapMs, struck = new Set()) {
  const isStruck = (lap) => struck.has(`${lap.pilotId}:${lapNumberOf(lap)}`);
  const pilotBestMs = {};
  timedLaps(laps)
    .filter((lap) => !isStruck(lap))
    .forEach(({ pilotId, lapTimeMs }) => {
      pilotBestMs[pilotId] = Math.min(pilotBestMs[pilotId] ?? Infinity, lapTimeMs);
    });
  return (laps || []).map((lap) => {
    const ms = lap.lapTimeMs;
    const lapStruck = isStruck(lap);
    let status = null;
    if (typeof ms === "number") {
      if (lapStruck) status = "regular";
      else if (Number.isFinite(eventBestLapMs) && ms <= eventBestLapMs + EPSILON) status = "event-record";
      else if (ms <= pilotBestMs[lap.pilotId] + EPSILON) status = "pilot-best";
      else status = "regular";
    }
    return { ...lap, status, struck: lapStruck };
  });
}

// What each sector's split is measured against, per sector index: the event record (stored
// splits plus this race) and this race's best, each `{ ms, pilotId }`, and each pilot's own
// best this race in ms. Strictly faster wins, so a stored record keeps a time this race only
// equals. Splits with no time are skipped.
function sectorBenchmarks(ids, lapsByPilot, standings) {
  const recordBySector = { ...(standings?.bestSectors || {}) };
  const raceBestBySector = {};
  const pilotBestBySector = {};
  ids.forEach((pilotId) => {
    const pilotBest = (pilotBestBySector[pilotId] = {});
    (lapsByPilot[pilotId] || []).forEach((lap) => {
      (lap?.sectors || []).forEach((sector) => {
        const idx = sector?.idx || sector?.sectorNumber;
        const ms = sector?.sectorTimeMs;
        if (!idx || typeof ms !== "number") return;
        // `!(a >= b)` so an unset benchmark (undefined) takes the first time.
        if (!(ms >= recordBySector[idx]?.ms)) recordBySector[idx] = { ms, pilotId };
        if (!(ms >= raceBestBySector[idx]?.ms)) raceBestBySector[idx] = { ms, pilotId };
        if (!(ms >= pilotBest[idx])) pilotBest[idx] = ms;
      });
    });
  });
  return { recordBySector, raceBestBySector, pilotBestBySector };
}

// The sector records card, ready to render: the event's fastest split for every sector, who
// set it and whether this race holds it, then the ideal lap they add up to. Rows run 1..N
// for the highest sector seen, a sector nobody has timed holding nulls; the ideal lap is
// null until every sector has a record. Without a race (between heats) it is the stored
// records alone, none of them set this heat.
function computeSectorRecords({ pilotIds = [], lapsByPilot = {}, standings = null } = {}) {
  const ids = (pilotIds || []).map(String);
  const { recordBySector, raceBestBySector } = sectorBenchmarks(ids, lapsByPilot, standings);
  const count = Math.max(0, ...Object.keys(recordBySector).map(Number));
  const sectors = Array.from({ length: count }, (_, i) => {
    const record = recordBySector[i + 1] || null;
    const race = raceBestBySector[i + 1] || null;
    return {
      idx: i + 1,
      ms: record?.ms ?? null,
      display: record ? formatRaceTime(record.ms) : null,
      pilotId: record?.pilotId ?? null,
      // A split saved mid-race is in both the stored records and this race, so this race
      // holds the record when its own best is it, by the same pilot.
      setThisHeat: Boolean(record && race && race.pilotId === record.pilotId && race.ms <= record.ms + EPSILON),
    };
  });
  const idealMs = count > 0 && sectors.every((s) => s.ms !== null) ? sectors.reduce((sum, s) => sum + s.ms, 0) : null;
  return {
    sectors,
    idealLap: idealMs === null ? null : { ms: idealMs, display: formatRaceTime(idealMs) },
  };
}

// Where each pilot is on track, plus the freshest time for every sector.
//
// Sectors are continuous: with N sectors there are N timing points, one of them the
// start/finish line, so crossing it ends sector N of lap L and starts sector 1 of lap
// L+1 in the same instant. A pilot is therefore always inside exactly one sector.
//
// Published ready to render: `sectors` holds one entry per sector in order, carrying
// the most recent time recorded for THAT sector (which may come from an earlier lap),
// except the sector the pilot is currently flying, which is null so overlays show "-".
// So a running pilot shows N-1 times and one dash, and the dash itself says where they
// are on track. Once the session is finished nobody is on track, so no sector is
// current and the full set stays visible.
//
// Each time carries its tone as `status`, so overlays only pick a colour. `event-record`
// is the fastest split of the EVENT for that sector: the stored splits in
// `standings.bestSectors` plus this race, as for lap records -- this race alone would
// paint the heat's fastest split purple when an earlier heat was quicker. `pilot-best` is
// the pilot's own best this race, as on the lap tiles. Splits from the lap in progress
// count, so tones move at each sector timer rather than at the lap line.
//
// Gotcha this replaces: sourcing the band from a single lap made the whole set swap at
// the lap boundary, which is invisible whenever the tones do not change, and it showed
// a stale sector 1 for the lap the pilot had already left.
function computeSectorBoard({ pilotIds = [], lapsByPilot = {}, finished = false, standings = null }) {
  const ids = (pilotIds || []).map(String);
  const { recordBySector, pilotBestBySector } = sectorBenchmarks(ids, lapsByPilot, standings);

  // How many sectors the track has is not something the feed states, so it has to be
  // learned. Only a COMPLETED lap proves the count: mid-way through the very first lap
  // of a session, two timing points crossed looks identical to a two-sector track. Until some
  // lap has finished the count is provisional, and the wrap back to sector 1 below is
  // held off -- otherwise the first lap wraps early and the board claims the pilot has
  // started lap 2 while they are still on lap 1. 0 means no sector timing at all, and
  // overlays hide the band entirely.
  let sectorCount = 0;
  let confirmedCount = 0;
  ids.forEach((pilotId) => {
    (lapsByPilot[pilotId] || []).forEach((lap) => {
      let maxInLap = 0;
      (lap?.sectors || []).forEach((sector) => {
        const idx = sector?.idx || sector?.sectorNumber;
        if (idx > maxInLap) maxInLap = idx;
      });
      if (maxInLap > sectorCount) sectorCount = maxInLap;
      if (typeof lap?.lapTimeMs === "number" && maxInLap > confirmedCount) {
        confirmedCount = maxInLap;
      }
    });
  });
  const countIsKnown = confirmedCount > 0;
  if (countIsKnown) sectorCount = Math.max(sectorCount, confirmedCount);

  const byPilot = {};
  ids.forEach((pilotId) => {
    const latestBySector = {};
    let lastBanked = null;
    (lapsByPilot[pilotId] || []).forEach((lap) => {
      const lapIdx = lap?.idx ?? lap?.lapNumber ?? lap?.lapIdx ?? null;
      (lap?.sectors || []).forEach((sector) => {
        const idx = sector?.idx || sector?.sectorNumber;
        const time = sector?.sectorTimeMs;
        const timed = typeof time === "number";
        // A sector can end at a split that was timed and have no time itself, the split before missed.
        if (!idx || !(timed || Number.isFinite(sector?.intoLapMs))) return;
        if (timed) latestBySector[idx] = { sectorTimeMs: time, lapIdx };
        lastBanked = { idx, lapIdx };
      });
    });

    // The sector after the last timing point crossed, wrapping past the start/finish line.
    let currentSectorIdx = null;
    let currentLapIdx = null;
    if (!finished && sectorCount > 0) {
      if (!lastBanked) {
        currentSectorIdx = 1;
        currentLapIdx = 1;
      } else if (countIsKnown && lastBanked.idx >= sectorCount) {
        currentSectorIdx = 1;
        currentLapIdx = Number.isFinite(lastBanked.lapIdx) ? lastBanked.lapIdx + 1 : null;
      } else {
        currentSectorIdx = lastBanked.idx + 1;
        currentLapIdx = lastBanked.lapIdx ?? null;
      }
    }

    byPilot[pilotId] = {
      currentSectorIdx,
      currentLapIdx,
      // The sector of the freshest split, which a compact band shows as its one time.
      latestSectorIdx: lastBanked?.idx ?? null,
      sectors: Array.from({ length: Math.max(sectorCount, currentSectorIdx || 0) }, (_, i) => {
        const idx = i + 1;
        if (idx === currentSectorIdx) {
          return { idx, sectorTimeMs: null, lapIdx: currentLapIdx, isCurrent: true, status: null };
        }
        const latest = latestBySector[idx];
        const time = latest?.sectorTimeMs ?? null;
        let status = null;
        if (time !== null) {
          if (time <= recordBySector[idx].ms + EPSILON) status = "event-record";
          else if (time <= pilotBestBySector[pilotId][idx] + EPSILON) status = "pilot-best";
          else status = "regular";
        }
        return {
          idx,
          sectorTimeMs: time,
          lapIdx: latest?.lapIdx ?? null,
          isCurrent: false,
          status,
        };
      }),
    };
  });

  return { sectorCount, countKnown: countIsKnown, byPilot };
}

// Whether the track graphics move markers sector by sector (docs/track-map-calculations.md,
// "Timing points"): when the event's track map has one timing point fewer than the sectors the
// timing has, the start/finish line being the last. `sectors` is this race's
// count once a lap has proved it, else the most this race or the event's earlier races have
// shown, so a race needn't wait for a finished lap to use the points. 0 with no sector timing.
// `timingPoints` are the map's, by id. Race control says where each of the race's split timers stands
// (`raceTimingPoints`, null from any other source), so nothing is matched by number: they are in use when
// any stands at a point the map has.
function computeSectorTiming({ sectorBoard = null, standings = null, timingPoints = [], raceTimingPoints = null }) {
  if (raceTimingPoints) {
    const sectors = raceTimingPoints.length ? raceTimingPoints.length + 1 : 0;
    return { sectors, timingPoints: timingPoints.length, inUse: raceTimingPoints.some((id) => timingPoints.includes(id)) };
  }
  const raceCount = sectorBoard?.sectorCount || 0;
  const eventCount = Math.max(0, ...Object.keys(standings?.bestSectors || {}).map(Number));
  const sectors = sectorBoard?.countKnown ? raceCount : Math.max(raceCount, eventCount);
  return { sectors, timingPoints: timingPoints.length, inUse: sectors > 1 && timingPoints.length === sectors - 1 };
}

// The splits each pilot's marker is corrected at, by pilot id: `{ sectors, splits, timingPoints }`, the
// sectors the timing has, the splits used by number, and the timing point each is at; null for a marker that
// moves lap by lap. Every split for a source matched by number. On race control's timers a marker runs past
// a split that can't say where its pilot is (an entrant's `workingSplits`) or has no point on the map, as
// it would only wait there. `entrants` are `{ id, workingSplits }`; `sectorTiming` is computeSectorTiming's.
function computeMarkerSplits({ entrants = [], sectorTiming, timingPoints = [], raceTimingPoints = null }) {
  const at = raceTimingPoints ?? timingPoints;
  const splitsFor = ({ workingSplits }) => {
    let last = -1;
    return at.flatMap((id, idx) => {
      const place = timingPoints.indexOf(id);
      if (place <= last || (raceTimingPoints && !workingSplits.includes(idx + 1))) return [];
      last = place;
      return [idx + 1];
    });
  };
  return Object.fromEntries(
    entrants.map((entrant) => {
      const splits = sectorTiming.inUse ? splitsFor(entrant) : [];
      return [entrant.id, splits.length ? { sectors: sectorTiming.sectors, splits, timingPoints: splits.map((split) => at[split - 1]) } : null];
    })
  );
}

// Which lap each pilot is on, and how many the race runs to.
//
// "Current lap" is the lap being FLOWN, i.e. completed + 1, because that is what a
// viewer counts: a pilot who has crossed the line twice is on their third lap. Once a
// pilot has completed the full distance they stop advancing and sit at the total
// (50/50, never 51/50), so the counter reads as finished rather than overrunning.
//
// `totalLaps` is null whenever the race is not lap-limited (a timed race has no lap
// total) or the source does not say, in which case overlays show the current lap alone
// rather than inventing a denominator.
function computeLapProgress({ pilotIds = [], totalsByPilot = {}, totalLaps = null }) {
  const total = Number.isFinite(totalLaps) && totalLaps > 0 ? totalLaps : null;
  const byPilot = {};
  (pilotIds || []).map(String).forEach((pilotId) => {
    const completed = totalsByPilot[pilotId]?.laps ?? 0;
    const finished = total !== null && completed >= total;
    const currentLap = finished ? total : completed + 1;
    byPilot[pilotId] = {
      completedLaps: completed,
      currentLap,
      totalLaps: total,
      finished,
      finalLap: !finished && currentLap === total,
      display: total !== null ? `${currentLap}/${total}` : String(currentLap),
    };
  });
  return byPilot;
}

// How many bands the race recap's heat map ranks laps into.
const LAP_BANDS = 5;

// A function giving a lap time's band among `msList`, every timed lap of the race: 1 is the
// quickest fifth, LAP_BANDS the slowest, null for a lap with no time. By rank, not by time,
// so one crashed lap can't squash every other lap into the same band; the cost is that even a
// tight field spans every band. Equal times share a band.
function lapBandsOf(msList = []) {
  const sorted = msList.filter(Number.isFinite).sort((a, b) => a - b);
  return (ms) => {
    if (!Number.isFinite(ms) || !sorted.length) return null;
    const quicker = sorted.findIndex((other) => other >= ms);
    const rank = quicker === -1 ? sorted.length - 1 : quicker;
    return Math.floor((rank * LAP_BANDS) / sorted.length) + 1;
  };
}

// The lap the race is on: the lap counter of whoever is furthest round, so "LAP 37/80" is
// the lead lap whatever the judged order. Null until there is a pilot to count.
function raceLapOf(lapProgressByPilot = {}) {
  return Object.values(lapProgressByPilot).reduce(
    (lead, progress) => (!lead || progress.currentLap > lead.currentLap ? progress : lead),
    null
  );
}

// Past this many laps one segment per lap is too narrow to read, so the distance graphics
// draw one lap and say which lap each pilot is on instead (docs/track-map-calculations.md).
const RACE_AXIS_MAX_LAPS = 10;

// What the distance graphics' axis spans: "race", a segment per lap, or "lap", the current
// lap alone. From `trackLaps`, so an open heat switches once, mid-race, as it grows past it.
function resolveTrackAxis(trackLaps) {
  return trackLaps > RACE_AXIS_MAX_LAPS ? "lap" : "race";
}

/// --- Pace estimation -------------------------------------------------------
//
// Everything below feeds the live track graphics. The reasoning behind each constant
// is worked through in docs/track-map-calculations.md; the short version is here.

// Past this multiple of the estimate with no crossing, a pilot's marker stops being
// asserted as fact and is published `stale` for the overlay to ghost. Covers crashes
// and dropped detections identically, because from here they are indistinguishable.
// Also where a last lap stops counting toward the next one's prediction: a lap that long
// had a problem in it that the next lap is unlikely to repeat.
const PACE_STALE_FACTOR = 1.5;

// How far off their usual pace a pilot is, worst first: `way` is the stale factor itself, so
// the grade and `stale` cannot drift apart. `off` and `far` are starting points, to be tuned by
// reading commentary logs of replayed races.
const PACE_GRADES = [
  ["way", PACE_STALE_FACTOR],
  ["far", 1.3],
  ["off", 1.15],
];

// The grade of `ms` against `expectedMs`, or null when it is within pace or there is nothing
// to measure against.
function paceGradeOf(ms, expectedMs) {
  if (!Number.isFinite(ms) || !Number.isFinite(expectedMs) || expectedMs <= 0) return null;
  const grade = PACE_GRADES.find(([, factor]) => ms > expectedMs * factor);
  return grade ? grade[0] : null;
}

// How much of a pilot's own pace to trust at low lap counts, blending the rest from
// the field. One fluke lap should not set a marker's speed for a whole heat. From 3
// flying laps it is all their own.
const PACE_BLEND_WEIGHTS = { 1: 0.5, 2: 0.75 };

// Each earlier heat of a pilot's counts this much of the heat after it, so a lap's weight
// halves about every two heats. Pilots warm up through a day: against the median of all
// their laps so far, a pilot's 3rd heat at BC 2026 ran 14% faster and their 7th still 4%.
const RECENT_HEAT_WEIGHT = 0.7;

// How much longer lap 1 takes than the laps after it, until this session has measured its
// own. It depends on how a session starts: 1.1s in qualifying and 3.2s in the finals at
// BC 2026.
const LAP_ONE_ALLOWANCE_MS = 1500;

// Middle value of a list, averaging the two middles when the count is even.
//
// A median rather than a mean because it is robust by construction: a 90-second
// crash-recovery lap barely moves it, so no separate outlier-rejection pass is
// needed. That property is why there isn't one -- see the estimator note in
// docs/track-map-calculations.md before swapping this for an average.
function median(values) {
  const sorted = (values || []).filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// A median where each value counts `weights[i]` times: the value at which half the total
// weight lies either side. Takes the lower of two middles, where `median` averages them.
function weightedMedian(values, weights) {
  const order = values.map((value, i) => [value, weights[i]]).sort((a, b) => a[0] - b[0]);
  const half = order.reduce((sum, [, weight]) => sum + weight, 0) / 2;
  let reached = 0;
  for (const [value, weight] of order) {
    reached += weight;
    if (reached >= half) return value;
  }
  return null;
}

// Each pilot's event laps as heats, in the order the standings list them, oldest first (typed-in
// races, not flown at a time we know, before the rest), leaving out the race in progress
// (`liveHeatId`): its laps are persisted as it runs, and the race's own laps already stand for it.
function historyByPilot(eventLapsByPilot, liveHeatId) {
  const byPilot = new Map();
  Object.entries(eventLapsByPilot || {}).forEach(([pilotId, laps]) => {
    const heats = new Map();
    (laps || []).forEach((lap) => {
      if ((liveHeatId != null && lap.heatId === liveHeatId) || !Number.isFinite(lap.lapTimeMs)) return;
      if (!heats.has(lap.heatId)) heats.set(lap.heatId, []);
      heats.get(lap.heatId).push(lap);
    });
    byPilot.set(String(pilotId), [...heats.values()]);
  });
  return byPilot;
}

// How much longer lap 1 takes than laps 2 and 3: the median over this session's earlier
// races, or LAP_ONE_ALLOWANCE_MS before one has run.
function lapOneAllowanceMs(history, sessionId) {
  const extras = [];
  history.forEach((heats) =>
    heats.forEach((heatLaps) => {
      if (sessionId === null || heatLaps[0].sessionId !== sessionId) return;
      const lapMs = (n) => heatLaps.find((lap) => lap.lapNumber === n)?.lapTimeMs;
      if ([1, 2, 3].every((n) => Number.isFinite(lapMs(n)))) extras.push(lapMs(1) - (lapMs(2) + lapMs(3)) / 2);
    })
  );
  return extras.length ? median(extras) : LAP_ONE_ALLOWANCE_MS;
}

// Every pilot's flying laps (lap 2 on: lap 1 carries the start) with their weights, from
// their history then the race in progress, which counts as their newest heat. `timed` is each as given,
// with its sectors.
function flyingLapsByPilot(history, raceLaps) {
  const byPilot = new Map();
  new Set([...history.keys(), ...Object.keys(raceLaps)]).forEach((pilotId) => {
    const heats = [...(history.get(pilotId) || []), raceLaps[pilotId] || []];
    const flying = { laps: [], weights: [], timed: [] };
    heats.forEach((heatLaps, i) => {
      const weight = RECENT_HEAT_WEIGHT ** (heats.length - 1 - i);
      heatLaps.forEach((lap) => {
        if (lap.lapNumber < 2) return;
        flying.laps.push(lap.lapTimeMs);
        flying.weights.push(weight);
        flying.timed.push(lap);
      });
    });
    byPilot.set(pilotId, flying);
  });
  return byPilot;
}

// A lap's time through each stretch between the splits a marker is corrected at (`layout`,
// computeMarkerSplits), the line at both ends; null unless every one is known, or for a lap timed in another
// number of sectors. A split is placed from the lap's start, or from its end past a missed one.
function stretchTimes({ sectorsMs, lapTimeMs }, { sectors, splits }) {
  if (sectorsMs?.length !== sectors) return null;
  const sumOf = (list) => (list.every(Number.isFinite) ? list.reduce((sum, ms) => sum + ms, 0) : null);
  const intoLapMs = (split) => {
    const before = sumOf(sectorsMs.slice(0, split));
    const after = sumOf(sectorsMs.slice(split));
    return before ?? (after === null ? null : lapTimeMs - after);
  };
  const into = [0, ...splits.map(intoLapMs), intoLapMs(sectors)];
  const times = into.slice(1).map((ms, i) => (ms === null || into[i] === null ? null : ms - into[i]));
  return times.every((ms) => ms > 0) ? times : null;
}

// A race lap's sector times in order, null where one is missing; null with none.
function raceLapSplits(lap) {
  const splits = [];
  (lap?.sectors || []).forEach((sector) => {
    const idx = sector?.idx || sector?.sectorNumber;
    if (idx) splits[idx - 1] = sector.sectorTimeMs;
  });
  return splits.length ? Array.from(splits, (ms) => ms ?? null) : null;
}

// Each sector's share of a lap, from laps given as their splits: a weighted median per sector
// of the share it took, scaled so the shares sum to 1. Null with no laps.
function sectorShares(splitsList, weights) {
  if (!splitsList.length) return null;
  const shares = splitsList[0].map((_, i) =>
    weightedMedian(
      splitsList.map((splits) => splits[i] / splits.reduce((sum, ms) => sum + ms, 0)),
      weights
    )
  );
  const total = shares.reduce((sum, share) => sum + share, 0);
  return shares.map((share) => share / total);
}

// Each stretch's share (`layout`, as stretchTimes) of a lap 1 flown so far, the allowance taken off the
// first, where the start is: what they are worth before anyone has a flying lap through them.
function firstLapShares(history, raceLaps, allowanceMs, layout) {
  const pool = [];
  const add = (laps) =>
    laps.forEach((lap) => {
      const splits = lap.lapNumber === 1 ? stretchTimes(lap, layout) : null;
      if (splits) pool.push([Math.max(1, splits[0] - allowanceMs), ...splits.slice(1)]);
    });
  history.forEach((heats) => heats.forEach(add));
  Object.values(raceLaps).forEach(add);
  return sectorShares(pool, pool.map(() => 1));
}

// Every lap 1 flown so far, less the allowance, as a median: what the track is worth before
// anyone has flown a second lap.
function firstLapsMs(history, raceLaps, allowanceMs) {
  const pool = [];
  const add = (laps) => laps.forEach((lap) => lap.lapNumber === 1 && pool.push(lap.lapTimeMs - allowanceMs));
  history.forEach((heats) => heats.forEach(add));
  Object.values(raceLaps).forEach(add);
  return median(pool);
}

// The predicted time of the lap a pilot is flying, from their usual lap and the laps
// already flown in this race. Lap 1 carries the start; later laps lean half on the last
// one, which follows a pilot through a heat, unless the last one had a problem in it.
function nextLapMs(usualMs, flown, allowanceMs) {
  const last = flown[flown.length - 1];
  if (!last) return usualMs + allowanceMs;
  const lastFlyingMs = last.lapNumber === 1 ? last.lapTimeMs - allowanceMs : last.lapTimeMs;
  return lastFlyingMs > usualMs * PACE_STALE_FACTOR ? usualMs : (usualMs + lastFlyingMs) / 2;
}

// Each pilot's predicted lap, plus where it came from.
//
// `usualMs` is a weighted median of the pilot's flying laps this event (RECENT_HEAT_WEIGHT),
// so a pilot who warms up through the day is followed rather than averaged away, while a
// crash lap is still ignored. With fewer than three it blends toward the field's flying
// laps, then falls through to the field's alone; before anyone has a flying lap, to the lap
// 1s flown so far less the allowance; and before anyone has flown, to the race director's
// entered estimate. There is deliberately no per-track history step: every FPV track is unique.
//
// `estimateMs` is the lap being flown (`nextLapMs`), centred rather than padded: the
// marker runs at the pilot's likely pace and waits short of a line the timing has not
// confirmed (frontend/lib/trackMotion.js).
//
// `eventLapsByPilot` is `standings.timedLapsByPilot`; `raceLapsByPilot` the race in
// progress as Laps, whose heat is `liveHeatId`; `sessionId` the session it belongs to.
//
// `source` is published rather than inferred because "why is that marker moving at
// that speed" is the first question anyone asks when one looks wrong.
//
// For a pilot whose marker is corrected at splits (`markerSplits`, computeMarkerSplits), also
// `sectorEstimatesMs`, the lap being flown divided between them (`sectorEstimator`), and their
// `sectorSource`; both null otherwise.
function computePaceByPilot({
  pilotIds = [],
  eventLapsByPilot = {},
  raceLapsByPilot = {},
  liveHeatId = null,
  sessionId = null,
  directorEstimateMs = null,
  markerSplits = {},
}) {
  const seed = Number.isFinite(directorEstimateMs) && directorEstimateMs > 0 ? directorEstimateMs : null;
  const history = historyByPilot(eventLapsByPilot, liveHeatId);
  const raceLaps = {};
  Object.entries(raceLapsByPilot || {}).forEach(([pilotId, laps]) => {
    raceLaps[String(pilotId)] = (laps || [])
      .filter((lap) => Number.isFinite(lap?.lapTimeMs))
      .map((lap) => ({ lapNumber: lap.idx, lapTimeMs: lap.lapTimeMs, sectorsMs: raceLapSplits(lap) }));
  });
  const allowanceMs = lapOneAllowanceMs(history, sessionId);
  const flyingByPilot = flyingLapsByPilot(history, raceLaps);
  const firstLaps = firstLapsMs(history, raceLaps, allowanceMs);
  // Most pilots are corrected at the same splits, so each set of them is worked out once.
  const estimators = new Map();
  const sectorTimes = (pilotId, ...lap) => {
    const layout = markerSplits[pilotId];
    if (!layout) return NO_SECTOR_ESTIMATES;
    const key = layout.splits.join();
    if (!estimators.has(key)) estimators.set(key, sectorEstimator({ flyingByPilot, firstShares: firstLapShares(history, raceLaps, allowanceMs, layout), layout, allowanceMs }));
    return estimators.get(key)(pilotId, ...lap);
  };

  // The field benchmark for one pilot EXCLUDES that pilot's own laps. Blending against a
  // pool containing your own times pulls the estimate toward itself and quietly weakens
  // the shrinkage it exists to provide.
  function fieldMedianExcluding(pilotId) {
    const pool = [];
    flyingByPilot.forEach(({ laps }, otherId) => {
      if (otherId !== pilotId) pool.push(...laps);
    });
    return median(pool);
  }

  const byPilot = {};
  (pilotIds || []).map(String).forEach((pilotId) => {
    const { laps, weights } = flyingByPilot.get(pilotId) || { laps: [], weights: [] };
    const own = laps.length ? weightedMedian(laps, weights) : null;
    const field = fieldMedianExcluding(pilotId);

    let usualMs = null;
    let source = null;
    // The first pilot of an event to fly has no field to blend with; their own laps are
    // all there is.
    if (laps.length >= 3 || (laps.length && !Number.isFinite(field))) {
      usualMs = own;
      source = "pilot";
    } else if (laps.length) {
      const weight = PACE_BLEND_WEIGHTS[laps.length];
      usualMs = weight * own + (1 - weight) * field;
      source = "blended";
    } else if (Number.isFinite(field)) {
      usualMs = field;
      source = "field";
    } else if (Number.isFinite(firstLaps)) {
      usualMs = firstLaps;
      source = "first-laps";
    } else if (seed !== null) {
      usualMs = seed;
      source = "director";
    }

    const flown = raceLaps[pilotId] || [];
    const estimateMs = usualMs === null ? null : nextLapMs(usualMs, flown, allowanceMs);
    byPilot[pilotId] = {
      estimateMs: estimateMs === null ? null : Math.round(estimateMs),
      usualMs: usualMs === null ? null : Math.round(usualMs),
      source,
      sampleCount: laps.length,
      lastLapGrade: lastLapGradeOf(flown, usualMs),
      ...sectorTimes(pilotId, estimateMs, flown.length === 0),
    };
  });

  return byPilot;
}

// The grade of the lap a pilot has just completed against their usual lap. Lap 1 is never
// graded: its time includes the start, which is why the usual lap leaves it out too.
function lastLapGradeOf(flown, usualMs) {
  const lap = flown[flown.length - 1];
  return lap && lap.lapNumber >= 2 ? paceGradeOf(lap.lapTimeMs, usualMs) : null;
}

// For a pilot whose marker doesn't move sector by sector.
const NO_SECTOR_ESTIMATES = { sectorEstimatesMs: null, sectorSource: null };

// How a pilot's predicted lap divides between the splits of `layout` (as stretchTimes):
// `(pilotId, estimateMs, lapOne)` gives `{ sectorEstimatesMs, sectorSource }`. Each sector takes its share of the lap: the pilot's own, from
// their flying laps through every sector, blended toward the field's as their lap is
// (PACE_BLEND_WEIGHTS); else the field's; else the lap 1s', before anyone has a flying lap
// through them (`firstShares`); else even shares. Shares rather than each sector's own
// times, so the lap prediction's warm-up and last-lap terms carry through to the sectors. On
// lap 1 the allowance is all in sector 1, where the start is.
function sectorEstimator({ flyingByPilot, firstShares, layout, allowanceMs }) {
  const sectorCount = layout.splits.length + 1;
  const timedByPilot = new Map();
  flyingByPilot.forEach(({ timed, weights }, pilotId) => {
    const through = timed.map((lap, i) => ({ times: stretchTimes(lap, layout), weight: weights[i] })).filter(({ times }) => times);
    timedByPilot.set(pilotId, { splits: through.map(({ times }) => times), splitWeights: through.map(({ weight }) => weight) });
  });

  // The field's shares for one pilot leave out their own laps, as the lap time's do.
  function fieldShares(pilotId) {
    const pool = [];
    timedByPilot.forEach(({ splits }, otherId) => {
      if (otherId !== pilotId) pool.push(...splits);
    });
    return sectorShares(pool, pool.map(() => 1));
  }

  return (pilotId, estimateMs, lapOne) => {
    if (estimateMs === null) return NO_SECTOR_ESTIMATES;
    const { splits, splitWeights } = timedByPilot.get(pilotId) || { splits: [], splitWeights: [] };
    const own = sectorShares(splits, splitWeights);
    const field = fieldShares(pilotId);
    let shares = Array(sectorCount).fill(1 / sectorCount);
    let source = "even";
    if (own && (splits.length >= 3 || !field)) [shares, source] = [own, "pilot"];
    else if (own) {
      const weight = PACE_BLEND_WEIGHTS[splits.length];
      [shares, source] = [own.map((share, i) => weight * share + (1 - weight) * field[i]), "blended"];
    } else if (field) [shares, source] = [field, "field"];
    else if (firstShares) [shares, source] = [firstShares, "first-laps"];

    const flyingMs = lapOne ? estimateMs - allowanceMs : estimateMs;
    return {
      sectorEstimatesMs: shares.map((share, i) => Math.round(flyingMs * share + (lapOne && i === 0 ? allowanceMs : 0))),
      sectorSource: source,
    };
  };
}

// Where each pilot is on track right now, published ready for an overlay to animate.
//
// Deliberately small and fixed-size: the full crossing history stays on the server
// because nothing on the overlay side needs it. Gaps are already published, the
// record lap's splits are already published, and a marker only needs its own last
// boundary, or its last few on a track whose markers move sector by sector (`recentCrossings`).
// Publishing the history as well would ship a rearrangement of `laps[]`,
// which is in the payload already, to satisfy nobody.
//
// The lap/sector wrap rule is NOT reimplemented here -- it comes from `sectorBoard`,
// which already learned the sector count and already suppresses the early wrap on lap 1.
// Two copies of that rule would drift.
//
// `sinceMs` is correct at publish time only. An overlay animating at 60fps must use
// `lastCrossingAtMs` against its own clock; `sinceMs` is for display and for anything
// that only re-reads on a tick. Both are null when no race start anchor is available,
// which is honest -- without it there is no way to place a marker mid-segment.
// Heads-up: the grid launches together on a common tone, so a pilot is "away" within a
// second or two of it. Before that -- and pre-tone -- their marker sits ghosted on the
// line. There is no per-pilot start to key on (an entrant's `startedAtMs` is qualifying's),
// so it is a short time window rather than a feed signal.
const HEADS_UP_GRID_GRACE_MS = 3000;

function computePositionByPilot({
  pilotIds = [],
  crossingsByPilot = {},
  paceByPilot = {},
  sectorBoard = null,
  lapProgressByPilot = {},
  raceStartMs = null,
  startType = "lap_only",
  // Wall-clock ms of each pilot's FIRST SCORED CROSSING -- the instant their lap 1 timing
  // began. Only 'lap_only' (qualifying) reports it, per pilot; it is NOT a holeshot /
  // reaction time. Empty for 'heads_up', where lap 1 runs from `raceStartMs`.
  firstCrossingAtByPilot = {},
  // Whether the source reports that per-pilot value; each adapter states it. Only then
  // does its absence mean "has not begun their run".
  firstCrossingSupported = false,
  nowMs = null,
  // A judged race's positions (judgedScoring.js), which `racePosition` states instead of the
  // track; null when the race isn't judged.
  placeByPilot = null,
  // The splits each pilot's marker is corrected at (computeMarkerSplits), null for one that moves lap by lap.
  markerSplits = {},
}) {
  const ids = (pilotIds || []).map(String);
  const headsUp = startType === "heads_up";
  const anchored = Number.isFinite(raceStartMs) && Number.isFinite(nowMs);
  const elapsedMs = anchored ? nowMs - raceStartMs : null;

  const byPilot = {};
  ids.forEach((pilotId) => {
    const crossings = crossingsByPilot[pilotId] || null;
    const times = crossings?.times || [];
    const lastIdx = times.length - 1;
    const lastCrossingRaceMs = lastIdx >= 0 ? times[lastIdx] : 0;

    const board = sectorBoard?.byPilot?.[pilotId] || null;
    const sinceMs = anchored ? Math.max(0, elapsedMs - lastCrossingRaceMs) : null;
    const estimateMs = paceByPilot[pilotId]?.estimateMs ?? null;
    const finished = lapProgressByPilot[pilotId]?.finished === true;

    // When this pilot's lap 1 began.
    //  - lap_only: their own first scored crossing, when the feed has reported it. The
    //    gap between the race start and this instant is the pilot's own choice of when
    //    to start a timed run (they may sit on the grid for clear air) and carries no
    //    meaning -- it is NOT a holeshot.
    //  - heads_up: null here. Lap 1 runs from the common tone (`raceStartMs`); there is
    //    no per-pilot start field.
    const startedAtMs =
      !headsUp && Number.isFinite(firstCrossingAtByPilot[pilotId])
        ? firstCrossingAtByPilot[pilotId]
        : null;

    const completed = crossings?.completedLaps ?? 0;

    // "Not on a timed run yet." A pilot still on the grid, or (lap_only) holding for
    // clear air. Overlays render this exactly like `stale` -- ghosted, held on the line
    // -- but it carries NO did-not-start connotation: a lap_only pilot legitimately
    // sits out the first part of the window. It must not drive `stale` or any "lost
    // this pilot" logic, and there is no getaway to animate toward the first timing point.
    //
    //  - lap_only: the feed reports a per-pilot first crossing, and this pilot has none
    //    and no completed lap. `firstCrossingSupported` guards against a feed that never
    //    sends the field, which would otherwise ghost the whole grid all race.
    //  - heads_up: no start field, so it is a time window -- everyone is on the grid
    //    until the tone plus a couple of seconds, then assumed away. A genuine DNS then
    //    reads as a stalled/stale marker, which is the best the feed allows.
    const crossingCount = times.length;
    const awaitingStart = headsUp
      ? completed === 0 &&
        crossingCount === 0 &&
        (!anchored || elapsedMs <= HEADS_UP_GRID_GRACE_MS)
      : firstCrossingSupported && startedAtMs === null && completed === 0;
    const paceGrade = finished || awaitingStart ? null : paceGradeOf(sinceMs, estimateMs);

    byPilot[pilotId] = {
      lap: board?.currentLapIdx ?? null,
      sector: board?.currentSectorIdx ?? null,
      crossings: times.length,
      lastCrossingRaceMs: lastIdx >= 0 ? lastCrossingRaceMs : null,
      lastCrossingAtMs: anchored && lastIdx >= 0 ? raceStartMs + lastCrossingRaceMs : null,
      // When the pilot entered the segment they are currently flying: their last
      // crossing, or the race start before their first timing point. Useful for "how long since
      // we last heard from this pilot" -- it is what `sinceMs` measures.
      //
      // NOT the field to animate a marker from. See `lapStartAtMs` below.
      segmentStartAtMs: anchored ? raceStartMs + lastCrossingRaceMs : null,
      // When the pilot's CURRENT LAP began. This is the anchor for marker motion.
      //
      // The distinction matters as soon as a track has sector timing. `segmentStartAtMs`
      // advances at every crossing including mid-lap sector timers, but lap progress is
      // counted in whole laps -- so on a 3-sector track a marker driven from the segment
      // anchor climbs to about a third of the lap, then has its elapsed clock reset to
      // zero by the sector-1 crossing while its lap count stays put. The predicted
      // position collapses back to the start of the lap and the marker visibly STALLS
      // until the curve climbs back to where it already was, once per sector, every lap.
      //
      // Driving the curve from the lap start instead makes elapsed-in-lap monotonic
      // through the sector timers, and position stays continuous across the lap boundary
      // (the fraction resets to 0 exactly as the lap counter increments).
      //
      // The cost is that sector crossings don't correct the marker mid-lap; only the lap
      // line does. Where they can, a marker moves sector by sector from `recentCrossings`
      // instead, each a stretch of its own (docs/track-map-calculations.md, "Timing points").
      //
      // lap_only: runs from the pilot's own first scored crossing when known -- lap 1 is
      // timed from there by the feed. heads_up: runs from the common start tone
      // (`startedAtMs` is null), with the standing-start run-up folded into lap 1's time.
      // Falls back to the race start when there is no per-pilot value.
      //
      // Only the LAP-1 anchor moves. `crossings.completedMs` stays on the pilot's own
      // clock, because that is the clock the gap maths and the feed's own figures use;
      // see the caveat in lapModel.js.
      lapStartAtMs: anchored
        ? (startedAtMs ?? raceStartMs) + (crossings?.completedMs ?? 0)
        : null,
      lapStartRaceMs: crossings?.completedMs ?? 0,
      // When the last COMPLETED lap began, on the same clock: a marker trailing its pilot
      // past a crossing follows that lap at its real time. Null before the first lap line.
      previousLapStartAtMs:
        anchored && completed > 0 ? (startedAtMs ?? raceStartMs) + (crossings.lapLineMs[completed - 2] ?? 0) : null,
      // On a track whose markers move sector by sector, the last few timing points the pilot
      // was timed through, on the same clock: what a marker animates from there instead of the
      // lap starts.
      recentCrossings: anchored ? recentCrossings(crossings, markerSplits[pilotId], startedAtMs ?? raceStartMs) : null,
      // The track map's timing points that marker is corrected at, by id in course order, which
      // `recentCrossings` counts from 1 and `sectorEstimatesMs` runs between. Null when it moves lap by lap.
      timingPoints: markerSplits[pilotId]?.timingPoints ?? null,
      // Laps completed, counted from the SAME walk as `lapStartRaceMs` above.
      //
      // Published here even though `lapProgressByPilot.completedLaps` exists, because a
      // marker's position is this count plus a fraction measured from that anchor -- and
      // the two must move in the same instant. Sourcing the count from the feed's totals
      // and the anchor from the lap records lets them disagree for a single tick when one
      // updates first, which collapses the predicted position for a frame and shows up as
      // a brief stall. Animate from this pair, not from a mix of the two maps.
      //
      // It can differ from `lapProgressByPilot.completedLaps`, which follows the feed's
      // own scored-lap count. A persistent disagreement means the feed is reporting laps
      // it has not given us times for, which is worth surfacing rather than hiding.
      completedLaps: completed,
      sinceMs,
      // lap_only only: the wall-clock instant this pilot began their timed run (their
      // first scored crossing). Null for heads_up and whenever the feed has not reported
      // it. NOT a reaction time -- the feed exposes no grid-to-line figure in either
      // format, so there is no `holeshotMs`.
      startedAtMs,
      awaitingStart,
      // How far past their expected crossing the pilot is (paceGradeOf), and `stale` once
      // that is `way` off: the point the marker stops being asserted.
      //
      // A pilot who has COMPLETED the race is not missing, they are done -- and being
      // done means no further crossings, so a purely elapsed-based rule would ghost
      // every finisher a lap-and-a-half after they took the flag.
      //
      // A pilot who is AWAITING START is exempt for the mirror-image reason: they are not
      // missing either, they simply have not gone yet. Both render the same ghosted grey,
      // but letting `stale` also fire would have two flags claiming different causes for
      // one appearance, and `stale` is what anything reading the feed for "we have lost
      // this pilot" keys on.
      paceGrade,
      stale: paceGrade === "way",
      finished,
    };
  });

  // --- Track position ---------------------------------------------------------------
  //
  // WHERE EACH PILOT IS ON THE CIRCUIT AS TIMED, 1-based: most laps, then most splits
  // into the lap being flown, then whoever reached that timing point first in real time. Read
  // from crossings alone, never the pace estimate -- the position badge states this as
  // fact, while the track graphics' markers are an interpretation between timing points and
  // look like one. So a badge only changes at a timing point, and can lag a marker that has "passed".
  //
  // Not a ranking: in a lap-only heat being ahead on track can mean starting earlier.
  // Null until a pilot crosses their first timing point. In a lap-limited race the count stops at
  // the finish line, so finishers keep the order they took the flag in. Pilots level on
  // every count share the place; nothing else, pilot id included, separates them.
  const placed = ids
    .map((pilotId) => ({
      pilotId,
      reached: lastTimingPoint(
        crossingsByPilot[pilotId],
        lapProgressByPilot[pilotId]?.totalLaps ?? null
      ),
    }))
    .filter((entry) => entry.reached !== null)
    .map(({ pilotId, reached }) => {
      // Real time, so qualifiers on their own stopwatches compare fairly. The same anchor
      // `lapStartAtMs` uses: the pilot's own start in lap_only, the tone in heads_up.
      const anchor = byPilot[pilotId].startedAtMs ?? raceStartMs;
      return { pilotId, ...reached, atMs: (Number.isFinite(anchor) ? anchor : 0) + reached.raceMs };
    });
  const aheadOf = (a, b) => b.laps - a.laps || b.splits - a.splits || a.atMs - b.atMs;
  placed.sort(aheadOf);

  ids.forEach((pilotId) => {
    byPilot[pilotId].trackPosition = null;
  });
  placed.forEach((entry, idx) => {
    const prev = placed[idx - 1];
    byPilot[entry.pilotId].trackPosition =
      prev && aheadOf(prev, entry) === 0 ? byPilot[prev.pilotId].trackPosition : idx + 1;
  });

  // --- Race position ----------------------------------------------------------------
  //
  // THE PLACE A GRAPHIC STATES for the pilot -- the grid's badge, the pace cards, a heads-up
  // finish. The track position, except in a judged race, where it is the judged position:
  // laps and penalties decided, still never an estimate. A different
  // question from the track position, so it is a field of its own even where the two agree.
  // Null until the pilot's first timing point either way.
  ids.forEach((pilotId) => {
    const { trackPosition } = byPilot[pilotId];
    byPilot[pilotId].racePosition =
      trackPosition === null ? null : placeByPilot ? placeByPilot[pilotId] ?? null : trackPosition;
  });

  // --- Laps down --------------------------------------------------------------------
  //
  // Heads-up only: how many times the pilot first on track has lapped this one (lapsDownOf).
  // Null in lap_only, where pilots start apart and nobody is lapped, and before anyone is placed.
  const leaderLines = headsUp && placed.length ? crossingsByPilot[placed[0].pilotId]?.lapLineMs || [] : null;
  ids.forEach((pilotId) => {
    byPilot[pilotId].lapsDown = leaderLines ? lapsDownOf(leaderLines, crossingsByPilot[pilotId]?.lapLineMs || []) : null;
  });

  return byPilot;
}

// How many laps the leader is ahead of a pilot, as the lap line proves it, from each one's lap
// line times on the race clock. Only whole laps the timing shows: when the pilot last crossed
// the line, the leader had crossed it as many laps more; and with the leader's laps now against
// the pilot's, the leader is at least one fewer ahead, since the pilot is less than a lap on.
// Never an estimate of where either is between timing points.
function lapsDownOf(leaderLines, lines) {
  const laps = lines.length;
  const now = leaderLines.length - laps - 1;
  const atLastCrossing = laps ? leaderLines.filter((ms) => ms < lines[laps - 1]).length - laps : 0;
  return Math.max(0, now, atLastCrossing);
}

// How many of a pilot's latest crossings `recentCrossings` carries: enough to reach back past the
// marker's trail (2s from an outside system) on a track with short sectors, and an old feed frame.
const RECENT_CROSSINGS = 4;

// Every timing point a pilot has been timed through, oldest first, as `{ raceMs, laps, point }`:
// laps completed there and the point's place among `splits`, those used, from 1, 0 being the start/finish
// line. The start is the first. Lap lines come from the lap-line crossings, so a missed final split
// still ends its lap; any other missed split is a sector timer with no crossing.
function timingPointCrossings(crossings, splits) {
  const lapLines = crossings?.lapLineMs || [];
  const passed = [{ raceMs: 0, laps: 0, point: 0 }];
  (crossings?.times || []).forEach((raceMs, i) => {
    const point = splits.indexOf(crossings.sectorOf[i]) + 1;
    if (point) passed.push({ raceMs, laps: lapLines.filter((ms) => ms < raceMs).length, point });
  });
  lapLines.forEach((raceMs, i) => passed.push({ raceMs, laps: i + 1, point: 0 }));
  return passed.sort((a, b) => a.raceMs - b.raceMs);
}

// A pilot's `recentCrossings`: their latest crossings, in wall-clock ms from `anchorMs`, the
// instant their lap 1 began. Null unless their marker is corrected at splits (`layout`, computeMarkerSplits).
function recentCrossings(crossings, layout, anchorMs) {
  if (!layout) return null;
  return timingPointCrossings(crossings, layout.splits)
    .slice(-RECENT_CROSSINGS)
    .map(({ raceMs, laps, point }) => ({ atMs: anchorMs + raceMs, laps, point }));
}

// The last timing point a pilot has been timed through: laps completed, splits into the lap
// being flown, and the race-relative time they got there. Null before the first.
//
// Laps come from the lap-line crossings rather than a count of all crossings, so a missed
// split detection costs a pilot that split, not a lap, and splits by which one was crossed last, so
// it costs them nothing once they cross the next. With a race distance, a pilot who
// has done it is held at the finish line: anything the feed times after the flag (a pass
// over the line on the way in to land) does not move them.
function lastTimingPoint(crossings, raceDistance) {
  const lapLines = crossings?.lapLineMs || [];
  const finished = Number.isFinite(raceDistance) && lapLines.length >= raceDistance;
  const laps = finished ? raceDistance : lapLines.length;
  const lapLineMs = laps > 0 ? lapLines[laps - 1] : 0;
  const last = (crossings?.times.length ?? 0) - 1;
  const pastASplit = !finished && last >= 0 && crossings.times[last] > lapLineMs;
  if (!pastASplit) return laps === 0 ? null : { laps, splits: 0, raceMs: lapLineMs };
  return { laps, splits: crossings.sectorOf[last], raceMs: crossings.times[last] };
}

// "m:ss.mmm" for a race duration. Minutes are dropped below 60s so a 3-lap heat reads
// "1:38.402" rather than "0:1:38.402" and a very short one reads "48.213".
function formatRaceTime(ms) {
  if (!Number.isFinite(ms) || ms < 0) return null;
  const totalSec = ms / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec - mins * 60;
  return mins > 0
    ? `${mins}:${secs.toFixed(3).padStart(6, "0")}`
    : secs.toFixed(3);
}

// Total race time per pilot -- ONLY for heads-up racing, where the grid launches on a
// common tone and the result is decided by laps completed then elapsed time.
//
// `ms` is the elapsed from that tone to the pilot crossing the line on their final lap:
// reaction, the run-up from the grid, and every lap. The feed folds the run-up into
// lap 1, so this is simply the sum of the pilot's lap times -- `totals.totalTimeMs`,
// which equals `FinishDateTimeUTC - the tone`. `lap_only` (qualifying) has no such
// figure and gets an empty map.
//
// `finished` marks a pilot who completed the full distance. The race distance is not in
// the timing feed (it states only a time cap), so it comes from the session; failing
// that -- a session left on an open distance -- the leader's lap count. A pilot below
// the distance ranks behind every finisher regardless of time; see the `race_result`
// ordering in raceStore/standings.js.
//
// See docs/design/ranking-modes.md.
function computeTotalRaceTime({ totalsByPilot = {}, startType = "lap_only", raceDistance = null }) {
  if (startType !== "heads_up") return {};
  const entries = Object.entries(totalsByPilot);
  const leaderLaps = entries.reduce((max, [, t]) => Math.max(max, t?.laps ?? 0), 0);
  const quota =
    Number.isInteger(raceDistance) && raceDistance > 0
      ? raceDistance
      : leaderLaps > 0
        ? leaderLaps
        : null;

  const byPilot = {};
  entries.forEach(([pilotId, totals]) => {
    const laps = totals?.laps ?? 0;
    const ms = Number.isFinite(totals?.totalTimeMs) ? totals.totalTimeMs : null;
    byPilot[String(pilotId)] = {
      ms,
      display: formatRaceTime(ms),
      lapsCompleted: laps,
      finished: quota != null && laps >= quota,
    };
  });
  return byPilot;
}

// Each pilot's result in the race in progress once it is settled, for the pilot grid's
// "Finished 4th / 3 laps in 1:26.383" or "DNF / 2 laps in 58.123". A pilot whose result is
// not settled has no entry.
//
//  - race_result: settled when the pilot completes the distance. `place` is their race
//    position, which by then is the order they took the flag in (judged, in a judged race),
//    and the time is their total race time. A pilot still short of the distance at the checkered flag is settled
//    then as `dnf`, with the laps they completed and the time over them: those can still
//    score. Laps stop arriving at the flag (checked across 45 captured races). A race with
//    no distance set has no one to fall short of it, so it settles nobody.
//  - consecutive and fastest_laps (qualifying): settled for everyone at the checkered flag.
//    A pilot who has stopped flying may only have paused, so nothing earlier says they are
//    done. `place` is null -- finishing order means nothing when pilots start when they
//    choose -- and the time is their score THIS heat (best window, or average of the N
//    fastest), null without enough laps for one.
//
// In a judged race (judgedScoring.js) a pilot disqualified by `adjustmentsByPilot` is settled
// at once, with the laps they flew. Every entry says `disqualified`.
function computeFinishByPilot({
  pilotIds = [],
  rankingMode = "consecutive",
  sessionFinished = false,
  scoringLaps = 3,
  lapProgressByPilot = {},
  positionByPilot = {},
  totalRaceTimeByPilot = {},
  pilotBestConsecutive = {},
  pilotFastestLaps = {},
  adjustmentsByPilot = {},
}) {
  const scoreOf = (pilotId) =>
    rankingMode === "fastest_laps" ? pilotFastestLaps[pilotId]?.averageMs ?? null : pilotBestConsecutive[pilotId]?.bestConsecMs ?? null;
  const figures = { sessionFinished, scoringLaps, lapProgressByPilot, positionByPilot, totalRaceTimeByPilot, scoreOf };
  const settle = rankingMode === "race_result" ? settleHeadsUp : settleQualifier;
  const byPilot = {};
  (pilotIds || []).map(String).forEach((pilotId) => {
    const adjustments = adjustmentsByPilot[pilotId];
    const finish = adjustments?.disqualified
      ? { place: null, dnf: false, laps: adjustments.timing.laps, ms: null, display: null }
      : settle(pilotId, figures);
    if (finish) byPilot[pilotId] = { ...finish, disqualified: Boolean(adjustments?.disqualified) };
  });
  return byPilot;
}

// A heads-up pilot's result once settled, or null: see computeFinishByPilot.
function settleHeadsUp(pilotId, { sessionFinished, lapProgressByPilot, positionByPilot, totalRaceTimeByPilot }) {
  const progress = lapProgressByPilot[pilotId];
  const finished = progress?.finished === true;
  const dnf = !finished && sessionFinished && Number.isInteger(progress?.totalLaps);
  if (!finished && !dnf) return null;
  const total = totalRaceTimeByPilot[pilotId] || {};
  const laps = finished ? progress.totalLaps : progress.completedLaps ?? 0;
  return {
    place: positionByPilot[pilotId]?.racePosition ?? null,
    dnf,
    laps,
    ms: laps > 0 ? total.ms ?? null : null,
    display: laps > 0 ? total.display ?? null : null,
  };
}

// A qualifier's result: everyone at the checkered flag, nobody before it.
function settleQualifier(pilotId, { sessionFinished, scoringLaps, scoreOf }) {
  if (!sessionFinished) return null;
  const scoreMs = scoreOf(pilotId);
  return { place: null, dnf: false, laps: scoringLaps, ms: scoreMs, display: formatRaceTime(scoreMs) };
}

// The lap count the distance graphics draw: how many lap lines the track bar lays out and
// what the lap counter counts toward.
//
// A fixed distance is just itself. An OPEN distance -- a time-limited qualifying window
// with no lap count, which is the normal shape of a qualifying heat and the only shape
// club feeds have ever reported (a time cap, never a lap count) -- has no finish
// line to draw, so the bar is sized to the scoring window and grows with the leader.
//
// The `+ 1` is deliberate. Sizing to the leader's exact lap count pins them at 100% and
// makes the bar grow at the instant they cross, which is the most conspicuous possible
// moment; growing one lap ahead keeps the leader short of the end and moves the rescale
// to mid-lap. Markers still jump left in a single frame when it happens -- they are
// positioned as a fraction of this number and `smoothToward` eases lap-space, not
// fraction-space -- but they all jump together, which reads as the bar lengthening
// rather than the pilots losing ground. That trade is deliberate; see
// docs/design/ranking-modes.md.
function resolveDisplayDistance({ raceDistance = null, scoringLaps = 3, leaderLaps = 0 }) {
  if (Number.isInteger(raceDistance) && raceDistance > 0) return raceDistance;
  const window = Number.isInteger(scoringLaps) && scoringLaps > 0 ? scoringLaps : 3;
  const laps = Number.isFinite(leaderLaps) && leaderLaps > 0 ? leaderLaps : 0;
  return Math.max(window, laps + 1);
}

module.exports = {
  crossingTimesFromLaps,
  lapNumberOf,
  dressBoard,
  consistencyOf,
  trapsAndStopsByPilot,
  trapsAndStopsRow,
  computeConsistencySpread,
  computePaceClusters,
  PACE_STALE_FACTOR,
  bestConsecutive,
  bestConsecutiveWindow,
  computeTotalRaceTime,
  computeFinishByPilot,
  resolveDisplayDistance,
  resolveTrackAxis,
  formatRaceTime,
  computeDisplayOrder,
  computeLapProgress,
  raceLapOf,
  lapBandsOf,
  computePaceByPilot,
  computePositionByPilot,
  computeSectorBoard,
  computeMarkerSplits,
  computeSectorTiming,
  computeSectorRecords,
  toneLaps,
  computeRaceDeltas,
  computeRaceGaps,
  computeGapHistory,
  computeBattles,
  computeThroughGap,
  computeEventRecords,
  median,
};
