import { formatPitStops, formatTopSpeed, parseColumns, pickFigures } from "@/lib/figureColumns";
import { readableAccent } from "@/lib/overlayColor";
import { getBoolParam, getNumberParam } from "@/lib/overlayParams";
import { shownPenalties } from "@/lib/penalties";
import { DEFAULT_PILOT_NAME_MODE, PILOT_NAME_MODES, pilotDisplayName, resolvePilotNameMode } from "@/lib/pilotName";
import { placesChip } from "./eventBoardData";
import { useRace } from "./RaceDataProvider";

// The race recap: the last FINISHED heat, as a full-canvas between-heats board.
//
// A podium hero band -- the winner's cutout oversized, breaking the header rule -- over a
// lap-by-lap heat map: every lap shaded by how it ranks among all the race's laps, so a pilot
// who was quicker all race has the greenest row, and the event record in purple. It is the board that fills the gap while the next heat stages, and
// it answers "who won" from across a pit tent and "how" if you actually look at it.
//
// Nothing here calculates. Positions, gaps, averages, the scoring window and every lap's
// `status` and `lapBand` arrive decided from `derived.lastRace`; this file picks fields,
// maps them onto a class, and lays them out. Which lap was whose best is a classification and so a
// calculation -- see AGENTS.md and `raceStore.getLastRaceRecap()`.
//
// Geometry is pinned in canvas pixels rather than reflowed, at one of three sizes picked
// from the heat -- see sizeFor(). Dropping it into a smaller slot clips.

// The most pilots the board draws. The hero ladder is styled for a winner and five rungs.
const MAX_PILOTS = 6;

// Which size of board a field gets, from the number of pilots it draws.
//
// The rungs share the hero's width whatever happens, so a smaller field always gets wider
// rungs. What this picks is how TALL the cutouts are, which is what decides how big a
// pilot looks -- the photos are portraits, so extra width alone only adds space around
// them. A small field has height to give: the lap grid below has fewer rows to share it.
//
// Chosen from the heat, not by the operator, because only the heat knows. It used to be a
// `?grid=` choice between 4-up and 6-up, and the 4-up board drew four pilots at most -- a
// heat that gained a fifth silently lost its last two places. The cost of deciding per
// heat is that the winner's cutout sits lower after a heat of five than after a heat of
// four, because the band it stands on is taller for the smaller field.
function sizeFor(count) {
  if (count <= 3) return 3;
  if (count === 4) return 4;
  return 6;
}

// How many shades the heat map has: the server's `lapBand` runs 1 (quickest) to this.
const LAP_BANDS = 5;

// A lap chip's colour, from what the server decided, never from comparing times here: the
// event record purple, else its band's shade, else (no time) the neutral chip.
function lapClass(lap) {
  if (lap.status === "event-record") return "recap-lap--record";
  return lap.lapBand ? `recap-lap--band-${lap.lapBand}` : "";
}

// What the shades mean, in the head row's otherwise empty name column: quickest to slowest,
// and the record.
function HeatKey() {
  return (
    <div className="recap-key" aria-label="Lap colours">
      <span className="overlay-eyebrow">Quicker</span>
      {Array.from({ length: LAP_BANDS }, (unused, idx) => (
        <span key={idx} className={`recap-key__swatch recap-lap--band-${idx + 1}`} />
      ))}
      <span className="overlay-eyebrow">Slower</span>
      <span className="recap-key__swatch recap-key__swatch--record recap-lap--record" />
      <span className="overlay-eyebrow">Event record</span>
    </div>
  );
}

