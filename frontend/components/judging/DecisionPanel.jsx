import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { penaltyEffect } from "@/lib/penalties";
import { formatMs } from "@/lib/timeUtils";
import { Button } from "../ui/button";
import { Eyebrow } from "../ui/eyebrow";
import { inputClass } from "../ui/input";

// The head judge's decision on one flag (docs/design/judging-penalties.md): a penalty from the
// event's list, naming the lap for a "lap doesn't count" one, or a rejection. Below it, the
// penalties already given in the flag's race, each of which can be withdrawn. Reads the race
// and the list itself, again after each decision; the queue follows over the feed.
export default function DecisionPanel({ flag, pilotName, flaggedAt }) {
  const [race, setRace] = useState(null);
  const [types, setTypes] = useState([]);
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState({ status: "idle", message: "" });

  useEffect(() => {
    setRace(null);
    setResult({ status: "idle", message: "" });
    if (!flag.heatId) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const results = await api.get(`/api/heats/${flag.heatId}/results`);
        const list = await api.get(`/api/events/${results.heat.eventId}/penalty-types`);
        if (cancelled) return;
        setRace(results);
        setTypes(list || []);
      } catch (error) {
        if (!cancelled) setResult({ status: "error", message: error.message });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [flag.id, flag.heatId, flag.status, reload]);

  // Sends one decision, then reads the race again.
  const decide = async (request, message) => {
    setResult({ status: "loading", message: "Saving..." });
    try {
      await request();
      setResult({ status: "success", message });
      setReload((n) => n + 1);
    } catch (error) {
      setResult({ status: "error", message: error.message });
    }
  };

  const busy = result.status === "loading";
  const raceName = race ? race.heat.label || `Race ${race.heat.id}` : null;
  return (
    <div className="space-y-3">
      <Eyebrow>Decision</Eyebrow>
      <div>
        <div className="font-semibold">
          {pilotName}
          {raceName ? ` · ${raceName}` : ""}
        </div>
        <div className="text-[13px] text-faint-foreground">
          Flagged {flaggedAt} by {flag.createdBy || "a judge"}
        </div>
      </div>
      <Outcome flag={flag} race={race} types={types} busy={busy} decide={decide} />
      {result.message && (
        <div className={`text-xs ${result.status === "error" ? "text-destructive" : "text-ok"}`}>{result.message}</div>
      )}
      {race?.penalties?.length > 0 && (
        <RacePenalties
          penalties={race.penalties}
          busy={busy}
          onWithdraw={(penalty) =>
            decide(() => api.post(`/api/penalties/${penalty.id}/withdraw`), "Penalty withdrawn; the flag is open again")
          }
        />
      )}
    </div>
  );
}

// What can be done with the flag as it stands: decide it while it waits, reopen a rejected
// one, and nothing for the rest.
function Outcome({ flag, race, types, busy, decide }) {
  if (!flag.heatId) {
    return <Note>Raised before penalties, so it isn&apos;t tied to a race.</Note>;
  }
  if (flag.status === "penalised") return <Note>Penalised: withdraw its penalty, below, to decide again.</Note>;
  if (flag.status === "withdrawn") return <Note>Withdrawn by the judge who raised it.</Note>;
  if (flag.status === "rejected") {
    return (
      <div className="flex items-center justify-between gap-2">
        <Note>Rejected.</Note>
        <Button size="sm" disabled={busy} onClick={() => decide(() => api.patch(`/api/judging/flags/${flag.id}`, { status: "flagged" }), "Reopened")}>
          Reopen
        </Button>
      </div>
    );
  }
  if (!race) return <Note>Loading the race...</Note>;
  return <PenaltyChoice flag={flag} race={race} types={types} busy={busy} decide={decide} />;
}

// The event's penalty list to pick from, the lap for a "lap doesn't count" penalty, and the
// two decisions.
function PenaltyChoice({ flag, race, types, busy, decide }) {
  const [typeId, setTypeId] = useState(null);
  // Starts on the lap the pilot was flying when flagged (`lapIdx`, from the server).
  const [lapNumber, setLapNumber] = useState(Number.isFinite(flag.lapIdx) ? String(flag.lapIdx) : "");
  const chosen = types.find((t) => t.id === typeId) || null;
  const laps = (race.results.find((r) => String(r.pilotId) === String(flag.pilotId))?.lapList || []).filter((lap) => lap.timed);
  // Only a lap the pilot has finished can be struck out, so a lap still being flown isn't picked yet.
  const picked = laps.some((lap) => String(lap.lapNumber) === lapNumber) ? lapNumber : "";

  const give = () =>
    decide(
      () =>
        api.post(`/api/judging/flags/${flag.id}/penalty`, {
          typeId,
          lapNumber: chosen?.kind === "lap" ? Number(picked) : null,
        }),
      `${chosen.name} given`
    );
  const reject = () =>
    decide(() => api.patch(`/api/judging/flags/${flag.id}`, { status: "rejected" }), "Flag rejected");

  if (types.length === 0) {
    return (
      <div className="space-y-2">
        <Note>This event has no penalties to give yet: the admin adds them in the event&apos;s settings on the Events page.</Note>
        <Button disabled={busy} onClick={reject}>
          Reject
        </Button>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <div className="text-sm text-muted-foreground">Penalty</div>
      <div className="space-y-1">
        {types.map((type) => (
          <label key={type.id} className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="radio"
              name="penalty"
              className="accent-primary"
              checked={typeId === type.id}
              onChange={() => setTypeId(type.id)}
            />
            <span className="min-w-0 flex-1 truncate">{type.name}</span>
            <span className="whitespace-nowrap text-[13px] text-muted-foreground">{penaltyEffect(type)}</span>
          </label>
        ))}
      </div>
      {chosen?.kind === "lap" && <LapPicker laps={laps} flaggedLap={flag.lapIdx} value={picked} onChange={setLapNumber} />}
      <div className="flex gap-2">
        <Button tone="primary" disabled={busy || !chosen || (chosen.kind === "lap" && !picked)} onClick={give}>
          Give penalty
        </Button>
        <Button disabled={busy} onClick={reject}>
          Reject
        </Button>
      </div>
    </div>
  );
}

// Which of the pilot's laps a "lap doesn't count" penalty strikes out. The lap they were flying
// when flagged is marked; reaction time can put the incident on the lap before, so it is where
// the head judge starts rather than the answer.
function LapPicker({ laps, flaggedLap, value, onChange }) {
  const flagged = Number.isFinite(flaggedLap) ? flaggedLap : null;
  const flown = laps.some((lap) => lap.lapNumber === flagged);
  return (
    <div className="space-y-1">
      <label className="flex items-center gap-2 text-sm">
        <span className="whitespace-nowrap text-muted-foreground">Which lap?</span>
        <select className={inputClass} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">Pick a lap</option>
          {laps.map((lap) => (
            <option key={lap.lapNumber} value={String(lap.lapNumber)}>
              {lap.lapNumber} · {formatMs(lap.lapTimeMs)}
              {lap.lapNumber === flagged ? " · flagged on this lap" : ""}
            </option>
          ))}
        </select>
      </label>
      {flagged !== null && (
        <Note>
          Flagged on lap {flagged}
          {flown ? "; the incident may be on the lap before." : ", which hasn't finished yet."}
        </Note>
      )}
    </div>
  );
}

// Every penalty given in the race, withdrawn ones greyed, the rest with Withdraw.
function RacePenalties({ penalties, busy, onWithdraw }) {
  return (
    <div className="space-y-1 pt-3">
      <div className="text-sm text-muted-foreground">Given in this race</div>
      {penalties.map((penalty) => (
        <div
          key={penalty.id}
          className={`flex items-center gap-2 text-[13px] ${penalty.withdrawnAt ? "text-faint-foreground line-through" : ""}`}
        >
          <span className="min-w-0 flex-1 truncate">
            {penalty.pilotName} · {penalty.name} · {penaltyEffect(penalty)}
          </span>
          {!penalty.withdrawnAt && (
            <Button size="sm" tone="quiet" disabled={busy} onClick={() => onWithdraw(penalty)}>
              Withdraw
            </Button>
          )}
        </div>
      ))}
    </div>
  );
}

// A line of explanation in place of the decision.
function Note({ children }) {
  return <div className="text-[13px] text-faint-foreground">{children}</div>;
}
