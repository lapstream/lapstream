import { useMemo } from "react";
import { getBoolParam } from "@/lib/overlayParams";
import { DEFAULT_PILOT_NAME_MODE, pilotDisplayName, resolvePilotNameMode } from "@/lib/pilotName";
import { useRace } from "./RaceDataProvider";
import { buildFastestLap, placeholderFastestLap } from "./eventBoardData";

// The fastest lap of the EVENT, and who set it.
//
// One fact, sized to be read in a glance from a corner of the frame: a label saying what
// the number is, the pilot, and the time. It is the whole event, not the heat on screen,
// so it keeps standing while later heats run and is worth showing between races.
//
// The record comes from `derived.eventRecords.fastestLap`, which the server resolves
// against everything persisted AND the race in progress -- so a lap set thirty seconds
// ago holds the record here without waiting for a database write. See AGENTS.md:
// overlays are presentation-only.
export default function FastestLapWidget({
  // Which of the pilot's names to show. There is one name on this card and nothing to
  // trim it against, so a long callsign simply gets a card as wide as it needs.
  pilotName = DEFAULT_PILOT_NAME_MODE,
  showLap = true,
  className = "",
}) {
  const { data } = useRace();
  const normalized = data?.normalized || null;
  const live = useMemo(() => buildFastestLap(normalized), [normalized]);
  const record = live || placeholderFastestLap();

  return (
    <div className={`overlay-widget overlay-widget--stat ${className}`.trim()}>
      <div className="stat-card stat-card--fastest-lap" data-placeholder={record.isPlaceholder ? "on" : "off"}>
        <div className="overlay-eyebrow overlay-eyebrow--accent stat-card__label">Fastest Lap</div>
        <div className="overlay-display stat-card__headline">{pilotDisplayName(record, pilotName)}</div>
        <div className="stat-card__footer">
          <span className="stat-card__value">{record.display}</span>
          {showLap && record.lapNumber != null && (
            <span className="overlay-eyebrow stat-card__meta">Lap {record.lapNumber}</span>
          )}
        </div>
      </div>
    </div>
  );
}

// Map a query string to this widget's props, for the standalone /overlay/solo wrapper.
//
// Kept beside the widget because these keys ARE its public URL surface: once a URL is
// pasted into an OBS scene, that scene owns them.
export function paramsToProps(params) {
  return {
    pilotName: resolvePilotNameMode(params.get("pilotname")),
    showLap: getBoolParam(params, "lap", true),
  };
}
