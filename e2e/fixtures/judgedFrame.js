// A judged race on the feed, for the penalty graphics (docs/design/judging-penalties.md).
//
// The shared fixture's front six fly a heads-up race over DISTANCE laps, and the server's own
// judging scores it: `judgeLiveRace` applies one penalty of each kind, and the lap counter, the
// lap tones and the finish panels come from the same functions the adapters call. The recap's
// pilots are penalised with the server's `adjustPilot`, as getLastRaceRecap does. Laps are made
// up but deterministic, so the screenshots compare between runs.
const { buildFeedFrame } = require("./buildFeedFrame");
const { adjustPilot, judgeLiveRace, published } = require("../../server/services/judgedScoring");
const { buildCrossingsByPilot, crossingTimesByPilot } = require("../../server/services/lapModel");
const {
  computeBattles,
  computeFinishByPilot,
  computeLapProgress,
  computeRaceGaps,
  computeTotalRaceTime,
  raceLapOf,
  resolveTrackAxis,
  toneLaps,
} = require("../../server/services/raceDeltas");

const DISTANCE = 24;
// Raceband R1..R6, the reverse of race order, so the grid seats a pilot in every tile.
const RACEBAND = [5658, 5695, 5732, 5769, 5806, 5843];

// A penalty as the server stores it.
const penalty = (id, pilotId, name, kind, fields = {}) => ({
  id,
  pilotId,
  name,
  kind,
  amount: null,
  lapNumber: null,
  lapTimeMs: null,
  withdrawnAt: null,
  ...fields,
});

// One pilot's laps: a pace of their own, varying a little lap to lap.
function lapsOf(pilotId, idx, count) {
  return Array.from({ length: count }, (unused, n) => ({
    pilotId,
    idx: n + 1,
    lapTimeMs: 30000 + idx * 400 + (((n + 1) * 7 + idx * 3) % 10) * 100,
    sectors: [],
  }));
}

// The first pilot struck a recent lap (so the tile's lap list shows it), the third two laps
// off, the fourth 30 seconds (pending until the finish), the sixth disqualified.
function penaltiesFor(raceOrder, lapsByPilot) {
  const struck = lapsByPilot[raceOrder[0]].at(-2);
  return [
    penalty(1, raceOrder[0], "Cut a gate", "lap", { lapNumber: struck.idx, lapTimeMs: struck.lapTimeMs }),
    penalty(2, raceOrder[2], "Missed flag", "laps", { amount: 2 }),
    penalty(3, raceOrder[3], "Jump start", "seconds", { amount: 30 }),
    penalty(4, raceOrder[5], "Unsafe flying", "dq"),
  ];
}

// The recap's third pilot was given 5 seconds, and its fifth a struck lap and 5 seconds, so
// one row carries two chips beside its name.
function penaliseRecap(lastRace) {
  const give = (pilot, given) => {
    const flown = pilot.laps.map((lap) => ({ lapNumber: lap.lapNumber, lapTimeMs: lap.ms }));
    const adjustment = adjustPilot(flown, given, { finished: true });
    pilot.adjustments = published(adjustment, {
      laps: pilot.lapsCounted,
      totalTimeMs: null,
      bestLapMs: pilot.bestLapMs,
      bestConsecMs: pilot.scoringMs,
    });
    const struck = new Set([...adjustment.struck].map((lap) => lap.lapNumber));
    pilot.laps = pilot.laps.map((lap) =>
      struck.has(lap.lapNumber) ? { ...lap, struck: true, status: "regular", lapBand: null, inScoringWindow: false } : { ...lap, struck: false }
    );
  };
  const [, , third, , fifth] = lastRace.pilots;
  give(third, [penalty(11, third.pilotId, "Jump start", "seconds", { amount: 5 })]);
  const lap = fifth.laps[0];
  give(fifth, [
    penalty(12, fifth.pilotId, "Cut a gate", "lap", { lapNumber: lap.lapNumber, lapTimeMs: lap.ms }),
    penalty(13, fifth.pilotId, "Jump start", "seconds", { amount: 5 }),
  ]);
}

