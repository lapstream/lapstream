import { formatFrequencyLabel } from "@/lib/frequencyCatalog";
import { identityStyle } from "@/lib/overlayColor";
import { getBoolParam } from "@/lib/overlayParams";
import {
  pilotDisplayName,
  PLACEHOLDER_NAME,
  resolvePilotNameMode,
} from "@/lib/pilotName";
import { formatMs } from "@/lib/timeUtils";
import { boardLabel, buildDrivers, buildPilotIndex, makeOrderIndex, selectBoard } from "./eventBoardData";
import { useRace } from "./RaceDataProvider";

// The lineup board: a full-canvas grid of pilot cards, shared by the two graphics that
// draw one -- `heat-lineup` (who is on the line now) and `next-heat-lineup` (who is up
// after them). The boards differ only in where their roster comes from and what the
// header says; everything else -- the card, its options, the URL that sets them -- lives
// here rather than in both.
//
// Nothing here calculates. Board position, best lap and the scoring figure all arrive
// decided on `derived.liveBoard` and are only selected and laid out -- see AGENTS.md.

// Widest field the board lays out in one row. Beyond this the row would give each pilot
// less width than their callsign needs, so they wrap to a second row instead.
const SINGLE_ROW_MAX = 6;

// One figure and what it is: label left, value right, with an optional meter under it.
//
// `bar` says this row carries a meter and `ratio` is how full it is. Only the figures that
// mean something COMPARED get one -- with six cards side by side, bar lengths read across
// the row in a way six numbers never will. A lap time does not get one, because its
// absolute value is already the point.
//
// A row with `bar` ALWAYS renders its track, hidden rather than dropped when there is no
// ratio. Same reason as the standing badge below: the cards bottom-align, so a bar that
// vanished for a pilot with no history made their card shorter than their neighbour's and
// lifted the whole row of cutouts out of line. Hidden, not empty -- an empty track would
// read as "worst in the field" where the truth is "not known yet".
function StatRow({ label, value, bar = false, ratio = null }) {
  const filled = Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : null;
  return (
    <div className="lineup-form__row">
      <span className="overlay-eyebrow lineup-form__label">{label}</span>
      <span className="overlay-figure lineup-form__value">{value || "-"}</span>
      {bar && (
        <span
          className={"lineup-form__bar" + (filled === null ? " lineup-form__bar--empty" : "")}
          aria-hidden={filled === null}
        >
          <span className="lineup-form__bar-fill" style={{ width: (filled ?? 0) * 100 + "%" }} />
        </span>
      )}
    </div>
  );
}

// Consistency, drawn rather than scored: ten bands of the pilot's laps against their own
// best, worst on the left, within 5% on the right, with the lap count under each.
//
// It replaced a single percentage -- the share of laps within 10% of the pilot's best --
// which separated the field beautifully and told a viewer nothing about how. Nowhere on
// screen said "10%", and a pilot whose every lap was 12% off scored zero and read as wild
// when they were a fraction outside an invisible line. The shape says what the number could
// not: where the tail is, and how long it is.
//
// Nothing here calculates. Counts, heights and band order all arrive decided on the ranking
// row -- see `consistencyBands` in raceStore/standings.js, which also fixes the band width.
//
// The bars carry the ramp instead of the card's accent, the one place on this board that
// does not. Every other bar answers "how much", where colour would be decoration on top of
// length; this one answers "how far off", and red-to-green IS the reading. The counts sit
// under the bars rather than inside them for the same reason the stat rows keep their
// figures outside the meter.
const BAND_PLACEHOLDER = Array.from({ length: 10 }, () => ({ count: 0, ratio: 0 }));

