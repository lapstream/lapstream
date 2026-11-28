import { ViewSwitch } from "../ui/view-switch";

// The Format tab's views: the session list and the canvas, side by side as two views of one page
// that share its side panel; then Program, the races that have run, which sits here until it
// folds into Format (docs/ideas/program-into-format.md, steps 3 and 4).
const VIEWS = [
  ["/format/sessions", "Sessions"],
  ["/format/canvas", "Canvas"],
  ["/format/program", "Program"],
];

// The switch between the Format tab's views, at the top of each.
export default function FormatViews() {
  return <ViewSwitch label="Format" views={VIEWS} />;
}