// The figures each row can carry after its laps, keyed as `cols` names them. A speed or pit
// column is drawn only once someone in the race has a reading (`shownOn`). The scoring figure
// is the board's headline, so it gets the wide column and the hero type.
export const RECAP_FIGURES = [
  {
    key: "best",
    label: "Best lap",
    heading: () => "Best lap",
    render: (pilot) => (
      <div className="overlay-figure recap-stat">
        {pilot.bestLapDisplay}
        {/* Marks the pilot who set the quickest lap of THIS heat -- a different claim from
            the violet chip in their lap row, which is the event record. The two are often
            not the same pilot, so the label spells out which one this is rather than
            abbreviating it to something nobody can decode on air. */}
        {pilot.bestLapMs !== null && pilot.isFastestLap && <span className="recap-stat__flag">Fastest of race</span>}
      </div>
    ),
  },
  {
    key: "avg",
    label: "Avg lap",
    heading: () => "Avg lap",
    render: (pilot) => <div className="overlay-figure recap-stat recap-stat--muted">{pilot.avgLapDisplay}</div>,
  },
  {
    key: "score",
    label: "Scoring",
    heading: (recap) => recap.scoringLabel,
    wide: true,
    render: (pilot) => <div className="overlay-figure recap-stat recap-stat--hero">{pilot.scoringDisplay}</div>,
  },
  {
    key: "speed",
    label: "Top speed",
    heading: () => "Top speed",
    shownOn: (recap) => recap.hasTopSpeed,
    render: (pilot) => <div className="overlay-figure recap-stat">{formatTopSpeed(pilot.topSpeedKph) ?? "-"}</div>,
  },
  {
    key: "pits",
    label: "Pit stops",
    heading: () => "Pits",
    shownOn: (recap) => recap.hasPitStops,
    render: (pilot) => (
      <div className="overlay-figure recap-stat">{formatPitStops(pilot.pitStopCount, pilot.pitStopMs) ?? "-"}</div>
    ),
  },
];
export const RECAP_DEFAULT_COLUMNS = ["best", "avg", "score"];
export const RECAP_MAX_COLUMNS = 4;

// The most laps whose times stay legible beside the figure columns: each column costs about
// three laps, from 25 beside one to 16 beside four (measured 21 Oct, the wide scoring column
// included; pinned in e2e/raceRecap.spec.js). A longer race (a relay runs 50 or more) keeps
// its chips and drops the times; the best and average lap stay in the figure columns.
function lapTimesFit(figureCount) {
  return 28 - 3 * figureCount;
}

// A lap column's heading. With times, every lap; as bare chips, too narrow for "Lap 37", so
// lap 1, every fifth and the last, skipping a fifth right beside the last.
function lapHeading(lapNumber, lapColumns, chipsOnly) {
  if (!chipsOnly) return `Lap ${lapNumber}`;
  const shown =
    lapNumber === 1 || lapNumber === lapColumns || (lapNumber % 5 === 0 && lapColumns - lapNumber >= 2);
  return shown ? String(lapNumber) : "";
}

// A figure column's cell, wide for the scoring figure.
function statClass(figure) {
  return `recap-row__stat${figure.wide ? " recap-row__stat--wide" : ""}`;
}

// How many lap columns the grid lays out: the deepest field in the heat, so every row
// aligns to the same columns and a pilot who retired early shows empty slots rather than a
// short row that makes their laps look mismatched with everyone else's.
function lapColumnCount(pilots) {
  return pilots.reduce((max, pilot) => Math.max(max, (pilot.laps || []).length), 0);
}

// The board's vocabulary, which depends on what the session actually is.
//
// A `consecutive` heat is a time trial: pilots stagger their starts, race the clock, and
// the order they cross the line means nothing. Calling the quickest of them the "winner"
// and everyone else's window a gap "behind" them tells a viewer they are looking at a
// race result, which they are not. The RANKING is sound either way -- the server orders
// on the best N-lap window, never on crossing order -- so this is wording, not data.
// A pilot with no valid window has no gap to state, and saying nothing under a bare
// dash reads as a rendering fault. Common in qualifying -- a single lap with no time can break
// the window even when the pilot flew the laps.
function scoringNoteFor(pilot) {
  return pilot.lapsCounted > 0 ? "No scoring window" : "Did not fly";
}

function vocabularyFor(rankingMode) {
  if (rankingMode === "race_result") {
    return { lead: "Winner", gapLabel: "Behind winner", noTime: "-" };
  }
  return { lead: "Fastest in heat", gapLabel: "Off the pace", noTime: "No time" };
}

