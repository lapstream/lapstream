import { useCallback, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";
import { canOpen, seesEveryFlag } from "@/lib/access";
import { healthReadings, healthSummary } from "@/lib/health";
import useDismiss from "../hooks/useDismiss";
import { useSession } from "./auth/SessionGate";

// Each level's look, as the timer pill's (lib/timerHealth.js): grey for something on but idle, green
// while it runs, blue while paused, amber and red for problems.
const LOOKS = {
  off: { dot: "bg-faint-foreground", pill: "bg-secondary text-muted-foreground" },
  ok: { dot: "bg-ok", pill: "bg-ok/15 text-foreground" },
  info: { dot: "bg-link", pill: "bg-secondary text-foreground" },
  warn: { dot: "bg-warn", pill: "bg-warn/20 text-warn" },
  bad: { dot: "bg-destructive", pill: "animate-pulse bg-destructive/25 text-destructive motion-reduce:animate-none" },
};

// The page each reading is set up or worked from, for the details' links.
const PAGES = { source: { href: "/timing", name: "Timing" }, judging: { href: "/judging", name: "Judging" } };

// One line of the details: the reading's dot and words, what it adds, and the way to its page.
function Reading({ reading, level }) {
  const page = PAGES[reading.key];
  return (
    <li className="flex items-start gap-2.5">
      <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", LOOKS[reading.level].dot)} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <div className={cn(reading.level === "bad" && "text-destructive", reading.level === "warn" && "text-warn")}>{reading.text}</div>
        {reading.detail && <div className="text-muted-foreground">{reading.detail}</div>}
      </div>
      {page && canOpen(level, page.href) && (
        <Link to={page.href} className="shrink-0 text-link hover:underline">
          {page.name} ›
        </Link>
      )}
    </li>
  );
}

// The top bar's health pill: what is switched on (the timing source, this page's link to the
// server, judging, recording) as one pill, coloured by the worst of them and naming it, with each
// reading on a click. Nothing while none is on. `race` is the page's live feed
// (hooks/useRaceData.js). Esc or a click elsewhere closes the details.
export default function HealthPill({ race }) {
  const session = useSession();
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, boxRef);
  const level = session?.level || "judge";
  const readings = healthReadings(race, { seesEveryFlag: seesEveryFlag(level) });
  const summary = healthSummary(readings);
  if (!summary) return null;
  const look = LOOKS[summary.level];

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cn("inline-flex h-8 items-center gap-2 rounded-full px-3 text-[13px] hover:brightness-125", look.pill)}
        title="What is running: click for each part"
      >
        <span className={cn("size-2 rounded-full", look.dot)} aria-hidden="true" />
        {summary.text}
        {summary.others > 0 && <span className="text-muted-foreground">+{summary.others} more</span>}
      </button>
      {open && (
        <div role="dialog" aria-label="What is running" className="absolute top-[calc(100%+6px)] right-0 z-50 w-[min(360px,calc(100vw-32px))] rounded-lg bg-popover p-3 text-[13px] shadow-2xl ring-1 ring-secondary">
          <ul className="flex flex-col gap-2">
            {readings.map((reading) => (
              <Reading key={reading.key} reading={reading} level={level} />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
