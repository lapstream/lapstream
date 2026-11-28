import { OverlayConfigurator, PilotNameSelect, baseParams, useOverlayOptions } from "../OverlayControls";

// Mirrors the overlay's own defaults, so an unconfigured copy is a bare URL.
const DEFAULTS = {
  background: true,
  arrows: true,
  live: true,
  pilotName: "code",
};

const TOGGLES = [
  { key: "background", label: "Show background image" },
  { key: "arrows", label: "Show direction arrows" },
  { key: "live", label: "Show live-data signal indicator" },
];

// The track map's options: the event's traced track with a dot per pilot going round it.
export default function TrackMapConfigurator({ open, onClose }) {
  const [opts, set] = useOverlayOptions(DEFAULTS);
  const params = baseParams(opts);
  if (!opts.arrows) params.set("arrows", "0");
  if (opts.pilotName !== DEFAULTS.pilotName) params.set("pilotname", opts.pilotName);

  return (
    <OverlayConfigurator
      title="Track Map"
      note="Draws the active event's track, traced on its Track map page from the Events page."
      open={open}
      onClose={onClose}
      toggles={TOGGLES}
      opts={opts}
      onChange={set}
      route="solo/track-map"
      params={params}
    >
      <PilotNameSelect allowHidden label="Label beside each dot" value={opts.pilotName} onChange={(value) => set("pilotName", value)} />
    </OverlayConfigurator>
  );
}
