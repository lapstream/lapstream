import { useMemo } from "react";
import { DEFAULT_PILOT_NAME_MODE, pilotDisplayName, resolvePilotNameMode } from "@/lib/pilotName";
import { useRace } from "./RaceDataProvider";
import { buildPenaltyRows, placeholderPenaltyRows } from "./eventBoardData";

const PLACEHOLDERS = placeholderPenaltyRows(6);

// One pilot's row: place, name, laps flown, what came off (or DQ), the laps that count, and
// seconds on their time.
function PenaltyRow({ row, pilotName }) {
  const seconds = row.secondsPending || row.secondsAdded;
  return (
    <div className="penalties__row">
      <span className="overlay-figure penalties__position">{row.position ?? "–"}</span>
      <span className="overlay-truncate penalties__pilot">{pilotDisplayName(row.pilot, pilotName)}</span>
      <span className="overlay-figure">{row.lapsFlown ?? "–"}</span>
      <span>
        {row.disqualified || row.lapsOff > 0 ? (
          <span className="overlay-penalty penalties__chip">{row.disqualified ? "DQ" : `−${row.lapsOff}`}</span>
        ) : (
          "–"
        )}
      </span>
      <span className="overlay-figure penalties__counted">{row.lapsCounted ?? "–"}</span>
      <span>
        {seconds > 0 ? (
          <span className={`overlay-penalty penalties__chip${row.secondsPending ? " overlay-penalty--pending" : ""}`}>+{seconds}s</span>
        ) : (
          "–"
        )}
      </span>
    </div>
  );
}

// What the title says of the race: "Final" once it is over, else the lead lap ("Lap 24/50");
// nothing with no race on the feed.
function raceStatus(normalized) {
  if (normalized?.session?.finished) return "Final";
  const raceLap = normalized?.derived?.raceLap;
  return raceLap ? `Lap ${raceLap.display}` : null;
}

// A judged race's penalties as a standings table, for endurance (docs/design/judging-penalties.md):
// the whole field in its judged order, each pilot's laps as the timing system counted them,
// the laps their penalties took off, the laps that count, and seconds on their time -- amber
// until the finish adds them. The whole field rather than the penalised pilots alone, so the
// order a penalty changed can be read off it.
//
// Nothing here calculates: the order, the counts and the adjustments all arrive from the
// server (`totalsByPilot`, `derived.adjustmentsByPilot`). Until a race is on the feed it holds
// faded placeholder rows, so it can be placed in a scene beforehand. A full-canvas board like
// the leaderboard: the shared board header, and one panel centred under it.
export default function PenaltiesWidget({ pilotName = DEFAULT_PILOT_NAME_MODE, className = "" }) {
  const { data } = useRace();
  const normalized = data?.normalized || null;
  const live = useMemo(() => buildPenaltyRows(normalized), [normalized]);
  const rows = live || PLACEHOLDERS;
  const status = raceStatus(normalized);

  return (
    <div className={`overlay-widget overlay-widget--penalties ${className}`.trim()}>
      <div className="penalties-board" data-placeholder={live ? "off" : "on"}>
        <div className="overlay-board-header">
          <div className="overlay-board-header__title">Penalties</div>
          {status && <div className="overlay-board-header__detail">{status}</div>}
        </div>
        <div className="penalties-body">
          <div className="penalties">
            <div className="overlay-eyebrow penalties__row penalties__row--header">
              <span />
              <span className="penalties__pilot">Pilot</span>
              <span>Laps</span>
              <span>Pen</span>
              <span>Counts</span>
              <span>Time</span>
            </div>
            {rows.map((row) => (
              <PenaltyRow key={row.pilotId} row={row} pilotName={pilotName} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// Map a query string to this widget's props, for the standalone /overlay/solo wrapper.
export function paramsToProps(params) {
  return { pilotName: resolvePilotNameMode(params.get("pilotname")) };
}
