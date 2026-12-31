import { DEFAULT_PILOT_NAME_MODE } from "@/lib/pilotName";
import { columnsParam } from "@/lib/figureColumns";
import { inputClass } from "../../ui/input";
import {
  BoardSelect,
  CategorySelect,
  ColumnsPicker,
  OrderingSelect,
  OverlayConfigurator,
  PilotNameSelect,
  baseParams,
  useOverlayOptions,
} from "../OverlayControls";
import { LEADERBOARD_DEFAULT_COLUMNS, LEADERBOARD_FIGURES, LEADERBOARD_MAX_COLUMNS } from "../LeaderboardWidget";

const DEFAULTS = {
  background: true,
  color: true,
  teamLogo: true,
  headshot: true,
  places: true,
  live: true,
  ordering: "position",
  pilotName: DEFAULT_PILOT_NAME_MODE,
  cols: LEADERBOARD_DEFAULT_COLUMNS,
  // Pilots per group on a board with no finals to group by. Six is a full gate.
  group: 6,
  board: "",
  category: "",
};

const TOGGLES = [
  { key: "background", label: "Show background image" },
  { key: "color", label: "Show team color" },
  { key: "teamLogo", label: "Show team logo" },
  { key: "headshot", label: "Show headshot" },
  { key: "places", label: "Show leaderboard movement" },
  { key: "live", label: "Show live-data signal indicator" },
];

// The leaderboard's options: event standings as a table, on a board the format names.
export default function LeaderboardConfigurator({ open, onClose, boards, categories }) {
  const [opts, set] = useOverlayOptions(DEFAULTS);
  const params = baseParams(opts);
  if (!opts.color) params.set("color", "0");
  if (!opts.teamLogo) params.set("teamlogo", "0");
  if (!opts.headshot) params.set("headshot", "0");
  if (!opts.places) params.set("places", "0");
  const cols = columnsParam(opts.cols, LEADERBOARD_DEFAULT_COLUMNS);
  if (cols !== null) params.set("cols", cols);
  if (opts.ordering) params.set("ordering", opts.ordering);
  if (opts.pilotName !== DEFAULT_PILOT_NAME_MODE) params.set("name", opts.pilotName);
  if (Number(opts.group) !== 6) params.set("group", String(opts.group));
  if (opts.board) params.set("board", opts.board);
  if (opts.category) params.set("category", opts.category);

  return (
    <OverlayConfigurator
      title="Leaderboard Overlay"
      open={open}
      onClose={onClose}
      toggles={TOGGLES}
      opts={opts}
      onChange={set}
      route="solo/leaderboard"
      params={params}
    >
      <BoardSelect value={opts.board} boards={boards} onChange={(value) => set("board", value)} />
      <CategorySelect value={opts.category} categories={categories} onChange={(value) => set("category", value)} />
      <ColumnsPicker
        figures={LEADERBOARD_FIGURES}
        max={LEADERBOARD_MAX_COLUMNS}
        value={opts.cols}
        onChange={(value) => set("cols", value)}
      >
        The figures after each callsign, left to right. Top speed and pit stops are the
        pilot&apos;s across the event, and stay hidden until someone on the board has a reading.
      </ColumnsPicker>
      <OrderingSelect value={opts.ordering} onChange={(value) => set("ordering", value)} />
      <PilotNameSelect value={opts.pilotName} onChange={(value) => set("pilotName", value)} />
      <div className="space-y-2">
        <label htmlFor="leaderboard-group-size" className="text-sm font-medium">Pilots per group</label>
        <input
          id="leaderboard-group-size"
          type="number"
          min="1"
          max="12"
          value={opts.group}
          onChange={(event) => set("group", event.target.value)}
          className={inputClass}
        />
        <p className="text-xs text-faint-foreground">
          When the leaderboard decides who goes into which final, it is grouped by those finals,
          each with its letter. Any other leaderboard is split into groups of this size.
        </p>
      </div>
    </OverlayConfigurator>
  );
}