// The frame: mid-race at lap 20 of 24, or `finished` with everyone round the distance.
function judgedFrame({ finished = false } = {}) {
  const frame = buildFeedFrame();
  const { normalized } = frame;
  const raceOrder = normalized.derived.displayOrder.slice(0, 6);
  const byId = new Map(normalized.pilots.map((p) => [String(p.id), p]));
  raceOrder.forEach((pilotId, idx) => {
    byId.get(String(pilotId)).videoFrequency = RACEBAND[raceOrder.length - 1 - idx];
  });

  const lapsByPilot = {};
  const totalsByPilot = {};
  raceOrder.forEach((pilotId, idx) => {
    const laps = lapsOf(pilotId, idx, finished ? DISTANCE : 20 - Math.floor(idx / 2));
    lapsByPilot[pilotId] = laps;
    totalsByPilot[pilotId] = {
      laps: laps.length,
      totalTimeMs: laps.reduce((sum, lap) => sum + lap.lapTimeMs, 0),
      bestLapMs: Math.min(...laps.map((lap) => lap.lapTimeMs)),
      position: idx + 1,
    };
  });

  const format = { rankingMode: "race_result", scoringLaps: 3, raceDistance: DISTANCE };
  const judged = judgeLiveRace({
    totalsByPilot,
    lapsByPilot,
    crossingsByPilot: buildCrossingsByPilot(lapsByPilot),
    penalties: penaltiesFor(raceOrder, lapsByPilot),
    format,
    finished,
  });
  const lapProgressByPilot = computeLapProgress({ pilotIds: raceOrder, totalsByPilot: judged.totalsByPilot, totalLaps: DISTANCE });
  raceOrder.forEach((pilotId, idx) => {
    Object.assign(normalized.derived.positionByPilot[pilotId], {
      trackPosition: idx + 1,
      racePosition: judged.placeByPilot[pilotId],
      completedLaps: lapsByPilot[pilotId].length,
      currentLap: lapsByPilot[pilotId].length + 1,
      awaitingStart: false,
      finished: lapProgressByPilot[pilotId].finished,
    });
  });
  // The gaps in the judged order, measured at the same judged lap, as the adapters do.
  const order = [...raceOrder].sort((a, b) => judged.placeByPilot[a] - judged.placeByPilot[b]);
  const hasProgressByPilot = Object.fromEntries(raceOrder.map((pilotId) => [pilotId, true]));
  const gapsByPilot = computeRaceGaps({
    order,
    totalsByPilot: judged.totalsByPilot,
    hasProgressByPilot,
    crossingTimesByPilot: crossingTimesByPilot(judged.crossingsByPilot),
  });
  const eventBestMs = Math.min(...Object.values(judged.totalsByPilot).map((t) => t.bestLapMs).filter(Number.isFinite));

  Object.assign(normalized.session, {
    rankingMode: "race_result",
    startType: "heads_up",
    raceDistance: DISTANCE,
    lapCount: DISTANCE,
    trackLaps: DISTANCE,
    trackAxis: resolveTrackAxis(DISTANCE),
    judging: "judged",
    inProgress: !finished,
    finished,
  });
  normalized.standings.rankingMode = "race_result";
  normalized.raceFlags = { state: finished ? "finished" : "racing" };
  normalized.totalsByPilot = judged.totalsByPilot;
  normalized.laps = toneLaps(Object.values(lapsByPilot).flat(), eventBestMs, judged.struck);
  Object.assign(normalized.derived, {
    gapsByPilot,
    battles: computeBattles({ order, gapsByPilot, hasProgressByPilot }),
    hasProgressByPilot,
    adjustmentsByPilot: judged.adjustmentsByPilot,
    lapProgressByPilot,
    raceLap: raceLapOf(lapProgressByPilot),
    finishByPilot: computeFinishByPilot({
      pilotIds: raceOrder,
      rankingMode: "race_result",
      sessionFinished: finished,
      lapProgressByPilot,
      positionByPilot: normalized.derived.positionByPilot,
      totalRaceTimeByPilot: computeTotalRaceTime({ totalsByPilot: judged.totalsByPilot, startType: "heads_up", raceDistance: DISTANCE }),
      placeByPilot: judged.placeByPilot,
      adjustmentsByPilot: judged.adjustmentsByPilot,
    }),
  });
  penaliseRecap(normalized.derived.lastRace);

  return { frame, raceOrder, judged, names: (pilotId) => byId.get(String(pilotId)).name };
}

module.exports = { judgedFrame, DISTANCE };
