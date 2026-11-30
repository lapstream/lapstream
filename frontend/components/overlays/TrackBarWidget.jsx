import { useMemo, useRef } from "react";
import { getBoolParam } from "@/lib/overlayParams";
import { DEFAULT_PILOT_NAME_MODE, pilotDisplayName, resolvePilotNameMode } from "@/lib/pilotName";
import useTrackMotion from "@/hooks/useTrackMotion";
import { useRace } from "./RaceDataProvider";

// Horizontal distance bar: the race unrolled into one segment per lap, with a marker per
// pilot moving left to right.
//
// The x-axis is DISTANCE THROUGH THE RACE measured in laps, not elapsed time. So the gap
// between two markers reads as "how far behind on track", never as "how many seconds
// behind" -- two pilots half a lap apart render identically whether that is 10 seconds or
// 20. Seconds behind are the timing tower's and the gap graph's job.
//
// A long race (the server's `session.trackAxis` of "lap") draws one lap instead, with the
// lead lap beside it and each badge carrying its pilot's lap: a lapped pilot can then sit
// ahead of the leader on the rail, and only the number says so.
//
// The roster, the axis and the motion are shared with track-lanes (hooks/useTrackMotion.js).

// Which side of the rail each badge hangs from. Markers overlap constantly when the pack
// is tight, and putting neighbours on opposite sides is the cheapest way to keep codes
// readable.
//
//   "off"      - every badge above the rail
//   "roster"   - alternate by roster index. Roster order is fixed for a heat, so a badge
//                NEVER moves sides mid-race. But roster order is video frequency then
//                callsign, not track order, so it only HALVES collisions: two pilots side
//                by side on track land on opposite sides only when their roster indices
//                happen to differ by an odd number.
//   "position" - alternate by live race position. Adjacent positions always land on
//                opposite sides, so pilots racing each other can never hide each other.
//                The cost is churn: every change of position flips two badges across the
//                rail, and it flips instantly because the badge/stalk order reverses.
//
// The two are a genuine trade -- guaranteed separation against visual stability -- so both
// ship and the mode is an option rather than a decision baked in.
const ALTERNATE_MODES = new Set(["off", "roster", "position"]);
const DEFAULT_ALTERNATE = "roster";

// Resolve each pilot to a side, given the mode and the current standings.
//
// In `position` mode a pilot with no position yet (nobody has flown, or they have no
// timing progress) falls back to their roster index, so the field still alternates on the
// grid instead of stacking every badge above the rail until the first lap.
function sidesByPilot(roster, normalized, mode) {
  const sides = {};
  if (mode === "off") {
    roster.forEach((pilot) => {
      sides[pilot.id] = false;
    });
    return sides;
  }
  const totals = normalized?.totalsByPilot || {};
  roster.forEach((pilot) => {
    if (mode === "position") {
      const position = totals[pilot.id]?.position;
      if (Number.isFinite(position)) {
        sides[pilot.id] = position % 2 === 0;
        return;
      }
    }
    sides[pilot.id] = pilot.rosterIndex % 2 === 1;
  });
  return sides;
}

// What a marker's badge reads. The name, as `pilotName` picks it, wins over the short code when
// asked for; with both turned off the badge collapses to an unlabelled dot rather than an empty
// pill.
function markerLabel(pilot, showName, showCode, pilotName) {
  if (showName) return pilotDisplayName(pilot, pilotName);
  if (showCode) return pilot.code;
  return null;
}

