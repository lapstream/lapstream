import { Fragment } from "react";
import { Lock, Pin } from "lucide-react";
import { RepeatItem, SlotChip } from "./SlotChip";
import { isMarkedActive, rowsOf } from "@/lib/raceRows";
import { SWAPS, stopText } from "./words";

const NO_MARKS = new Map();

// The mark of an active session, one that races count towards, wherever a session is shown.
export function ActiveMark() {
  return (
    <span className="inline-flex items-center gap-1.5 rounded bg-live px-1.5 py-0.5 text-[13px] font-semibold uppercase tracking-[0.06em] text-white">
      Active
    </span>
  );
}

// Whether a session is active, where it stopped and whether its results are locked: Format shows
// them, and Race control, where the session is run, changes them.
export function SessionState({ session }) {
  return (
    <>
      {isMarkedActive(session) && <ActiveMark />}
      {session.stop && <span className="text-sm text-muted-foreground">{stopText(session.stop)}</span>}
      {session.resultsLocked && (
        <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
          <Lock size={13} aria-hidden="true" />
          Results locked
        </span>
      )}
    </>
  );
}

// One session on Preview, or several that take turns (`sessions`): each one's name, whether it is active and where it
// stopped, and their races by round, each with a mark when a check is about it (`marks`, the checks' texts by slot),
// a group that repeats ending in its repeat item (`repeats`), and `children` (the draws that
// feed them) below. Clicking a name opens that session's side panel, and clicking a race opens the
// race's, as the canvas does. Sessions share Preview's surface, a line between each.
export default function SessionPanel({ sessions, slots, repeats = [], marks = NO_MARKS, selected, onSelectSession, selectedSlot, onSelect, children }) {
  const rows = rowsOf(slots);
  const pinned = slots.find((slot) => sessions.some((session) => session.pinned === slot.id));
  const [{ turns, stop }] = sessions;
  return (
    <section className="not-first:shadow-[inset_0_1px_0_var(--secondary)]">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
        {sessions.map((session, i) => (
          <Fragment key={session.frame}>
            {i > 0 && <span className="text-sm text-muted-foreground">and</span>}
            <h2 className="font-cond text-lg font-semibold uppercase tracking-[0.06em]">
              <button
                type="button"
                aria-pressed={selected === session.frame}
                onClick={() => onSelectSession(session.frame)}
                className={`uppercase hover:underline ${selected === session.frame ? "text-selected" : ""}`}
                title="Show this session in the side panel"
              >
                {session.name}
              </button>
            </h2>
            <SessionState session={session} />
          </Fragment>
        ))}
        {turns && <span className="ml-auto text-sm text-muted-foreground">Take turns, {SWAPS[turns.by].toLowerCase()}</span>}
      </header>
      {pinned && (
        <p className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
          <Pin size={14} className="text-link" aria-hidden="true" />
          {pinned.inTurns?.label ?? pinned.code} is moved up to run next.
        </p>
      )}
      {rows.length === 0 && <p className="px-3 py-3 text-sm text-muted-foreground">{stop ? "No races to run." : "No races yet."}</p>}
      {/* The labels take the width of the longest, from "R1" to "Winners round 1". */}
      <div className="grid grid-cols-[max-content_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 px-3 py-3 empty:hidden">
        {rows.map((row) => (
          <div key={`${row.label}-${row.slots[0].id}`} className="contents">
            <div className="whitespace-nowrap font-mono text-[13px] text-faint-foreground">{row.label}</div>
            <div className="flex flex-wrap gap-1">
              {row.slots.map((slot) => (
                <Fragment key={slot.id}>
                  <SlotChip slot={slot} marks={marks.get(slot.id)} pinned={slot === pinned} selected={selectedSlot === slot.id} onClick={() => onSelect(slot.id)} />
                  {repeats.filter((item) => item.after === slot.id).map((item) => (
                    <RepeatItem key={`${item.after}-${item.repeats}`} item={item} />
                  ))}
                </Fragment>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="pb-2 empty:hidden">{children}</div>
    </section>
  );
}
