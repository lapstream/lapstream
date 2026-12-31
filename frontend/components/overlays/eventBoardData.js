// Shaping for the event board: normalized feed -> overlay row props.
//
// A board is a ranking the server publishes ready to render: `derived.liveBoard`, the one the
// race in progress counts towards, or one the event's format names in `derived.boards`. More
// than one overlay renders a board -- the timing tower as a table, the pace spread as a dot
// plot -- and they select the same fields off the same rows, so they share this rather than
// each carrying a copy: two copies drift the moment a field is renamed, and the overlays
// would then disagree about the same race.
//
// Nothing here calculates. Every value is read from what the server published --
// positions, gaps, deltas, totals -- and only selected, ordered and formatted for
// display. See AGENTS.md: overlays are presentation-only.

import { pilotColours } from "@/lib/overlayColor";
import { getBoolParam } from "@/lib/overlayParams";
import { PLACEHOLDER_NAME } from "@/lib/pilotName";

// The URL options every board graphic shares, as props: which board, its row order, and what
// each row shows beside the name. Each widget's `paramsToProps` adds its own.
export function boardParamsToProps(params) {
  return {
    boardName: params.get("board") || null,
    ordering: params.get("ordering") === "manual" ? "manual" : "position",
    showColor: getBoolParam(params, "color", true),
    showTeamLogo: getBoolParam(params, "teamlogo", true),
    showHeadshot: getBoolParam(params, "headshot", true),
    showPlaces: getBoolParam(params, "places", true),
  };
}

// The board an overlay shows: the one its URL names, else the live board. A name the format
// doesn't have gives null, and the overlay holds its placeholder rather than showing some
// other board than the scene was set up for.
export function selectBoard(normalized, name = null) {
  const derived = normalized?.derived;
  if (name) return derived?.boards?.[name] ?? null;
  return derived?.liveBoard ?? null;
}

// A board graphic's title. It names the board where the URL does, as several can be on a stream, and the category where it
// shows one's pilots alone. The live board has no name of its own.
export function boardTitle(graphic, normalized, board) {
  const shows = [board?.name && (board.title || board.name), normalized?.derived?.category?.name].filter(Boolean);
  return shows.length ? `${graphic}: ${shows.join(", ")}` : graphic;
}

// What a chart of a board measures, under its title: the scoring figure, after the session now racing on the live board. A
// named board can be another session's.
export function boardDetail(normalized, board) {
  return [!board?.name && normalized?.session?.sessionName, boardLabel(board)].filter(Boolean).join(" · ");
}

// The last race a board counts, under its title; null before the first (`asAt`, the server's).
export function asAtText(board) {
  const race = [board?.asAt?.nameInRound, board?.asAt?.roundName].filter(Boolean).join(", ");
  return race ? `At the end of ${race}` : null;
}

// The header for a board's scoring column ("3 LAP", "TOTAL", "POINTS"), as the server
// words it for the board's first section.
export function boardLabel(board) {
  return board?.sections?.[0]?.figureLabel ?? null;
}

// Label for the scoring figure of the race on screen, for figures scoped to that race (a
// pace card's best window this heat). The lap count is the race's scoring window, published
// by the server -- never inferred here. A board's figures carry their own label: boardLabel.
// Worded as the server's board label is (boards.js `figureLabel`), so a race-time figure is
// "TOTAL" on every graphic.
export function scoringLabel(rankingMode, scoringLaps) {
  if (rankingMode === "race_result") return "TOTAL";
  if (rankingMode === "fastest_laps") return `AVG ${scoringLaps ?? 3}`;
  return `${scoringLaps ?? 3} LAP`;
}

