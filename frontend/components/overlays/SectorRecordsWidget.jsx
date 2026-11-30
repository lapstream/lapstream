import { useMemo } from "react";
import { getBoolParam } from "@/lib/overlayParams";
import { DEFAULT_PILOT_NAME_MODE, pilotDisplayName, resolvePilotNameMode } from "@/lib/pilotName";
import { useRace } from "./RaceDataProvider";
import { buildSectorRecords, placeholderSectorRecords } from "./eventBoardData";

// The event's fastest split in every sector, who set it, and the ideal lap they add up to.
//
// One row per sector from `derived.sectorRecords`, which the server resolves across every
// heat AND the race in progress; a record the race on screen holds is marked "This heat".
// The ideal lap is the sum of the records, absent until every sector has one.
//
// Until there are records -- the day's first split, or a feed with no sectors -- it holds a
// faded placeholder like the other stat cards, so it can be placed in a scene beforehand.
export default function SectorRecordsWidget({ pilotName = DEFAULT_PILOT_NAME_MODE, showIdeal = true, className = "" }) {
  const { data } = useRace();
  const normalized = data?.normalized || null;
  const live = useMemo(() => buildSectorRecords(normalized), [normalized]);
  const records = live || placeholderSectorRecords();

  return (
    <div className={`overlay-widget overlay-widget--stat ${className}`.trim()}>
      <div className="stat-card stat-card--sector-records" data-placeholder={records.isPlaceholder ? "on" : "off"}>
        <div className="overlay-eyebrow overlay-eyebrow--accent stat-card__label">Sector Records</div>
        <div className="sector-records">
          {records.sectors.map((sector) => (
            // `display: contents` rows on one grid, so every column lines up down the card.
            <div className="sector-records__row" key={sector.idx}>
              <span className="sector-records__sector">S{sector.idx}</span>
              <span className="sector-records__time">{sector.display}</span>
              <span className="sector-records__holder">
                {sector.holder ? pilotDisplayName(sector.holder, pilotName) : "-"}
              </span>
              {/* Always present, even empty: a missing cell would shift the next row along. */}
              <span className={`sector-records__mark${sector.setThisHeat ? " sector-records__mark--on" : ""}`}>
                {sector.setThisHeat ? "This heat" : ""}
              </span>
            </div>
          ))}
        </div>
        {showIdeal && records.idealDisplay && (
          <div className="stat-card__footer">
            <span className="stat-card__meta">Ideal lap</span>
            <span className="stat-card__value">{records.idealDisplay}</span>
          </div>
        )}
      </div>
    </div>
  );
}

// Map a query string to this widget's props, for the standalone /overlay/solo wrapper.
export function paramsToProps(params) {
  return {
    pilotName: resolvePilotNameMode(params.get("pilotname")),
    showIdeal: getBoolParam(params, "ideal", true),
  };
}
