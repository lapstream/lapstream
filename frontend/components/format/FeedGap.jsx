import { TriangleAlert } from "lucide-react";

const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const minutes = (ms) => {
  const m = Math.max(1, Math.round(ms / 60000));
  return `${m} minute${m === 1 ? "" : "s"}`;
};

// The warning after the timing feed dropped out: a race that finished meanwhile never reached
// its slot, so the running order may be behind until someone checks it.
export default function FeedGap({ gap, onDismiss, busy }) {
  return (
    <div className="flex flex-wrap items-start gap-3 rounded-lg bg-warn/10 px-3 py-2 text-sm">
      <TriangleAlert size={16} className="mt-0.5 shrink-0 text-warn" aria-hidden="true" />
      <p className="min-w-0 flex-1">
        {gap.ongoing
          ? `The timing feed has been down since ${clock(gap.startedAtMs)}. A race that finishes while it is down won't be counted.`
          : `The timing feed was down for ${minutes(gap.durationMs)} from ${clock(gap.startedAtMs)}. A race that finished then won't have been counted: check the running order, and count any such race by hand.`}
      </p>
      {!gap.ongoing && (
        <button type="button" className="text-link hover:underline disabled:opacity-45" disabled={busy} onClick={onDismiss}>
          Checked
        </button>
      )}
    </div>
  );
}