// The distance bar as a mountable widget.
//
// Takes its feed from the page's shared <RaceDataProvider> and its options from props --
// never from the URL. On a composite page several widgets share one query string, so a
// widget reading `?code=0` for itself would silently answer for every other widget that
// happens to use the same key.
export default function TrackBarWidget({
  // The bar's own gradient panel, distinct from the page background the canvas draws.
  // Over a bright FPV feed the rail and its lap line labels are thin white marks with nothing
  // behind them, so a scene usually wants this even where it wants no page background.
  showBackdrop = true,
  showCode = true,
  showName = false,
  // "full" | "nickname" | "code": which name `showName` puts on a badge. See lib/pilotName.js.
  pilotName = DEFAULT_PILOT_NAME_MODE,
  showDebug = false,
  alternate = DEFAULT_ALTERNATE,
  className = "",
}) {
  const { data, serverNow } = useRace();
  const normalized = data?.normalized || data || null;

  // One DOM node per marker, and its debug readout.
  const nodesRef = useRef(new Map());
  const debugRef = useRef(new Map());
  const { roster: pilots, axis, lapLines, raceLap, lapByPilot } = useTrackMotion(normalized, serverNow, (pilotId, { position, fraction, ghost, params: p }) => {
    const node = nodesRef.current.get(pilotId);
    if (!node) return;
    node.style.left = `${fraction * 100}%`;
    node.classList.toggle("track-bar__marker--stale", ghost);

    const dbg = debugRef.current.get(pilotId);
    if (dbg) {
      const est = Number.isFinite(p.estimateMs) ? (p.estimateMs / 1000).toFixed(1) : "-";
      const flag = p.awaitingStart ? " · GRID" : p.stale ? " · STALE" : "";
      dbg.textContent = `${position.toFixed(2)} · ${est}s${flag}`;
    }
  });
  const roster = useMemo(
    () =>
      pilots.map((pilot, idx) => ({
        ...pilot,
        // Later pilots stack over earlier ones where markers overlap; roster order is
        // stable, so the stacking does not flicker as positions change.
        z: idx + 1,
        // Position in the roster, used by the `roster` alternating mode. Kept rather
        // than resolved to a side here, because which side a pilot sits on depends on
        // the mode and, in `position` mode, on data that changes every tick.
        rosterIndex: idx,
      })),
    [pilots]
  );
  // Recomputed every tick in `position` mode, which is what makes badges flip sides as
  // the order changes. In the other modes it is stable for the whole heat.
  const sides = useMemo(
    () => sidesByPilot(roster, normalized, alternate),
    [roster, normalized, alternate]
  );
  const anchored = Number.isFinite(normalized?.session?.startTime);

  const oneLap = axis === "lap";

  return (
    <div className={`overlay-widget overlay-widget--track-bar ${className}`.trim()}>
      <div className={`overlay-panel track-bar${showBackdrop ? " track-bar--background" : ""}${oneLap ? " track-bar--lap" : ""}`}>
        <div className="track-bar__inner">
          {raceLap && <div className="overlay-figure track-bar__race-lap">{raceLap}</div>}
          <div className="track-bar__track">
            {lapLines.map((line, idx) => (
              <div key={idx} className="track-bar__lap-line" style={{ left: `${line.at * 100}%` }}>
                <span className="track-bar__lap-line-tick" />
                <span className="track-bar__lap-line-label">{line.label}</span>
              </div>
            ))}

            {roster.map((pilot) => (
              <div
                key={pilot.id}
                // Ghosted (`--stale`) by the frame loop, which knows when a marker is waiting
                // at the line; the stylesheet stacks a ghosted marker behind every racing one.
                className={sides[pilot.id] ? "track-bar__marker track-bar__marker--below" : "track-bar__marker"}
                style={{
                  "--stack": pilot.z,
                  // The pilot's own colour, under its OWN property. The ring and stalk
                  // paint from `--marker-color`, which the stylesheet derives from this
                  // one -- so `--stale` can redefine `--marker-color` and recolour both.
                  //
                  // Setting `--marker-color` directly here instead looks equivalent and is
                  // not: an inline custom property outranks a class rule on the same
                  // element, so `.track-bar__marker--stale` could never win. The symptom was
                  // a ghosted pilot whose text went grey while the ring and stalk stayed at
                  // full colour -- the text rule targets a child, so it was the only part
                  // of the treatment that was not being overridden.
                  "--pilot-color": pilot.color,
                }}
                ref={(el) => {
                  if (el) nodesRef.current.set(pilot.id, el);
                  else nodesRef.current.delete(pilot.id);
                }}
              >
                {/* Solid fill, not just an outline: markers overlap constantly when
                    pilots are close, and a transparent badge lets one pilot's code read
                    through another's. Opaque means the one in front simply wins.
                    With both labels off it shrinks to a plain dot. */}
                <span
                  // NO inline colour here. The ring takes its colour from
                  // `--marker-color` on the marker above, which is the whole reason that
                  // custom property exists: an inline `borderColor` outranks the
                  // stylesheet, so `--stale` could grey the stalk and the text but never
                  // the ring, and a ghosted pilot kept a full-strength coloured ring.
                  className={`track-bar__badge${
                    markerLabel(pilot, showName, showCode, pilotName) ? "" : " track-bar__badge--dot"
                  }`}
                >
                  {markerLabel(pilot, showName, showCode, pilotName)}
                  {/* The timing's lap, so it can tick over a moment before the marker,
                      which trails the timing, reaches the line. */}
                  {lapByPilot && markerLabel(pilot, showName, showCode, pilotName) && lapByPilot[pilot.id] && (
                    <span className="track-bar__badge-lap">{lapByPilot[pilot.id]}</span>
                  )}
                </span>
                <span className="track-bar__stalk" />
                {showDebug && (
                  <span
                    className="track-bar__debug"
                    ref={(el) => {
                      if (el) debugRef.current.set(pilot.id, el);
                      else debugRef.current.delete(pilot.id);
                    }}
                  />
                )}
              </div>
            ))}
          </div>

          {/* No "awaiting data" notice of its own: OverlayCanvas already says that once,
              in a place sized for it, and a second copy in the same corner reads as a
              fault. A frame with pilots but no race start is a different statement and
              keeps its own line. */}
          {roster.length > 0 && !anchored && (
            // Without a race start there is no way to place a marker mid-lap, so they sit
            // where they were last timed. Say so rather than looking silently frozen.
            <div className="track-bar__notice">No race start time — markers hold where last timed</div>
          )}
        </div>
      </div>
    </div>
  );
}

// Map a query string to this widget's props, for /overlay/solo. `bg` names the page
// background, which the canvas owns; it also drives the bar's own backdrop.
export function paramsToProps(params) {
  const alternate = (params.get("alternate") || "").trim().toLowerCase();
  return {
    showBackdrop: getBoolParam(params, "bg", true),
    showCode: getBoolParam(params, "code", true),
    showName: getBoolParam(params, "name", false),
    pilotName: resolvePilotNameMode(params.get("pilotname")),
    showDebug: getBoolParam(params, "debug", false),
    alternate: ALTERNATE_MODES.has(alternate) ? alternate : DEFAULT_ALTERNATE,
  };
}