// Places the movement heat has moved a pilot on the EVENT LEADERBOARD, as a chip: "▲4",
// "▼2" or "NEW". The movement heat is the heat running now, else the last to finish, so a
// heat's movement stays up until the next one starts (getMovementHeatId, on the server).
//
// Shared by the pace cards and the timing tower so the two cannot word it differently.
// Formatting only: the number, and whether the pilot has just arrived, are the server's.
//
// Deliberately leaderboard movement, even though on the pace cards the position beside
// it is the pilot's place in this race. The two answer different questions and are labelled as such: the
// position says who is winning the heat, the chip says what the heat is doing to the
// standings. A race-scoped chip was considered and has no honest baseline -- at the green
// flag every pilot is tied on zero progress, so "places gained since the start" would be
// measured from an order decided by a tie-break.
//
// Losses ARE shown. A pilot's own time never gets worse -- a window set in an earlier heat
// still stands -- but a rival in this heat improving past them takes a place off them, and
// that is a real thing to have happened to them.
//
// A pilot ARRIVING on the board reads "NEW", not a number. They set their first
// qualifying window of the event in this heat, so there is no place they moved from and
// "+23" would be a fiction. But they are not nothing either: landing at 4th from unranked
// pushes everyone below that down a place, and while this said nothing at all the losses
// on the other cards had no visible cause and the movements did not add up.
//
// Null draws nothing, which covers three cases: no heat finished or running to have moved
// anyone, a pilot who is still unranked, and a pilot who has held station. A "0" on every card in
// a quiet heat is noise, and it makes the one card that matters harder to spot.
export function placesChip({ placesGained, enteredBoard }) {
  if (enteredBoard) return { direction: "new", display: "NEW" };
  if (!Number.isFinite(placesGained) || placesGained === 0) return null;
  const up = placesGained > 0;
  return {
    direction: up ? "up" : "down",
    display: `${up ? "▲" : "▼"}${Math.abs(placesGained)}`,
  };
}

// Resolve a row ordering into a `(pilotId, pilot) => index` lookup.
//
// "manual" pins each pilot to the operator's frequency order from `/api/overlay-order`, so
// rows stay in video-receiver order for a director watching a wall rather than resorting
// mid-race. Anything else follows the server's `derived.displayOrder`: the line-ups'
// "roster" order, and the tower's fallback for pilots its "position" order cannot place.
export function makeOrderIndex(ordering, displayOrder = [], manualFrequencyOrder = []) {
  if (ordering === "manual") {
    const frequencyMap = new Map(manualFrequencyOrder.map((freq, idx) => [freq, idx]));
    return (pilotId, pilot) => {
      const freq = Number(pilot?.videoFrequency ?? pilot?.VideoFrequency);
      return Number.isFinite(freq) ? frequencyMap.get(freq) ?? null : null;
    };
  }
  const orderMap = new Map((displayOrder || []).map((id, idx) => [String(id), idx]));
  return (pilotId) => orderMap.get(String(pilotId)) ?? null;
}

// Every pilot the feed knows about, by id.
//
// The event roster overlaid with the current race's pilots -- the latter carry the
// display overrides and the headshot the heat is being shown with, so they win. The
// roster is what keeps a pilot resolvable when they are not in the heat on screen, which
// is the normal case for an event record set two heats ago.
export function buildPilotIndex(normalized) {
  const pilotMap = new Map();
  (normalized?.standings?.pilots || []).forEach((p) => pilotMap.set(String(p.id), p));
  (normalized?.pilots || []).forEach((p) => pilotMap.set(String(p.id), p));
  return pilotMap;
}

// The names an overlay shows for one pilot id, resolved the same way for every widget.
// `lib/pilotName.js` picks between them; this decides where they come from.
function identity(pilotMap, pilotId) {
  const id = String(pilotId);
  const pilot = pilotMap.get(id) || {};
  const display = pilot.display || {};
  return {
    id,
    pilotId: id,
    name: display.name || pilot.name || id,
    code: display.code || pilot.code || "",
    // Only present when the source supplies one -- the mock with real pilots does, a race
    // frame needn't. Overlays offering a nickname mode fall back to the
    // full name rather than showing a blank; see lib/pilotName.js.
    nickname: display.nickname || pilot.nickname || "",
  };
}

