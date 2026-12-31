import { BoardSelect, CategorySelect, OverlayConfigurator, baseParams, useOverlayOptions } from "../OverlayControls";

// No live/holding option: the form chart is a long-slot board, and nothing about it changes
// mid-heat.
//
// `thin` decides whether pilots whose consistency rests on a handful of laps are drawn at
// all. On by default and hollow: leaving a pilot off a board they are on reads as a fault,
// and the ring says the figure is not earned yet.
const DEFAULTS = {
  quadrants: true,
  thin: true,
  background: true,
  board: "",
  category: "",
};

const TOGGLES = [
  { key: "background", label: "Show background image" },
  { key: "quadrants", label: "Show quadrant captions" },
  { key: "thin", label: "Include pilots with few laps flown" },
];

// The form chart's options: position against consistency, split into quadrants.
export default function FormChartConfigurator({ open, onClose, boards, categories }) {
  const [opts, set] = useOverlayOptions(DEFAULTS);
  const params = baseParams(opts);
  if (!opts.quadrants) params.set("quadrants", "0");
  if (!opts.thin) params.set("thin", "0");
  if (opts.board) params.set("board", opts.board);
  if (opts.category) params.set("category", opts.category);

  return (
    <OverlayConfigurator
      title="Form Chart"
      note="A board for the long gaps -- the end of qualifying, a break, the screens around the site."
      open={open}
      onClose={onClose}
      toggles={TOGGLES}
      opts={opts}
      onChange={set}
      route="solo/form-chart"
      params={params}
    >
      <BoardSelect value={opts.board} boards={boards} onChange={(value) => set("board", value)} />
      <CategorySelect value={opts.category} categories={categories} onChange={(value) => set("category", value)} />
    </OverlayConfigurator>
  );
}
