// HeatResultsPanel renders one heat's results, lap by lap, in finishing order, says where
// they came from and how old they are, and lets an operator type in (or fix) them, or mark
// a pilot who did not start.
//
// Two sources, in the words the page uses:
//   Manual edit   typed in here
//   Timing feed   what the timing system sent during the race
// A race shows its newest saved result -- a manual edit, or a switch back to the timing feed --
// and the timing feed when that has none. Changes go to the race
// (server/routes/raceResults.js), whether or not it counts in a slot. Every save is kept, and
// the history under the results restores any of them. Nothing touches the timing-feed data.
// See docs/design/slot-races.md.
// Times are milliseconds, except in the editor, which works in the seconds they are typed in;
// the server never sends a formatted string.
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { inputClass } from "./ui/input";
import { api } from "@/lib/api";
import { formatStamp } from "@/lib/timeUtils";
import ResultHistory from "./ResultHistory";
import PenaltyChecklist from "./PenaltyChecklist";

function formatMs(ms) {
  if (!Number.isFinite(ms)) return "—";
  const seconds = ms / 1000;
  if (seconds < 60) return seconds.toFixed(3);
  const mins = Math.floor(seconds / 60);
  const rest = seconds - mins * 60;
  return `${mins}:${rest.toFixed(3).padStart(6, "0")}`;
}

const RANKING_LABELS = {
  race_result: "Race result",
  consecutive: "Best consecutive",
  fastest_laps: "Average of fastest laps",
};

// The scored figure's column heading: the N-lap window, or the N fastest laps' average. N
// follows the race rather than assuming 3 -- a format group can set its own.
function scoreLabel(onFastest, scoringLaps) {
  return onFastest ? `Avg ${scoringLaps}` : `Best ${scoringLaps}`;
}

// The laps that figure is made of, in words.
function scoreName(onFastest, scoringLaps) {
  return onFastest ? `${scoringLaps} fastest laps` : `best ${scoringLaps} window`;
}

// Sits against the LAP COUNT rather than the pilot name -- it is a statement about the
// count, and spelled out beside the name it wrapped onto a second line and made one row
// taller than its neighbours. The full explanation lives in the tooltip.
//
// Purely informational: the official result can credit a pilot more laps than it gives
// individual times for (a lap the timing missed, still counted for position), and
// that shows up here as a fact about the data, not something this page offers to fix.
function DiscrepancyBadge({ kind, credited, timed }) {
  if (!kind) return null;
  const isCredited = kind === "credited";
  const delta = credited - timed;
  return (
    <span
      title={
        isCredited
          ? `Officially ${credited} laps, ${timed} timed. ${delta} lap${delta === 1 ? " was" : "s were"} credited with no time recorded — counting toward position only, not the average, best lap or scoring window.`
          : `Officially ${credited} laps, ${timed} timed. A lap was voided without saying which one, so the times here still include it.`
      }
      className={`ml-1 rounded px-1 py-px align-middle text-[13px] font-semibold ${
        isCredited ? "bg-warn/10 text-warn" : "bg-destructive/10 text-destructive"
      }`}
    >
      {delta > 0 ? `+${delta}` : String(delta)}
    </span>
  );
}

// What a judged race's penalties did to a pilot's lap count, beside it: "−2", with the timing
// system's count in the tooltip. A lap penalty whose lap the feed has changed since strikes
// nothing; it is flagged here, for the head judge to give again on the right lap.
function LapsAdjustment({ adjustments }) {
  if (!adjustments) return null;
  const lost = adjustments.list.filter((penalty) => penalty.status === "lap-not-found");
  return (
    <>
      {adjustments.lapsOff > 0 && (
        <span
          title={`Judged: ${adjustments.lapsOff} off by penalties. Timing system: ${adjustments.timing.laps}.`}
          className="ml-1 rounded bg-destructive/10 px-1 py-px align-middle text-[13px] font-semibold text-destructive"
        >
          −{adjustments.lapsOff}
        </span>
      )}
      {lost.length > 0 && (
        <span
          title={`${lost.map((penalty) => `${penalty.name} (lap ${penalty.lapNumber})`).join(", ")}: the timing feed has changed that lap since, so the penalty strikes nothing. Withdraw it and give it again on the right lap.`}
          className="ml-1 rounded bg-warn/10 px-1 py-px align-middle text-[13px] font-semibold text-warn"
        >
          lap?
        </span>
      )}
    </>
  );
}

