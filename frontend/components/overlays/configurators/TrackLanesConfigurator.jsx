import {
  LaneLabelPositionSelect,
  OverlayConfigurator,
  PilotNameSelect,
  baseParams,
  useOverlayOptions,
} from "../OverlayControls";

const DEFAULTS = {
  background: true,
  label: "code",
  labelpos: "both",
  laplines: true,
  live: true,
};

const TOGGLES = [
  { key: "background", label: "Show background" },
  { key: "laplines", label: "Show lap lines" },
  { key: "live", label: "Show live-data signal indicator" },
];

// The track lanes' options: one rail per pilot, filling in their colour as they progress.
export default function TrackLanesConfigurator({ open, onClose }) {
  const [opts, set] = useOverlayOptions(DEFAULTS);
  const params = baseParams(opts);
  if (opts.label !== "code") params.set("label", opts.label);
  if (opts.labelpos !== "both") params.set("labelpos", opts.labelpos);
  if (!opts.laplines) params.set("laplines", "0");

  return (
    <OverlayConfigurator
      title="Track Lanes Overlay"
      open={open}
      onClose={onClose}
      toggles={TOGGLES}
      opts={opts}
      onChange={set}
      route="solo/track-lanes"
      params={params}
    >
      <PilotNameSelect label="Lane labels" value={opts.label} onChange={(value) => set("label", value)} />
      <LaneLabelPositionSelect value={opts.labelpos} onChange={(value) => set("labelpos", value)} />
    </OverlayConfigurator>
  );
}
