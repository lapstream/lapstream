import { Eyebrow } from "../ui/eyebrow";
import { ViewSwitch } from "../ui/view-switch";

// The Format tab's views: the session list and the canvas, side by side as two views of one page
// that share its side panel; then Program, the races that have run, which sits here until it
// folds into Format (docs/ideas/program-into-format.md, steps 3 and 4).
const VIEWS = [
  ["/format/sessions", "Sessions"],
  ["/format/canvas", "Canvas"],
  ["/format/program", "Program"],
];

// The bar at the top of each of the Format tab's views: the event the format is for (`title`,
// none while it loads), the views as tabs, and what the view adds after them (`children`). The
// tabs sit in the bar, beside the controls that change the view (Edit opens the canvas), rather
// than on a card of their own: a view is two columns, so there is no one surface for them to head.
export default function FormatBar({ title, children }) {
  return (
    <header className="flex flex-wrap items-center gap-x-4 rounded-lg bg-card pl-3 pr-2">
      <div className="min-h-16 py-2">
        <Eyebrow>Format</Eyebrow>
        {title && <h1 className="font-cond text-xl font-semibold">{title}</h1>}
      </div>
      <ViewSwitch look="bar" label="Format" views={VIEWS} />
      {children}
    </header>
  );
}
