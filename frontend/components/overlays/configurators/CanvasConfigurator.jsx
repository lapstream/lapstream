import { OverlayConfigurator, baseParams, useOverlayOptions } from "../OverlayControls";

const TOGGLES = [
  { key: "background", label: "Show background image" },
  { key: "live", label: "Show live-data signal indicator" },
];

// A configurator for an overlay whose only options are the canvas's own: the background and
// the live-data signal.
export default function CanvasConfigurator({ title, route, open, onClose }) {
  const [opts, set] = useOverlayOptions({ background: true, live: true });

  return (
    <OverlayConfigurator
      title={title}
      open={open}
      onClose={onClose}
      toggles={TOGGLES}
      opts={opts}
      onChange={set}
      route={route}
      params={baseParams(opts)}
    />
  );
}
