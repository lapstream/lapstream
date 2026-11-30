import { useMemo } from "react";
import { getBoolParam, getNumberParam } from "@/lib/overlayParams";
import { DEFAULT_PILOT_NAME_MODE, pilotDisplayName, resolvePilotNameMode } from "@/lib/pilotName";
import { useRace } from "./RaceDataProvider";
import { buildBattle, placeholderBattle } from "./eventBoardData";

// How close a fight has to be for the bar to read as full, in ms. A gap at or beyond it
// leaves the bar empty. One second is the point at which two pilots stop being in the
// same fight on an FPV track -- past it the chaser is no longer a threat into the next
// gate, which is what the bar is claiming when it fills.
const DEFAULT_SCALE_MS = 1000;

// The fight for one position in the race on screen.
//
// Two pilots, the place they are contesting, and how much is between them. The bar is
// the graphic: it fills as the gap closes, so a scene can carry the tension of a fight
// without the viewer reading a number at all.
//
// The pairing is NOT worked out here. `derived.battles` publishes every contested
// position with its holder, its challenger and the gap between them (see computeBattles
// in services/raceDeltas.js), so this card and the timing tower cannot quote different
// gaps for the same two pilots. This picks one of those battles and draws it.
export default function BattleWidget({
  // The place being contested, or "closest" to follow whichever fight is tightest.
  position = "closest",
  pilotName = DEFAULT_PILOT_NAME_MODE,
  showBar = true,
  showGap = true,
  // The gap at which the bar reads empty, in milliseconds.
  scaleMs = DEFAULT_SCALE_MS,
  className = "",
}) {
  const { data } = useRace();
  const normalized = data?.normalized || null;
  const live = useMemo(() => buildBattle(normalized, position), [normalized, position]);
  const battle = live || placeholderBattle(position);

  // Layout, not calculation: the gap is the server's, and this only says where in a box
  // to stop drawing. Same reasoning as placing a dot on the pace spread's axis.
  const fill =
    battle.gapMs == null || !(scaleMs > 0)
      ? 0
      : Math.max(0, Math.min(1, 1 - battle.gapMs / scaleMs));

  return (
    <div className={`overlay-widget overlay-widget--stat ${className}`.trim()}>
      <div className="stat-card stat-card--battle" data-placeholder={battle.isPlaceholder ? "on" : "off"}>
        <div className="overlay-eyebrow overlay-eyebrow--accent stat-card__label">Battle for P{battle.position}</div>
        <div className="overlay-display stat-card__headline">
          {pilotDisplayName(battle.ahead, pilotName)}
          <span className="stat-card__versus">vs</span>
          {pilotDisplayName(battle.behind, pilotName)}
        </div>
        <div className="stat-card__footer">
          {showBar && (
            <span className="stat-card__bar">
              <span className="stat-card__bar-fill" style={{ width: `${fill * 100}%` }} />
            </span>
          )}
          {showGap && <span className="stat-card__value">{battle.gapDisplay}</span>}
        </div>
      </div>
    </div>
  );
}

// Map a query string to this widget's props, for the standalone /overlay/solo wrapper.
//
// `pos` takes a position number or the literal "closest"; anything else falls back to
// "closest", so a typo follows the action rather than pinning the card to a place that
// does not exist. `scale` is in seconds, which is how an operator thinks about a gap.
export function paramsToProps(params) {
  const pos = params.get("pos");
  const posNumber = Number(pos);
  const scaleSeconds = getNumberParam(params, "scale");
  return {
    position: Number.isFinite(posNumber) && posNumber > 0 ? posNumber : "closest",
    pilotName: resolvePilotNameMode(params.get("pilotname")),
    showBar: getBoolParam(params, "bar", true),
    showGap: getBoolParam(params, "gap", true),
    scaleMs: Number.isFinite(scaleSeconds) && scaleSeconds > 0 ? scaleSeconds * 1000 : DEFAULT_SCALE_MS,
  };
}
