// Build a normalized feed frame for the overlay tests to render.
//
// The frame is produced by the SERVER's own scoring code -- the championship format its
// tests use (server/tests/formatFixture.js), with the boards built from it by
// services/boards.js -- rather than written out by hand. A hand-written fixture is a second implementation of the payload: it
// drifts the moment a field is renamed, and it can assert that an overlay renders a shape
// the server would never actually publish. Feeding real pilot times through the real
// functions means the ranking, the gaps, the pace clusters and their labels are exactly
// what a live event would produce.
//
// Nothing here starts a server or touches config: the tests hand this straight to the
// page over an intercepted websocket, so the app under test never reaches a timing source.
const {
  computeBattles,
  computeEventRecords,
  computeLapProgress,
  computeRaceGaps,
  formatRaceTime,
  lapBandsOf,
  raceLapOf,
  resolveTrackAxis,
} = require("../../server/services/raceDeltas");
const { FIXTURE_LOGO, FIXTURE_SPONSORS } = require("./logos");
const { buildBoards } = require("../../server/services/boards");
const { dryRun } = require("../../server/services/formatEngine");
const { boardFormat, bracketGraph, championship } = require("../../server/tests/formatFixture");
const { courseLine } = require("../../server/shared/trackLine.mjs");
const { shippedPhrasebook } = require("../../server/services/commentary/phrases");

// A real 30-pilot regional qualifier: a leading pair, a big midfield, and a long tail.
// This is the field shape the pace spread exists to show, and it is the same set of times
// used by the clustering unit tests in server/tests/raceDeltas.test.js.
const QUALIFIER_SECONDS = [
  39.029, 39.34, 41.672, 45.325, 49.85, 50.052, 52.12, 53.234, 53.292, 53.353,
  53.995, 54.995, 55.165, 56.467, 56.537, 57.31, 57.957, 58.158, 58.768, 59.66,
  60.193, 60.322, 60.712, 70.159, 70.421, 84.295, 87.905, 89.041, 100.242, 102.099,
];

const CALLSIGNS = [
  "NINE_LIVES", "KING ROBBO", "ZEPHYRFPV", "MOXIE_FPV", "(SPIRALS)", "THECOOK",
  "ICEGOOSE", "JX", "FPV_MIKEY", "XGOODTIMESX", "KAIMAN", "ZAP", "BIGSPLASH",
  "SAUCE IS BOSS", "FPVWILLCO", "DR Q", "VEX_FPV", "ZO - ZO", "SPARKY", "JUSTSAMOK",
  "ZIPPYFPV", "ONLY K", "SUPERNOVA", "KTO", "ODIN", "DIZZYHOOVES", "CYBERNOMAD",
  "SAILERFPV", "BASHER BROOKS", "CRAZYOTTOFPV",
];

// The event's track, as the server publishes it on `event.track`: points in race
// order from the start/finish line, as fractions of a 16:9 drawing area, and three timing points,
// each as how far round the lap it is. A loop with a hairpin and a sweeper, shaped like a real outdoor
// layout rather than a circle, so the map's line, its timing points, its start/finish and its markers
// all have something to show.
const TRACK_ASPECT = 16 / 9;
const { points: TRACK_POINTS, timingPoints: TRACK_TIMING_POINTS } = courseLine(
  {
    course: [
      [0.5, 0.82], [0.3, 0.84], [0.14, 0.75], [0.1, 0.55], [0.18, 0.38], [0.32, 0.3], [0.4, 0.18],
      [0.55, 0.14], [0.66, 0.24], [0.6, 0.4], [0.7, 0.52], [0.86, 0.46], [0.9, 0.62], [0.8, 0.8],
      [0.65, 0.84],
    ].map((controlPoint) => ({ controlPoint })),
    obstacles: [],
    loneTimingPoints: [{ id: "a", at: [0.12, 0.6] }, { id: "b", at: [0.48, 0.16] }, { id: "c", at: [0.75, 0.52] }],
  },
  TRACK_ASPECT
);
const TRACK = { aspect: TRACK_ASPECT, points: TRACK_POINTS, timingPoints: TRACK_TIMING_POINTS };

// A three-letter code, the same way the overlays shorten a callsign for their code column.
function shortCode(name) {
  return name.replace(/[^a-z0-9]/gi, "").slice(0, 3).toUpperCase();
}

