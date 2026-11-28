import { OverlayConfigurator, baseParams, useOverlayOptions } from "../OverlayControls";

const TOGGLES = [
  { key: "elapsed", label: "Show elapsed race time" },
  { key: "background", label: "Show background image" },
  { key: "live", label: "Show live-data signal indicator" },
];

// The race status's options: the flag state and how long the race has been running.
export default function RaceStatusConfigurator({ open, onClose }) {
  const [opts, set] = useOverlayOptions({ background: true, live: true, elapsed: true });
  const params = baseParams(opts);
  if (!opts.elapsed) params.set("elapsed", "0");

  return (
    <OverlayConfigurator
      title="Race Status"
      open={open}
      onClose={onClose}
      toggles={TOGGLES}
      opts={opts}
      onChange={set}
      route="solo/race-status"
      params={params}
    />
  );
}
