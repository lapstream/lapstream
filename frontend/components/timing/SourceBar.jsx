import { Button } from "../ui/button";
import { cn } from "@/lib/utils";

// Each state of the timing source, as its pill says it.
const STATES = {
  stopped: { word: "Stopped", dot: "bg-faint-foreground", pill: "bg-muted" },
  running: { word: "Running", dot: "bg-ok", pill: "bg-ok/15" },
  paused: { word: "Paused", dot: "bg-warn", pill: "bg-warn/20" },
};

// The timing source's state, from the settings.
export function sourceState({ sourceEnabled, sourcePaused }) {
  if (!sourceEnabled) return "stopped";
  return sourcePaused ? "paused" : "running";
}

// Start while stopped; Pause or Resume and Stop once started. Race control has no Pause while
// running, as pausing stops it, losing a race staged or under way. With more than one timer, Start and
// Stop say they are for them all, as each split timer has its own (docs/design/split-timing.md, 8).
function SourceButtons({ settings, save }) {
  const state = sourceState(settings);
  const every = settings.source === "race-control" && settings.raceControlTimers.length > 1 ? " all timers" : "";
  if (state === "stopped") {
    return (
      <Button tone="primary" className="h-9 px-4 text-[15px]" onClick={() => save({ sourceEnabled: true, sourcePaused: false })}>
        Start{every}
      </Button>
    );
  }
  return (
    <>
      {state === "paused" ? (
        <Button tone="primary" className="h-9 px-4 text-[15px]" onClick={() => save({ sourceEnabled: true, sourcePaused: false })}>
          Resume
        </Button>
      ) : (
        settings.source !== "race-control" && (
          <Button className="h-9 px-4 text-[15px]" onClick={() => save({ sourceEnabled: true, sourcePaused: true })}>
            Pause
          </Button>
        )
      )}
      <Button tone="danger" className="h-9 px-4 text-[15px]" onClick={() => save({ sourceEnabled: false, sourcePaused: false })}>
        Stop{every}
      </Button>
    </>
  );
}

// The bar across the top of the Timing page once something times the races (docs/design/timing-page.md, 15 and
// 23): what does (`title`), its state, what `children` add, and its buttons.
export default function SourceBar({ title, settings, save, children }) {
  const look = STATES[sourceState(settings)];
  return (
    <section aria-label="How the races are timed" className="flex flex-wrap items-center gap-x-3.5 gap-y-2 border-b border-secondary px-4 py-2.5">
      <h1 className="font-cond text-2xl leading-tight font-bold">{title}</h1>
      <span role="status" className={cn("inline-flex h-[26px] items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium", look.pill)}>
        <span className={cn("size-2 rounded-full", look.dot)} aria-hidden="true" />
        {look.word}
      </span>
      {children}
      <div className="ml-auto flex items-center gap-2.5">
        <SourceButtons settings={settings} save={save} />
      </div>
    </section>
  );
}

// The Timing page's one surface, which the bar and everything under it share.
export const SURFACE = "mb-2 overflow-hidden rounded-lg bg-card";