function ConsistencyChart({ bands }) {
  const known = Array.isArray(bands) && bands.length > 0;
  const cells = known ? bands : BAND_PLACEHOLDER;
  return (
    <div
      className={"lineup-form__row lineup-bands" + (known ? "" : " lineup-bands--empty")}
      aria-hidden={!known}
    >
      <span className="overlay-eyebrow lineup-form__label">Consistency</span>
      <span className="lineup-bands__chart">
        {cells.map((band, idx) => (
          <span className="lineup-bands__band" key={idx}>
            <span
              className="lineup-bands__bar"
              style={{ height: Math.round((band?.ratio ?? 0) * 100) + "%" }}
            />
          </span>
        ))}
      </span>
      {/* Blank, not "0", for a band nobody landed in. Ten zeros under ten bars is a row of
          noise the eye has to read past to find the three numbers that matter. */}
      <span className="lineup-bands__counts">
        {cells.map((band, idx) => (
          <span className="lineup-bands__count" key={idx}>
            {band?.count > 0 ? band.count : ""}
          </span>
        ))}
      </span>
      {/* The captions are the whole point of the change: they name what the axis is without
          putting a percentage on screen that a viewer would have to do arithmetic with. */}
      <span className="lineup-bands__scale">
        <span>Off pace</span>
        <span>On pace</span>
      </span>
    </div>
  );
}

// The pilot's standing, promoted out of the stat grid onto a badge of its own.
//
// It shared a row with the scoring window and the best lap, which made the single most
// important number on the card -- where this pilot sits in the event -- one of three
// equals. It is not one of three: the other two explain it. So it takes the accent
// treatment the recap board gives the same figure, at the size this card can carry.
//
// ALWAYS RENDERED, hidden rather than dropped when the pilot has no standing yet. Returning
// null made cards of two different heights on the same board -- they bottom-align, so a
// flown pilot's cutout sat higher than an unflown one's and the row of heads stepped.
//
// It briefly carried a movement chip beside it (up/down places on the event board). That
// came off: this board is on screen BETWEEN heats, not after one, so how a pilot moved
// during a race they finished some time ago is not what a viewer is being asked to look at.
// The pace cards still show it, where it is about the race actually happening.
function PositionBadge({ driver }) {
  const known = driver.hasProgress && driver.position;
  return (
    <div className={"lineup-rank" + (known ? "" : " lineup-rank--empty")} aria-hidden={!known}>
      <span className="overlay-figure lineup-rank__position">{known ? "P" + driver.position : "-"}</span>
      <span className="lineup-rank__label">Overall</span>
    </div>
  );
}

// The stat block under each callsign, or dashes holding its shape.
//
// Placeholders rather than a dropped row: every pilot in the first heat of an event has no
// form at all, and a card that grew a stat block once someone had flown would change height
// mid-board -- with the cards bottom-aligned beside each other.
function FormBlock({ driver, scoreLabel }) {
  const hasForm = driver.hasProgress;
  return (
    <div className="lineup-form">
      <StatRow label={scoreLabel} value={hasForm ? driver.scoreTimeDisplay : null} />
      {/* How far off the front of the EVENT they are -- the figure that says what is at
          stake for this pilot, and the one thing a standing alone cannot tell you. Already
          published on the ranking; nothing new had to be computed for it. */}
      <StatRow label="To P1" value={hasForm ? driver.leaderGapDisplay : null} />
      <StatRow label="Best lap" value={driver.bestLapDisplay} />
      <StatRow
        label="Total laps flown"
        value={driver.lapsDisplay}
        bar
        ratio={driver.lapsRatio}
      />
      {/* Bands of the pilot's own best lap, so a fast pilot and a slow one compare directly
          without the chart needing anything from the rest of the field. */}
      <ConsistencyChart bands={driver.consistencyBands} />
    </div>
  );
}