function accentFor(pilot) {
  return readableAccent(pilot.teamColor || pilot.color || "#64748b");
}

// The hero: the winner, their cutout, and the figure the session was scored on.
//
// The cutout is a bare <img>, NOT the shared `.overlay-avatar` primitive. That primitive clips
// to a circle, which decapitates a head-and-shoulders cutout; the pilot grid's hero
// headshot has the same reason for going its own way.
// A pilot's headshot cutout, for the winner and each rung. A missing photo is hidden rather
// than swapped for a placeholder: the circular placeholder blown up to cutout size reads as a
// fault, and the name and figure beside it carry the card on their own.
function Cutout({ pilot, mediaBase, className }) {
  return (
    <div className={className}>
      <img
        key={pilot.pilotId}
        src={`${mediaBase}/media/headshot?id=${pilot.pilotId}`}
        alt={`${pilot.name} headshot`}
        onError={(event) => {
          event.target.style.display = "none";
        }}
      />
    </div>
  );
}

function Winner({ pilot, mediaBase, scoringLabel, nameMode, vocab, showStanding, showPlaces }) {
  const accent = accentFor(pilot);
  return (
    <div className="recap-win" style={{ "--pilot-accent": accent }}>
      <Cutout pilot={pilot} mediaBase={mediaBase} className="recap-win__cutout" />
      <div className="recap-win__slot" />
      <div className="recap-win__identity">
        <div className="recap-win__rank">{vocab.lead}</div>
        <div className="recap-win__name">{pilotDisplayName(pilot, nameMode)}</div>
        {pilot.teamName && <div className="recap-win__team">{pilot.teamName}</div>}
        <div className="recap-win__metric">
          <div className="overlay-figure recap-win__figure">{pilot.scoringDisplay}</div>
          <div className="overlay-eyebrow recap-win__subtitle">{scoringLabel}</div>
        </div>
        {showStanding && pilot.boardPosition && (
          <BoardStanding pilot={pilot} showPlaces={showPlaces} className="recap-win__standing" />
        )}
      </div>
    </div>
  );
}

// Where the heat leaves this pilot on the board it counted towards -- the thing a
// qualifying heat is actually for. Shown only in that format: in a heads-up final the race
// on screen IS the result, and a standing beside it would be answering a question nobody
// asked.
//
// The chip is how far THIS heat moved them there; the server measures it on the recap's
// own heat, so it holds while the next heat runs.
function BoardStanding({ pilot, showPlaces, className = "" }) {
  const places = showPlaces ? placesChip(pilot) : null;
  return (
    <div className={`recap-standing ${className}`.trim()}>
      <span className="overlay-figure recap-standing__position">{`P${pilot.boardPosition}`}</span>
      <span className="recap-standing__label">Overall</span>
      {places && (
        <span className={`overlay-places overlay-places--${places.direction} recap-standing__places`}>
          {places.display}
        </span>
      )}
      {pilot.isPersonalBest && <span className="recap-standing__personal-best">PB</span>}
    </div>
  );
}

// The rest of the field, as a ladder rather than a list: each pilot on their own accent,
// carrying the gap to the winner. The gap is what reads in two seconds -- it says whether
// the race was close -- where six absolute times would need comparing to mean anything.
function Rung({ pilot, mediaBase, nameMode, vocab, showStanding, showPlaces }) {
  return (
    <div className="recap-rung" style={{ "--pilot-accent": accentFor(pilot) }}>
      <Cutout pilot={pilot} mediaBase={mediaBase} className="recap-rung__cutout" />
      <div className="recap-rung__plinth">
        <div className="overlay-figure recap-rung__position">{pilot.position}</div>
        <div className="overlay-truncate recap-rung__name">{pilotDisplayName(pilot, nameMode)}</div>
        <div className="overlay-figure recap-rung__gap">{pilot.gapDisplay || vocab.noTime}</div>
        <div className="recap-rung__gap-label">
          {pilot.gapDisplay ? vocab.gapLabel : scoringNoteFor(pilot)}
        </div>
        {showStanding && pilot.boardPosition && (
          <BoardStanding pilot={pilot} showPlaces={showPlaces} />
        )}
      </div>
    </div>
  );
}

