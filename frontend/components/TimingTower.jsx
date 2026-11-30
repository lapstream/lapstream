import { motion, AnimatePresence } from "framer-motion";
import { useEffect, useRef, useMemo } from "react";
import { HeadshotAvatar, TeamLogoAvatar, HEADSHOT_SIZE, LOGO_IMG_SIZE } from "./OverlayMedia";
import { displayPosition } from "@/lib/raceUtils";
import { DEFAULT_PILOT_NAME_MODE, pilotDisplayName } from "@/lib/pilotName";
import { placesChip } from "@/components/overlays/eventBoardData";
import ReviewFlag from "@/components/overlays/ReviewFlag";

// Render timing tower rows with optional columns and animated position changes; expects driver entries to include position/lap metadata.
export default function TimingTower({
  drivers,
  scoreTimeLabel,
  // Media origin and the team colour map arrive as props rather than being fetched here.
  // This is a presentational component and may be mounted several times on one canvas, so
  // fetching its own would ask the server for the same team list once per instance -- and
  // two maps fetched moments apart can disagree across a team edit, which shows as one
  // team wearing two colours in one scene. `RaceDataProvider` owns both.
  mediaBase = "",
  teamColors = {},
  // Column toggles are props only. This component is mounted more than once on a
  // composite page, where every instance shares one query string -- a widget reading
  // `?gap=0` for itself would silently answer for its neighbours too. Whichever page
  // mounts it maps URL params to these props.
  showColor = true,
  showTeamLogo = true,
  showCode = true,
  showName = true,
  // Which of the pilot's names the name column carries. Separate from `showName`, which
  // says whether the column exists at all: the two questions are asked by different
  // people -- a scene decides it has room for a name, and then which one fits. The short
  // code has a column of its own and is NOT this, so a tower can show both.
  pilotName = DEFAULT_PILOT_NAME_MODE,
  showHeadshot = true,
  showGapAhead = true,
  showGap = true,
  showScoreTime = true,
  // The "▲4" / "▼2" / "NEW" chip after the name: how the last heat moved each pilot on
  // this board. Held until the next heat starts, then measuring that one -- see placesChip.
  showPlaces = true,
  ordering,
}) {
  const sorted = [...drivers].sort((a, b) => {
    const aOrder = Number.isFinite(a.orderIndex) ? a.orderIndex : null;
    const bOrder = Number.isFinite(b.orderIndex) ? b.orderIndex : null;
    if (ordering === "manual") {
      if (aOrder !== null && bOrder !== null && aOrder !== bOrder) return aOrder - bOrder;
      if (aOrder !== null && bOrder === null) return -1;
      if (aOrder === null && bOrder !== null) return 1;
    }

    const aHasProgress = a.hasProgress || (a.laps ?? 0) > 0;
    const bHasProgress = b.hasProgress || (b.laps ?? 0) > 0;
    const aPos = aHasProgress && Number.isFinite(a.position) ? a.position : null;
    const bPos = bHasProgress && Number.isFinite(b.position) ? b.position : null;
    if (aPos !== null && bPos !== null && aPos !== bPos) return aPos - bPos;
    if (aPos !== null) return -1;
    if (bPos !== null) return 1;

    if (aOrder !== null && bOrder !== null && aOrder !== bOrder) return aOrder - bOrder;
    if (aOrder !== null && bOrder === null) return -1;
    if (aOrder === null && bOrder !== null) return 1;

    const aNick = (a.name || "").toUpperCase();
    const bNick = (b.name || "").toUpperCase();
    if (aNick && bNick && aNick !== bNick) return aNick.localeCompare(bNick);
    return String(a.id).localeCompare(String(b.id));
  });

  // Track position changes to trigger flash classes
  const prevPositionsRef = useRef({});
  const flaggedDrivers = useMemo(() => {
    return sorted.map((d, idx) => {
      const racePosition = Number.isFinite(d.position)
        ? d.position
        : Number.isFinite(d.orderIndex)
        ? d.orderIndex + 1
        : idx + 1;
      const prevPos = prevPositionsRef.current[d.id];
      const justOvertook = d.hasProgress && prevPos !== undefined && racePosition < prevPos;
      const justLostPlace = d.hasProgress && prevPos !== undefined && racePosition > prevPos;
      return { ...d, racePosition, justOvertook, justLostPlace };
    });
  }, [sorted]);

  useEffect(() => {
    const nextMap = {};
    flaggedDrivers.forEach((d) => {
      nextMap[d.id] = d.racePosition;
    });
    prevPositionsRef.current = nextMap;
  }, [flaggedDrivers]);

  // Build columns dynamically. The tower fills the box it is given rather than sizing
  // itself, so one column has to absorb the slack -- name is the only cell whose content
  // has no intrinsic size, so it flexes and the rest stay at their fixed widths. With
  // name switched off an empty spacer takes the role, keeping the metric columns pinned
  // to the right edge instead of leaving a ragged gap after the last one.
  //
  // The fixed tracks are CUSTOM PROPERTIES with the figures below as their fallbacks, so
  // the numbers here are still the tower's own defaults and nothing changes for an
  // existing mount. What they buy is a scene that has less width than the tower would
  // like: the four-pilot grid gives it a 288px rail beside the tiles, and at the default
  // tracks that leaves the flexible name column about 50px -- every callsign clipped to
  // three letters. Narrowing the metric columns from the SCENE hands that width back to
  // the names, without a second set of column toggles that would have to be kept in step
  // with these.
  //
  // The logo and headshot tracks are deliberately not variable: they are image sizes,
  // shared with every other overlay that draws the same avatars, and a scene that wants
  // them smaller wants them switched off.
  const FLEX_COL = "minmax(0, 1fr)";
  const columns = [
    { key: "pos", size: "var(--timing-column-position, 30px)", label: "" },
    showColor && { key: "color", size: "var(--timing-column-color, 16px)", label: "" },
    showTeamLogo && { key: "logo", size: `${LOGO_IMG_SIZE}px`, label: "" },
    showHeadshot && { key: "headshot", size: `${HEADSHOT_SIZE}px`, label: "" },
    showCode && { key: "code", size: "var(--timing-column-code, 40px)", label: "" },
    showName
      ? { key: "name", size: FLEX_COL, label: "" }
      : { key: "spacer", size: FLEX_COL, label: "" },
    showGapAhead && { key: "gapAhead", size: "var(--timing-column-metric, 60px)", label: "GAP" },
    showGap && { key: "gap", size: "var(--timing-column-metric, 60px)", label: "TO P1" },
    showScoreTime && {
      key: "scoreTime",
      size: "var(--timing-column-score, 70px)",
      label: scoreTimeLabel || "TIME",
    },
  ].filter(Boolean);
  const gridTemplate = columns.map((col) => col.size).join(" ");
  const columnGap = "var(--timing-column-space, 8px)";

  return (
    <motion.div
      layout
      className="timing-tower"
    >
      <div className="timing-tower__body">
        {/* The header row is UNCONDITIONAL.
            It used to render only when one of the two gap columns was on, which made the
            scoring-time column the odd one out: a tower narrowed to position, name and
            the session's figure lost its header entirely, so the one number left on it
            went unlabelled -- and "1:35.123" with nothing over it does not say whether it
            is a lap, a window or a race time.
            Always drawing it also fixes the height. The tower is pinned into OBS scenes
            whose transforms are fixed, and a header that appeared and disappeared with a
            column toggle moved every row under it by ~18px. Same argument as
            placeholderDrivers: the graphic holds its geometry whatever it is showing. */}
        <div className="overlay-eyebrow timing-tower__gap-header">
          <div
            className="timing-tower__grid"
            style={{ gridTemplateColumns: gridTemplate, gap: columnGap }}
          >
            {columns.map((col) => (
              <div key={`header-${col.key}`} className="timing-tower__header-cell">
                {col.label}
              </div>
            ))}
          </div>
        </div>
        <AnimatePresence>
          {flaggedDrivers.map((d) => {
            const isLeader = d.hasProgress && d.position === 1;
            const places = showPlaces ? placesChip(d) : null;
            const flashColor = d.justOvertook
              ? "rgba(0,150,0,0.6)"
              : d.justLostPlace
              ? "rgba(150,0,0,0.6)"
              : "rgba(0,0,0,0)";

            return (
              <motion.div
                key={d.id}
                style={{
                  gridTemplateColumns: gridTemplate,
                  gap: columnGap,
                }}
                layout
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0, backgroundColor: flashColor }}
                transition={{
                  type: "spring",
                  stiffness: 200,
                  damping: 30,
                  backgroundColor: { duration: 0.6, ease: "easeOut" },
                }}
                exit={{ opacity: 0, x: -20 }}
                className="timing-tower__row"
              >
                {/* Position */}
                <div
                  className={`timing-tower__position${isLeader ? " timing-tower__position--leader" : ""}`}
                >
                  {displayPosition(d.racePosition, d.hasProgress)}
                </div>

                {/* Team Color Box */}
                {showColor && (
                  <div
                    className="timing-tower__color-dot"
                    style={{ backgroundColor: teamColors[d.teamId] || d.teamColor || "#777" }}
                  />
                )}

                {/* Team Logo */}
                {showTeamLogo && (
                  <div className="timing-tower__logo-wrap">
                    <TeamLogoAvatar mediaBase={mediaBase || ""} teamId={d.teamId} teamName={d.team} size={LOGO_IMG_SIZE} />
                  </div>
                )}

                {/* Pilot Headshot Photo */}
                {showHeadshot && (
                  <div className="timing-tower__headshot">
                    <HeadshotAvatar
                      mediaBase={mediaBase || ""}
                      pilotId={d.pilotId || d.id}
                      headshotId={d.headshotId}
                      name={d.name}
                      teamColor={teamColors[d.teamId] || d.teamColor}
                      size={HEADSHOT_SIZE}
                    />
                  </div>
                )}

                {/* Driver Short Code (3 letters) */}
                {showCode && (
                  <div className="overlay-truncate timing-tower__code">
                    {d.code}
                  </div>
                )}

                {/* Driver name -- or the spacer standing in for its flexible track.
                    Which name is `pilotName`'s to answer, with the per-mode fallbacks in
                    lib/pilotName.js: a source that publishes no nickname gets the full
                    name here rather than an empty column. */}
                {/* The movement chip rides in the same cell, after the name, rather than in
                    a column of its own: it is absent from most rows most of the time, and a
                    fixed track for it would be a hole in every one of them -- on the rail
                    it would come straight out of the names. The name truncates to make room
                    instead, which is the right trade when the chip is the news. */}
                {showName ? (
                  <div className="timing-tower__name">
                    <span className="overlay-truncate timing-tower__name-text">
                      {pilotDisplayName(d, pilotName)}
                    </span>
                    {d.underReview && <ReviewFlag />}
                    {places && (
                      <span className={`timing-tower__places timing-tower__places--${places.direction}`}>
                        {places.display}
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="timing-tower__spacer">
                    {d.underReview && <ReviewFlag />}
                    {places && (
                      <span className={`timing-tower__places timing-tower__places--${places.direction}`}>
                        {places.display}
                      </span>
                    )}
                  </div>
                )}

                {/* Gap / Time */}
                {showGapAhead && (
                  <div className="timing-tower__metric">
                    {d.gapAheadDisplay || "-"}
                  </div>
                )}
                {showGap && (
                  <div className="timing-tower__metric">
                    {d.leaderGapDisplay || "-"}
                  </div>
                )}
                {showScoreTime && (
                  <div className="timing-tower__metric">
                    {d.scoreTimeDisplay || "-"}
                  </div>
                )}
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}
