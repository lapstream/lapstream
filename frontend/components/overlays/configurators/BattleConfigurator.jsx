import { DEFAULT_PILOT_NAME_MODE } from "@/lib/pilotName";
import {
  BattlePositionSelect,
  BattleScaleSelect,
  OverlayConfigurator,
  PilotNameSelect,
  baseParams,
  useOverlayOptions,
} from "../OverlayControls";

const DEFAULTS = {
  background: true,
  bar: true,
  gap: true,
  live: true,
  pilotName: DEFAULT_PILOT_NAME_MODE,
  position: "closest",
  scale: 1,
};

const TOGGLES = [
  { key: "background", label: "Show background image" },
  { key: "bar", label: "Show the closeness bar" },
  { key: "gap", label: "Show the gap" },
  { key: "live", label: "Show live-data signal indicator" },
];

// The battle card's options: the fight for one position in the race on screen.
export default function BattleConfigurator({ open, onClose }) {
  const [opts, set] = useOverlayOptions(DEFAULTS);
  const params = baseParams(opts);
  if (opts.position !== "closest") params.set("pos", String(opts.position));
  if (!opts.bar) params.set("bar", "0");
  if (!opts.gap) params.set("gap", "0");
  if (opts.scale !== 1) params.set("scale", String(opts.scale));
  if (opts.pilotName !== DEFAULT_PILOT_NAME_MODE) params.set("pilotname", opts.pilotName);

  return (
    <OverlayConfigurator
      title="Battle Card"
      open={open}
      onClose={onClose}
      toggles={TOGGLES}
      opts={opts}
      onChange={set}
      route="solo/battle"
      params={params}
    >
      <BattlePositionSelect value={opts.position} onChange={(value) => set("position", value)} />
      <BattleScaleSelect value={opts.scale} onChange={(value) => set("scale", value)} />
      <PilotNameSelect value={opts.pilotName} onChange={(value) => set("pilotName", value)} />
    </OverlayConfigurator>
  );
}
