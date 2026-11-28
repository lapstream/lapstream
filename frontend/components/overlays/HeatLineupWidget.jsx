import { useMemo } from "react";
import { heatLabel, roundLabel } from "@/lib/overlayUtils";
import { LineupBoard, buildLineupDrivers } from "./lineupBoard";
import { useRace } from "./RaceDataProvider";
import { DEFAULT_PILOT_NAME_MODE } from "@/lib/pilotName";

// The heat lineup: who is about to fly, as a full-canvas board for the staging gap.
//
// It answers "who is in this heat" for a commentator with a minute to fill, so it leads
// with faces and callsigns and puts each pilot's event form underneath. The heat it shows
// is whichever one the TIMING FEED currently has loaded -- there is no lookahead in the
// feed (one race per poll, no schedule), so the race director advancing to the next heat
// promptly is what makes this the heat about to run rather than the one just finished.
//
// For the heat AFTER this one, see NextHeatLineupWidget: it reads the operator's
// hand-built running order instead, which is the only place that answer exists early.
// Both boards share their cards and layout -- see lineupBoard.jsx.
export default function HeatLineupWidget({
  pilotName = DEFAULT_PILOT_NAME_MODE,
  team = true,
  form = true,
  ordering = "roster",
  className = "",
}) {
  const { data, frequencyOrder } = useRace();
  const normalized = data?.normalized || null;
  const session = normalized?.session || null;

  const drivers = useMemo(() => {
    // `derived.displayOrder` is the ROSTER of the heat the feed has loaded, in receiver
    // order -- see computeDisplayOrder, which is fed the current race's drivers.
    //
    // Deliberately not the live board's `inCurrentRace`, which was the obvious-looking
    // choice and is wrong for this board in the one state it exists to cover. That flag
    // only turns true once a pilot has a time IN the race, so before the green -- which is
    // exactly when a staging graphic is on screen -- it is false for the whole field and
    // the board would come up empty, then fill in as pilots crossed the line.
    const roster = normalized?.derived?.displayOrder || [];
    return buildLineupDrivers(normalized, roster, { ordering, frequencyOrder });
  }, [normalized, ordering, frequencyOrder]);

  const detail = [
    session?.programName || null,
    roundLabel(session?.round),
    Number.isFinite(session?.lapCount) ? `${session.lapCount} Laps` : null,
  ]
    .filter(Boolean)
    .join(" - ");

  return (
    <LineupBoard
      className={`overlay-widget--heat-lineup ${className}`.trim()}
      eyebrow="On the line"
      heading={heatLabel(session)}
      detail={detail}
      drivers={drivers}
      pilotName={pilotName}
      team={team}
      form={form}
    />
  );
}

export { lineupParamsToProps as paramsToProps } from "./lineupBoard";
