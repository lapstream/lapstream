import { DEFAULT_PILOT_NAME_MODE } from "@/lib/pilotName";
import { BoardSelect, CategorySelect, OverlayConfigurator, PilotNameSelect, baseParams, useOverlayOptions } from "../OverlayControls";

const DEFAULTS = {
  background: true,
  rank: true,
  name: true,
  value: true,
  axis: true,
  groups: true,
  legend: true,
  live: true,
  pilotName: DEFAULT_PILOT_NAME_MODE,
  board: "",
  category: "",
};

const TOGGLES = [
  { key: "background", label: "Show background image" },
  { key: "rank", label: "Show finishing position" },
  { key: "name", label: "Show name" },
  { key: "value", label: "Show time beside each dot" },
  { key: "axis", label: "Show time axis and gridlines" },
  { key: "groups", label: "Show pace group labels" },
  { key: "legend", label: "Show legend" },
  { key: "live", label: "Show live-data signal indicator" },
];

// The pace spread's options: every pilot on one time axis, grouped by pace.
export default function PaceSpreadConfigurator({ open, onClose, boards, categories }) {
  const [opts, set] = useOverlayOptions(DEFAULTS);
  const params = baseParams(opts);
  if (!opts.rank) params.set("rank", "0");
  if (!opts.name) params.set("name", "0");
  if (!opts.value) params.set("value", "0");
  if (!opts.axis) params.set("axis", "0");
  if (opts.board) params.set("board", opts.board);
  if (opts.category) params.set("category", opts.category);
  if (!opts.groups) params.set("groups", "0");
  if (!opts.legend) params.set("legend", "0");
  if (opts.pilotName !== DEFAULT_PILOT_NAME_MODE) params.set("pilotname", opts.pilotName);

  return (
    <OverlayConfigurator
      title="Pace Spread Overlay"
      open={open}
      onClose={onClose}
      toggles={TOGGLES}
      opts={opts}
      onChange={set}
      route="solo/pace-spread"
      params={params}
    >
      <BoardSelect value={opts.board} boards={boards} onChange={(value) => set("board", value)} />
      <CategorySelect value={opts.category} categories={categories} onChange={(value) => set("category", value)} />
      <PilotNameSelect value={opts.pilotName} onChange={(value) => set("pilotName", value)} />
    </OverlayConfigurator>
  );
}