// Split a scoring window into the laps that made it, deterministically.
//
// The record cards break a window down lap by lap, so a fixture that only carried the
// total could not exercise them at all. Weights vary a little per pilot rather than
// splitting evenly, because an even split is the one case where the breakdown says
// nothing -- the whole point of the card is showing whether a window was three even laps
// or one exceptional one. They sum to the window exactly, so nothing on screen contradicts
// the total printed above it. Laps are numbered from 3, as a mid-run window would be.
function windowLaps(windowMs, count, seedIdx) {
  const weights = Array.from({ length: count }, (_, i) => 1 + (((seedIdx + i) % 5) - 2) * 0.02);
  const totalWeight = weights.reduce((sum, w) => sum + w, 0);
  let allocated = 0;
  return weights.map((weight, i) => {
    const lapTimeMs =
      i === count - 1 ? windowMs - allocated : Math.round((windowMs * weight) / totalWeight);
    allocated += lapTimeMs;
    return { lapNumber: i + 3, lapTimeMs };
  });
}

// How far apart the pilots at the front of the race on screen are, in ms.
//
// One tight fight at the front and a spread behind it, so a battle card set to "closest"
// and one pinned to a position show different pairs -- which is the behaviour worth having
// a fixture for.
const RACE_GAPS_MS = [420, 1800, 3250, 6100, 11400];

// One feed frame, shaped exactly as the websocket delivers it: `{ normalized, status,
// stats }`. `pilotCount` trims the field from the front, so a smaller number keeps the
// fast end and drops the tail.

// `derived.lastRace` -- the race recap board's heat.
//
// The one block here that is NOT produced by the server's own code, and deliberately so:
// it is built by `raceStore.getLastRaceRecap()` straight out of SQLite, and this fixture
// exists precisely so the overlay tests never stand up a database. What it can borrow is
// the FORMATTER, so the display strings are the real ones rather than a second opinion
// about how a lap time is written.
//
// Kept to the shape documented in docs/normalized-schema.md. If that shape changes, this
// is a place that has to change with it -- which is the cost of the exception, and the
// reason nothing else in this file is written out by hand.
// The commentary's latest lines, as `derived.commentary` carries them (newest first), worded by
// the server's own phrase library from moments of this race: two from minutes before `nowMs`,
// which an overlay opened now does not replay, and the event's best window, set moments ago.
function buildCommentary(pilots, eventRecords, scoringLaps, nowMs) {
  const book = shippedPhrasebook();
  const names = pilots.slice(0, 5).map((pilot) => pilot.name);
  const record = eventRecords.fastestConsec;
  const holder = pilots.find((pilot) => String(pilot.id) === String(record.pilotId));
  const said = [
    [-300000, { kind: "up-next", values: { race: "Heat 3", pilots: names } }],
    [-120000, { kind: "race-start", values: { race: "Heat 3", pilots: names } }],
    [-4000, { kind: "consec-record", values: { pilot: holder.name, time: record.ms, laps: scoringLaps } }],
  ];
  const lines = said.map(([agoMs, moment], i) => ({
    id: 41 + i,
    atMs: nowMs + agoMs,
    heatId: 101,
    kind: moment.kind,
    text: book.render(moment, `1:${41 + i}`).text,
  }));
  return { lines: lines.reverse() };
}

