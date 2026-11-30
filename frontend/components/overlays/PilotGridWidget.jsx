import { useMemo } from "react";
import { displayPosition, ordinalSuffix } from "@/lib/raceUtils";
import { HeadshotAvatar, TeamLogoAvatar } from "@/components/OverlayMedia";
import { getBoolParam, getNumberParam } from "@/lib/overlayParams";
import { formatFrequencyLabel } from "@/lib/frequencyCatalog";
import { formatMs } from "@/lib/timeUtils";
import {
  formatDeltaMs,
  orderEntriesByFrequencyOrder,
  orderEntriesByRanking,
  SECTOR_PILL_LIMIT,
  sectorDisplay,
} from "@/lib/overlayUtils";
import { readableAccent } from "@/lib/overlayColor";
import { DEFAULT_PILOT_NAME_MODE, PILOT_NAME_MODES, pilotDisplayName, PLACEHOLDER_NAME } from "@/lib/pilotName";
import { placesChip, scoringLabel } from "./eventBoardData";
import ReviewFlag from "./ReviewFlag";
import { useRace } from "./RaceDataProvider";

// The pilot grid: one tile per pilot, laid out to sit over a multiplexed video wall.
//
// Unlike every other widget this one is geometrically PINNED. Its cells are 640x360 (3x2)
// or 816x459 (2x2) because those are the sizes of the video behind them, and the OBS scene
// has a matching video transform. That is why the layout is a fixed table rather than
// something that reflows to the pilot count, and why dropping this into a smaller slot
// clips rather than shrinks -- it is a full-canvas graphic that happens to be mountable.
//
// Split from the session ribbon that used to sit above it in the same page: they answer
// different questions (who is flying vs what this session is), and a scene may well want
// one without the other. See SessionTitleWidget and RaceStatusWidget.

// Fixed broadcast layouts, keyed by the `?grid=` parameter.
//
// The overlay is a 1920x1080 canvas composited over a video wall of 640x360 cells, so
// tile geometry is pinned in CSS rather than reflowing to fit the pilot count. Each
// layout has a matching video transform in OBS (see docs/overlays.md), which is why the count
// of cells is fixed per layout rather than derived from how many pilots turn up.
//
// `slots` are the video wall cells each tile sits over, numbered 1-9 across the wall's
// 3x3 multiview. The 2x2 layout skips slot 3: its tiles are the wall's top-left block.
const GRID_LAYOUTS = {
  "3x2": { cells: 6, slots: [1, 2, 3, 4, 5, 6] },
  "2x2": { cells: 4, slots: [1, 2, 4, 5] },
};
const DEFAULT_GRID = "3x2";

// Pick a layout for a pilot count, used only when no `?grid=` parameter pins one.
//
// Auto-selection is fine for the dashboard preview but wrong for a live scene: an OBS
// scene's video transform is fixed, so a grid that silently switched because only four
// pilots turned up for a heat would misalign against the video. The customiser should
// always write an explicit `grid` into the URL it hands over.
function autoGridKey(pilotCount) {
  return pilotCount > 0 && pilotCount <= 4 ? "2x2" : DEFAULT_GRID;
}

// Fixed window for the lap-trend sparkline. Independent of the LAP TIMES list length,
// which the operator configures: three numbers is a readable list but a poor trend.
const SPARKLINE_WINDOW = 5;

// A lap's look, from the status the server gave it; any other timed lap is regular.
const LAP_ROW_STATES = { "event-record": "record", "pilot-best": "personal-best" };
const LAP_DOT_COLORS = { "event-record": "#A050D6", "pilot-best": "#37C464" };

// Styling for a sector split, from the status the server gave it.
function sectorTone(sector) {
  const { tone, timeDisplay } = sectorDisplay(sector);
  const toneMap = {
    event: {
      textColor: "#ffffff",
      badge: { bg: "#A050D6", textColor: "#ffffff" },
    },
    personal: {
      textColor: "#ffffff",
      badge: { bg: "#37C464", textColor: "#000000" },
    },
    regular: {
      textColor: "#ffffff",
      badge: { bg: "#F4A732", textColor: "#000000" },
    },
    placeholder: {
      textColor: "rgba(255, 255, 255, 0.7)",
      badge: { bg: "#2C3440", textColor: "rgba(255, 255, 255, 0.7)" },
    },
  };
  return {
    ...toneMap[tone],
    timeDisplay: timeDisplay || "-",
    placeholder: tone === "placeholder",
  };
}

// Tiny sparkline for recent lap times; requires numeric lap times.
function Sparkline({ laps }) {
  const numericLaps = (laps || []).filter(
    (lap) => typeof lap.lapTimeMs === "number",
  );
  if (!numericLaps.length) return null;
  const slice = numericLaps.slice(-8);
  const values = slice.map((lap) => lap.lapTimeMs);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const width = 120;
  const height = 32;
  const padding = 4;
  const innerWidth = width - padding * 2;
  const innerHeight = height - padding * 2;
  const step = slice.length > 1 ? innerWidth / (slice.length - 1) : 0;
  const points = slice
    .map((lap, idx) => {
      const x = padding + idx * step;
      const y =
        padding + innerHeight - ((lap.lapTimeMs - min) / range) * innerHeight;
      return `${x},${y}`;
    })
    .join(" ");

  const dotColor = (lap) => LAP_DOT_COLORS[lap.status] || "#F4A732";
  return (
    <svg width={width} height={height} className="pilot-tile__sparkline-svg">
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        points={points}
        className="pilot-tile__sparkline-line"
      />
      {slice.map((lap, idx) => (
        <circle
          key={`spark-${idx}`}
          cx={padding + idx * step}
          cy={
            padding +
            innerHeight -
            ((lap.lapTimeMs - min) / range) * innerHeight
          }
          r="3"
          fill={dotColor(lap)}
        />
      ))}
    </svg>
  );
}

