import { Button } from "../ui/button";
import { Eyebrow } from "../ui/eyebrow";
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

// The Timing page's heading once something times the races (docs/design/timing-page.md, 15 and
// 23): the path, `title` with the few words naming it (`tag`) and any `icon` before it, the
// lines `children` give under it, and the source's state with its buttons. A save the server
// refuses shows its reason.
export default function SourceHeading({ icon, title, tag, settings, save, children }) {
  const look = STATES[sourceState(settings)];
  return (
    <section aria-label="How the races are timed" className="mb-2 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg bg-card px-5 py-4">
      {icon}
      <div className="min-w-0 flex-[1_1_420px]">
        <Eyebrow className="text-faint-foreground">The races are timed by</Eyebrow>
        <h1 className="mt-0.5 font-cond text-[30px] leading-tight font-bold">
          {title} <span className="text-lg font-semibold text-muted-foreground">{tag}</span>
        </h1>
        {children}
      </div>
      <div className="flex items-center gap-2.5">
        <span role="status" className={cn("inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-sm font-semibold", look.pill)}>
          <span className={cn("size-2 rounded-full", look.dot)} aria-hidden="true" />
          {look.word}
        </span>
        <SourceButtons settings={settings} save={save} />
      </div>
    </section>
  );
}