function buildLastRace(pilots, totalsByPilot, scoringLaps, nowMs, recapLaps) {
  const field = pilots.slice(0, 6).filter((pilot) => totalsByPilot[pilot.id]);
  if (!field.length) return null;
  const figures = field.map((pilot) => trapsAndStopsOf(totalsByPilot[pilot.id]));

  const leaderMs = totalsByPilot[field[0].id].bestConsecMs;
  // Every pilot's laps ranked together for the heat map, by the server's own banding.
  const lapBand = lapBandsOf(field.flatMap((pilot) => recapLapsOf(totalsByPilot[pilot.id], recapLaps).map((lap) => lap.lapTimeMs)));
  // The fastest lap of the heat, which decides which chip gets the record colour.
  const fastest = field.reduce((best, pilot) => {
    const totals = totalsByPilot[pilot.id];
    return !best || totals.bestLapMs < best.ms
      ? { pilotId: pilot.id, name: pilot.name, ms: totals.bestLapMs, lapNumber: totals.bestLapNumber }
      : best;
  }, null);

  return {
    heatId: 101,
    eventId: 1,
    sessionId: 1,
    sessionName: "Qualifying",
    className: "Open Class",
    roundName: "Round 7",
    name: "R7 H3",
    fullName: "Round 7, Heat 3 of 5",
    nameInRound: "Heat 3",
    heatNumber: 3,
    finishedAt: new Date(nowMs).toISOString(),
    rankingMode: "consecutive",
    scoringLaps,
    scoringLabel: `Best ${scoringLaps} consecutive`,
    fastestLap: fastest && { ...fastest, display: formatRaceTime(fastest.ms) },
    hasTopSpeed: figures.some((f) => f.topSpeedKph !== null),
    hasPitStops: figures.some((f) => f.pitStopCount > 0),
    pilots: field.map((pilot, idx) => {
      const totals = totalsByPilot[pilot.id];
      const gapMs = idx === 0 ? null : totals.bestConsecMs - leaderMs;
      const windowNumbers = totals.bestConsecLaps.map((lap) => lap.lapNumber);
      return {
        position: idx + 1,
        pilotId: pilot.id,
        name: pilot.name,
        nickname: pilot.nickname || null,
        code: pilot.code,
        teamName: pilot.teamName || null,
        teamColor: pilot.teamColor || pilot.color || null,
        lapsCounted: totals.laps,
        lapsTimed: totals.bestConsecLaps.length,
        scoringMs: totals.bestConsecMs,
        scoringDisplay: formatRaceTime(totals.bestConsecMs),
        gapMs,
        gapDisplay: gapMs === null ? null : `+${formatRaceTime(gapMs)}`,
        bestLapMs: totals.bestLapMs,
        bestLapDisplay: formatRaceTime(totals.bestLapMs),
        bestLapNumber: totals.bestLapNumber,
        avgLapMs: Math.round(totals.bestConsecMs / scoringLaps),
        avgLapDisplay: formatRaceTime(Math.round(totals.bestConsecMs / scoringLaps)),
        ...figures[idx],
        discrepancy: null,
        laps: recapLapsOf(totals, recapLaps).map((lap) => ({
          lapNumber: lap.lapNumber,
          ms: lap.lapTimeMs,
          display: formatRaceTime(lap.lapTimeMs),
          timed: true,
          inScoringWindow: windowNumbers.includes(lap.lapNumber),
          status: fastest && lap.lapTimeMs === fastest.ms && pilot.id === fastest.pilotId ? "event-record" : "regular",
          lapBand: lapBand(lap.lapTimeMs),
        })),
      };
    }),
  };
}

// A pilot's top speed and pit stops as the server publishes them (trapsAndStopsRow in
// raceDeltas.js): none unless the frame was built with them.
function trapsAndStopsOf(totals) {
  return {
    topSpeedKph: totals.topSpeedKph ?? null,
    pitStopCount: totals.pitStopCount ?? 0,
    pitStopMs: totals.pitStopMs ?? 0,
  };
}

// Readings for the `trapsAndStops` frame, sized for the widest a column must hold: three-digit
// speeds, and up to the seven stops and ~147s in the pits of the longest GOTF race (Dec 2025).
// Every fifth pilot has no speed reading and every eighth no stops, so "-" is drawn too.
function trapsAndStopsFor(idx) {
  const pitStopCount = (idx + 7) % 8;
  return {
    topSpeedKph: idx % 5 === 4 ? null : 131.4 + ((idx * 23) % 58),
    pitStopCount,
    pitStopMs: pitStopCount * 21043,
  };
}

// A recap pilot's laps: the scoring window alone, or with `count` given, laps 1 to `count` with
// the window where it falls (from lap 3) and steady laps a second slower round it, for a long race.
function recapLapsOf(totals, count) {
  if (!count) return totals.bestConsecLaps;
  const steadyMs = Math.round(totals.bestConsecMs / totals.bestConsecLaps.length) + 1000;
  return Array.from({ length: count }, (unused, idx) => {
    const lapNumber = idx + 1;
    return (
      totals.bestConsecLaps.find((lap) => lap.lapNumber === lapNumber) || {
        lapNumber,
        lapTimeMs: steadyMs + ((lapNumber * 137) % 900),
      }
    );
  });
}