// Render stacked trap callouts with simple separator.
function CalloutStack({ callouts }) {
  if (!Array.isArray(callouts) || callouts.length === 0) return null;
  return (
    <div className="pilot-tile__traps">
      {callouts.map((callout) => (
        <div key={callout.id} className="pilot-tile__trap">
          <span className="overlay-eyebrow pilot-tile__trap-label">{callout.label}</span>
          <span className="pilot-tile__trap-divider">|</span>
          <span className="pilot-tile__trap-value overlay-figure">
            {callout.display || "-"}
          </span>
        </div>
      ))}
    </div>
  );
}

// One sector as a pill: its number on its tone, then its time.
function SectorPill({ sector }) {
  const tone = sectorTone(sector);
  return (
    <div className={`pilot-tile__sector ${tone.placeholder ? "pilot-tile__sector--placeholder" : ""}`}>
      <span
        className="pilot-tile__sector-index"
        style={{ backgroundColor: tone.badge.bg, color: tone.badge.textColor }}
      >
        {sector.idx}
      </span>
      <span className="pilot-tile__sector-time" style={{ color: tone.textColor }}>
        {tone.timeDisplay}
      </span>
    </div>
  );
}

// Every sector's freshest split. A pill each while they fit; past SECTOR_PILL_LIMIT a strip of
// numbered chips on their tones, the sector being flown hollow, then the freshest split's pill.
function SectorBand({ entry }) {
  const sectorCount = entry?.sectorCount || entry?.sectors?.length || 0;
  if (!sectorCount) return null;
  const sectors = entry.displaySectors;
  const latest = sectors.find((sector) => sector.idx === entry.latestSectorIdx);

  return (
    <div className="pilot-tile__sectors">
      {/* Deliberately not "LAP n SPLITS": each row carries the freshest time for its own
          sector, so two rows can come from different laps. */}
      <div className="pilot-tile__sectors-heading">SPLITS</div>
      {sectors.length > SECTOR_PILL_LIMIT ? (
        <div className="pilot-tile__sector-strip">
          <div className="pilot-tile__sector-chips">
            {sectors.map((sector) => {
              const { badge } = sectorTone(sector);
              return (
                <span
                  key={sector.idx}
                  className={`pilot-tile__sector-chip${sector.isCurrent ? " pilot-tile__sector-chip--current" : ""}`}
                  style={{ backgroundColor: badge.bg, color: badge.textColor }}
                >
                  {sector.idx}
                </span>
              );
            })}
          </div>
          {latest && <SectorPill sector={latest} />}
        </div>
      ) : (
        <div className="pilot-tile__sector-list">
          {sectors.map((sector) => (
            <SectorPill key={sector.idx} sector={sector} />
          ))}
        </div>
      )}
    </div>
  );
}

