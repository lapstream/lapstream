import { useState } from "react";
import { Button } from "../ui/button";
import { inputClass } from "../ui/input";
import { api } from "@/lib/api";
import HeatRow from "./HeatRow";
import { heatRoundKey, orderedHeats, sessionRounds } from "./heatOrder";
import { RowActions } from "./actions";

// One session in the Program tree: making it active, Edit and Delete, a filter by round, and
// its heats with their results. It owns the round filter, and which heats' results are open
// with what they loaded: fetched on a heat's first open and then kept, since nothing on this
// page changes a heat's results but a retry or an edit inside them.
export default function SessionBlock({ session, selection, activating, deleting, onActivate, onEdit, onDelete, onEditHeat, onDeleteHeat, onAddHeat, onReload }) {
  const [roundFilter, setRoundFilter] = useState("");
  const [expandedHeats, setExpandedHeats] = useState(() => new Set());
  const [heatResults, setHeatResults] = useState({});
  const selected = selection.type === "session" && String(selection.sessionId) === String(session.id);
  const rounds = sessionRounds(session);
  const heats = orderedHeats(session);
  const visibleHeats = roundFilter ? heats.filter((heat) => heatRoundKey(heat) === roundFilter) : heats;

  // Loads one heat's lap-by-lap results. A failure is scoped to the one accordion that failed
  // rather than blanking the page.
  const fetchHeatResults = async (heatId) => {
    setHeatResults((prev) => ({ ...prev, [heatId]: { loading: true, data: null, error: null } }));
    try {
      const data = await api.get(`/api/heats/${heatId}/results`);
      setHeatResults((prev) => ({ ...prev, [heatId]: { loading: false, data, error: null } }));
    } catch (err) {
      console.error(err);
      setHeatResults((prev) => ({ ...prev, [heatId]: { loading: false, data: null, error: err.message } }));
    }
  };

  // Opens or closes a heat's results, fetching on first open only.
  const toggleHeatResults = (heatId) => {
    const key = String(heatId);
    setExpandedHeats((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
        if (!heatResults[key]) fetchHeatResults(key);
      }
      return next;
    });
  };

  return (
    <div
      className={`space-y-3 rounded-lg bg-muted p-3 ${
        selected ? "shadow-[0_0_0_1px_var(--selected)]" : ""
      }`}
    >
      <div className="flex flex-wrap items-center gap-2 font-semibold">
        <span className="font-mono text-faint-foreground">S{session.orderNumber || "?"}</span>
        <span className="font-cond text-lg">{session.name}</span>
        {session.isActive ? (
          <span className="rounded bg-ok/10 px-1.5 py-0.5 text-[13px] font-semibold uppercase tracking-[0.06em] text-ok">
            Active
          </span>
        ) : (
          <Button size="sm" disabled={activating} onClick={onActivate}>
            Set active
          </Button>
        )}
        <div className="flex items-center gap-2">
          <RowActions selected={selected} deleting={deleting} onEdit={onEdit} onDelete={onDelete} />
        </div>
        {rounds.length > 1 && (
          <select
            value={roundFilter}
            onChange={(e) => setRoundFilter(e.target.value)}
            className={`${inputClass} ml-auto h-7 w-auto max-w-[200px] text-[13px] font-normal`}
            aria-label={`Filter ${session.name} by round`}
          >
            <option value="">All rounds ({session.heats.length})</option>
            {rounds.map((round) => (
              <option key={round.key} value={round.key}>
                {round.label} ({session.heats.filter((h) => heatRoundKey(h) === round.key).length})
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="space-y-2">
        {visibleHeats.map((heat) => (
          <HeatRow
            key={heat.id}
            heat={heat}
            selected={selection.type === "heat" && String(selection.heatId) === String(heat.id) && String(selection.sessionId) === String(session.id)}
            expanded={expandedHeats.has(String(heat.id))}
            results={heatResults[String(heat.id)] || {}}
            deleting={deleting}
            onToggle={() => toggleHeatResults(heat.id)}
            onRetry={() => fetchHeatResults(String(heat.id))}
            onResultsChanged={() => {
              fetchHeatResults(String(heat.id));
              onReload();
            }}
            onEdit={() => onEditHeat(heat.id)}
            onDelete={() => onDeleteHeat(heat.id)}
          />
        ))}
        <Button size="sm" className="mx-auto flex" onClick={onAddHeat}>
          + Add race
        </Button>
      </div>
    </div>
  );
}