// Build TimingTower rows from a board the server publishes (see selectBoard).
//
// The tower is a leaderboard of the FORMAT, not a picture of the current heat. A board is
// already ranked, already live-corrected for the pilots flying, and already formatted -- see
// server/services/boards.js.
//
// It deliberately does NOT rank on `totalsByPilot.position` or order by
// `derived.displayOrder`. Both are current-race values: the first is position on track
// this heat, the second is roster order for keeping tiles still (the normalized schema
// spells out the trap -- "read the top-level one for tile placement, the standings one
// for a ranked table"). Ranking a leaderboard on either put the pilot with the best
// window third because they happened to be fourth on track.
export function buildDrivers(board, normalized, getOrderIndex) {
  const ranking = board?.rows || [];
  if (!ranking.length) return [];

  const pilotMap = buildPilotIndex(normalized);
  const underReview = new Set(normalized?.derived?.underReview || []);

  return ranking.map((entry) => {
    const pilotId = String(entry.pilotId);
    const pilot = pilotMap.get(pilotId) || {};
    const display = pilot.display || {};
    const orderIndex = getOrderIndex ? getOrderIndex(pilotId, pilot) : null;
    return {
      ...identity(pilotMap, pilotId),
      headshotId: display.headshotId || pilot.headshotId || null,
      ...pilotColours(pilot),
      teamId: pilot.teamId || null,
      position: entry.position ?? 999,
      hasProgress: Boolean(entry.achieved) || (entry.laps ?? 0) > 0,
      laps: entry.laps ?? 0,
      // Leaderboard gaps, not race gaps: to the pilot one place above on this board,
      // and to the pilot topping it. `derived.gapsByPilot` is the current heat only, so
      // it would compare rows that are nowhere near each other on an event-wide board.
      gapAheadDisplay: entry.gapAheadDisplay ?? null,
      leaderGapDisplay: entry.leaderGapDisplay || "-",
      // The pilot's actual figure for the metric the session is scored on -- their best
      // N-lap window, or their total race time in a heads-up session. It is the number
      // both gap columns are measured against, and the column's header already names it
      // ("2 LAP", "TOTAL"), so this is the absolute value under that label -- the
      // same pairing the leaderboard overlay uses with its "Behind" column.
      scoreTimeDisplay: entry.scoringDisplay || "-",
      // The same figure unformatted, for overlays that place it on an axis rather than
      // print it. Null until the pilot has a qualifying window.
      scoreTimeMs: Number.isFinite(entry.scoringMs) ? entry.scoringMs : null,
      // Which pace group the server put this pilot in (see computePaceClusters). Null
      // for a pilot with no qualifying figure yet -- they are in the "no time" block,
      // which is published as a cluster of its own.
      clusterId: entry.clusterId ?? null,
      bestLapMs: entry.bestLapMs ?? null,
      // How close the pilot runs to their own best, 0-100. Computed server-side in
      // raceStore/standings.js -- this only selects it.
      lapConsistencyPct: Number.isFinite(entry.lapConsistencyPct) ? entry.lapConsistencyPct : null,
      // The spread behind that figure: ten `{ count, ratio }` bands, worst first, already
      // in the order they are drawn. Heights come decided -- see consistencyBands.
      lapConsistencyBands: Array.isArray(entry.lapConsistencyBands)
        ? entry.lapConsistencyBands
        : null,
      // Whether that figure has enough laps behind it to be worth drawing as fact. The
      // server owns the threshold -- see CONSISTENCY_SAMPLE_LAPS in raceDeltas.js.
      lapConsistencyProvisional: Boolean(entry.lapConsistencyProvisional),
      // Share of the most laps anyone in the field has flown, 0..1. The server decides the
      // range so every graphic draws the same bar -- see computeEventRanking.
      lapsRatio: Number.isFinite(entry.lapsRatio) ? entry.lapsRatio : null,
      // Event-wide, whatever the board ranks; the board's `hasTopSpeed` / `hasPitStops` say
      // whether anyone on it has a reading.
      topSpeedKph: Number.isFinite(entry.topSpeedKph) ? entry.topSpeedKph : null,
      pitStopCount: entry.pitStopCount ?? 0,
      pitStopMs: entry.pitStopMs ?? 0,
      // Movement on the board in the movement heat, for placesChip. Null when there is
      // nothing to measure against, and for a pilot who has just arrived on the board --
      // `enteredBoard` says which.
      placesGained: Number.isFinite(entry.placesGained) ? entry.placesGained : null,
      enteredBoard: Boolean(entry.enteredBoard),
      orderIndex: Number.isFinite(orderIndex) ? orderIndex : null,
      inCurrentRace: Boolean(entry.inCurrentRace),
      // A flag raised against the pilot waits on the head judge. See ReviewFlag.
      underReview: underReview.has(pilotId),
    };
  });
}