// `derived.nextHeat` -- the heat AFTER the one in the feed, off the running order of the
// event's format. Nothing in a timing feed produces this; the server resolves it from the
// format's slots, so it is assembled here rather than derived from the race like everything
// else.
//
// The pilots are taken from BEYOND the current race, which is the realistic shape: the next
// heat is by definition a different set of people. Identity is carried on the heat itself
// (not just ids) because the format knows who is racing before they race -- so a pilot who
// has not flown this event appears in no other list in the frame.
function buildNextHeat(pilots, raceOrder) {
  const racing = new Set(raceOrder.map(String));
  const field = pilots.filter((pilot) => !racing.has(String(pilot.id))).slice(0, 5);
  if (!field.length) return null;
  return {
    slot: "qualifying:7:3",
    name: "R7 H4",
    fullName: "Round 7, Heat 4 of 5",
    nameInRound: "Heat 4",
    roundNumber: 7,
    source: "order",
    pilots: field.map((pilot) => ({
      id: String(pilot.id),
      pilotId: String(pilot.id),
      headshotId: Number(pilot.id),
      name: pilot.name,
      code: pilot.code || null,
      nickname: pilot.nickname || null,
      team: pilot.team || null,
      teamId: null,
      teamColor: pilot.teamColor || null,
      logoExt: null,
    })),
  };
}

// A lap spread for the lineup board's consistency chart, in the shape the server publishes
// (see consistencyBands in raceStore/standings.js): ten `{ count, ratio }` bands, worst
// first, heights already scaled against the pilot's own tallest band.
//
// Built from the pilot's index rather than from laps, because this fixture holds no lap
// times -- only the figures a standings row carries. The steadier end of the field gets a
// tighter spread, so a screenshot shows the chart doing its job rather than ten identical
// cards. Deterministic: these are screenshot tests.
function consistencyBands(idx) {
  const weights = [1, 1, 2, 3, 4, 5, 7, 9, 11, 13];
  // Later pilots tail off further: the ramp is tilted towards the left-hand bands.
  const tilt = (idx % 6) / 5;
  const counts = weights.map((weight) =>
    Math.round(weight * (1 - tilt) + (13 - weight) * tilt * 0.6)
  );
  const tallest = Math.max(...counts, 1);
  return counts.map((count) => ({ count, ratio: count / tallest }));
}

// The teams a `teams` frame names, as raceStore.getBoardInputs reads them from the teams
// table. Ids well clear of a real database's, so a logo request finds nothing.
const TEAMS = [
  { name: "Mach Seven", color: "#e11d48" },
  { name: "Sky Hooks", color: "#0ea5e9" },
  { name: "Prop Wash", color: "#f59e0b" },
  { name: "Gate Crashers", color: "#22c55e" },
  { name: "Low Batt", color: "#a855f7" },
  { name: "Team Heart of the Fens", color: "#9b0808" },
  { name: "Night Owls", color: "#14b8a6" },
  { name: "Full Throttle", color: "#f97316" },
].map((team, idx) => ({ teamId: 901 + idx, ...team, logoExt: "png" }));

// A Team standings node fed by qualifying's ranking, added to `inputs` as the format engine
// would evaluate it: `members` is each team's pilot ids, and `settings` the node's own
// (scoring, counting, points).
function withTeamStandings(inputs, pilots, { members, ...settings }) {
  const teams = members.map((_, idx) => TEAMS[idx]);
  const teamOf = {};
  members.forEach((ids, idx) => ids.forEach((id) => (teamOf[String(id)] = teams[idx].teamId)));
  pilots.forEach((pilot) => {
    const team = teams.find((t) => t.teamId === teamOf[pilot.id]);
    if (!team) return;
    Object.assign(pilot, { teamId: team.teamId, team: team.name, teamColor: team.color, logoExt: team.logoExt });
  });
  const node = {
    id: "teams",
    type: "teamStandings",
    title: "Team standings",
    name: "teams",
    scoring: "places",
    counting: 3,
    points: [],
    ins: { in: [{ node: "qualifying", out: "rank" }] },
    x: 0,
    y: 0,
    ...settings,
  };
  return {
    ...inputs,
    graph: { ...inputs.graph, nodes: { ...inputs.graph.nodes, teams: node } },
    state: { ...inputs.state, teamOf },
    teams,
  };
}