// One pilot: cutout, channel, callsign, and their form so far.
//
// The headshot is a bare <img> rather than the shared `.overlay-avatar` primitive, for the same
// reason the recap's hero is -- that primitive clips to a circle, which decapitates a
// head-and-shoulders cutout. It hides on error instead of falling back to the circular
// placeholder blown up to card size, which reads as a broken image rather than as a pilot
// without a photo; the callsign plate below carries the card on its own.
function LineupCard({
  driver,
  mediaBase,
  nameMode,
  showTeam,
  showForm,
  showRank,
  scoreLabel,
}) {
  return (
    <div className="overlay-identity lineup-card" style={identityStyle(driver)}>
      <div className="lineup-card__cutout">
        <img
          key={driver.headshotId || driver.pilotId}
          src={`${mediaBase}/media/headshot?id=${driver.headshotId || driver.pilotId}`}
          alt={`${driver.name} headshot`}
          onError={(event) => {
            event.target.style.display = "none";
          }}
        />
      </div>
      <div className="lineup-card__plate">
        {driver.frequencyLabel && (
          <div className="lineup-card__frequency">{driver.frequencyLabel}</div>
        )}
        <div className="overlay-truncate lineup-card__name">{pilotDisplayName(driver, nameMode)}</div>
        {showTeam && driver.teamName && (
          <div className="overlay-truncate lineup-card__team">{driver.teamName}</div>
        )}
        {showForm && showRank && <PositionBadge driver={driver} />}
        {showForm && <FormBlock driver={driver} scoreLabel={scoreLabel} />}
      </div>
    </div>
  );
}

// Cards to hold the layout before there is anything to show.
//
// Shaped like a real card and drawn at the default field size, for the reason every other
// overlay's placeholder is: an OBS transform lined up against an empty widget does not fit
// the live one.
function placeholderLineup(count) {
  return Array.from({ length: count }).map((_, idx) => ({
    pilotId: `placeholder-${idx}`,
    id: `placeholder-${idx}`,
    name: PLACEHOLDER_NAME,
    nickname: PLACEHOLDER_NAME,
    code: PLACEHOLDER_NAME,
    headshotId: null,
    teamName: "",
    frequencyLabel: "-",
    position: null,
    hasProgress: false,
    scoreTimeDisplay: "-",
    bestLapDisplay: "-",
    lapsDisplay: "-",
    lapsRatio: null,
    consistencyBands: null,
    leaderGapDisplay: "-",
    isPlaceholder: true,
  }));
}

// Turn a roster into cards, resolving each pilot's identity and their form so far.
//
// `roster` is either a list of pilot ids (the current heat, off `derived.displayOrder`) or
// a list of pilot objects (the next heat, published on `derived.nextHeat` because a pilot
// who has not flown yet appears in no feed-derived list). Identity on a supplied object
// wins; anything missing falls back to the feed's index, so both callers get one code path
// rather than a board each.
export function buildLineupDrivers(normalized, roster, { ordering, frequencyOrder }) {
  if (!normalized || !roster?.length) return [];

  const pilotMap = buildPilotIndex(normalized);
  // The live board, for each pilot's form. A pilot in this heat who is not on it yet simply
  // has no row and shows placeholders.
  const formById = new Map(
    buildDrivers(selectBoard(normalized), normalized, null).map((driver) => [String(driver.pilotId), driver])
  );
  const ids = roster.map((entry) => String(entry?.pilotId ?? entry?.id ?? entry));
  const orderIndex = makeOrderIndex(ordering, ids, frequencyOrder);

  return roster
    .map((entry) => {
      const supplied = typeof entry === "object" && entry !== null ? entry : {};
      const id = String(supplied.pilotId ?? supplied.id ?? entry);
      const pilot = pilotMap.get(id) || {};
      const display = pilot.display || {};
      const form = formById.get(id) || null;
      const frequency = pilot.videoFrequency ?? null;
      return {
        pilotId: id,
        id,
        name: supplied.name || display.name || pilot.name || id,
        nickname: supplied.nickname || display.nickname || pilot.nickname || "",
        code: supplied.code || display.code || pilot.code || "",
        headshotId: supplied.headshotId || display.headshotId || pilot.headshotId || null,
        // A supplied pilot's `color` is their team's (`derived.nextHeat`); the feed's is the
        // team's or else their channel's.
        teamColor: supplied.color || pilot.teamColor || null,
        color: pilot.color || supplied.color || null,
        teamName: supplied.team || pilot.teamName || pilot.team || "",
        // "R5", "F2" -- the band and channel a receiver is tuned to, which is how pilots
        // are identified on the wall and over the radio while a heat stages. Only the heat
        // ON the feed has one: channels are assigned when a race is loaded, and they rotate
        // between rounds, so a heat that has not been loaded yet has no channel to show.
        frequencyLabel: frequency ? formatFrequencyLabel(frequency) : null,
        position: form?.position ?? null,
        hasProgress: Boolean(form?.hasProgress),
        scoreTimeDisplay: form?.scoreTimeDisplay || "-",
        // The ranking publishes best lap as a number only, so this is the one figure on the
        // card the widget formats itself. Formatting is not calculation -- `formatMs` is the
        // helper every other overlay prints a lap with, so a time reads identically here and
        // on the tower.
        bestLapDisplay: formatMs(form?.bestLapMs) || "-",
        // Bar lengths, decided server-side against the whole field. Null draws no
        // bar rather than an empty one, which would read as "worst" not "unknown".
        lapsRatio: Number.isFinite(form?.lapsRatio) ? form.lapsRatio : null,
        // Gap to the top of the EVENT board, not to the pilot ahead in this race.
        leaderGapDisplay: form?.leaderGapDisplay || "-",
        // Total laps flown this event. Already counted server-side on the ranking row --
        // a volume figure, and the honest denominator for the consistency beside it.
        lapsDisplay: form?.laps ? String(form.laps) : "-",
        // How their laps spread against their own best: ten bands with a count and a drawn
        // height each, already in left-to-right order. Null until they have three laps.
        consistencyBands: Array.isArray(form?.lapConsistencyBands)
          ? form.lapConsistencyBands
          : null,
        orderIndex: orderIndex(id, pilot),
      };
    })
    .sort((a, b) => {
      const ai = Number.isFinite(a.orderIndex) ? a.orderIndex : Number.MAX_SAFE_INTEGER;
      const bi = Number.isFinite(b.orderIndex) ? b.orderIndex : Number.MAX_SAFE_INTEGER;
      return ai - bi;
    });
}

