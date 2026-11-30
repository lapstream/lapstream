import { useMemo } from "react";
import { getBoolParam } from "@/lib/overlayParams";
import { DEFAULT_PILOT_NAME_MODE, pilotDisplayName, resolvePilotNameMode } from "@/lib/pilotName";
import { useRace } from "./RaceDataProvider";
import { buildFastestLaps, placeholderFastestLaps } from "./eventBoardData";

// The fastest scoring window of the EVENT, broken down lap by lap.
//
// The same shape as the fastest-lap card, with the laps behind the figure. That
// breakdown is the point: a 1:35 window says how quick, `L3 32.900 L4 28.955 L5 33.244`
// says how it was flown -- whether the pilot strung three even laps together or hung a
// window off one exceptional one, which is the difference between consistency and a
// lucky lap.
//
// The record and its laps both come from `derived.eventRecords.fastestConsec`, which the
// server resolves across every heat AND the race in progress. The window is the session's
// scoring format, so this card IS the qualifying result as it stands.
export default function FastestLapsWidget({
  pilotName = DEFAULT_PILOT_NAME_MODE,
  showLaps = true,
  className = "",
}) {
  const { data } = useRace();
  const normalized = data?.normalized || null;
  const live = useMemo(() => buildFastestLaps(normalized), [normalized]);
  const scoringLaps = normalized?.standings?.scoringLaps ?? 3;
  const record = live || placeholderFastestLaps(scoringLaps);

  return (
    <div className={`overlay-widget overlay-widget--stat ${className}`.trim()}>
      <div className="stat-card stat-card--fastest-laps" data-placeholder={record.isPlaceholder ? "on" : "off"}>
        {/* The count is the window actually flown, not the session's N -- see
            buildFastestLaps. They agree in every normal case. */}
        <div className="overlay-eyebrow overlay-eyebrow--accent stat-card__label">Fastest {record.count} Laps</div>
        <div className="overlay-display stat-card__headline">{pilotDisplayName(record, pilotName)}</div>
        {/* The breakdown sits IN the footer, beside the total, rather than on a row of
            its own. That is what keeps this card the same height as the other three: a
            fourth row made it 40px taller than its siblings and stopped the four being
            interchangeable in a scene. Beside the figure it also reads better -- the laps
            are what the total is made of, so they belong on the same line as it. */}
        <div className="stat-card__footer">
          <span className="stat-card__value">{record.display}</span>
          {showLaps && record.laps.length > 0 && (
            <div className="stat-card__laps">
              {record.laps.map((lap, idx) => (
                <span className="stat-card__lap" key={lap.lapNumber ?? idx}>
                  {/* A lap with no number still gets a slot: the window is N laps whether
                      or not the source numbered them, and dropping one would make the
                      total look like it came from fewer laps than it did. */}
                  <span className="stat-card__lap-index">{lap.lapNumber != null ? `L${lap.lapNumber}` : "--"}</span>
                  <span className="stat-card__lap-time">{lap.display}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// Map a query string to this widget's props, for the standalone /overlay/solo wrapper.
export function paramsToProps(params) {
  return {
    pilotName: resolvePilotNameMode(params.get("pilotname")),
    showLaps: getBoolParam(params, "laps", true),
  };
}
