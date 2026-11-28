import { DEFAULT_PILOT_NAME_MODE } from "@/lib/pilotName";
import {
  BracketSelect,
  BracketSideSelect,
  BracketViewSelect,
  OverlayConfigurator,
  PilotNameSelect,
  baseParams,
  useOverlayOptions,
} from "../OverlayControls";

// A long-slot board like the form chart. `bracket` names one when the format has several.
const DEFAULTS = {
  background: true,
  view: "whole",
  side: "all",
  pilotName: DEFAULT_PILOT_NAME_MODE,
  bracket: "",
};

const TOGGLES = [{ key: "background", label: "Show background image" }];

// The bracket's options: the event's bracket, drawn as the rule books draw it.
// The follow view draws both sides, so a side only applies to the whole bracket.
export default function BracketConfigurator({ open, onClose, brackets }) {
  const [opts, set] = useOverlayOptions(DEFAULTS);
  const whole = opts.view === "whole";
  const params = baseParams(opts);
  if (!whole) params.set("view", opts.view);
  if (whole && opts.side !== "all") params.set("side", opts.side);
  if (opts.pilotName !== DEFAULT_PILOT_NAME_MODE) params.set("name", opts.pilotName);
  if (opts.bracket) params.set("bracket", opts.bracket);

  return (
    <OverlayConfigurator
      title="Bracket"
      note="Draws a bracket from the event's format. With none in the format, this graphic says so and shows nothing else."
      open={open}
      onClose={onClose}
      toggles={TOGGLES}
      opts={opts}
      onChange={set}
      route="solo/bracket"
      params={params}
    >
      {brackets.length > 1 && (
        <BracketSelect value={opts.bracket} brackets={brackets} onChange={(value) => set("bracket", value)} />
      )}
      <BracketViewSelect value={opts.view} onChange={(value) => set("view", value)} />
      {whole && <BracketSideSelect value={opts.side} onChange={(value) => set("side", value)} />}
      <PilotNameSelect value={opts.pilotName} onChange={(value) => set("pilotName", value)} />
    </OverlayConfigurator>
  );
}
