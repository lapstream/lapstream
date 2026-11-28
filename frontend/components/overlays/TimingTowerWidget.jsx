import { useMemo } from "react";
import TimingTower from "@/components/TimingTower";
import { getBoolParam } from "@/lib/overlayParams";
import { DEFAULT_PILOT_NAME_MODE, resolvePilotNameMode } from "@/lib/pilotName";
import { useRace } from "./RaceDataProvider";
import { boardLabel, boardParamsToProps, buildDrivers, makeOrderIndex, placeholderDrivers, selectBoard } from "./eventBoardData";

const PLACEHOLDERS = placeholderDrivers(6);

// The timing tower as a mountable widget.
//
// It takes its feed from the page's shared <RaceDataProvider> and its options from
// props -- never from the URL. On a composite page several widgets share one query
// string, so a widget reading `?gap=0` for itself would silently answer for every other
// widget that happens to use the same key. Whichever page mounts this decides the
// options: a standalone wrapper maps URL params to props, a composite page sets them
// inline where the layout can be read off the JSX.
export default function TimingTowerWidget({
  ordering = "position",
  showColor = true,
  showTeamLogo = true,
  showCode = true,
  showName = true,
  // "full" | "nickname" | "code" -- which name the name column carries. See
  // lib/pilotName.js; `showCode` is the separate short-code COLUMN, not this.
  pilotName = DEFAULT_PILOT_NAME_MODE,
  showHeadshot = true,
  showGapAhead = true,
  showGap = true,
  showScoreTime = true,
  // Movement on the board from the last heat, after each name. See placesChip.
  showPlaces = true,
  // A board the event's format names; the live board when unset. See selectBoard.
  boardName = null,
  className = "",
}) {
  const { data, frequencyOrder, mediaBase, teamColors } = useRace();
  const normalized = data?.normalized || null;

  const board = selectBoard(normalized, boardName);

  const getOrderIndex = useMemo(
    () => makeOrderIndex(ordering, normalized?.derived?.displayOrder, frequencyOrder),
    [ordering, normalized?.derived?.displayOrder, frequencyOrder]
  );
  const drivers = useMemo(() => buildDrivers(board, normalized, getOrderIndex), [board, normalized, getOrderIndex]);

  return (
    <div className={`overlay-widget overlay-widget--timing-tower ${className}`.trim()}>
      <TimingTower
        drivers={drivers.length ? drivers : PLACEHOLDERS}
        scoreTimeLabel={boardLabel(board)}
        mediaBase={mediaBase}
        teamColors={teamColors}
        ordering={ordering}
        showColor={showColor}
        showTeamLogo={showTeamLogo}
        showCode={showCode}
        showName={showName}
        pilotName={pilotName}
        showHeadshot={showHeadshot}
        showGapAhead={showGapAhead}
        showGap={showGap}
        showScoreTime={showScoreTime}
        showPlaces={showPlaces}
      />
    </div>
  );
}

// Map a query string to this widget's props, for /overlay/solo. Kept beside the widget
// rather than in the page because these keys are the widget's URL surface.
export function paramsToProps(params) {
  return {
    ...boardParamsToProps(params),
    showCode: getBoolParam(params, "code", true),
    showName: getBoolParam(params, "name", true),
    pilotName: resolvePilotNameMode(params.get("pilotname")),
    showGapAhead: getBoolParam(params, "ahead", true),
    showGap: getBoolParam(params, "gap", true),
    showScoreTime: getBoolParam(params, "scoreTime", true),
  };
}
