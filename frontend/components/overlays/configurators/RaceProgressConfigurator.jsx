import { DEFAULT_PILOT_NAME_MODE } from "@/lib/pilotName";
import { AlternateSelect, OverlayConfigurator, PilotNameSelect, baseParams, useOverlayOptions } from "../OverlayControls";

// Mirrors the overlay's own defaults, so an unconfigured copy is a bare URL.
const DEFAULTS = {
  background: true,
  code: true,
  name: false,
  pilotName: DEFAULT_PILOT_NAME_MODE,
  alternate: "roster",
  debug: false,
  live: true,
};

const TOGGLES = [
  { key: "background", label: "Show background" },
  { key: "code", label: "Show short name (3-letter code)" },
  { key: "name", label: "Show the pilot's name instead of the code" },
  { key: "debug", label: "Show position/pace readout (troubleshooting)" },
  { key: "live", label: "Show live-data signal indicator" },
];

// The race progress bar's options: a live marker per pilot along a lap-by-lap bar.
export default function RaceProgressConfigurator({ open, onClose }) {
  const [opts, set] = useOverlayOptions(DEFAULTS);
  const params = baseParams(opts);
  if (!opts.code) params.set("code", "0");
  if (opts.name) params.set("name", "1");
  if (opts.name && opts.pilotName !== DEFAULT_PILOT_NAME_MODE) params.set("pilotname", opts.pilotName);
  if (opts.alternate !== "roster") params.set("alternate", opts.alternate);
  if (opts.debug) params.set("debug", "1");

  return (
    <OverlayConfigurator
      title="Race Progress Overlay"
      open={open}
      onClose={onClose}
      toggles={TOGGLES}
      opts={opts}
      onChange={set}
      route="solo/track-bar"
      params={params}
    >
      <AlternateSelect value={opts.alternate} onChange={(value) => set("alternate", value)} />
      {opts.name && <PilotNameSelect value={opts.pilotName} onChange={(value) => set("pilotName", value)} />}
    </OverlayConfigurator>
  );
}
