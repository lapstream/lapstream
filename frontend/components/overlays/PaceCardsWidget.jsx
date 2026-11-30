import { useMemo } from "react";
import { TeamLogoAvatar, HeadshotAvatar } from "@/components/OverlayMedia";
import { displayPosition } from "@/lib/raceUtils";
import { formatMs } from "@/lib/timeUtils";
import { getBoolParam, getNumberParam } from "@/lib/overlayParams";
import { formatFrequencyLabel } from "@/lib/frequencyCatalog";
import {
  formatDeltaMs,
  orderEntriesByFrequencyOrder,
  orderEntriesByRanking,
  SECTOR_PILL_LIMIT,
  sectorDisplay,
} from "@/lib/overlayUtils";
import { readableAccent } from "@/lib/overlayColor";
import { DEFAULT_PILOT_NAME_MODE, PLACEHOLDER_NAME, pilotDisplayName, resolvePilotNameMode } from "@/lib/pilotName";
import { placesChip, scoringLabel, selectBoard } from "./eventBoardData";
import { useRace } from "./RaceDataProvider";

// Tone for the "TO PB" cell, from the status the server assigned it.
//
// Only an improvement is coloured. Being slower than your own best is the normal state of
// affairs for most of a race, and painting it as a fault would put a warning colour on
// most of the field most of the time -- which trains a viewer to ignore the colour by the
// second heat.
function pbTone(pbStatus, pbDeltaMs) {
  if (!Number.isFinite(pbDeltaMs)) return "empty";
  return pbStatus === "personal-best" ? "best" : "regular";
}

// One cell of the sector strip: its label on its tone's rule, over its time unless the strip
// is compact (past SECTOR_PILL_LIMIT sectors), where only the freshest split's cell has one.
function SectorCell({ sector, showTime, latest = false }) {
  const { tone, timeDisplay } = sectorDisplay(sector);
  const modifiers = `${latest ? " pace-card-sector--latest" : ""}${sector.isCurrent ? " pace-card-sector--current" : ""}`;
  return (
    <div className={`pace-card-sector pace-card-sector--${tone}${modifiers}`}>
      <div>{`S${sector.idx}`}</div>
      {showTime &&
        (timeDisplay ? (
          <div className="pace-card-sector__time">{timeDisplay}</div>
        ) : (
          <div className="pace-card-sector__time pace-card-sector__time--placeholder">-</div>
        ))}
    </div>
  );
}