// Rows to hold the layout before the first race message arrives.
//
// Shaped like a real driver row on purpose: a tower that renders at its true height
// while waiting cannot jump the scene when data starts, and an OBS transform lined up
// against the placeholder still fits the live tower.
export function placeholderDrivers(count = 6) {
  return Array.from({ length: count }).map((_, idx) => ({
    id: `placeholder-${idx}`,
    pilotId: `placeholder-${idx}`,
    name: PLACEHOLDER_NAME,
    code: "",
    nickname: "",
    headshotId: null,
    teamId: null,
    position: null,
    hasProgress: false,
    laps: 0,
    leaderGapDisplay: "",
    scoreTimeDisplay: "-",
    scoreTimeMs: null,
    clusterId: null,
    bestLapMs: null,
    orderIndex: idx,
    isPlaceholder: true,
  }));
}

// Group a board's rows into the pace clusters the server published with it.
//
// The grouping itself is the server's -- the board's `paceClusters` name each group, give
// its span and list its members, and every row already carries its `clusterId`. All this
// does is join the two so a widget can iterate groups instead of rows, and drop groups
// whose pilots are not on this board.
export function buildPaceGroups(board, rows) {
  const clusters = board?.paceClusters || [];
  if (!clusters.length || !rows.length) return [];
  const rowById = new Map(rows.map((row) => [row.id, row]));
  return clusters
    .map((cluster) => ({
      id: cluster.id,
      label: cluster.label,
      rangeDisplay: cluster.rangeDisplay,
      rows: (cluster.pilotIds || []).map((pilotId) => rowById.get(String(pilotId))).filter(Boolean),
    }))
    .filter((group) => group.rows.length);
}

// Pace groups to hold the layout before the first race message arrives.
//
// Same reasoning as placeholderDrivers: an OBS transform lined up against an empty widget
// will not fit the live one, and this graphic's whole geometry -- row count, axis range,
// where the group labels sit -- comes from the data.
//
// The bands, their ids and their times are consistent with what the server would actually
// publish for this field (see PACE_BANDS in services/raceDeltas.js): three bands within
// 10% of a 39.5s leader. A placeholder showing a band that cannot occur, or a colour that
// does not match the band it names, teaches the operator the wrong thing while they are
// lining the scene up.
export function placeholderPaceGroups() {
  const row = (position, scoreTimeMs, scoreTimeDisplay) => ({
    id: `placeholder-${position}`,
    pilotId: `placeholder-${position}`,
    name: PLACEHOLDER_NAME,
    code: "",
    nickname: "",
    position,
    scoreTimeMs,
    scoreTimeDisplay,
    isPlaceholder: true,
  });
  return [
    {
      id: "c1",
      label: "Leaders",
      rangeDisplay: "~40s",
      rows: [row(1, 39500, "39.500"), row(2, 39900, "39.900"), row(3, 40200, "40.200")],
    },
    {
      id: "c2",
      label: "Front runners",
      rangeDisplay: "~41s",
      rows: [row(4, 40800, "40.800"), row(5, 41300, "41.300")],
    },
    {
      id: "c3",
      label: "Contenders",
      rangeDisplay: "42-43s",
      rows: [row(6, 42400, "42.400"), row(7, 43100, "43.100")],
    },
  ];
}

// The event's fastest lap, with the pilot who set it resolved to their names.
//
// `derived.eventRecords.fastestLap` already says who, how fast and which lap; all this
// does is attach the names.
export function buildFastestLap(normalized) {
  const record = normalized?.derived?.eventRecords?.fastestLap || null;
  if (!record?.pilotId) return null;
  return {
    ...identity(buildPilotIndex(normalized), record.pilotId),
    display: record.display || "-",
    lapNumber: Number.isFinite(record.lapNumber) ? record.lapNumber : null,
  };
}

// The event's fastest scoring window, broken down into the laps it is made of.
//
// `count` is the window actually flown rather than the session's N. They are the same in
// every normal case; where a source published a figure without its laps the breakdown is
// empty and the count is all there is, and a widget that trusted N would draw the wrong
// number of empty slots.
export function buildFastestLaps(normalized) {
  const record = normalized?.derived?.eventRecords?.fastestConsec || null;
  if (!record?.pilotId) return null;
  return {
    ...identity(buildPilotIndex(normalized), record.pilotId),
    display: record.display || "-",
    count: record.count ?? (record.laps || []).length,
    laps: (record.laps || []).map((lap) => ({
      lapNumber: Number.isFinite(lap.lapNumber) ? lap.lapNumber : null,
      display: lap.display || "-",
    })),
  };
}