// The event's format as raceStore.getBoardInputs hands it to the boards: the championship
// template, six to a qualifying heat in id order, each pilot's window flown in round one, and
// qualifying still running, so its ranking is the live board.
function qualifyingInputs(pilots, totalsByPilot, scoringLaps, finals) {
  const ids = pilots.map((pilot) => Number(pilot.id));
  const hand = {};
  for (let i = 0; i < ids.length; i += 6) hand[`H${i / 6 + 1}`] = ids.slice(i, i + 6);
  const graph = championship({
    entrants: ids,
    qualifyingSessionId: 1,
    finalsSessionId: 2,
    heats: Object.keys(hand).length,
    seatsPerHeat: 6,
    hand,
    qualifying: { scoringLaps },
    finals,
  });
  const runs = {};
  Object.values(hand).forEach((heat, li) => {
    const flown = heat
      .map((id) => ({ pilotId: id, totals: totalsByPilot[String(id)] }))
      .filter((entry) => entry.totals)
      .sort((a, b) => a.totals.bestConsecMs - b.totals.bestConsecMs);
    runs[`qualifying:1:${li}`] = {
      heatId: 100 + li,
      seq: li + 1,
      entries: flown.map(({ pilotId, totals }, position) => ({
        pilotId,
        position: position + 1,
        laps: totals.laps,
        bestConsecMs: totals.bestConsecMs,
        bestLapMs: totals.bestLapMs,
        totalTimeMs: totals.bestConsecMs,
      })),
    };
  });
  return {
    ...boardFormat(graph, { runs, locks: {}, acks: {}, stops: {}, pinned: null, unslotted: [], seed: 0 }),
    liveSlot: null,
    liveGroupId: "qualifying",
    movementSlot: null,
    liveRaceSlotted: false,
    formats: { qualifying: { rankingMode: "consecutive", scoringLaps, raceDistance: null } },
  };
}

// A double elimination of the field's first `size` pilots, seeded in qualifying order, as
// raceStore.getBoardInputs hands it to the boards: built by the format engine's own edits and
// played `races` races into its running order with the dry run's made-up results (`races:
// null` plays it to the end). `settings` are the node group's (bracket, final, reset...).
function bracketInputs(pilots, { settings, size, races = 0, seed = 1 }) {
  const ids = pilots.slice(0, size).map((pilot) => Number(pilot.id));
  const graph = bracketGraph(ids, settings, 3);
  const formats = Object.fromEntries(
    Object.values(graph.nodes)
      .filter((n) => n.type === "rankingGroup")
      .map((n) => [n.id, { rankingMode: "race_result", raceDistance: n.raceDistance }])
  );
  const sim = dryRun(graph, {}, { formats, ...(races === null ? { then: "end" } : { races }), seed });
  return {
    ...boardFormat(graph, sim.state),
    liveSlot: null,
    liveGroupId: null,
    movementSlot: null,
    liveRaceSlotted: false,
    formats,
    pilots: pilots.slice(0, size).map((pilot) => ({
      id: pilot.id,
      pilotId: pilot.id,
      headshotId: Number(pilot.id),
      name: pilot.name,
      code: pilot.code,
      nickname: null,
      team: null,
      teamId: null,
      teamColor: null,
      logoExt: null,
    })),
  };
}