// One pilot's card: who they are, the three figures, and their sector strip.
function PilotCard({
  entry,
  mediaBase,
  scoreLabel,
  showTeamLogo,
  showHeadshot,
  showPilotName,
  showTeamName,
  showChannel,
  showPlaces,
  showHero,
}) {
  const compact = entry.sectors.length > SECTOR_PILL_LIMIT;
  const latest = compact ? entry.sectors.find((sector) => sector.idx === entry.latestSectorIdx) : null;
  // Through readableAccent for the same reason the track bar is: a colour is drawn here
  // as a border on a dark card, and two of the channel band colours (BLUE #0000FF and
  // DARK_VIOLET #7F00FF) sit below its luminance floor, as do plenty of real team
  // colours. Anything already bright is returned untouched, so the field mostly looks
  // exactly as its teams defined it.
  const borderColor = readableAccent(entry.teamColor || "#f97316");
  const channelLabel = formatFrequencyLabel(entry.videoFrequency);
  const places = showPlaces ? placesChip(entry) : null;

  // Three figures, equal weight.
  //
  // They are deliberately sourced from three DIFFERENT scopes so that they do not go blank
  // together. The first version of this card took the middle cell from the pilot's best
  // window THIS RACE, which shares its precondition with "TO PB" -- both need a completed
  // window in the current heat -- so a pilot one lap into a heat showed two dashes despite
  // having flown all day, while the timing tower beside it printed their 58.388.
  //
  //   LAST LAP   this race, present from their first crossing
  //   <metric>   all event: their personal best, and what the tower ranks them on
  //   TO PB      the comparison between the two, and the only one that can be missing
  const metrics = [
    { key: "last", label: "LAST LAP", value: entry.lastLapDisplay, tone: "regular" },
    {
      key: "best",
      label: scoreLabel,
      value: entry.scoreDisplay,
      tone: "regular",
    },
    {
      key: "pb",
      label: "TO PB",
      value: entry.pbDeltaDisplay,
      tone: pbTone(entry.pbStatus, entry.pbDeltaMs),
    },
  ];

  return (
    // The slot is the flex item and the size container. The card inside it clips its own
    // corners, so the hero cutout -- which is meant to stand OUT of the card -- has to be
    // its sibling rather than its child, and the slot is what the two share.
    <div className={`pace-card-slot${showHero ? " pace-card-slot--hero" : ""}`}>
      {showHero && (
        <div className="pace-card__hero" aria-hidden="true">
          <img
            src={`${mediaBase}/media/headshot?id=${entry.headshotId || entry.id}`}
            alt=""
            onError={(e) => {
              e.target.style.display = "none";
            }}
          />
        </div>
      )}
      <div className="pace-card" style={{ "--pace-card-accent": borderColor }}>
        <div className="pace-card__header">
          <div className="pace-card__position">
            {displayPosition(entry.position, entry.hasProgress)}
          </div>
          <div className="pace-card__identity">
            <div className="pace-card__avatars">
              {/* The small circle is the same face as the hero, so it gives way to it. */}
              {showHeadshot && !showHero && (
                <HeadshotAvatar
                  mediaBase={mediaBase}
                  pilotId={entry.id}
                  headshotId={entry.headshotId}
                  name={entry.name}
                  teamColor={entry.teamColor}
                  size={28}
                  className="pace-card-avatar"
                />
              )}
              {showTeamLogo && (
                <TeamLogoAvatar
                  mediaBase={mediaBase}
                  teamId={entry.teamId}
                  teamName={entry.teamName}
                  size={28}
                  className="pace-card-logo"
                />
              )}
            </div>
            <div className="pace-card__meta">
              {(showPilotName || places) && (
                <div className="pace-card__name-row">
                  {showPilotName && (
                    <div className="overlay-truncate pace-card__name">{entry.name}</div>
                  )}
                  {places && (
                    <div
                      className={`pace-card__places pace-card__places--${places.direction}`}
                    >
                      {places.display}
                    </div>
                  )}
                </div>
              )}
              {showTeamName && entry.teamName && (
                <div className="pace-card__team">{entry.teamName}</div>
              )}
              {showChannel && <div className="pace-card__team">{`CH ${channelLabel}`}</div>}
            </div>
          </div>
        </div>

        <div className="pace-card__metrics">
          {metrics.map((metric) => (
            <div key={metric.key} className={`pace-card-metric pace-card-metric--${metric.tone}`}>
              <div className="overlay-eyebrow pace-card-metric__label">{metric.label}</div>
              <div className="pace-card-metric__value">{metric.value}</div>
            </div>
          ))}
        </div>

        <div className={`pace-card__sectors${compact ? " pace-card__sectors--compact" : ""}`}>
          {entry.sectors.map((sector) => (
            <SectorCell key={sector.idx} sector={sector} showTime={!compact} />
          ))}
          {latest && <SectorCell sector={latest} showTime latest />}
        </div>
      </div>
    </div>
  );
}