// The sector records card: each sector's event record with its holder resolved, and the
// ideal lap. Null on a feed with no sectors, and the card holds its placeholder.
export function buildSectorRecords(normalized) {
  const records = normalized?.derived?.sectorRecords;
  if (!records?.sectors?.length) return null;
  const pilots = buildPilotIndex(normalized);
  return {
    sectors: records.sectors.map((sector) => ({
      idx: sector.idx,
      display: sector.display || "-",
      holder: sector.pilotId ? identity(pilots, sector.pilotId) : null,
      setThisHeat: Boolean(sector.setThisHeat),
    })),
    idealDisplay: records.idealLap?.display || null,
  };
}

// One position fight in the current race, with both pilots resolved to their names.
//
// `position` selects which: a number picks the place being contested, and "closest" picks
// whichever fight has the smallest gap. Closest is the useful default for a scene left
// running -- the graphic follows the action instead of holding on a position nobody is
// contesting -- while a fixed number is what a director cutting to "the fight for the
// last transfer spot" wants.
//
// Returns null when that fight does not exist, which is the normal state early in a heat
// and between races. The widget holds its placeholder rather than inventing a contest.
export function buildBattle(normalized, position = "closest") {
  const battles = normalized?.derived?.battles || [];
  if (!battles.length) return null;

  const battle =
    position === "closest"
      ? battles
          .filter((entry) => Number.isFinite(entry.gapMs))
          .reduce((best, entry) => (!best || entry.gapMs < best.gapMs ? entry : best), null)
      : battles.find((entry) => entry.position === Number(position)) || null;
  if (!battle) return null;

  const pilotMap = buildPilotIndex(normalized);
  return {
    position: battle.position,
    ahead: identity(pilotMap, battle.aheadPilotId),
    behind: identity(pilotMap, battle.behindPilotId),
    gapMs: Number.isFinite(battle.gapMs) ? battle.gapMs : null,
    gapDisplay: battle.gapDisplay || "-",
  };
}

// Holding states for the three stat cards, for the same reason as placeholderDrivers:
// an OBS transform lined up against an empty widget does not fit the live one, and these
// cards are sized by their content. Shaped like the real thing, with times that could
// plausibly occur, so nothing about the geometry changes when data starts.
export function placeholderFastestLap() {
  return {
    id: "placeholder",
    name: PLACEHOLDER_NAME,
    code: PLACEHOLDER_NAME,
    nickname: PLACEHOLDER_NAME,
    display: "--.---",
    lapNumber: null,
    isPlaceholder: true,
  };
}

export function placeholderFastestLaps(count = 3) {
  return {
    id: "placeholder",
    name: PLACEHOLDER_NAME,
    code: PLACEHOLDER_NAME,
    nickname: PLACEHOLDER_NAME,
    display: "-:--.---",
    count,
    laps: Array.from({ length: count }).map((_, idx) => ({ lapNumber: idx + 1, display: "--.---" })),
    isPlaceholder: true,
  };
}

// Three sectors of dashes: the usual count, so the held card is about the size of a live one.
export function placeholderSectorRecords() {
  return {
    sectors: [1, 2, 3].map((idx) => ({
      idx,
      display: "-.---",
      holder: { id: "placeholder", name: PLACEHOLDER_NAME, code: PLACEHOLDER_NAME, nickname: PLACEHOLDER_NAME },
      setThisHeat: false,
    })),
    idealDisplay: "--.---",
    isPlaceholder: true,
  };
}

export function placeholderBattle(position = 1) {
  const pilot = (slot) => ({
    id: `placeholder-${slot}`,
    name: PLACEHOLDER_NAME,
    code: PLACEHOLDER_NAME,
    nickname: PLACEHOLDER_NAME,
  });
  return {
    position: position === "closest" ? 1 : Number(position) || 1,
    ahead: pilot("a"),
    behind: pilot("b"),
    gapMs: null,
    gapDisplay: "-.---",
    isPlaceholder: true,
  };
}