// A judged race's seconds on a pilot's time: added once the race has run, pending before.
function SecondsAdjustment({ adjustments }) {
  if (!adjustments || !(adjustments.secondsAdded || adjustments.secondsPending)) return null;
  const pending = adjustments.secondsPending > 0;
  const seconds = pending ? adjustments.secondsPending : adjustments.secondsAdded;
  return (
    <span
      title={
        pending
          ? `${seconds}s of penalties, added when the race has run.`
          : `Judged: ${seconds}s added by penalties. Timing system: ${formatMs(adjustments.timing.totalTimeMs)}.`
      }
      className="ml-1 rounded bg-destructive/10 px-1 py-px align-middle text-[13px] font-semibold text-destructive"
    >
      +{seconds}s{pending ? " pending" : ""}
    </span>
  );
}

// Did not start: the pilot scores nothing in this race. Marking or unmarking it saves a new
// version of the race's result, so it is in the history and can be restored. Offered only for
// a pilot with no laps -- one who flew a lap started -- and with no `onSet` only shown.
function StartMark({ row, busy, onSet }) {
  if (row.didNotStart) {
    return (
      <span className="inline-flex items-center gap-1">
        <span
          className="rounded bg-secondary px-1 py-px text-[13px] font-semibold text-muted-foreground"
          title="Did not start: scores nothing in this race"
        >
          DNS
        </span>
        {onSet && (
          <button
            className="text-[13px] text-link hover:underline disabled:opacity-45"
            disabled={busy}
            onClick={() => onSet(false)}
          >
            undo
          </button>
        )}
      </span>
    );
  }
  // The laps flown, not the count: a judged race's penalties can take that to none.
  if (!onSet || row.laps > 0 || row.lapList?.length) return null;
  return (
    <button
      className="text-[13px] text-link hover:underline disabled:opacity-45"
      disabled={busy}
      onClick={() => onSet(true)}
      title="Did not start: scores nothing in this race"
    >
      Mark DNS
    </button>
  );
}

// One lap, as a chip that opens the editor on it (only a label without `onEdit`). A lap with no
// time is shown as "credited" rather than a blank time -- the official result counted it
// toward position without ever recording how long it took.
function LapChip({ lap, isPilotBest, isHeatBest, inWindow, windowName, onEdit }) {
  const untimed = !lap.timed;

  const tone = lap.struck
    ? "bg-muted text-faint-foreground line-through"
    : untimed
      ? "bg-warn/5 text-warn"
      : isHeatBest
        ? "bg-fastest/20 text-fastest"
        : isPilotBest
          ? "bg-ok/10 text-ok"
          : "bg-muted text-foreground";

  const title = lap.struck
    ? `Lap ${lap.lapNumber} doesn't count: a penalty struck it`
    : untimed
      ? "Credited with no time recorded — counts toward position only, not the average, best lap or scoring window."
      : [
          `Lap ${lap.lapNumber}`,
          isHeatBest ? "fastest lap of the race" : null,
          isPilotBest && !isHeatBest ? "pilot's best in this race" : null,
          inWindow ? `counts toward the ${windowName}` : null,
        ]
          .filter(Boolean)
          .join(" — ");

  const Chip = onEdit ? "button" : "span";
  return (
    <Chip
      title={onEdit ? `${title} — click to edit` : title}
      onClick={onEdit || undefined}
      className={cn(
        "inline-flex items-baseline gap-1 rounded px-1.5 py-0.5 text-[13px] tabular-nums",
        onEdit && "hover:brightness-125",
        tone,
        inWindow && "ring-1 ring-inset ring-link/50"
      )}
    >
      {!untimed && <span className="text-[13px] opacity-60">{lap.lapNumber}</span>}
      <span className="font-semibold">{untimed ? "credited" : formatMs(lap.lapTimeMs)}</span>
    </Chip>
  );
}

