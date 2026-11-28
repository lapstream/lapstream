import { useEffect, useState } from "react";
import { SLOT_STATES } from "./SessionPanel";
import { Button } from "../ui/button";
import { Eyebrow } from "../ui/eyebrow";
import ChannelChip from "../ChannelChip";
import { seconds } from "./words";
import { api } from "@/lib/api";

const PENDING = new Set(["ready", "wait", "skipped"]);

// Which race that ran fills a slot, and putting one in or taking it out by hand: for a race
// counted in the wrong place, or one that finished while the feed was down and never counted.
function SlotRace({ slot, lineup, session, eventId, onAssign, onUnassign, busy }) {
  const [heats, setHeats] = useState(null);
  const [choice, setChoice] = useState("");
  useEffect(() => {
    if (!session) return undefined;
    let live = true;
    api
      .get(`/api/heats?eventId=${eventId}&sessionId=${session.sessionId}`)
      .then((rows) => live && setHeats(rows || []))
      .catch(() => live && setHeats([]));
    return () => {
      live = false;
    };
  }, [eventId, session?.sessionId, slot.id, slot.heatId]);

  const filling = heats && slot.heatId ? heats.find((h) => h.id === slot.heatId) : null;
  const seated = lineup.seats.length > 0 && lineup.seats.every((s) => s.pilotId);
  const choices = (heats || []).filter((h) => h.id !== slot.heatId);
  if (slot.state === "unused" || (!slot.heatId && !seated)) return null;

  return (
    <div className="rounded-md bg-muted px-3 py-2 text-sm">
      <h3 className="font-semibold">Race that ran</h3>
      {slot.heatId ? (
        <div className="mt-1 flex flex-col gap-2">
          <p>{filling ? filling.label || `Race ${filling.id}` : `Race ${slot.heatId}`} counts as {slot.name}.</p>
          <Button disabled={busy} onClick={() => onUnassign(slot.id)}>
            Take it out of {slot.name}
          </Button>
        </div>
      ) : (
        <p className="mt-1 text-muted-foreground">None yet.</p>
      )}
      {choices.length > 0 && (
        <div className="mt-2 flex flex-col gap-2">
          <label className="flex flex-col gap-1">
            <span className="text-[13px] text-muted-foreground">
              {slot.heatId ? "Or count a different race as" : "Count a race as"} {slot.name}
            </span>
            <select
              value={choice}
              onChange={(e) => setChoice(e.target.value)}
              className="h-8 rounded-md bg-field px-2 text-foreground"
            >
              <option value="">Choose a race...</option>
              {choices.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.label || `Race ${h.id}`} ({h.slot ? `counts as ${h.slot.name}` : "not counted"})
                </option>
              ))}
            </select>
          </label>
          <Button disabled={busy || !choice} onClick={() => onAssign(slot.id, Number(choice))}>
            Count it as {slot.name}
          </Button>
        </div>
      )}
    </div>
  );
}

// A race a dry run made up: its finishers in order, with the laps and the time each one got.
function MadeUpResult({ entries, pilotName }) {
  return (
    <div className="rounded-md bg-muted">
      <h3 className="px-3 py-1.5 text-sm font-semibold">Made-up result</h3>
      <table className="w-full text-sm">
        <tbody>
          {entries.map((e) => (
            <tr key={e.pilotId}>
              <td className="w-8 py-0.5 pl-3 text-right font-mono text-[13px] text-faint-foreground">{e.position}</td>
              <td className="px-2 py-0.5">{pilotName(e.pilotId)}</td>
              <td className="py-0.5 pr-3 text-right font-mono text-[13px] text-muted-foreground">
                {e.laps} lap{e.laps === 1 ? "" : "s"} · {seconds(e.scoreMs ?? e.timeMs)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// The side panel for one race of the running order: which race it is, where it stands, who
// flies it, moving it up to run next, and which race that ran fills it. In a dry run,
// `madeUp` is the race's made-up result (null before it is played), and nothing real can be
// done from here.
export default function RacePanel({ slot, view, session, pilotName, onPin, onUnpin, onAssign, onUnassign, busy, madeUp }) {
  const dry = madeUp !== undefined;
  const group = view.graph.nodes[slot.group];
  const groupView = view.evaluation.nodes[slot.group];
  const lineup = groupView.lineups[slot.lineup];
  const lineupLabel = group.lineups[slot.lineup]?.label || slot.code;
  const isPinned = session?.pinned === slot.id;
  const canPin = session?.active && !isPinned && (slot.state === "ready" || slot.state === "skipped") && slot.runnable;
  const waitingOn = slot.state === "wait" ? lineup.waitingOn.map((id) => view.graph.nodes[id]?.title || id) : [];
  const provisional = lineup.seats.some((s) => s.state === "prov");
  // "Qualifying · Qualifying" says nothing twice: only the names that add something.
  const context = [...new Set([group.title, session?.name])].filter((name) => name && name !== lineupLabel);

  return (
    <div className="flex flex-col gap-3">
      <div>
        <Eyebrow>Race</Eyebrow>
        <h2 className="mt-1 font-cond text-xl font-semibold">
          {lineupLabel} · {slot.label}
        </h2>
        <p className="text-sm text-muted-foreground">{context.join(" · ")}</p>
      </div>
      <p className="text-sm">
        {(SLOT_STATES[slot.state] || SLOT_STATES.ready).text}
        {isPinned && " It was moved up by hand."}
        {waitingOn.length > 0 && ` Waiting on ${waitingOn.join(", ")}.`}
      </p>

      <div className="rounded-md bg-muted">
        <h3 className="px-3 py-1.5 text-sm font-semibold">Pilots</h3>
        <ul className="flex flex-col gap-1 px-3 py-2">
          {lineup.seats.map((seat, i) => (
            <li key={seat.pilotId ?? `seat-${i}`} className="flex items-center gap-2 text-sm">
              {view.ownTiming && <ChannelChip frequencyMhz={seat.frequencyMhz} />}
              {seat.pilotId ? (
                <span className={seat.state === "prov" ? "italic text-muted-foreground" : ""}>{pilotName(seat.pilotId)}</span>
              ) : (
                <span className="font-mono text-[13px] text-faint-foreground">{seat.label || "To be decided"}</span>
              )}
            </li>
          ))}
          {lineup.seats.length === 0 && <li className="text-sm text-muted-foreground">Nobody yet.</li>}
        </ul>
        {provisional && (
          <p className="px-3 py-2 text-[13px] text-muted-foreground">
            Names in italics are provisional: they follow the ranking until the line-up is locked or its first race starts.
          </p>
        )}
      </div>

      {dry ? (
        madeUp && <MadeUpResult entries={madeUp} pilotName={pilotName} />
      ) : (
        <>
          {canPin && (
            <Button tone="primary" disabled={busy} onClick={() => onPin(slot.id)}>
              Run this next
            </Button>
          )}
          {isPinned && (
            <Button disabled={busy} onClick={onUnpin}>
              Put it back in order
            </Button>
          )}
          {!session?.active && PENDING.has(slot.state) && (
            <p className="text-[13px] text-muted-foreground">Only races in the active session can be moved up.</p>
          )}
        </>
      )}
      {!dry && (
        <SlotRace
          slot={slot}
          lineup={lineup}
          session={session}
          eventId={view.eventId}
          onAssign={onAssign}
          onUnassign={onUnassign}
          busy={busy}
        />
      )}
    </div>
  );
}
