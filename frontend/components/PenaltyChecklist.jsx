// A race's penalties under its results (docs/design/judging-penalties.md). In a race judged in
// advisory mode it is the race director's list: each penalty to enter in the timing system, ticked
// off once entered; the format's penalties-to-enter check counts those not yet ticked. Withdrawn
// penalties stay, greyed.
// Nothing for a race without penalties.
import { useState } from "react";
import { api } from "@/lib/api";
import { penaltyEffect } from "@/lib/penalties";
import { formatStamp } from "@/lib/timeUtils";

export default function PenaltyChecklist({ penalties = [], judging, onChanged }) {
  const [ticking, setTicking] = useState(null);
  if (penalties.length === 0) return null;
  const advisory = judging === "advisory";
  const standing = penalties.filter((p) => !p.withdrawnAt);
  const entered = standing.filter((p) => p.enteredAt).length;

  // Ticks a penalty off as entered in the timing system, or takes the tick off.
  async function tick(penalty, isEntered) {
    setTicking(penalty.id);
    try {
      await api.post(`/api/penalties/${penalty.id}/entered`, { entered: isEntered });
      onChanged?.();
    } catch (err) {
      window.alert(err.message);
    } finally {
      setTicking(null);
    }
  }

  return (
    <div className="space-y-1 rounded-md bg-muted px-3 py-2">
      <div className="flex items-baseline justify-between gap-2 text-[13px]">
        <span className="font-semibold">{advisory ? "Penalties to enter in the timing system" : "Penalties"}</span>
        {advisory && standing.length > 0 && (
          <span className={entered === standing.length ? "text-ok" : "text-warn"}>
            {entered} of {standing.length} entered
          </span>
        )}
      </div>
      {penalties.map((penalty) => (
        <label
          key={penalty.id}
          className={`grid grid-cols-[1.25rem_minmax(0,8rem)_minmax(0,1fr)_auto_auto] items-center gap-2 text-[13px] ${
            penalty.withdrawnAt ? "text-faint-foreground" : ""
          }`}
        >
          {advisory && !penalty.withdrawnAt ? (
            <input
              type="checkbox"
              className="accent-primary"
              checked={Boolean(penalty.enteredAt)}
              disabled={ticking === penalty.id}
              onChange={(e) => tick(penalty, e.target.checked)}
              aria-label={`Entered in the timing system: ${penalty.pilotName} ${penalty.name}`}
            />
          ) : (
            <span />
          )}
          <span className="truncate font-semibold">{penalty.pilotName}</span>
          <span className={`truncate ${penalty.withdrawnAt ? "line-through" : ""}`}>{penalty.name}</span>
          <span className="whitespace-nowrap tabular-nums">{penaltyEffect(penalty)}</span>
          <span className="whitespace-nowrap text-faint-foreground">
            {penalty.withdrawnAt ? `withdrawn ${formatStamp(penalty.withdrawnAt)}` : formatStamp(penalty.decidedAt)}
          </span>
        </label>
      ))}
    </div>
  );
}
