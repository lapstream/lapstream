import { Pin } from "lucide-react";
import { Button } from "../ui/button";

// How each running-order state looks on a race chip, and what it means in words.
export const SLOT_STATES = {
  done: { chip: "bg-done text-done-foreground", text: "Raced." },
  next: { chip: "bg-primary text-primary-foreground", text: "Runs next." },
  ready: { chip: "bg-secondary text-foreground", text: "Ready: its pilots are known." },
  wait: {
    chip: "text-faint-foreground bg-[repeating-linear-gradient(135deg,#2c2e32_0_5px,#26282c_5px_10px)]",
    text: "Waiting: its pilots aren't known yet.",
  },
  skipped: {
    chip: "text-faint-foreground line-through",
    text: "Skipped: a later race in the running order has already run.",
  },
  unused: {
    chip: "text-faint-foreground line-through",
    text: "Won't run: the session was stopped before it.",
  },
  "if-needed": {
    chip: "text-muted-foreground",
    text: "Runs only if needed: the race before it decides.",
  },
  "not-needed": {
    chip: "text-faint-foreground line-through",
    text: "Not needed: the race before it settled it.",
  },
};

// The slots of a session split into its rounds (qualifying and finals) or stages
// (brackets), in running order. Each is contiguous in the order and the server labels it, so
// a new row starts where the label changes.
function roundsOf(slots) {
  const rows = [];
  slots.forEach((slot) => {
    const last = rows[rows.length - 1];
    if (last && last.label === slot.label) last.slots.push(slot);
    else rows.push({ round: slot.round, label: slot.label, slots: [slot] });
  });
  return rows;
}

// Where a stopped session stopped, in words.
const stopText = (stop) => {
  if (stop.round === 0) return "Stopped before its first round.";
  return stop.mode === "now" ? `Stopped during round ${stop.round}; its other races won't run.` : `Ends after round ${stop.round}.`;
};

// A session's running controls, the same in its box on the Sessions view and in its side panel:
// whether it is active (or Set active), where it stops, and stopping or carrying on.
export function SessionControls({ session, onActivate, onStop, onResume, busy }) {
  return (
    <>
      {session.active ? (
        <span className="inline-flex items-center gap-1.5 rounded bg-live px-1.5 py-0.5 text-[13px] font-semibold uppercase tracking-[0.06em] text-white">
          Active
        </span>
      ) : (
        <Button disabled={busy} onClick={onActivate} title="Races the timing system runs from now on count here">
          Set active
        </Button>
      )}
      {session.stop && <span className="text-sm text-muted-foreground">{stopText(session.stop)}</span>}
      <div className="ml-auto flex flex-wrap gap-2 empty:hidden">
        {session.stoppable && !session.stop && (
          <>
            <Button disabled={busy} onClick={() => onStop("round")} title="The round in progress finishes; no new round starts">
              Stop after this round
            </Button>
            <Button disabled={busy} onClick={() => onStop("now")} title="The round in progress stops where it is">
              Stop now
            </Button>
          </>
        )}
        {session.stop && (
          <Button disabled={busy} onClick={onResume}>
            Carry on
          </Button>
        )}
      </div>
    </>
  );
}

// One session frame: its name, its running controls, and its races by round, with `children`
// (the line-ups that feed it) below. Clicking the name opens the session's side panel, and
// clicking a race opens the race's, as the canvas does. Sessions share the Sessions view's
// surface, a line between each.
export default function SessionPanel({ session, slots, selected, onSelectSession, selectedSlot, onSelect, onActivate, onStop, onResume, onUnpin, busy, children }) {
  const rows = roundsOf(slots);
  const pinned = session.pinned && slots.find((s) => s.id === session.pinned);
  return (
    <section className="not-first:shadow-[inset_0_1px_0_var(--secondary)]">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
        <h2 className="font-cond text-lg font-semibold uppercase tracking-[0.06em]">
          <button
            type="button"
            aria-pressed={selected}
            onClick={onSelectSession}
            className={`uppercase hover:underline ${selected ? "text-selected" : ""}`}
            title="Show this session in the side panel"
          >
            {session.name}
          </button>
        </h2>
        <SessionControls session={session} onActivate={onActivate} onStop={onStop} onResume={onResume} busy={busy} />
      </header>
      {pinned && (
        <div className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
          <Pin size={14} className="text-link" aria-hidden="true" />
          <span>
            {pinned.code} is moved up to run next.
          </span>
          <button type="button" className="text-link hover:underline disabled:opacity-45" disabled={busy} onClick={onUnpin}>
            Put it back in order
          </button>
        </div>
      )}
      {rows.length === 0 && <p className="px-3 py-3 text-sm text-muted-foreground">{session.stop ? "No races to run." : "No races yet."}</p>}
      {/* The labels take the width of the longest, from "R1" to "Winners round 1". */}
      <div className="grid grid-cols-[max-content_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 px-3 py-3 empty:hidden">
        {rows.map((row) => (
          <div key={`${row.round}-${row.label}-${row.slots[0].id}`} className="contents">
            <div className="whitespace-nowrap font-mono text-[13px] text-faint-foreground">{row.label}</div>
            <div className="flex flex-wrap gap-1">
              {row.slots.map((slot) => {
                const look = SLOT_STATES[slot.state] || SLOT_STATES.ready;
                const isSelected = selectedSlot === slot.id;
                return (
                  <button
                    key={slot.id}
                    type="button"
                    data-slot={slot.id}
                    onClick={() => onSelect(slot.id)}
                    title={`${slot.code}: ${look.text}`}
                    aria-pressed={isSelected}
                    className={`relative h-8 min-w-11 rounded px-2 font-mono text-[13px] font-semibold ${look.chip} ${
                      isSelected ? "outline-2 outline-offset-1 outline-selected" : ""
                    }`}
                  >
                    {slot.code}
                    {session.pinned === slot.id && (
                      <Pin size={11} className="absolute -right-1 -top-1 rounded-full bg-card text-link" aria-label="moved up" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {children}
    </section>
  );
}
