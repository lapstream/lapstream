import { Link } from "react-router-dom";
import HeatResultsPanel from "../HeatResultsPanel";
import { RowActions } from "./actions";
import { heatRoundLabel } from "./heatOrder";

// One heat in the Program tree: its name and badges, which open its results; Edit and Delete;
// its pilots, laps, start and finish. The results' open state and data are the session
// block's (`expanded`, `results`), so they survive the round filter hiding the heat.
export default function HeatRow({ heat, selected, expanded, results, deleting, onToggle, onRetry, onResultsChanged, onEdit, onDelete }) {
  const roundLabel = heatRoundLabel(heat);
  return (
    <div
      className={`space-y-2 rounded-lg bg-card p-3 ${
        selected ? "shadow-[0_0_0_1px_var(--selected)]" : ""
      }`}
    >
      <div className="flex items-center gap-2 text-sm">
        {/* The whole title block is the disclosure control, not just
            the chevron -- a 16px glyph is a poor click target and this
            is the primary way into a heat's results. Edit/Delete stay
            outside it: nesting a button inside a button is invalid and
            would fire both. */}
        <button
          className="-mx-1 flex min-w-0 flex-1 flex-wrap items-center gap-2 rounded px-1 py-1 text-left hover:bg-muted"
          aria-expanded={expanded}
          aria-label={expanded ? "Hide results" : "Show results"}
          onClick={onToggle}
        >
          <span className="w-3 shrink-0 text-faint-foreground">{expanded ? "▾" : "▸"}</span>
          <span className="font-semibold">{heat.label || heat.raceName || "Heat"}</span>
          {roundLabel && (
            <span className="rounded px-1.5 py-0.5 text-[13px] uppercase tracking-[0.06em] text-muted-foreground">
              {roundLabel}
            </span>
          )}
          {heat.slot && (
            <span
              className="rounded bg-done px-1.5 py-0.5 font-mono text-[13px] font-semibold text-done-foreground"
              title={`Counts as ${heat.slot.name} in the event's format`}
            >
              {heat.slot.name}
            </span>
          )}
          {(heat.runNumber ?? 1) > 1 && (
            <span className="rounded bg-warn/10 px-1.5 py-0.5 text-[13px] text-warn" title="The same round and heat, run again">
              Run {heat.runNumber}
            </span>
          )}
          {heat.officialSource && (
            <span className="rounded bg-link/10 px-1.5 py-0.5 text-[13px] text-link" title="Scored from a manual edit">
              Manual edit
            </span>
          )}
          {heat.lapCountMismatches > 0 && (
            <span
              className="rounded bg-warn/10 px-1.5 py-0.5 text-[13px] text-warn"
              title={`For ${heat.lapCountMismatches === 1 ? "1 pilot" : `${heat.lapCountMismatches} pilots`}, the timing system's lap count doesn't match the laps it listed: it voided or credited a lap without saying which. Edit this race to get the times right.`}
            >
              Check laps
            </span>
          )}
          {heat.penaltiesToEnter > 0 && (
            <span
              className="rounded bg-warn/10 px-1.5 py-0.5 text-[13px] text-warn"
              title="Penalties the head judge gave in this race that the race director hasn't yet ticked off as entered in the timing system. They are listed under its results."
            >
              {heat.penaltiesToEnter === 1 ? "1 penalty to enter" : `${heat.penaltiesToEnter} penalties to enter`}
            </span>
          )}
        </button>
        <div className="flex items-center gap-2 shrink-0">
          {/* A race race control ran: its timeline, to look at or change. */}
          {heat.ranOnRaceControl === 1 && (
            <Link to={`/race-control?heat=${heat.id}`} className="inline-flex h-7 items-center rounded-md bg-secondary px-2 text-[13px] font-medium hover:bg-accent">
              Open on Race control
            </Link>
          )}
          <RowActions selected={selected} deleting={deleting} onEdit={onEdit} onDelete={onDelete} />
        </div>
      </div>
      <div className="grid grid-cols-4 gap-x-3 gap-y-1 text-[13px]">
        <span className="flex items-center gap-1">
          <span className="text-faint-foreground">Pilots</span>
          <span className="font-semibold tabular-nums">{heat.pilots ?? heat.pilotCount ?? "?"}</span>
        </span>
        <span className="flex items-center gap-1">
          <span className="text-faint-foreground">Laps</span>
          <span className="font-semibold tabular-nums">{heat.laps ?? heat.lapCount ?? "?"}</span>
        </span>
        <span className="flex items-center gap-1">
          <span className="text-faint-foreground">Start</span>
          <span className="font-semibold tabular-nums">{heat.startedAt ? new Date(heat.startedAt).toLocaleString() : "?"}</span>
        </span>
        <span className="flex items-center gap-1">
          <span className="text-faint-foreground">Finish</span>
          <span className="font-semibold tabular-nums">{heat.finishedAt ? new Date(heat.finishedAt).toLocaleString() : "?"}</span>
        </span>
      </div>
      {expanded && (
        <HeatResultsPanel
          data={results.data}
          loading={results.loading}
          error={results.error}
          onRetry={onRetry}
          onChanged={onResultsChanged}
        />
      )}
    </div>
  );
}