// `bracket`, when given, adds `derived.brackets`: see bracketInputs. `teams` adds
// `derived.teamBoards.teams` and puts those pilots on their teams: see withTeamStandings.
// `trapsAndStops` gives the pilots top speeds and pit stops (trapsAndStopsFor), on the boards and
// the recap; `recapLaps` gives the recap's pilots that many laps (recapLapsOf). `raceLaps` is
// the race distance, and `lapsFlown` puts the race that many laps further on, for a long race.
// A `pilotCount` past the real times gets made-up ones, a second apart behind the slowest,
// for big-field layouts. `finals` ({ names, seats }) are the ones qualifying seeds, A to D of six
// unless given. `nowMs` is the moment the frame describes; a test that freezes the
// page's clock passes the same moment, so the race clock and the markers come out the same
// on every run.
function buildFeedFrame({
  pilotCount = QUALIFIER_SECONDS.length,
  scoringLaps = 2,
  bracket = null,
  teams = null,
  trapsAndStops = false,
  recapLaps = null,
  raceLaps = 3,
  lapsFlown = 0,
  finals = {},
  nowMs = Date.now(),
} = {}) {
  const slowest = QUALIFIER_SECONDS[QUALIFIER_SECONDS.length - 1];
  const seconds = Array.from({ length: pilotCount }, (_, idx) =>
    idx < QUALIFIER_SECONDS.length ? QUALIFIER_SECONDS[idx] : slowest + (idx - QUALIFIER_SECONDS.length + 1)
  );

  const totalsByPilot = {};
  const pilots = seconds.map((sec, idx) => {
    const id = String(idx + 1);
    // A pilot with no qualifying window has no standings row at all -- that is how the
    // absence reaches the server, and it is what puts them in the "no time" block.
    if (sec !== null) {
      const bestConsecMs = Math.round(sec * 1000);
      const bestConsecLaps = windowLaps(bestConsecMs, scoringLaps, idx);
      // The pilot's best lap IS one of the laps in their best window here. That is not
      // true of every real pilot, but it keeps the fixture self-consistent: a fastest-lap
      // card and a fastest-window card cannot show times that contradict each other.
      const bestLap = bestConsecLaps.reduce((best, lap) =>
        lap.lapTimeMs < best.lapTimeMs ? lap : best
      );
      const bands = consistencyBands(idx);
      totalsByPilot[id] = {
        bestConsecMs,
        bestConsecLaps,
        bestLapMs: bestLap.lapTimeMs,
        bestLapNumber: bestLap.lapNumber,
        // The lap count and the consistency chart come from the SAME numbers: the chart
        // counts every lap the pilot has flown this event, so a fixture that published a
        // spread of 51 laps beside a total of 6 would render a card the server could never
        // produce -- which is the one thing these fixtures exist to avoid.
        laps: bands.reduce((sum, band) => sum + band.count, 0),
        lapConsistencyBands: bands,
        // And the figure from the same bands rather than a number of its own: on the
        // server the percentage IS the two tightest bands (see consistencyBands), so a
        // fixture that stated it separately could publish a card and a chart that
        // disagreed about one pilot.
        lapConsistencyPct:
          (bands.slice(-2).reduce((sum, band) => sum + band.count, 0) /
            bands.reduce((sum, band) => sum + band.count, 0)) *
          100,
        ...(trapsAndStops ? trapsAndStopsFor(idx) : {}),
      };
    }
    return {
      id,
      name: CALLSIGNS[idx] || `PILOT ${idx + 1}`,
      code: shortCode(CALLSIGNS[idx] || `P${idx + 1}`),
      color: "#777777",
      teamId: null,
      display: {},
    };
  });

  const standings = { rankingMode: "consecutive", scoringLaps, totalsByPilot, pilots };
  const qualifying = qualifyingInputs(pilots, totalsByPilot, scoringLaps, finals);
  const inputs = teams ? withTeamStandings(qualifying, pilots, teams) : qualifying;
  const { liveBoard, boards, teamBoards } = buildBoards({ inputs, standings });
  const { brackets } = bracket ? buildBoards({ inputs: bracketInputs(pilots, bracket), standings }) : { brackets: [] };

  // Who holds the event records, from the same standings the board is built from.
  const eventRecords = computeEventRecords({ standings });

  // A race in progress at the front of that field: the leading six pilots, spaced by
  // RACE_GAPS_MS. Gaps and battles both come from the server's own functions for the same
  // reason the ranking does -- a hand-written pair would let a card render a shape the
  // server would never publish.
  const raceOrder = liveBoard.rows.slice(0, 6).map((row) => row.pilotId);
  const raceTotalsByPilot = {};
  const hasProgressByPilot = {};
  let elapsedMs = 90000;
  raceOrder.forEach((pilotId, idx) => {
    if (idx > 0) elapsedMs += RACE_GAPS_MS[idx - 1] ?? 2000;
    raceTotalsByPilot[pilotId] = { totalTimeMs: elapsedMs, laps: 3 };
    hasProgressByPilot[pilotId] = true;
  });
  const gapsByPilot = computeRaceGaps({
    order: raceOrder,
    totalsByPilot: raceTotalsByPilot,
    hasProgressByPilot,
  });
  const battles = computeBattles({ order: raceOrder, gapsByPilot, hasProgressByPilot });

  // Where each of those pilots is ON TRACK, which is a different question from how they
  // rank and is what the distance graphics run on. Without it the track bar and the lanes
  // render every marker stacked on the start line -- they read `positionByPilot` for the
  // lap count and the lap-start anchor, and `paceByPilot` for the lap estimate that turns
  // "how long since the line" into a fraction of a lap.
  //
  // Written out rather than produced by `computePositionByPilot`, unlike everything above
  // it: that function derives track position from a lap list against a wall clock, so a
  // fixture built through it would place its markers by how long ago the test happened to
  // start. These are fixed fractions, which is what makes a screenshot comparable between
  // runs. The SHAPE is still the server's -- the fields and their meanings come straight
  // from `derived.positionByPilot` in docs/normalized-schema.md.
  const LAP_ESTIMATE_MS = 30000;
  const positionByPilot = {};
  const paceByPilot = {};
  raceOrder.forEach((pilotId, idx) => {
    // Leader furthest round, each pilot a fifth of a lap behind the one in front, so the
    // markers are visibly separated and in the same order as the board. Counted in fifths:
    // 2.8 - 4 * 0.2 is 1.9999..., a marker waiting just short of the line.
    const progress = lapsFlown + (14 - idx) / 5;
    const completedLaps = Math.floor(progress);
    // The last pilot has not started, so the ghosted "still on the grid" treatment is
    // exercised rather than only ever being described in a comment.
    const awaitingStart = idx === raceOrder.length - 1;
    positionByPilot[pilotId] = {
      completedLaps,
      currentLap: completedLaps + 1,
      lapStartAtMs: nowMs - (progress - completedLaps) * LAP_ESTIMATE_MS,
      previousLapStartAtMs: completedLaps ? nowMs - (progress - completedLaps + 1) * LAP_ESTIMATE_MS : null,
      // Through no timing point yet, so no position, as the server would publish it.
      trackPosition: awaitingStart ? null : idx + 1,
      racePosition: awaitingStart ? null : idx + 1,
      stale: false,
      awaitingStart,
      finished: false,
    };
    paceByPilot[pilotId] = { estimateMs: LAP_ESTIMATE_MS, source: "fixture", sampleCount: 3 };
  });
  const lapProgressByPilot = computeLapProgress({
    pilotIds: raceOrder,
    totalsByPilot: Object.fromEntries(raceOrder.map((id) => [id, { laps: positionByPilot[id].completedLaps }])),
    totalLaps: raceLaps,
  });

  return {
    normalized: {
      pilots,
      standings,
      // The database's active event, which the title block names. There always is one.
      event: { id: null, name: "Regional Qualifier", organiser: null, location: null, judgingEnabled: false, track: TRACK, logo: FIXTURE_LOGO, sponsors: FIXTURE_SPONSORS, sceneImage: null, hasFormat: true, overlayTheme: "default", overlayThemeValues: {} },
      totalsByPilot: raceTotalsByPilot,
      // A started race, so the distance graphics have an anchor to place markers against;
      // without `startTime` they hold every marker where it was last timed and say so.
      session: {
        rankingMode: "consecutive",
        startType: "lap_only",
        scoringLaps,
        raceDistance: raceLaps,
        distanceOpen: false,
        lapCount: raceLaps,
        trackLaps: raceLaps,
        trackAxis: resolveTrackAxis(raceLaps),
        startTime: nowMs - 120000,
        inProgress: true,
        finished: false,
      },
      derived: {
        liveBoard,
        boards,
        brackets,
        teamBoards,
        eventRecords,
        battles,
        gapsByPilot,
        hasProgressByPilot,
        displayOrder: raceOrder,
        positionByPilot,
        paceByPilot,
        lapProgressByPilot,
        raceLap: raceLapOf(lapProgressByPilot),
        // Mid-race: nobody's result is settled.
        finishByPilot: {},
        lastRace: buildLastRace(pilots, totalsByPilot, scoringLaps, nowMs, recapLaps),
        nextHeat: buildNextHeat(pilots, raceOrder),
        commentary: buildCommentary(pilots, eventRecords, scoringLaps, nowMs),
      },
      raceFlags: { state: "racing" },
    },
    // Zero age: the overlays' live-signal indicator reads this, and a frame that claims to
    // be stale would render a warning state that has nothing to do with what is being
    // tested.
    status: { ageMs: 0 },
    stats: null,
  };
}

module.exports = { buildFeedFrame };