// The penalties screen: the race on the feed in its judged order, each pilot's laps as the
// timing system counted them and as they count after a judged race's penalties, and what the
// penalties did (`derived.adjustmentsByPilot`). Unlike a board this IS the current race, so it
// is in `totalsByPilot.position` order, which judging made the declared one. A disqualified
// pilot has no place and no counted laps. Null with nobody on the feed.
export function buildPenaltyRows(normalized) {
  const totalsByPilot = normalized?.totalsByPilot || {};
  const ids = Object.keys(totalsByPilot);
  if (!ids.length) return null;
  const adjustmentsByPilot = normalized?.derived?.adjustmentsByPilot || {};
  const pilots = buildPilotIndex(normalized);
  const placeOf = (id) => totalsByPilot[id].position ?? Number.POSITIVE_INFINITY;
  return ids
    .sort((a, b) => placeOf(a) - placeOf(b))
    .map((id) => {
      const totals = totalsByPilot[id];
      const adjustments = adjustmentsByPilot[id] || null;
      const disqualified = Boolean(adjustments?.disqualified);
      return {
        pilotId: id,
        pilot: identity(pilots, id),
        position: disqualified ? null : totals.position ?? null,
        lapsFlown: adjustments ? adjustments.timing.laps : totals.laps ?? 0,
        lapsCounted: disqualified ? null : totals.laps ?? 0,
        lapsOff: adjustments?.lapsOff ?? 0,
        disqualified,
        secondsAdded: adjustments?.secondsAdded ?? 0,
        secondsPending: adjustments?.secondsPending ?? 0,
      };
    });
}

// Faded rows for the penalties screen with no race to show, so it can be placed in a scene
// beforehand.
export function placeholderPenaltyRows(count = 6) {
  return Array.from({ length: count }, (unused, idx) => ({
    pilotId: `placeholder-${idx}`,
    pilot: { id: `placeholder-${idx}`, name: PLACEHOLDER_NAME, code: PLACEHOLDER_NAME, nickname: PLACEHOLDER_NAME },
    position: idx + 1,
    lapsFlown: null,
    lapsCounted: null,
    lapsOff: 0,
    disqualified: false,
    secondsAdded: 0,
    secondsPending: 0,
  }));
}

// The team board a team overlay shows: the one its URL names, else the format's first. A name
// the format doesn't have gives null, as selectBoard does.
export function selectTeamBoard(normalized, name = null) {
  const teamBoards = normalized?.derived?.teamBoards || {};
  return (name ? teamBoards[name] : Object.values(teamBoards)[0]) ?? null;
}

// A team board's teams as the server ranked them, each pilot named and given their headshot.
// Null with no board, or before any pilot on a team is placed.
export function buildTeamRows(board, normalized) {
  if (!board?.rows?.length) return null;
  const pilotMap = buildPilotIndex(normalized);
  return board.rows.map((row) => ({
    ...row,
    pilots: row.pilots.map((p) => {
      const pilot = pilotMap.get(String(p.pilotId)) || {};
      return { ...p, ...identity(pilotMap, p.pilotId), headshotId: pilot.display?.headshotId || pilot.headshotId || null };
    }),
  }));
}

// Faded teams for a team overlay with nothing to show, at the smallest field the graphics are
// sized for (four teams of three), so it can be placed in a scene beforehand.
export function placeholderTeamRows() {
  return Array.from({ length: 4 }, (unused, idx) => ({
    teamId: `placeholder-${idx}`,
    name: PLACEHOLDER_NAME,
    color: null,
    logoExt: null,
    place: idx + 1,
    tied: false,
    total: null,
    complete: true,
    pilots: Array.from({ length: 3 }, (unusedPilot, seat) => ({
      pilotId: `placeholder-${idx}-${seat}`,
      name: PLACEHOLDER_NAME,
      code: PLACEHOLDER_NAME,
      nickname: PLACEHOLDER_NAME,
      headshotId: null,
      place: null,
      points: null,
      counts: true,
      isPlaceholder: true,
    })),
  }));
}

// How a team board scores, worded for its graphics: the total column's header, and the rule
// ("Best 3 count · lowest total wins"), null without a board.
export function teamScoring(board) {
  if (!board) return { totalLabel: "Total", rule: null };
  const onPoints = board?.scoring === "points";
  const counting = board?.counting ? `Best ${board.counting} count` : "Every pilot counts";
  return {
    totalLabel: onPoints ? "Points" : "Total",
    rule: `${counting} · ${onPoints ? "most points" : "lowest total"} wins`,
  };
}