// Main tile rendering a pilot's info, deltas, laps, and media.
function PilotTile({
  entry,
  mediaBase,
  showTeamLogo,
  showTeamName,
  pilotNameMode,
  showHeadshot,
  showHeroHeadshot,
  showSparkline,
  showSectorHeat,
  rankingMode,
  scoringLaps,
  showChannel,
  showPlaces,
  showHeadings,
  lapCounterMode,
}) {
  // Through readableAccent for the same reason the track bar is: a colour is drawn here
  // as a thin ring on a dark tile, and two of the channel band colours (BLUE #0000FF and
  // DARK_VIOLET #7F00FF) sit below its luminance floor, as do plenty of real team
  // colours. Anything already bright is returned untouched, so the field mostly looks
  // exactly as its teams defined it.
  const accent = readableAccent(entry.teamColor || "#7f5af0");
  // The badge is FACT: the position as timed at the pilot's last timing point, so it
  // appears at their first -- the end of lap 1 on a track with no splits -- and moves only at
  // a timing point. The track bar's markers move between them on an estimate and may show a
  // pass the badge picks up at the next one. That gap is deliberate.
  const onTrack = Number.isFinite(entry.position);
  const showPosition = onTrack;
  const ordinal = showPosition ? ordinalSuffix(entry.position) : null;
  // The window delta: the pilot's standing on the EVENT leaderboard -- their best
  // window all event against the best anyone has set.
  //
  // Event-scoped, not this race's best, because the timing tower can share the screen
  // with the grid in a 4-pilot layout and both label this figure the same way. A tile
  // saying "+8.061" beside a board saying "+5.556" for one pilot is not a distinction a
  // viewer can be expected to make; it just reads as one of them being broken. The cost
  // is that this row holds still for a pilot who will not beat their earlier best today
  // -- which is what "TO PB" below it is for, and that one moves.
  const consecDelta = entry.eventConsecDeltaMs ?? null;
  const isLeader = onTrack && entry.position === 1;
  const gapAheadDisplay = entry.gapAheadDisplay || "-";
  const leaderGapDisplay = entry.leaderGapDisplay || "-";
  const channelLabel = formatFrequencyLabel(entry.videoFrequency);
  // The status of the figure actually shown, assigned by the server against the same
  // event-wide board.
  const consecStatus = entry.eventConsecStatus ?? null;
  // "TO PB" measures the same figure as the delta row above it -- the pilot's window
  // against their own best all event. Both read the one server-computed value, so they
  // cannot disagree about which lap count they are talking about.
  const pbDelta = entry.pbDeltaMs ?? null;
  const pbStatus = entry.pbStatus ?? null;
  const toneFromStatus = (status, value) => {
    const normalized = (status || "").toLowerCase();
    if (normalized === "record" || normalized === "event-best") return "record";
    if (
      normalized === "personal-best" ||
      normalized === "pb" ||
      normalized === "leader"
    )
      return "leader";
    if (normalized === "regular" || normalized === "normal") return "regular";
    if (!Number.isFinite(value)) return "regular";
    if (Math.abs(value) < 0.0001) return "record";
    if (value < 0) return "leader";
    return "regular";
  };
  // Which two delta rows the tile carries is the SESSION's call, not a scene option: each
  // ranking mode has one pair that answers the question it is scored on.
  //
  //   consecutive, fastest_laps  "N LAP" or "AVG N" -- the pilot's standing on the event
  //   (qualifying)               board -- and "TO PB", this race's score against their own
  //                              best.
  //   race_result (heads-up)    "GAP" to the pilot ahead on track and "TO P1" to the
  //                             leader. In a race the order on track IS the result.
  //
  // They were four toggles a scene set by hand, which let a final carry a qualifying pair
  // and the other way round. The server publishes the mode; the pair follows from it.
  const headsUp = rankingMode === "race_result";
  // Held until the pilot is under way: before the green flag the movement heat is still
  // the LAST heat, which most of this grid did not fly in. Qualifying only, as on the
  // recap board -- in a heads-up race the order on track is the story.
  const places = showPlaces && onTrack && !headsUp ? placesChip(entry) : null;
  // The server's settled result, or null. The qualifying standing beneath it is the event
  // board's place. While the panel shows, the movement chip sits there, not by the name.
  const finish = entry.finish;
  const standing = finish && !headsUp && Number.isFinite(entry.boardPlace) ? entry.boardPlace : null;

  const tileClass = `pilot-tile${showPosition ? ` pilot-tile--position-${entry.position}` : ""}`;

  // What each half of the identity pill holds. A half with nothing in it is not rendered:
  // left in, it is still an item of the pill, and the pill's gap before it puts 7px of
  // nothing between the last thing showing and the pill's rounded end.
  const showName = pilotNameMode !== "off";
  const namePlaces = places && !finish ? places : null;
  const hasPilotGroup = showName || Boolean(namePlaces) || showHeadshot;
  const showTeamText = showTeamName && Boolean(entry.teamName);
  const hasTeamGroup = showTeamText || showTeamLogo;
  // Whether the identity pill's last item is text rather than a circle, which decides the
  // padding at its end (see .pilot-tile__identity-pill--text-end). The order is name, small
  // headshot, team name, team logo, so the last one showing is the one that counts.
  const identityEndsInText = !showTeamLogo && (showTeamText || !showHeadshot);

  return (
    <div className={tileClass} style={{ "--pilot-accent": accent }}>
      {/* The column down the tile's left edge: the identity pill, then the channel, the lap
          trend and any trap callouts, each a pill of its own. Stacked rather than placed,
          so whatever is switched off closes up and nothing can touch. */}
      <div className="pilot-tile__left-column">
        <div className="pilot-tile__identity">
          <div
            className={`pilot-tile__identity-pill${
              identityEndsInText ? " pilot-tile__identity-pill--text-end" : ""
            }`}
          >
            {hasPilotGroup && (
              <div className="pilot-tile__pilot-identity">
                <div className="pilot-tile__pilot-identity-inner">
                  {showName && (
                    <div className="pilot-tile__name">
                      <div className="pilot-tile__name-inner">
                        {/* Shared with the other overlays that offer this choice; the
                            per-mode fallbacks live in lib/pilotName.js. */}
                        {pilotDisplayName(entry, pilotNameMode) || "Pilot"}
                      </div>
                    </div>
                  )}

                  {entry.underReview && <ReviewFlag className="pilot-tile__review-flag" />}

                  {namePlaces && (
                    <span className={`overlay-places overlay-places--${namePlaces.direction} pilot-tile__places`}>
                      {namePlaces.display}
                    </span>
                  )}

                  {showHeadshot && (
                    <div className="pilot-tile__headshot">
                      <HeadshotAvatar
                        mediaBase={mediaBase}
                        pilotId={entry.id}
                        headshotId={entry.headshotId}
                        name={entry.name}
                        teamColor={entry.teamColor}
                        size={42}
                      />
                    </div>
                  )}
                </div>
              </div>
            )}

            {hasTeamGroup && (
              <div className="pilot-tile__team-identity">
                <div className="pilot-tile__team-identity-inner">
                  {showTeamText && (
                    <div className="pilot-tile__team-name">
                      <div className="pilot-tile__team-name-inner">{entry.teamName}</div>
                    </div>
                  )}
                  {showTeamLogo && (
                    <div className="pilot-tile__team-logo">
                      <TeamLogoAvatar
                        mediaBase={mediaBase}
                        teamId={entry.teamId || entry.id}
                        teamName={entry.teamName}
                        size={42}
                      />
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {showChannel && <div className="pilot-tile__channel">{`CH ${channelLabel}`}</div>}
        {showSparkline && (
          <div className="pilot-tile__sparkline">
            <Sparkline laps={entry.sparkLaps || entry.laps} />
          </div>
        )}
        <CalloutStack callouts={entry.callouts} />
      </div>

      <div className="pilot-tile__position">
        <div className="pilot-tile__position-inner">
          {finish?.disqualified ? "DQ" : displayPosition(entry.position, onTrack)}
          {ordinal && !finish?.disqualified && <sup className="pilot-tile__position-ordinal">{ordinal}</sup>}
        </div>
      </div>

      {finish?.disqualified && (
        // A judged race's disqualification: scores nothing, so no time and no standing --
        // only the laps they did fly.
        <div className="pilot-tile__finish pilot-tile__finish--disqualified">
          <div className="pilot-tile__finish-title">Disqualified</div>
          <div className="pilot-tile__finish-time">
            <span className="pilot-tile__finish-label">{`${finish.laps} ${finish.laps === 1 ? "lap" : "laps"} flown`}</span>
          </div>
        </div>
      )}
      {finish && !finish.disqualified && (
        <div className="pilot-tile__finish">
          <div className="pilot-tile__finish-title">
            {finish.dnf
              ? "DNF"
              : Number.isFinite(finish.place)
                ? `Finished ${finish.place}${ordinalSuffix(finish.place)}`
                : "Finished"}
          </div>
          <div className="pilot-tile__finish-time">
            {finish.display ? (
              <>
                <span className="pilot-tile__finish-label">
                  {`${finish.laps} ${finish.laps === 1 ? "lap" : "laps"} in`}
                </span>
                <span className="pilot-tile__finish-figure overlay-figure">{finish.display}</span>
              </>
            ) : (
              <span className="pilot-tile__finish-label">{finish.dnf ? "No laps" : `No ${finish.laps}-lap time`}</span>
            )}
          </div>
          {standing !== null && (
            <div className="pilot-tile__finish-standing">
              <span className="pilot-tile__finish-place overlay-figure">{`P${standing}`}</span>
              {places && (
                <span className={`overlay-places overlay-places--${places.direction} pilot-tile__finish-places`}>
                  {places.display}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {showHeroHeadshot && (
        <div className="pilot-tile__hero">
          <div className="pilot-tile__hero-inner">
            <img
              src={`${mediaBase}/media/headshot?id=${entry.headshotId || entry.id}`}
              alt={entry.name || "Pilot headshot"}
              onError={(e) => {
                e.target.style.display = "none";
              }}
            />
          </div>
        </div>
      )}

      <div className="pilot-tile__telemetry">
        <div className="pilot-tile__telemetry-inner">
          {showSectorHeat && <SectorBand entry={entry} />}

          <div className="pilot-tile__deltas">
            {showHeadings && <div className="pilot-tile__deltas-heading">DELTA TIMES</div>}
            <div className="pilot-tile__deltas-list">
              {!headsUp && (
                <div
                  className={`pilot-tile__delta pilot-tile__delta--${toneFromStatus(
                    consecStatus,
                    consecDelta,
                  )}`}
                >
                  <span className="pilot-tile__delta-label">{scoringLabel(rankingMode, scoringLaps)}</span>
                  <span className="pilot-tile__delta-value">
                    {formatDeltaMs(consecDelta)}
                  </span>
                </div>
              )}
              {!headsUp && (
                <div className={`pilot-tile__delta pilot-tile__delta--${toneFromStatus(pbStatus, pbDelta)}`}>
                  <span className="pilot-tile__delta-label">TO PB</span>
                  <span className="pilot-tile__delta-value">
                    {Number.isFinite(pbDelta) ? formatDeltaMs(pbDelta) : "-"}
                  </span>
                </div>
              )}
              {headsUp && (
                <div
                  className={`pilot-tile__delta pilot-tile__delta--${isLeader ? "leader" : "regular"}`}
                >
                  <span className="pilot-tile__delta-label">GAP</span>
                  <span className="pilot-tile__delta-value">{gapAheadDisplay}</span>
                </div>
              )}
              {headsUp && (
                <div
                  className={`pilot-tile__delta pilot-tile__delta--${isLeader ? "leader" : "regular"}`}
                >
                  <span className="pilot-tile__delta-label">TO P1</span>
                  <span className="pilot-tile__delta-value">{leaderGapDisplay}</span>
                </div>
              )}
            </div>
          </div>

          <div className="pilot-tile__laps">
            {/* The counter, with a judged race's penalties beside it: laps off in red, and
                seconds -- amber until the finish adds them. The count is already the judged
                one; the chips say what came off. A disqualified pilot counts nothing, and
                the panel says so, so neither shows. */}
            {!finish?.disqualified && (
              <div className="pilot-tile__lap-counter-line">
                {lapCounterMode !== "off" && entry.lapProgress && (
                  <div
                    className={`pilot-tile__lap-counter${
                      entry.lapProgress.finished ? " pilot-tile__lap-counter--finished" : ""
                    }${entry.awaitingStart ? " pilot-tile__lap-counter--grid" : ""}`}
                  >
                    {lapCounterMode === "completed" ? (
                      // Laps done rather than the lap being flown, so it reads as a count:
                      // "2 LAPS", figure first.
                      <>
                        <span className="pilot-tile__lap-counter-value overlay-figure">
                          {entry.awaitingStart ? "–" : entry.lapProgress.completedLaps}
                        </span>
                        <span className="pilot-tile__lap-counter-label">
                          {!entry.awaitingStart && entry.lapProgress.completedLaps === 1 ? "LAP" : "LAPS"}
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="pilot-tile__lap-counter-label">LAP</span>
                        <span className="pilot-tile__lap-counter-value overlay-figure">
                          {entry.awaitingStart
                            ? "–"
                            : lapCounterMode === "lap"
                              ? entry.lapProgress.currentLap
                              : entry.lapProgress.display}
                        </span>
                      </>
                    )}
                  </div>
                )}
                {entry.adjustments?.lapsOff > 0 && (
                  <span className="overlay-penalty pilot-tile__lap-counter-penalty">−{entry.adjustments.lapsOff}</span>
                )}
                {entry.adjustments?.secondsAdded > 0 && (
                  <span className="overlay-penalty pilot-tile__lap-counter-penalty">+{entry.adjustments.secondsAdded}s</span>
                )}
                {entry.adjustments?.secondsPending > 0 && (
                  <span className="overlay-penalty overlay-penalty--pending pilot-tile__lap-counter-penalty">
                    +{entry.adjustments.secondsPending}s
                  </span>
                )}
              </div>
            )}
            {showHeadings && <div className="pilot-tile__laps-heading">LAP TIMES</div>}
            <div className="pilot-tile__lap-list">
              {entry.laps.length ? (
                entry.laps.map((lap, idx) => {
                  const lapState = lap.pending ? "pending" : lap.struck ? "struck" : LAP_ROW_STATES[lap.status] || "regular";
                  const lapTimeClass = `pilot-tile__lap-time overlay-figure${
                    lap.pending ? " pilot-tile__lap-time--placeholder" : ""
                  }`;
                  return (
                    <div
                      key={`${entry.id}-lap-${idx}`}
                      className={`pilot-tile__lap pilot-tile__lap--${lapState}`}
                    >
                      <span className="pilot-tile__lap-index">{lap.label}</span>
                      <span className={lapTimeClass}>{lap.timeDisplay}</span>
                    </div>
                  );
                })
              ) : (
                <div className="pilot-tile__lap pilot-tile__lap--pending">
                  <span className="pilot-tile__lap-index pilot-tile__lap-index--empty">1</span>
                  <span className="pilot-tile__lap-time pilot-tile__lap-time--placeholder">
                    Waiting...
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// The grid as a mountable widget.
//
// Takes its feed from the page's shared <RaceDataProvider> and its options from props --
// never from the URL, because on a composite page one query string is shared by every
// widget mounted on it.
export default function PilotGridWidget({
  maxPilots = 6,
  // Pins a layout. Left null, one is chosen from the pilot count -- fine for a preview,
  // wrong for a live scene, whose video transform is fixed: a grid that silently switched
  // because only four pilots turned up would misalign against the video. The customiser
  // always writes an explicit `grid` into the URL it hands over.
  grid = null,
  // Frequency order, and DO NOT flip this default back.
  //
  // The grid is composited over a multiplexed video wall whose cell layout is fixed by the
  // receivers: tile 1 sits over the feed from the first receiver, tile 2 over the second,
  // and so on. Ordering the tiles by anything that moves during a race -- position, most
  // obviously -- slides every name off the pilot it belongs to the moment somebody
  // overtakes. This is the one graphic where a "smarter" order is a fault, not a feature.
  // "position" (race position, `orderEntriesByRanking`) is there for a scene that wants it.
  ordering = "manual",
  showTeamLogo = true,
  showTeamName = true,
  showHeadshot = true,
  showHeroHeadshot = true,
  showSparkline = true,
  showSectorHeat = true,
  showChannel = false,
  // Movement on the event board in the heat being flown, after the name. See placesChip.
  showPlaces = true,
  // The "DELTA TIMES" and "LAP TIMES" pills over the two lists. The "LAP 3" counter is
  // separate (`lapCounterMode`) and unaffected.
  showHeadings = true,
  pilotNameMode = DEFAULT_PILOT_NAME_MODE,
  lapCounterMode = "total",
  lapHistory = 3,
  // Leave room above the grid for a session ribbon sharing the canvas. Off by default:
  // a slot mounting the grid alone has no ribbon, so nothing to reserve.
  reserveHeader = false,
  // Draws the event's logo (`event.logo`) in each cell a heat leaves empty -- a five-pilot
  // heat on the six-cell grid. Off, or with no logo, those cells stay bare.
  markEmptyCells = false,
  className = "",
}) {
  const { data, frequencyOrder, videoSlots, mediaBase } = useRace();
  const normalized = data?.normalized;
  const derived = normalized?.derived || {};
  const emptyCellMark = markEmptyCells ? normalized?.event?.logo || null : null;
  const rankingMode = normalized?.standings?.rankingMode || "consecutive";
  const scoringLaps = normalized?.standings?.scoringLaps ?? 3;
  const lapHistoryCount = lapHistory;
  const sectorBoard = useMemo(
    () => derived?.sectorBoard || { sectorCount: 0, byPilot: {} },
    [derived?.sectorBoard],
  );
  const entries = useMemo(() => {
    const totalsByPilot = normalized?.totalsByPilot || {};
    if (
      !normalized?.pilots?.length &&
      Object.keys(totalsByPilot).length === 0
    ) {
      return Array.from({ length: maxPilots }).map((_, idx) => ({
        id: `placeholder-${idx}`,
        position: null,
        name: PLACEHOLDER_NAME,
        code: null,
        nickname: null,
        headshotId: null,
        teamColor: "#475569",
        teamId: null,
        teamName: null,
        videoFrequency: null,
        laps: [],
        sparkLaps: [],
        sectorCount: 0,
        displaySectors: [],
        currentLapIdx: null,
        lapProgress: null,
        sectors: [],
        lapsCount: 0,
        totalTimeMs: null,
        bestLapMs: null,
        finish: null,
        callouts: [],
        isPlaceholder: true,
      }));
    }
    const pilotMap = new Map(
      (normalized.pilots || []).map((p) => [String(p.id), p]),
    );
    const lapsByPilot = {};
    const calloutsByPilot = normalized?.derived?.calloutsByPilot || {};

    (normalized.laps || []).forEach((lap) => {
      const pid = String(lap.pilotId);
      lapsByPilot[pid] = lapsByPilot[pid] || [];
      lapsByPilot[pid].push(lap);
    });

    const pilotIds = new Set([
      ...Object.keys(totalsByPilot),
      ...Array.from(pilotMap.keys()),
    ]);

    const mapped = Array.from(pilotIds).map((pilotId) => {
      const totals = totalsByPilot[pilotId] || {};
      const pilot = pilotMap.get(pilotId) || {};
      const display = pilot.display || {};
      const displayName = display.name || pilot.name || "";
      const videoFrequency = Number(
        pilot.videoFrequency ?? pilot.VideoFrequency,
      );
      const laps = (lapsByPilot[pilotId] || []).slice();
      const board = sectorBoard?.byPilot?.[pilotId] || null;
      const lapTiles = laps.map((lap) => {
        const lapNumber = lap.lapNumber || lap.idx || lap.lapIdx;
        const label = lapNumber ? String(lapNumber) : "Lap";
        const timeDisplay =
          typeof lap.lapTimeMs === "number"
            ? lap.lapTimeDisplay || formatMs(lap.lapTimeMs) || "-"
            : "-";
        return {
          label,
          timeDisplay,
          status: lap.status,
          struck: lap.struck === true,
          lapTimeMs: lap.lapTimeMs ?? null,
          pending: typeof lap.lapTimeMs !== "number",
          sectors: lap.sectors || [],
        };
      });
      // The list length is the operator's choice; the trend graph keeps its own fixed
      // window so shortening the list does not quietly shrink the sparkline too.
      const recent = lapTiles.slice(-lapHistoryCount);
      const sparkRecent = lapTiles.slice(-SPARKLINE_WINDOW);

      return {
        id: pilotId,
        // The place in the race as timed: the track position, 1st being whoever has got
        // furthest round by the timing, or in a judged race the judged position. Not a
        // ranking in a lap-only heat, where pilots launch when they choose -- the delta rows
        // and the standings say who is winning. Null until the pilot's first timing point.
        position: derived?.positionByPilot?.[pilotId]?.racePosition ?? null,
        name: displayName.toUpperCase(),
        code: (display.code || pilot.code || "").toUpperCase() || null,
        nickname: (display.nickname || pilot.nickname || "").toUpperCase() || null,
        headshotId: display.headshotId || pilot.headshotId || null,
        teamColor: pilot.teamColor || pilot.color || "#7f5af0",
        teamId: pilot.teamId || null,
        teamName: pilot.teamName || pilot.team || null,
        videoFrequency: Number.isFinite(videoFrequency) ? videoFrequency : null,
        laps: recent,
        sparkLaps: sparkRecent,
        // Both come straight from `derived.sectorBoard`: one row per sector, each
        // holding the freshest time for that sector, with the sector the pilot is
        // currently flying left null so it renders "-".
        lapProgress: derived?.lapProgressByPilot?.[pilotId] || null,
        // Not yet on a timed run -- still on the grid, or (qualifying) holding for clear
        // air. The lap counter must not claim "lap 1" while this is true.
        awaitingStart: derived?.positionByPilot?.[pilotId]?.awaitingStart === true,
        sectorCount: sectorBoard?.sectorCount || 0,
        displaySectors: board?.sectors || [],
        latestSectorIdx: board?.latestSectorIdx ?? null,
        currentLapIdx: board?.currentLapIdx ?? null,
        sectors: board?.sectors || [],
        lapsCount: totals.laps ?? 0,
        totalTimeMs: totals.totalTimeMs ?? null,
        bestLapMs: totals.bestLapMs ?? null,
        finish: derived?.finishByPilot?.[pilotId] ?? null,
        // A judged race's penalties on this pilot, as the server applied them; null for none.
        adjustments: derived?.adjustmentsByPilot?.[pilotId] ?? null,
        callouts: calloutsByPilot[pilotId] || [],
        isPlaceholder: false,
      };
    });

    const gapsByPilot = derived?.gapsByPilot || {};
    const pilotDelta = derived?.pilotDelta || {};
    const pilotBestConsecutive = derived?.pilotBestConsecutive || {};
    // The live board, keyed for lookup. The window delta on a tile is the pilot's standing
    // on THAT board, not a figure scoped to this race: the timing tower can sit beside the
    // grid in a 4-pilot scene, and two numbers under the same label that disagree are worse
    // than one number that sits still.
    const boardByPilot = new Map(
      (derived?.liveBoard?.rows || []).map((row) => [String(row.pilotId), row])
    );
    const underReview = new Set(derived?.underReview || []);

    // One delta per pilot, at the session's scoring window, all of it computed
    // server-side. There is no lap count to pick, so the delta row and the "TO PB" row
    // cannot end up quoting different metrics at each other.

    // Race-scoped counterparts of the window delta stay published on the entry: "TO PB"
    // is deliberately this race against the pilot's own best, which is what keeps a tile
    // live while the standing above it holds steady.
    return mapped.map((entry) => {
      const boardRow = boardByPilot.get(String(entry.id));
      return {
        ...entry,
        gapAheadDisplay: gapsByPilot[entry.id]?.ahead?.display ?? null,
        leaderGapDisplay: gapsByPilot[entry.id]?.leader?.display ?? null,
        eventConsecDeltaMs: boardRow?.deltaMs ?? null,
        eventConsecStatus: boardRow?.status ?? null,
        raceConsecDeltaMs: pilotDelta[entry.id]?.consecDeltaMs ?? null,
        latestConsecDeltaMs: pilotDelta[entry.id]?.latestConsecDeltaMs ?? null,
        latestConsecStatus: pilotDelta[entry.id]?.latestConsecStatus ?? null,
        bestConsecMs: pilotBestConsecutive[entry.id]?.bestConsecMs ?? null,
        pbDeltaMs: pilotDelta[entry.id]?.pbDeltaMs ?? null,
        pbStatus: pilotDelta[entry.id]?.pbStatus ?? null,
        placesGained: boardRow?.placesGained ?? null,
        enteredBoard: Boolean(boardRow?.enteredBoard),
        // Only for a pilot who holds a place on merit: the rest of the board is ordered by
        // tiebreaks among pilots with no qualifying figure, which is no standing to quote.
        boardPlace: boardRow?.achieved ? boardRow.position : null,
        // A flag raised against the pilot waits on the head judge. See ReviewFlag.
        underReview: underReview.has(String(entry.id)),
      };
    });
  }, [normalized, derived, maxPilots, lapHistoryCount]);

  // Ranked on the badge's `position`, so a tile is ranked exactly when its badge shows one.
  const orderedEntries = useMemo(
    () =>
      ordering === "position"
        ? orderEntriesByRanking(entries, { frequencyOrder })
        : orderEntriesByFrequencyOrder(frequencyOrder, entries),
    [ordering, frequencyOrder, entries],
  );

  const liveEntryCount = orderedEntries.filter((entry) => !entry.isPlaceholder).length;
  const gridKey = grid || autoGridKey(liveEntryCount || maxPilots);
  const layout = GRID_LAYOUTS[gridKey] || GRID_LAYOUTS[DEFAULT_GRID];
  // The grid has a fixed number of cells, so never render more tiles than it can hold.
  const cellCount = Math.min(maxPilots, layout.cells);
  // Once the operator has assigned the wall's slots, each cell holds the pilot on its
  // slot's channel or nobody. Packing in receiver order instead slid every later tile off
  // its video when one channel went missing mid-event. Pilots on an unslotted channel have
  // no video under this grid, so they are left off rather than dropped into a gap.
  const useSlots =
    ordering !== "position" && liveEntryCount > 0 && videoSlots.some((freq) => freq !== null);
  // One entry per cell, null where nobody sits. Unslotted, the pilots pack into the first
  // cells and the trailing ones are only drawn when there is a mark to put in them.
  const cells = useSlots
    ? layout.slots.slice(0, cellCount).map((slot) => {
        const freq = videoSlots[slot - 1];
        return orderedEntries.find((entry) => freq !== null && entry.videoFrequency === freq) || null;
      })
    : Array.from(
        { length: emptyCellMark ? cellCount : Math.min(cellCount, orderedEntries.length) },
        (unused, idx) => orderedEntries[idx] || null,
      );

  return (
    <div
      className={`overlay-widget overlay-widget--pilot-grid pilot-grid pilot-grid--${gridKey} ${className}`.trim()}
      style={reserveHeader ? { "--header-height": "162px" } : undefined}
    >
      <div className="pilot-grid__body">
        <div className="pilot-grid__tiles">
          {/* An empty cell gets the event's mark rather than a hole in the grid. The tile
              keeps its border so the grid still reads as a grid; the mark is small and
              faded so the cell reads as "nobody here", not as a tile competing with the
              pilots beside it. */}
          {cells.map((entry, idx) =>
            entry === null ? (
              <div key={`empty-${idx}`} className="pilot-tile pilot-tile--empty" aria-hidden="true">
                {emptyCellMark && <img className="pilot-tile__mark" src={`${mediaBase}${emptyCellMark.src}`} alt="" />}
              </div>
            ) : (
              <PilotTile
                key={entry.id}
                entry={entry}
                mediaBase={mediaBase}
                showTeamLogo={showTeamLogo}
                showTeamName={showTeamName}
                pilotNameMode={pilotNameMode}
                showHeadshot={showHeadshot}
                showHeroHeadshot={showHeroHeadshot}
                showSparkline={showSparkline}
                showSectorHeat={showSectorHeat}
                rankingMode={rankingMode}
                scoringLaps={scoringLaps}
                showChannel={showChannel}
                showPlaces={showPlaces}
                showHeadings={showHeadings}
                lapCounterMode={lapCounterMode}
              />
            ),
          )}
        </div>
        {/* Reserved space beside (2x2) or below (3x2) the grid. Empty for now; the
            video behind it is blank in both layouts, so it costs nothing to hold. */}
        <div className="pilot-grid__panel" />
      </div>
    </div>
  );
}

// The tile options a URL can carry, as [prop, query key]. `paramsToProps` reads them and
// `tileSearchParams` writes them, so a key is named once and the reader and the writer
// cannot drift apart.
const TILE_PARAMS = [
  ["ordering", "ordering"],
  ["pilotNameMode", "pilotname"],
  ["showTeamLogo", "teamlogo"],
  ["showTeamName", "team"],
  ["showHeadshot", "headshot"],
  ["showHeroHeadshot", "hero"],
  ["showSparkline", "spark"],
  ["showSectorHeat", "sector"],
  ["showChannel", "channel"],
  ["showPlaces", "places"],
  ["showHeadings", "headings"],
  ["lapCounterMode", "lapcount"],
  ["lapHistory", "laphistory"],
];

// Map a query string to this widget's props, for the standalone wrappers and the two
// pilot-grid scenes.
//
// `defaults` is what a missing parameter means. The solo route passes none, so it gets the
// widget's own defaults; a scene passes its setup (see pilotGridScenes.js), so a URL with
// no parameters shows the scene exactly as written and each parameter overrides one option.
export function paramsToProps(params, defaults = {}) {
  const limit = getNumberParam(params, "limit");
  const lapHistory = getNumberParam(params, "laphistory");
  const gridParam = params.get("grid");
  const orderingParam = params.get("ordering");
  const lapCountParam = params.get("lapcount");
  const pilotNameParam = params.get("pilotname");
  const bool = (key, prop, fallback) => getBoolParam(params, key, defaults[prop] ?? fallback);

  return {
    maxPilots: Number.isFinite(limit) && limit > 0 ? limit : 6,
    grid: gridParam && GRID_LAYOUTS[gridParam] ? gridParam : null,
    // Anything that is not an explicit ordering is frequency order. Written this way round
    // deliberately: the opposite (`=== "manual" ? "manual" : "position"`) puts every URL
    // WITHOUT the parameter into position order, and the tiles come adrift from the video
    // wall. An operator has to ask for position order; they cannot fall into it.
    // Matches PaceCardsWidget, the other graphic keyed to the receivers.
    ordering:
      orderingParam === "position" || orderingParam === "manual"
        ? orderingParam
        : defaults.ordering ?? "manual",
    showTeamLogo: bool("teamlogo", "showTeamLogo", true),
    showTeamName: bool("team", "showTeamName", true),
    showHeadshot: bool("headshot", "showHeadshot", true),
    showHeroHeadshot: bool("hero", "showHeroHeadshot", true),
    showSparkline: bool("spark", "showSparkline", true),
    showSectorHeat: bool("sector", "showSectorHeat", true),
    showChannel: bool("channel", "showChannel", false),
    showPlaces: bool("places", "showPlaces", true),
    showHeadings: bool("headings", "showHeadings", true),
    // `off` is a mode HERE and nowhere else: on a tile this select is the only control
    // over the name, so hiding has to live in it. See lib/pilotName.js.
    pilotNameMode:
      pilotNameParam === "off" || PILOT_NAME_MODES.includes(pilotNameParam)
        ? pilotNameParam
        : defaults.pilotNameMode ?? DEFAULT_PILOT_NAME_MODE,
    lapCounterMode: ["off", "lap", "total", "completed"].includes(lapCountParam)
      ? lapCountParam
      : defaults.lapCounterMode ?? "total",
    lapHistory:
      Number.isFinite(lapHistory) && lapHistory > 0 ? lapHistory : defaults.lapHistory ?? 3,
  };
}

// The inverse of `paramsToProps`: the query parameters for a set of tile options, written
// only where an option differs from `defaults`. The Overlays page builds its copied URLs
// with this, against the same scene defaults the page reads them with, so a scene left as
// set up copies as a bare URL.
export function tileSearchParams(options, defaults = {}, params = new URLSearchParams()) {
  for (const [prop, key] of TILE_PARAMS) {
    const value = options[prop];
    if (value === undefined || value === defaults[prop]) continue;
    params.set(key, typeof value === "boolean" ? (value ? "1" : "0") : String(value));
  }
  return params;
}

