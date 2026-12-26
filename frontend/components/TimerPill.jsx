import { useCallback, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { TIMER_LOOKS, secondsSince } from "@/lib/timerHealth";
import useServerNow from "../hooks/useServerNow";
import useDismiss from "../hooks/useDismiss";
import TimersPanel from "./TimersPanel";

// The split timers gone quiet, in words: "Split 2 quiet", "Splits 1 and 2 quiet". Null with none; one
// stopped by itself isn't, as somebody chose it.
function quietSplitsText(splits) {
  const quiet = splits.filter((split) => !split.stopped && split.level === "quiet").map(({ split }) => String(split));
  return quiet.length ? `Split${quiet.length === 1 ? "" : "s"} ${new Intl.ListFormat("en-GB").format(quiet)} quiet` : null;
}

// What the pill says: with one timer its name and state, and with more how many are working, so it reads as being
// about them all. The start/finish timer gone silent is named by its place instead, as its colour is.
function pillText(timer, splits, now) {
  const state = timer.level === "live" ? "working" : timer.lastHeardAtMs === null ? "not heard" : `nothing for ${secondsSince(timer.lastHeardAtMs, now)} s`;
  if (!splits.length) return { name: timer.name, state };
  if (timer.level !== "live") return { name: "Start/finish line", state };
  const every = splits.length + 1;
  const working = 1 + splits.filter((split) => !split.stopped && split.level !== "quiet").length;
  return { name: working === every ? `${every} timers` : `${working} of ${every} timers`, state };
}

// The timers' pill in the race bar, on every admin page: whether they are
// working (pillText), and how each one is doing on a click (`timer`, race control's, with the
// race's `seats` to name its pilots; `isAdmin` for the way to each one's settings). Esc or a
// click elsewhere closes them. The pill's colour is the start/finish timer's alone, so its red always means laps are
// being lost; a split timer gone quiet (`splits`) is an amber note beside it (docs/design/split-timing.md, 6).
export default function TimerPill({ timer, splits, seats, serverNow, isAdmin }) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);
  const now = useServerNow(serverNow, open || timer.level !== "live", 500);
  const quietSplits = quietSplitsText(splits);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, boxRef);
  const look = TIMER_LOOKS[timer.level];
  const { name, state } = pillText(timer, splits, now);
  return (
    <div ref={boxRef} className="relative ml-auto flex items-center gap-2">
      {quietSplits && (
        <button type="button" onClick={() => setOpen(!open)} className="text-[13px] text-warn hover:underline" title="Laps are still being timed. Click to see how each timer is doing.">
          {quietSplits}
        </button>
      )}
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cn("inline-flex h-8 items-center gap-2 rounded-full px-3 text-[13px] hover:brightness-125", look.pill, timer.level === "quiet" && "animate-pulse motion-reduce:animate-none")}
        title="Click to see how each timer is doing"
      >
        <span className={cn("size-2 rounded-full", look.dot)} aria-hidden="true" />
        {name} <span className={cn(timer.level === "live" && "text-muted-foreground")}>{state}</span>
        <ChevronDown size={14} aria-hidden="true" className="-mr-1" />
      </button>
      {open && <TimersPanel timer={timer} splits={splits} seats={seats} now={now} isAdmin={isAdmin} onClose={close} />}
    </div>
  );
}
