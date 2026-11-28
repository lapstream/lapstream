import { DEFAULT_PILOT_NAME_MODE } from "@/lib/pilotName";
import { columnsParam } from "@/lib/figureColumns";
import { ColumnsPicker, OverlayConfigurator, PilotNameSelect, baseParams, useOverlayOptions } from "../OverlayControls";
import { RECAP_DEFAULT_COLUMNS, RECAP_FIGURES, RECAP_MAX_COLUMNS } from "../RaceRecapWidget";

// No pilot-count option: the board sizes its cutouts from the heat it is showing (see
// sizeFor() in RaceRecapWidget.jsx), so there is no layout for an operator to match.
const DEFAULTS = {
  team: true,
  places: true,
  pilotName: DEFAULT_PILOT_NAME_MODE,
  cols: RECAP_DEFAULT_COLUMNS,
  // Only whether the CANVAS draws the stand-in photo, a dev and preview aid: the board itself
  // is always translucent, keyed over whatever the scene puts behind it.
  background: true,
};

const TOGGLES = [
  { key: "background", label: "Show background image" },
  { key: "team", label: "Show team name under each callsign" },
  { key: "places", label: "Show leaderboard movement" },
];

// The race recap's options: the last finished heat's podium and a lap-by-lap breakdown.
export default function RaceRecapConfigurator({ open, onClose }) {
  const [opts, set] = useOverlayOptions(DEFAULTS);
  const params = baseParams(opts);
  if (!opts.team) params.set("team", "0");
  if (!opts.places) params.set("places", "0");
  if (opts.pilotName !== DEFAULT_PILOT_NAME_MODE) params.set("name", opts.pilotName);
  const cols = columnsParam(opts.cols, RECAP_DEFAULT_COLUMNS);
  if (cols !== null) params.set("cols", cols);

  return (
    <OverlayConfigurator
      title="Race Recap"
      open={open}
      onClose={onClose}
      toggles={TOGGLES}
      opts={opts}
      onChange={set}
      route="solo/race-recap"
      params={params}
    >
      <PilotNameSelect value={opts.pilotName} onChange={(value) => set("pilotName", value)} />
      <ColumnsPicker
        figures={RECAP_FIGURES}
        max={RECAP_MAX_COLUMNS}
        value={opts.cols}
        onChange={(value) => set("cols", value)}
      >
        The figures beside each pilot&apos;s laps, left to right. Top speed and pit stops stay
        hidden until someone in the race has a reading.
      </ColumnsPicker>
    </OverlayConfigurator>
  );
}
