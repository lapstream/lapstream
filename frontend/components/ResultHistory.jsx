// Everything that changed a heat's result, newest first: each saved version (typed in, or a
// switch back to the timing feed) with what it changed from the one before, and last the timing
// feed itself, with the laps it changed while the race ran. Restore makes an older entry current again by saving it as a new version, so
// nothing here is ever lost. The server works out every change; this only words them.
// See server/services/raceStore/official.js: getResultHistory. With no `onRestore` it only lists them.
import { useState } from "react";
import { Button } from "./ui/button";
import { formatMs, formatStamp } from "@/lib/timeUtils";

// How many changes an entry lists before the rest wait behind "show more".
const SHOWN_CHANGES = 8;

// What the entry is, and when.
function entryTitle(entry) {
  if (entry.source === "manual") {
    return { label: "Manual edit", when: `saved ${formatStamp(entry.savedAt) || "?"}` };
  }
  if (entry.versionId) return { label: "Timing feed", when: `switched back ${formatStamp(entry.savedAt) || "?"}` };
  return {
    label: "Timing feed",
    when: entry.finishedAt ? `race finished ${formatStamp(entry.finishedAt)}` : "what the timing system sent",
  };
}

// One change in words. A lap change made by the feed while the race ran carries its time.
function changeText(change) {
  const during = change.changedAt ? ` (during the race, ${formatStamp(change.changedAt)})` : "";
  if (change.kind === "added") return `${change.name} added (${change.count} laps)`;
  if (change.kind === "removed") return `${change.name} removed`;
  if (change.kind === "count") return `${change.name} laps: ${change.from} → ${change.to}`;
  if (change.kind === "dns") return `${change.name} ${change.didNotStart ? "marked" : "no longer marked"} as not starting`;
  if (change.fromMs === null) return `${change.name} lap ${change.lapNumber} added: ${formatMs(change.toMs)}`;
  const to = change.toMs === null ? "removed" : formatMs(change.toMs);
  return `${change.name} lap ${change.lapNumber}: ${formatMs(change.fromMs)} → ${to}${during}`;
}

// One version (or the timing feed), its changes, and Restore when it can be made current.
function HistoryEntry({ entry, busy, onRestore }) {
  const [expanded, setExpanded] = useState(false);
  const { label, when } = entryTitle(entry);
  const changes = expanded ? entry.changes : entry.changes.slice(0, SHOWN_CHANGES);
  const hidden = entry.changes.length - changes.length;
  return (
    <li className="space-y-0.5">
      <div className="flex items-center gap-2">
        <span
          className={`h-2 w-2 shrink-0 rounded-full ${entry.current ? "bg-link" : "ring-1 ring-inset ring-muted-foreground"}`}
          aria-hidden="true"
        />
        <span className="font-semibold">{label}</span>
        <span className="text-faint-foreground">· {when}</span>
        {entry.restoredFrom && (
          <span className="text-faint-foreground">
            · restored from the {formatStamp(entry.restoredFrom.savedAt)} edit
          </span>
        )}
        <span className="flex-1" />
        {entry.current && <span className="text-faint-foreground">current</span>}
        {entry.restorable && onRestore && (
          <Button size="sm" disabled={busy} onClick={() => onRestore(entry)}>
            Restore
          </Button>
        )}
      </div>
      {changes.length > 0 && (
        <ul className="ml-4 space-y-0.5 text-muted-foreground tabular-nums">
          {changes.map((change, idx) => (
            <li key={idx}>{changeText(change)}</li>
          ))}
          {hidden > 0 && (
            <li>
              <button className="text-link hover:underline" onClick={() => setExpanded(true)}>
                show {hidden} more
              </button>
            </li>
          )}
        </ul>
      )}
    </li>
  );
}

// The list, or nothing for a heat only ever scored from the feed, with no feed changes.
export default function ResultHistory({ history, busy, onRestore }) {
  const entries = history || [];
  if (entries.length <= 1 && !entries[0]?.changes.length) return null;
  return (
    <div className="space-y-1.5 text-[13px]">
      <p className="uppercase tracking-[0.08em] text-faint-foreground">History</p>
      <ul className="space-y-2">
        {entries.map((entry) => (
          <HistoryEntry key={entry.versionId ?? "feed"} entry={entry} busy={busy} onRestore={onRestore} />
        ))}
      </ul>
    </div>
  );
}