// Where this heat's numbers come from, and how old they are.
function SourceLine({ data }) {
  const { official, heat } = data;
  let label;
  let tone;
  let stamp;
  if (official) {
    label = "Manual edit";
    tone = "text-link bg-link/10";
    stamp = `saved ${formatStamp(official.savedAt) || "?"}`;
  } else {
    label = "Timing feed";
    tone = "text-muted-foreground bg-muted";
    stamp = heat?.finishedAt
      ? `race finished ${formatStamp(heat.finishedAt)}`
      : heat?.startedAt
        ? `race started ${formatStamp(heat.startedAt)}, no finish recorded`
        : null;
  }
  return (
    <span className="flex items-center gap-2 flex-wrap">
      <span className="text-[13px] text-muted-foreground">Source:</span>
      <span className={`text-[13px] font-semibold rounded px-1.5 py-0.5 ${tone}`}>{label}</span>
      {stamp && (
        <span className="text-[13px] text-faint-foreground">{stamp}</span>
      )}
    </span>
  );
}

// "31.204 30.991 x 32.1" -> [31.204, 30.991, null, 32.1]. "x" (or "-") is a lap credited
// with no time. Returns { laps } or { error }.
function parseLaps(text) {
  const tokens = String(text || "").trim().split(/[\s,;]+/).filter(Boolean);
  const laps = [];
  for (const token of tokens) {
    if (/^[x-]$/i.test(token)) {
      laps.push(null);
      continue;
    }
    const value = Number(token);
    if (!Number.isFinite(value) || value <= 0) return { error: `"${token}" is not a lap time` };
    laps.push(value);
  }
  return { laps };
}

// Where the `n`th lap (from 0) sits in a line of lap times, as [start, end], or null.
function lapRange(text, n) {
  const token = /[^\s,;]+/g;
  for (let i = 0, match = token.exec(text); match; i += 1, match = token.exec(text)) {
    if (i === n) return [match.index, match.index + match[0].length];
  }
  return null;
}

// Seconds, a credited lap as null -> "31.204 x".
const lapsToText = (laps = []) => laps.map((lap) => (lap === null ? "x" : lap.toFixed(3))).join(" ");

const blankRow = () => ({ pilotId: "", lapsText: "", didNotStart: false });

