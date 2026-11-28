import { DEFAULT_PILOT_NAME_MODE } from "@/lib/pilotName";
import { OverlayConfigurator, PilotNameSelect, baseParams, useOverlayOptions } from "../OverlayControls";

// No pilot-count option: the board reflows to whoever is in the heat, so there is no layout
// for an operator to pick.
const DEFAULTS = {
  team: true,
  form: true,
  pilotName: DEFAULT_PILOT_NAME_MODE,
  background: true,
};

const TOGGLES = [
  { key: "background", label: "Show background image" },
  { key: "team", label: "Show team name under each callsign" },
  { key: "form", label: "Show each pilot's form so far" },
];

// A line-up board's options. The two line-up boards are one board naming different heats, so
// they take one set of options and write them the same way. Each dialog keeps its own,
// though: the two go into different OBS scenes, and an operator may want the form block on
// one and not the other.
function LineupConfigurator({ title, note, route, open, onClose }) {
  const [opts, set] = useOverlayOptions(DEFAULTS);
  const params = baseParams(opts);
  if (!opts.team) params.set("team", "0");
  if (!opts.form) params.set("form", "0");
  if (opts.pilotName !== DEFAULT_PILOT_NAME_MODE) params.set("name", opts.pilotName);

  return (
    <OverlayConfigurator
      title={title}
      note={note}
      open={open}
      onClose={onClose}
      toggles={TOGGLES}
      opts={opts}
      onChange={set}
      route={route}
      params={params}
    >
      <PilotNameSelect value={opts.pilotName} onChange={(value) => set("pilotName", value)} />
    </OverlayConfigurator>
  );
}

// Who is on the line for the heat in the feed.
export function HeatLineupConfigurator(props) {
  return <LineupConfigurator title="Heat Lineup" route="solo/heat-lineup" {...props} />;
}

// Who is up after them, off the running order of the event's format.
export function NextHeatLineupConfigurator(props) {
  return (
    <LineupConfigurator
      title="Next Heat Lineup"
      note="Reads the running order of the event's format. With no format running the active session, this graphic shows nothing."
      route="solo/next-heat-lineup"
      {...props}
    />
  );
}