// The board itself: header, then the field. Both graphics render this, passing only what
// differs between them -- the header, the drivers, and a `band` drawn across the field just
// above the heads -- so an empty field falls back to placeholder cards, and the card options
// are applied, the same way on both.
export function LineupBoard({ className, eyebrow, heading, detail, band = null, drivers, pilotName, team, form }) {
  const { data, mediaBase } = useRace();
  const normalized = data?.normalized || null;
  const cards = drivers.length ? drivers : placeholderLineup(4);
  const nameMode = resolvePilotNameMode(pilotName);
  const scoreLabel = boardLabel(selectBoard(normalized));
  // The standing is withheld in a HEADS-UP session. `race_result` scores on laps then total
  // race time, so a pilot's place is decided race by race, and until a final has raced its
  // board lists the line-up in seat order. A confident number on the card that means
  // nothing yet is worse than showing none.
  const showRank = (normalized?.standings?.rankingMode || "consecutive") !== "race_result";

  return (
    <div
      className={`overlay-widget lineup ${className}`.trim()}
      // Drives the column count and the card width together, so one number decides the
      // layout rather than a breakpoint per field size.
      data-count={Math.min(cards.length, SINGLE_ROW_MAX)}
      data-wrapped={cards.length > SINGLE_ROW_MAX ? "1" : undefined}
    >
      <div className="overlay-board-header lineup-header">
        <div className="overlay-board-header__title">{eyebrow}</div>
        {heading && <div className="overlay-board-header__detail">{heading}</div>}
        {detail && <div className="overlay-eyebrow lineup-header__round">{detail}</div>}
      </div>

      <div className="lineup-field">
        {band}
        {cards.map((driver) => (
          <LineupCard
            key={driver.pilotId}
            driver={driver}
            mediaBase={mediaBase}
            nameMode={nameMode}
            showTeam={team}
            showForm={form}
            scoreLabel={scoreLabel}
            showRank={showRank}
          />
        ))}
      </div>
    </div>
  );
}

// The URL options, the same on both boards: `name` (pilot name mode), `team`, `form`, and
// `order=manual` for receiver order rather than the roster's.
export function lineupParamsToProps(params) {
  const name = params.get("name");
  return {
    pilotName: resolvePilotNameMode(name),
    team: getBoolParam(params, "team", true),
    form: getBoolParam(params, "form", true),
    ordering: params.get("order") === "manual" ? "manual" : "roster",
  };
}