// Typing in a race's result: one row per pilot, laps as a line of times. It starts from the
// server's copy of what a race shows now (`copyPath`) -- not the table above, which shows a lap
// credited with no time as a count, not a lap -- or, for a race typed in from nothing, a blank
// row for each of `blankFor`'s pilot ids. `onSave(body)` sends the body PUT
// /api/heats/:id/result takes; `note` says what saving does. `focus` ({ pilotId, lapIndex })
// opens it on one lap, selected, as clicking a lap chip does.
export function ResultsEditor({ copyPath = null, blankFor = null, onSave, note, saveLabel = "Save manual result", focus, onCancel, onSaved }) {
  const [pilots, setPilots] = useState([]);
  // Null until the copy has arrived; a blank sheet has its rows from the start.
  const [rows, setRows] = useState(() => (blankFor ? blankFor.map((pilotId) => ({ ...blankRow(), pilotId: String(pilotId) })) : null));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const lapInputs = useRef([]);
  const loaded = rows !== null;

  useEffect(() => {
    let cancelled = false;
    Promise.all([api.get("/api/pilots"), copyPath ? api.get(copyPath) : null])
      .then(([list, copy]) => {
        if (cancelled) return;
        setPilots(list || []);
        if (!copy) return;
        const copied = copy.results.map((row) => ({
          pilotId: String(row.pilotId),
          lapsText: lapsToText(row.laps),
          didNotStart: row.didNotStart,
        }));
        setRows(copied.length ? copied : [blankRow()]);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, [copyPath]);

  // Once, when the copy has arrived: after that the rows are being typed into.
  useEffect(() => {
    if (!loaded || !focus) return;
    const input = lapInputs.current[rows.findIndex((row) => row.pilotId === String(focus.pilotId))];
    if (!input) return;
    input.focus();
    const range = lapRange(input.value, focus.lapIndex);
    if (range) input.setSelectionRange(...range);
  }, [loaded]);

  if (!loaded) {
    return (
      <div className="flex items-center gap-2">
        <p className={cn("text-[13px]", error ? "text-destructive" : "text-faint-foreground")}>
          {error || "Loading the result…"}
        </p>
        <span className="flex-1" />
        <Button size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    );
  }

  const update = (idx, patch) =>
    setRows((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  const parsed = rows.map((row) => parseLaps(row.lapsText));
  const chosen = rows.map((row) => row.pilotId).filter(Boolean);
  const duplicate = chosen.find((id, i) => chosen.indexOf(id) !== i);

  async function save() {
    setError(null);
    if (rows.some((row) => !row.pilotId)) return setError("Every row needs a pilot");
    if (duplicate) return setError("A pilot is listed twice");
    const bad = parsed.find((p) => p.error);
    if (bad) return setError(bad.error);
    if (rows.some((row, idx) => row.didNotStart && parsed[idx].laps.length)) {
      return setError("A pilot who did not start has no laps");
    }
    setSaving(true);
    try {
      await onSave({
        results: rows.map((row, idx) => ({
          pilotId: Number(row.pilotId),
          laps: parsed[idx].laps,
          didNotStart: row.didNotStart,
        })),
      });
      onSaved?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-2">
      <p className="text-[13px] leading-relaxed text-muted-foreground">
        Lap times in seconds, separated by spaces — e.g.{" "}
        <span className="font-mono text-foreground">31.204 30.991 32.1</span>. Use{" "}
        <span className="font-mono text-foreground">x</span> for a lap credited with no time. {note}
      </p>
      <table className="w-full text-[13px] border-collapse">
        <thead>
          <tr className="text-left text-faint-foreground">
            <th className="font-normal py-1 pr-2 w-8">#</th>
            <th className="font-normal py-1 pr-2 w-60">Pilot</th>
            <th className="font-normal py-1 pr-2">Lap times</th>
            <th className="font-normal py-1 pr-2 w-12 text-right">Laps</th>
            <th className="font-normal py-1 pr-2 w-12" title="Did not start: scores nothing">DNS</th>
            <th className="w-8" />
          </tr>
        </thead>
        <tbody>
          {rows.map((row, idx) => (
            <tr key={idx} className="align-top">
              <td className="py-1.5 pr-2 tabular-nums text-faint-foreground">{idx + 1}</td>
              <td className="py-1.5 pr-2">
                <select
                  className={cn(inputClass, "h-7 text-[13px]")}
                  value={row.pilotId}
                  onChange={(e) => update(idx, { pilotId: e.target.value })}
                  aria-label={`Pilot for row ${idx + 1}`}
                >
                  <option value="">— pilot —</option>
                  {pilots.map((p) => (
                    <option key={p.id} value={String(p.id)}>
                      {p.nickname ? `${p.nickname} (${p.name})` : p.name}
                    </option>
                  ))}
                </select>
              </td>
              <td className="py-1.5 pr-2">
                <input
                  ref={(el) => (lapInputs.current[idx] = el)}
                  className={cn(inputClass, "h-7 font-mono text-[13px]")}
                  value={row.lapsText}
                  placeholder="no laps"
                  onChange={(e) => update(idx, { lapsText: e.target.value })}
                  aria-label={`Lap times for row ${idx + 1}`}
                />
                {parsed[idx].error && (
                  <span className="mt-0.5 block text-[13px] text-destructive">{parsed[idx].error}</span>
                )}
              </td>
              <td className="py-1.5 pr-2 text-right tabular-nums text-muted-foreground">
                {parsed[idx].laps?.length ?? "—"}
              </td>
              <td className="py-1.5 pr-2">
                <input
                  type="checkbox"
                  className="h-4 w-4 align-middle accent-primary"
                  checked={row.didNotStart}
                  onChange={(e) => update(idx, { didNotStart: e.target.checked })}
                  aria-label={`Row ${idx + 1} did not start`}
                />
              </td>
              <td className="py-1.5 text-right">
                <button
                  className="px-1.5 text-[13px] text-faint-foreground hover:text-destructive"
                  onClick={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
                  aria-label={`Remove row ${idx + 1}`}
                >
                  ×
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex items-center gap-2 flex-wrap">
        <Button size="sm" onClick={() => setRows((prev) => [...prev, blankRow()])}>
          + Add pilot
        </Button>
        <span className="flex-1" />
        {error && <span className="text-[13px] text-destructive">{error}</span>}
        <Button size="sm" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
        <Button tone="primary" size="sm" onClick={save} disabled={saving || !rows.length}>
          {saving ? "Saving…" : saveLabel}
        </Button>
      </div>
    </div>
  );
}

// `locked` shows the results with nothing to change them.
export default function HeatResultsPanel({ data, loading, error, onRetry, locked = false, onChanged }) {
  // Null while closed; open, the lap it was opened on ({} for none).
  const [editing, setEditing] = useState(null);
  const [reverting, setReverting] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [markingPilot, setMarkingPilot] = useState(null);

  if (loading) {
    return <p className="px-1 py-2 text-[13px] text-faint-foreground">Loading results…</p>;
  }
  if (error) {
    return (
      <div className="flex items-center gap-2 px-1 py-2">
        <p className="text-[13px] text-destructive">{error}</p>
        <button className="text-[13px] text-link hover:underline" onClick={onRetry}>
          Retry
        </button>
      </div>
    );
  }
  if (!data) return null;

  const results = data.results || [];
  const official = data.official || null;
  const unmatched = official?.unmatched || [];

  const resultPath = `/api/heats/${data.heat.id}/result`;

  async function revertToLive() {
    setReverting(true);
    try {
      await api.post(`${resultPath}/use-feed`);
      onChanged?.();
    } catch (err) {
      window.alert(err.message);
    } finally {
      setReverting(false);
    }
  }

  // Makes a history entry current again. A timing-feed entry puts the race back on the feed.
  async function restore(entry) {
    setRestoring(true);
    try {
      if (entry.source === "feed") await api.post(`${resultPath}/use-feed`);
      else await api.post(`${resultPath}/restore`, { versionId: entry.versionId });
      onChanged?.();
    } catch (err) {
      window.alert(err.message);
    } finally {
      setRestoring(false);
    }
  }

  async function setDidNotStart(row, didNotStart) {
    setMarkingPilot(row.pilotId);
    try {
      await api.post(`${resultPath}/dns`, { pilotId: Number(row.pilotId), didNotStart });
      onChanged?.();
    } catch (err) {
      window.alert(err.message);
    } finally {
      setMarkingPilot(null);
    }
  }

  const toolbar = (
    <div className="flex items-center gap-2 flex-wrap">
      <SourceLine data={data} />
      <span className="flex-1" />
      {!editing && !locked && (
        <Button size="sm" onClick={() => setEditing({})}>
          {results.length ? "Edit results" : "Enter results"}
        </Button>
      )}
      {official && !editing && !locked && (
        <Button
          size="sm"
          className="text-warn"
          onClick={revertToLive}
          disabled={reverting}
          title="Score this race from what the timing system sent during the race. This result stays in the history."
        >
          {reverting ? "Switching…" : "Use timing feed data"}
        </Button>
      )}
    </div>
  );

  const unmatchedNotice = unmatched.length > 0 && (
    <p className="rounded bg-warn/[0.08] px-2 py-1.5 text-[13px] leading-relaxed">
      {unmatched.length === 1
        ? "1 name in this result matches nobody on the roster and is not scored: "
        : `${unmatched.length} names in this result match nobody on the roster and are not scored: `}
      <span className="font-semibold">
        {unmatched
          .map((u) => `${u.driverName || "?"} (${u.scoredLaps ?? u.lapList?.length ?? 0} laps)`)
          .join(", ")}
      </span>
      . Add an alias on the Pilot Aliases page and they are picked up automatically.
    </p>
  );

  if (editing) {
    return (
      <div className="mt-2 space-y-2 pt-2">
        {toolbar}
        {unmatchedNotice}
        <ResultsEditor
          copyPath={`${resultPath}/copy`}
          onSave={(body) => api.put(resultPath, body)}
          note="Saving stores this as a manual edit and the race is scored from it. What it replaces stays in the race's history, and can be restored."
          focus={editing.pilotId ? editing : null}
          onCancel={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            onChanged?.();
          }}
        />
      </div>
    );
  }

  if (!results.length) {
    return (
      <div className="mt-2 space-y-2 pt-2">
        {toolbar}
        {unmatchedNotice}
        <p className="px-1 py-1 text-[13px] text-faint-foreground">No results recorded for this heat.</p>
      </div>
    );
  }

  // A race in no slot has no rules (server: resolveHeatFormat), so no place and no scored figure.
  const ranked = Boolean(data.format);
  const scoringLaps = data.format?.scoringLaps;
  // Scored on the average of the N fastest laps: that figure and its laps take the window's place.
  const onFastest = data.format?.rankingMode === "fastest_laps";
  // The fastest lap of this heat, for the strongest chip highlight.
  const heatBestMs = results.reduce(
    (best, row) =>
      Number.isFinite(row.bestLapMs) && (best === null || row.bestLapMs < best)
        ? row.bestLapMs
        : best,
    null
  );

  return (
    <div className="mt-2 space-y-2 pt-2">
      {toolbar}
      {unmatchedNotice}
      <div className="flex items-center justify-between gap-2 text-[13px] uppercase tracking-[0.08em] text-faint-foreground">
        <span>Results</span>
        <span>
          {ranked
            ? `${RANKING_LABELS[data.format.rankingMode]}${data.format.raceDistance ? ` · ${data.format.raceDistance} laps` : " · open"}`
            : "In no slot, so not ranked"}
        </span>
      </div>

      {/* One row per pilot. The laps have their own column rather than a second row
          underneath the name: the pane is wide enough, and a per-pilot row that wraps was
          costing roughly double the vertical space for a heat. */}
      <div>
        <table className="w-full text-[13px] border-collapse">
          <thead>
            <tr className="text-left text-faint-foreground">
              {ranked && <th className="font-normal py-1 pr-2 w-8">Pos</th>}
              <th className="font-normal py-1 pr-2 w-32">Pilot</th>
              <th className="font-normal py-1 pr-2 text-right w-16">Laps</th>
              <th className="font-normal py-1 pr-2 text-right w-20">Time</th>
              <th className="font-normal py-1 pr-2 text-right w-16">Best</th>
              <th className="font-normal py-1 pr-2 text-right w-16">Avg</th>
              {ranked && <th className="font-normal py-1 pr-3 text-right w-20">{scoreLabel(onFastest, scoringLaps)}</th>}
              <th className="font-normal py-1">Lap times</th>
            </tr>
          </thead>
          <tbody>
            {results.map((row) => {
              const windowLaps = new Set((onFastest ? row.fastestLapNumbers : row.bestConsecLapNumbers) || []);
              const pilotName = row.nickname || row.name;
              return (
                <tr key={row.pilotId} className="align-top">
                  {ranked && <td className="py-1.5 pr-2 tabular-nums text-faint-foreground">{row.position}</td>}
                  <td className="py-1.5 pr-2">
                    <span className="flex items-center gap-1.5 flex-wrap">
                      {row.teamColor && (
                        <span
                          className="inline-block w-1.5 h-3 rounded-sm shrink-0"
                          style={{ background: row.teamColor }}
                        />
                      )}
                      <span>{pilotName}</span>
                      {row.disqualified && (
                        <span
                          className="rounded bg-destructive/10 px-1 py-px text-[13px] font-semibold text-destructive"
                          title="Disqualified by a penalty: scores nothing in this race"
                        >
                          DQ
                        </span>
                      )}
                    </span>
                  </td>
                  <td className="whitespace-nowrap py-1.5 pr-2 text-right font-semibold tabular-nums">
                    {row.laps}
                    <DiscrepancyBadge
                      kind={row.discrepancy}
                      credited={row.lapsCredited}
                      timed={row.lapsTimed}
                    />
                    <LapsAdjustment adjustments={row.adjustments} />
                  </td>
                  <td className="whitespace-nowrap py-1.5 pr-2 text-right tabular-nums">
                    {formatMs(row.totalTimeMs)}
                    <SecondsAdjustment adjustments={row.adjustments} />
                  </td>
                  <td className="py-1.5 pr-2 text-right tabular-nums">
                    {formatMs(row.bestLapMs)}
                  </td>
                  <td className="py-1.5 pr-2 text-right tabular-nums text-muted-foreground">
                    {formatMs(row.avgLapMs)}
                  </td>
                  {ranked && <td className="py-1.5 pr-3 text-right tabular-nums">{formatMs(onFastest ? row.fastestAvgMs : row.bestConsecMs)}</td>}
                  <td className="py-1.5">
                    {/* Wraps rather than scrolling the table sideways -- a long heat
                        should cost this one cell two lines, not push every summary
                        column out of view. */}
                    <span className="flex flex-wrap items-start gap-1">
                      {/* In the lap cell, which is empty for exactly the pilots it applies
                          to, so it costs no row height. */}
                      <StartMark
                        row={row}
                        busy={markingPilot === row.pilotId}
                        onSet={locked ? null : (value) => setDidNotStart(row, value)}
                      />
                      {(row.lapList || []).map((lap, lapIndex) => {
                        const isHeatBest = Number.isFinite(heatBestMs) && lap.lapTimeMs === heatBestMs;
                        const isPilotBest = Number.isFinite(row.bestLapMs) && lap.lapTimeMs === row.bestLapMs;
                        const inWindow = windowLaps.has(lap.lapNumber);
                        return (
                          <LapChip
                            key={lap.id ?? lap.lapNumber}
                            lap={lap}
                            isPilotBest={isPilotBest}
                            isHeatBest={isHeatBest}
                            inWindow={inWindow}
                            windowName={ranked ? scoreName(onFastest, scoringLaps) : null}
                            onEdit={locked ? null : () => setEditing({ pilotId: row.pilotId, lapIndex })}
                          />
                        );
                      })}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="text-[13px] leading-relaxed text-faint-foreground">
        <span className="text-fastest">Violet</span> is the fastest lap of the heat,{" "}
        <span className="text-ok">green</span> a pilot&apos;s own best
        {ranked ? `, and a blue outline marks the laps making up their ${scoreName(onFastest, scoringLaps)}` : ""}.
        {!locked && " Click a lap to edit it."}
      </p>

      <PenaltyChecklist penalties={data.penalties} judging={data.format?.judging} onChanged={onChanged} />
      <ResultHistory history={data.history} busy={restoring} onRestore={locked ? null : restore} />
    </div>
  );
}