// One card per pilot in the heat: where they are in THIS RACE, how they are flying against
// their own benchmark, and their sector splits.
//
// Every figure is scoped to the pilot rather than to the field, which is what makes the
// card readable at a club event. It used to be a gap to whoever topped the event
// leaderboard, and outside an F1-tight field that is routinely thirty or forty seconds --
// a number too large to mean anything and too wide to sit in the space it was given.
// Against a pilot's own best the same figure is tenths, and it says something about the
// lap that was just flown.
//
//  - Position is the pilot grid's badge: `positionByPilot.racePosition`, the place as
//    timed at the last timing point (judged, in a judged race). The two graphics share a scene and
//    must not disagree about who is third.
//  - "TO PB" is the grid's row of the same name, `pilotDelta.pbDeltaMs` -- this race's best
//    window against the pilot's own best all event.
//  - The movement chip is the one deliberately event-scoped figure on the card, and is
//    labelled by its arrow rather than by a number that could be confused for a place.
//    See placesChip.
//
// Nothing here calculates -- see AGENTS.md. Positions, deltas, statuses and movement are
// all read from what the server published; this file selects and formats them.
//
// Takes its feed from the page's shared <RaceDataProvider> and its options from props --
// never from the URL, because on a composite page one query string is shared by every
// widget mounted on it.
export default function PaceCardsWidget({
  maxPilots = 4,
  ordering = "manual",
  showTeamLogo = true,
  showHeadshot = true,
  showPilotName = true,
  // "full" | "nickname" | "code": which name the card carries. See lib/pilotName.js.
  pilotName = DEFAULT_PILOT_NAME_MODE,
  showTeamName = true,
  showChannel = false,
  showPlaces = true,
  // The pilot grid's large cutout, standing on each card's header with the head rising
  // into the space above the row. The widget grows upward to hold it. Off by default: it
  // needs that space, which a scene slot may not have.
  showHero = false,
  className = "",
}) {
  const { data, frequencyOrder, mediaBase } = useRace();
  const normalized = data?.normalized;
  const derived = normalized?.derived || {};
  const scoringLaps = normalized?.standings?.scoringLaps ?? 3;
  const rankingMode = normalized?.standings?.rankingMode || "consecutive";
  // "BEST 2 LAP" / "BEST TOTAL", through the shared helper so this card, the timing
  // tower and the pilot grid all name the session's scoring metric identically.
  const scoreLabel = `BEST ${scoringLabel(rankingMode, scoringLaps)}`;

  // Read for the movement chip alone. The card's own figures are race-scoped; this is the
  // board they are moving on, the one the race counts towards.
  const liveBoard = selectBoard(normalized);
  const rankingByPilot = useMemo(
    () => new Map((liveBoard?.rows || []).map((row) => [String(row.pilotId), row])),
    [liveBoard]
  );

  const entries = useMemo(() => {
    if (!normalized?.pilots?.length || !normalized?.totalsByPilot) {
      return Array.from({ length: maxPilots }).map((_, idx) => ({
        id: `placeholder-${idx}`,
        position: null,
        name: PLACEHOLDER_NAME,
        headshotId: null,
        teamColor: "#475569",
        teamId: null,
        teamName: null,
        videoFrequency: null,
        sectors: [],
        lastLapDisplay: "-",
        scoreDisplay: "-",
        pbDeltaMs: null,
        pbDeltaDisplay: "-",
        pbStatus: null,
        placesGained: null,
        enteredBoard: false,
        hasProgress: false,
        isPlaceholder: true,
      }));
    }
    const pilotMap = new Map(normalized.pilots.map((p) => [String(p.id), p]));
    const sectorBoard = derived?.sectorBoard || { sectorCount: 0, byPilot: {} };
    const lastLapsByPilot = normalized.lastLapsByPilot || {};
    const pilotDelta = derived?.pilotDelta || {};
    const positionByPilot = derived?.positionByPilot || {};

    return Object.keys(normalized.totalsByPilot || {}).map((pilotId) => {
      const pilot = pilotMap.get(pilotId) || {};
      const display = pilot.display || {};
      const videoFrequency = Number(pilot.videoFrequency ?? pilot.VideoFrequency);
      const displayName = pilotDisplayName(
        {
          name: display.name || pilot.name,
          nickname: display.nickname || pilot.nickname,
          code: display.code || pilot.code,
        },
        pilotName
      );
      // The strip renders the server's sector board: the freshest time per sector, with
      // "-" for the one being flown.
      const displaySectors = sectorBoard.byPilot?.[pilotId]?.sectors || [];
      const marker = positionByPilot[pilotId] || null;
      const board = rankingByPilot.get(pilotId) || null;
      const pbDeltaMs = pilotDelta[pilotId]?.pbDeltaMs;

      return {
        id: pilotId,
        // Place in THIS RACE as timed, from the same field the pilot grid's badge reads so
        // the two cannot put a pilot in two different places on one screen. Null until
        // the pilot's first timing point, and the card shows "-" until then, as the badge does.
        position: marker?.racePosition ?? null,
        hasProgress: Number.isFinite(marker?.racePosition),
        // The one event-scoped figure here: movement on the leaderboard, drops included.
        placesGained: Number.isFinite(board?.placesGained) ? board.placesGained : null,
        // Arrived on the board this heat, so there is no number to show -- see placesChip.
        enteredBoard: Boolean(board?.enteredBoard),
        name: displayName.toUpperCase(),
        headshotId: display.headshotId || pilot.headshotId || null,
        teamColor: pilot.teamColor || pilot.color || "#f97316",
        teamId: pilot.teamId || null,
        teamName: pilot.teamName || pilot.team || null,
        videoFrequency: Number.isFinite(videoFrequency) ? videoFrequency : null,
        sectors: displaySectors,
        latestSectorIdx: sectorBoard.byPilot?.[pilotId]?.latestSectorIdx ?? null,
        lastLapDisplay: formatMs(lastLapsByPilot[pilotId]?.lapTimeMs) || "-",
        // Their best window ALL EVENT -- their personal best, and the figure "TO PB"
        // below is measured against. Taken as the server's own formatted string so this
        // card and the timing tower print the same characters for the same pilot.
        scoreDisplay: board?.achieved ? board.scoringDisplay || "-" : "-",
        pbDeltaMs: Number.isFinite(pbDeltaMs) ? pbDeltaMs : null,
        pbDeltaDisplay: Number.isFinite(pbDeltaMs) ? formatDeltaMs(pbDeltaMs) : "-",
        pbStatus: pilotDelta[pilotId]?.pbStatus ?? null,
        isPlaceholder: false,
      };
    });
  }, [normalized, rankingByPilot, derived, maxPilots, pilotName]);

  const orderedEntries = useMemo(
    () =>
      ordering === "position"
        ? orderEntriesByRanking(entries, { frequencyOrder })
        : orderEntriesByFrequencyOrder(frequencyOrder, entries),
    [ordering, frequencyOrder, entries]
  );

  return (
    <div className={`overlay-widget overlay-widget--pace-cards ${className}`.trim()}>
      <div className={`pace-cards${showHero ? " pace-cards--hero" : ""}`}>
        {orderedEntries.slice(0, maxPilots).map((entry) => (
          <PilotCard
            key={entry.id}
            entry={entry}
            mediaBase={mediaBase}
            scoreLabel={scoreLabel}
            showTeamLogo={showTeamLogo}
            showHeadshot={showHeadshot}
            showPilotName={showPilotName}
            showTeamName={showTeamName}
            showChannel={showChannel}
            showPlaces={showPlaces}
            showHero={showHero}
          />
        ))}
      </div>
    </div>
  );
}

// Map a query string to this widget's props, for /overlay/solo.
export function paramsToProps(params) {
  const limit = getNumberParam(params, "limit");
  const ordering = params.get("ordering");
  return {
    maxPilots: Number.isFinite(limit) && limit > 0 ? limit : 4,
    ordering: ordering === "position" ? "position" : "manual",
    showTeamLogo: getBoolParam(params, "teamlogo", true),
    showHeadshot: getBoolParam(params, "headshot", true),
    showPilotName: getBoolParam(params, "name", true),
    pilotName: resolvePilotNameMode(params.get("pilotname")),
    showTeamName: getBoolParam(params, "team", true),
    showChannel: getBoolParam(params, "channel", false),
    showPlaces: getBoolParam(params, "places", true),
    // The same key the pilot grid uses for its cutout.
    showHero: getBoolParam(params, "hero", false),
  };
}