// One row of the lap heat map. The chips are the graphic: colour says what each lap was,
// and the bar underneath marks the ones the pilot's score is actually made of, so you can
// see where the race was won without reading a number.
function LapRow({ pilot, mediaBase, lapColumns, chipsOnly, figures, nameMode }) {
  const laps = pilot.laps || [];
  const penalties = shownPenalties(pilot.adjustments);
  const columnStyle = { gridTemplateColumns: `repeat(${lapColumns}, minmax(0, 1fr))` };
  const slots = Array.from({ length: lapColumns }, (unused, idx) => laps[idx] || null);

  return (
    <div className="recap-row" style={{ "--pilot-accent": accentFor(pilot) }}>
      <div className="recap-row__identity">
        <div className="recap-row__spine" />
        <div
          className={`overlay-figure recap-row__position${pilot.position === 1 ? " recap-row__position--1" : ""}`}
        >
          {pilot.position}
        </div>
        <div className="overlay-avatar recap-row__avatar" style={{ "--overlay-avatar-background": accentFor(pilot) }}>
          <img
            key={pilot.pilotId}
            src={`${mediaBase}/media/headshot?id=${pilot.pilotId}`}
            alt={`${pilot.name} headshot`}
          />
        </div>
        <div className="recap-row__names">
          <div className="overlay-truncate recap-row__name">{pilotDisplayName(pilot, nameMode)}</div>
          {/* The team, and a judged race's penalties -- where a short race's pilots find out.
              Under the name rather than after it: at 14px a chip and a name do not both fit
              the column, and each truncated the other. */}
          {(pilot.teamName || penalties.length > 0) && (
            <div className="recap-row__subline">
              {pilot.teamName && <span className="overlay-truncate recap-row__team">{pilot.teamName}</span>}
              {penalties.map((penalty) => (
                <span
                  key={penalty.key}
                  className={`overlay-penalty recap-row__penalty${penalty.pending ? " overlay-penalty--pending" : ""}`}
                >
                  <span className="recap-row__penalty-effect">{penalty.effect}</span>
                  <span className="overlay-truncate recap-row__penalty-name">{penalty.name}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="recap-row__laps">
        <div className="recap-lap-columns" style={columnStyle}>
          {slots.map((lap, idx) =>
            lap ? (
              <div
                key={lap.lapNumber ?? idx}
                className={`overlay-figure recap-lap ${lapClass(lap)}${
                  lap.inScoringWindow ? " recap-lap--counted" : ""
                }${lap.struck ? " recap-lap--struck" : ""}`}
              >
                {chipsOnly ? null : lap.display || "-"}
              </div>
            ) : (
              // Held rather than collapsed, so a pilot who retired early lines up with
              // everyone else instead of their row ending in a ragged edge.
              <div key={`empty-${idx}`} className="recap-lap recap-lap--none" />
            )
          )}
        </div>
      </div>

      {figures.map((figure) => (
        <div key={figure.key} className={statClass(figure)}>
          {figure.render(pilot)}
        </div>
      ))}
    </div>
  );
}

export default function RaceRecapWidget({
  maxPilots = null,
  pilotNameMode = DEFAULT_PILOT_NAME_MODE,
  showTeam = true,
  showPlaces = true,
  // RECAP_FIGURES keys, in order; at most RECAP_MAX_COLUMNS are drawn.
  columns = RECAP_DEFAULT_COLUMNS,
  className = "",
}) {
  const { data, mediaBase } = useRace();
  const recap = data?.normalized?.derived?.lastRace || null;

  // Before the first heat of an event finishes there is no last race. Render nothing at
  // all rather than an empty card: this is an OBS source, so a scene carrying it can sit
  // in the rotation harmlessly on day one instead of cutting to a "no results yet" box.
  if (!recap || !(recap.pilots || []).length) return null;

  const pilots = recap.pilots.slice(0, Math.min(maxPilots || MAX_PILOTS, MAX_PILOTS));
  const size = sizeFor(pilots.length);
  const winner = pilots[0];
  const rest = pilots.slice(1);
  const lapColumns = lapColumnCount(pilots);

  // The heat's fastest lap, matched by pilot rather than by comparing times here.
  const fastestPilotId = recap.fastestLap?.pilotId ?? null;
  const rows = pilots.map((pilot) => ({
    ...pilot,
    isFastestLap: fastestPilotId !== null && String(pilot.pilotId) === String(fastestPilotId),
  }));

  const heading = [recap.roundName, recap.label].filter(Boolean).join(" · ");
  const vocab = vocabularyFor(recap.rankingMode);
  // The standing is the qualifying story. A heads-up final is its own result.
  const showStanding = recap.rankingMode !== "race_result";
  // Capped before the empty ones are hidden, as on the leaderboard.
  const figures = pickFigures(RECAP_FIGURES, columns, RECAP_MAX_COLUMNS).filter(
    (figure) => !figure.shownOn || figure.shownOn(recap)
  );
  const chipsOnly = lapColumns > lapTimesFit(figures.length);

  return (
    <div
      className={`overlay-widget overlay-widget--race-recap recap recap--${size}${chipsOnly ? " recap--chips" : ""} ${className}`.trim()}
    >
      {/* What the board is, then which race it is. The title matters because this graphic
          goes up between heats, when the stream has just cut away from live racing -- a
          viewer arriving on it needs to know these are finished results and not the race
          they were watching. The class name is deliberately absent: it repeats what the
          session graphic and the stream's own titling already carry. */}
      <div className="overlay-board-header recap-header">
        <div className="overlay-board-header__title">Race result</div>
        {heading && <div className="overlay-board-header__detail">{heading}</div>}
      </div>

      <div className="recap-hero">
        <Winner
          pilot={winner}
          mediaBase={mediaBase}
          scoringLabel={recap.scoringLabel}
          nameMode={pilotNameMode}
          vocab={vocab}
          showStanding={showStanding}
          showPlaces={showPlaces}
        />
        <div className="recap-field">
          {rest.map((pilot) => (
            <Rung
              key={pilot.pilotId}
              pilot={pilot}
              mediaBase={mediaBase}
              nameMode={pilotNameMode}
              vocab={vocab}
              showStanding={showStanding}
              showPlaces={showPlaces}
            />
          ))}
        </div>
      </div>

      <div className="recap-grid">
        <div className="recap-row recap-row--header">
          <div className="recap-row__identity">
            <HeatKey />
          </div>
          <div className="recap-row__laps">
            <div
              className="recap-lap-columns"
              style={{ gridTemplateColumns: `repeat(${lapColumns}, minmax(0, 1fr))` }}
            >
              {Array.from({ length: lapColumns }, (unused, idx) => (
                <div key={idx} className="overlay-eyebrow recap-lap-columns__header">
                  {lapHeading(idx + 1, lapColumns, chipsOnly)}
                </div>
              ))}
            </div>
          </div>
          {figures.map((figure) => (
            <div key={figure.key} className={statClass(figure)}>
              <div className="overlay-eyebrow recap-row__stat-header">{figure.heading(recap)}</div>
            </div>
          ))}
        </div>

        {rows.map((pilot) => (
          <LapRow
            key={pilot.pilotId}
            pilot={showTeam ? pilot : { ...pilot, teamName: null }}
            mediaBase={mediaBase}
            lapColumns={lapColumns}
            chipsOnly={chipsOnly}
            figures={figures}
            nameMode={pilotNameMode}
          />
        ))}
      </div>
    </div>
  );
}

export function paramsToProps(params) {
  return {
    maxPilots: getNumberParam(params, "max"),
    pilotNameMode: resolvePilotNameMode(params.get("name"), PILOT_NAME_MODES[0]),
    showTeam: getBoolParam(params, "team", true),
    showPlaces: getBoolParam(params, "places", true),
    columns: parseColumns(params.get("cols"), RECAP_DEFAULT_COLUMNS),
  };
}
