import { DEFAULT_PILOT_NAME_MODE } from "@/lib/pilotName";
import { OverlayConfigurator, PilotNameSelect, baseParams, useOverlayOptions } from "../OverlayControls";

// Every entrant, named, on an axis the server scales; what to call them is its one option.
const DEFAULTS = {
  background: true,
  live: true,
  pilotName: DEFAULT_PILOT_NAME_MODE,
};

const TOGGLES = [
  { key: "background", label: "Show background image" },
  { key: "live", label: "Show live-data signal indicator" },
];

// The gap graph's options: the two every overlay has, and the pilot name.
export default function GapGraphConfigurator({ open, onClose }) {
  const [opts, set] = useOverlayOptions(DEFAULTS);
  const params = baseParams(opts);
  if (opts.pilotName !== DEFAULT_PILOT_NAME_MODE) params.set("pilotname", opts.pilotName);

  return (
    <OverlayConfigurator
      title="Gap Graph"
      note="Heads-up races only: each entrant's gap to the leader, lap by lap."
      open={open}
      onClose={onClose}
      toggles={TOGGLES}
      opts={opts}
      onChange={set}
      route="solo/gap-graph"
      params={params}
    >
      <PilotNameSelect value={opts.pilotName} onChange={(value) => set("pilotName", value)} />
    </OverlayConfigurator>
  );
}
