import { DEFAULT_PILOT_NAME_MODE } from "@/lib/pilotName";
import { BoardSelect, CategorySelect, OrderingSelect, OverlayConfigurator, PilotNameSelect, baseParams, useOverlayOptions } from "../OverlayControls";

const DEFAULTS = {
  background: true,
  color: true,
  teamLogo: true,
  code: true,
  name: true,
  headshot: true,
  gapAhead: true,
  gap: true,
  scoreTime: true,
  places: true,
  live: true,
  ordering: "position",
  board: "",
  category: "",
  pilotName: DEFAULT_PILOT_NAME_MODE,
};

const TOGGLES = [
  { key: "background", label: "Show background image" },
  { key: "color", label: "Show team color" },
  { key: "teamLogo", label: "Show team logo" },
  { key: "code", label: "Show short name (3-letter code)" },
  { key: "name", label: "Show name" },
  { key: "headshot", label: "Show headshot" },
  { key: "gapAhead", label: "Show gap (to pilot ahead)" },
  { key: "gap", label: "Show time behind leader" },
  { key: "scoreTime", label: "Show scoring time (best window / race time)" },
  { key: "places", label: "Show position change from the last heat" },
  { key: "live", label: "Show live-data signal indicator" },
];

// The timing tower's options: the event leaderboard with gap and metric columns.
export default function TimingTowerConfigurator({ open, onClose, boards, categories }) {
  const [opts, set] = useOverlayOptions(DEFAULTS);
  const params = baseParams(opts);
  if (!opts.color) params.set("color", "0");
  if (!opts.teamLogo) params.set("teamlogo", "0");
  if (!opts.code) params.set("code", "0");
  if (!opts.name) params.set("name", "0");
  if (!opts.headshot) params.set("headshot", "0");
  if (!opts.gapAhead) params.set("ahead", "0");
  if (!opts.gap) params.set("gap", "0");
  if (!opts.scoreTime) params.set("scoreTime", "0");
  if (!opts.places) params.set("places", "0");
  if (opts.ordering) params.set("ordering", opts.ordering);
  if (opts.board) params.set("board", opts.board);
  if (opts.category) params.set("category", opts.category);
  if (opts.pilotName !== DEFAULT_PILOT_NAME_MODE) params.set("pilotname", opts.pilotName);

  return (
    <OverlayConfigurator
      title="Timing Tower Overlay"
      open={open}
      onClose={onClose}
      toggles={TOGGLES}
      opts={opts}
      onChange={set}
      route="solo/timing-tower"
      params={params}
    >
      <BoardSelect value={opts.board} boards={boards} onChange={(value) => set("board", value)} titled={false} />
      <CategorySelect value={opts.category} categories={categories} onChange={(value) => set("category", value)} titled={false} />
      <OrderingSelect value={opts.ordering} onChange={(value) => set("ordering", value)} />
      <PilotNameSelect value={opts.pilotName} onChange={(value) => set("pilotName", value)} />
    </OverlayConfigurator>
  );
}
