import { cn } from "@/lib/utils";

// One block of the Race control page's side panel, with its heading and, on the right, anything
// beside it. `hint` says more about the heading on hover.
export default function Block({ title, hint, aside, className, children }) {
  return (
    <section className={cn("flex flex-col gap-2 rounded-md bg-muted p-2.5", className)}>
      <div className="flex items-baseline justify-between gap-2">
        <h3 title={hint} className="font-cond text-[15px] font-semibold tracking-[0.06em] uppercase">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

// The side column beside the race, whichever view shows it: it stays in view as the page scrolls
// on a wide screen, beside the strip and the race, and drops below the race on a narrow one.
export function SideColumn({ children }) {
  return (
    <aside
      aria-label="The race's details"
      className="flex flex-col gap-3 rounded-lg bg-card p-3 min-[1020px]:sticky min-[1020px]:top-2 min-[1020px]:col-start-2 min-[1020px]:row-span-2 min-[1020px]:row-start-1 min-[1020px]:max-h-[calc(100vh-16px)] min-[1020px]:overflow-auto"
    >
      {children}
    </aside>
  );
}

// The page under the race bar: the strip on top of the wide column, staying mounted as the race
// under it changes, so it keeps its scroll and the focus the arrow keys need; a view puts its race
// and side column in with RaceLayout. The second row takes what the side column needs beyond the
// first, so the strip's row stays its own height.
export function PageGrid({ strip, children }) {
  return (
    <div className="grid items-start gap-2 min-[1020px]:grid-cols-[minmax(0,1fr)_340px] min-[1020px]:grid-rows-[auto_1fr]">
      {strip && <div className="min-w-0 min-[1020px]:col-start-1 min-[1020px]:row-start-1">{strip}</div>}
      {children}
    </div>
  );
}

// A view's race (`main`) under the strip, and its side column (`side`) beside both.
export function RaceLayout({ main, side }) {
  return (
    <>
      <div className="min-w-0 min-[1020px]:col-start-1 min-[1020px]:row-start-2">{main}</div>
      {side}
    </>
  );
}
