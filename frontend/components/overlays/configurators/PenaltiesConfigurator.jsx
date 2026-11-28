import { DEFAULT_PILOT_NAME_MODE } from "@/lib/pilotName";
import { OverlayConfigurator, PilotNameSelect, baseParams, useOverlayOptions } from "../OverlayControls";

const TOGGLES = [
  { key: "background", label: "Show background image" },
  { key: "live", label: "Show live-data signal indicator" },
];

// The penalties screen's options: a judged race's field with its penalties. Only the name to
// show; every column is the point of the graphic.
export default function PenaltiesConfigurator({ open, onClose }) {
  const [opts, set] = useOverlayOptions({ background: true, live: true, pilotName: DEFAULT_PILOT_NAME_MODE });
  const params = baseParams(opts);
  if (opts.pilotName !== DEFAULT_PILOT_NAME_MODE) params.set("pilotname", opts.pilotName);

  return (
    <OverlayConfigurator
      title="Penalties"
      open={open}
      onClose={onClose}
      toggles={TOGGLES}
      opts={opts}
      onChange={set}
      route="solo/penalties"
      params={params}
    >
      <PilotNameSelect value={opts.pilotName} onChange={(value) => set("pilotName", value)} />
    </OverlayConfigurator>
  );
}
