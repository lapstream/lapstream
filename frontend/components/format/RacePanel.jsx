import { useEffect, useState } from "react";
import { SLOT_STATES } from "./SessionPanel";
import { Button } from "../ui/button";
import { Eyebrow } from "../ui/eyebrow";
import ChannelChip from "../ChannelChip";
import { seconds } from "./words";
import { api } from "@/lib/api";
import { ResultsEditor } from "../HeatResultsPanel";

const PENDING = new Set(["ready", "wait", "skipped"]);

// A slot's races, the counting one first and the rest newest first, as the server lists them,
// each counting or with Count this.
function RaceList({ slot, races, pilotName, onCount, busy }) {
  if (!races.length) return <p className="text-muted-foreground">None yet.</p>;
  return (
    <ul className="flex flex-col gap-1.5">
      {races.map((race) => (
        <li key={race.heatId} className="flex items-center gap-2">
          <span className="min-w-0 flex-1">
            {race.name}
            <span className="text-muted-foreground">
              {" "}
              · {race.typedIn ? "typed in" : "timed"}
              {race.winner ? ` · won by ${pilotName(race.winner)}` : ""}
            </span>
          </span>
          {race.counts ? (
            <span className="text-[13px] text-ok">{race.countsByHand ? "Counts · Picked by hand" : "Counts"}</span>
          ) : (
            <Button size="sm" disabled={busy} onClick={() => onCount(slot.id, race.heatId)}>
              Count this
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

// Enter results by hand: a typed-in race for the slot, from a blank sheet with its line-up.
function EnterResults({ slot, lineup, onEnterResults, busy }) {
  const [entering, setEntering] = useState(false);
  if (!entering) {
    return (
      <Button disabled={busy} onClick={() => setEntering(true)}>
        Enter results by hand
      </Button>
    );
  }
  return (
    <ResultsEditor
      blankFor={lineup.seats.map((s) => s.pilotId)}
      onSave={(body) => onEnterResults(slot.id, body)}
      note={`Saving makes a typed-in race in ${slot.name}. As the newest race it counts, unless a race is picked by hand.`}
      saveLabel="Save typed-in race"
      onCancel={() => setEntering(false)}
      onSaved={() => setEntering(false)}
    />
  );
}

// Counting a race from elsewhere in the session as this slot's, by hand: one counted in the wrong
// place, or one that finished while the feed was down and never counted.
function CountOther({ slot, races, session, eventId, onAssign, busy }) {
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
  }, [eventId, session?.sessionId, slot.id, races.length]);

  const inSlot = new Set(races.map((race) => race.heatId));
  const choices = (heats || []).filter((h) => !inSlot.has(h.id));
  if (!choices.length) return null;
  return (
    <div className="flex flex-col gap-2">
      <label className="flex flex-col gap-1">
        <span className="text-[13px] text-muted-foreground">
          {races.length ? "Or count a different race as" : "Count a race as"} {slot.name}
        </span>
        <select value={choice} onChange={(e) => setChoice(e.target.value)} className="h-8 rounded-md bg-field px-2 text-foreground">
          <option value="">Choose a race...</option>
          {choices.map((h) => (
            <option key={h.id} value={h.id}>
              {h.name} ({h.slot ? `counts as ${h.slot.name}` : "not counted"})
            </option>
          ))}
        </select>
      </label>
      <Button disabled={busy || !choice} onClick={() => onAssign(slot.id, Number(choice))}>
        Count it as {slot.name}
      </Button>
    </div>
  );
}

// The races that ran in a slot, and what can be done with them by hand. Enter results by hand
// needs the slot's pilots, and a race that will run.
function SlotRace({ slot, races, lineup, session, eventId, pilotName, onAssign, onUnassign, onCount, onEnterResults, busy }) {
  const seated = lineup.seats.length > 0 && lineup.seats.every((s) => s.pilotId);
  const counting = races.find((race) => race.counts);
  if (slot.state === "unused" || (!races.length && !seated)) return null;
  return (
    <div className="flex flex-col gap-2 rounded-md bg-muted px-3 py-2 text-sm">
      <h3 className="font-semibold">Races that ran</h3>
      <RaceList slot={slot} races={races} pilotName={pilotName} onCount={onCount} busy={busy} />
      {counting && (
        <Button disabled={busy} onClick={() => onUnassign(counting.heatId)}>
          Take it out of {slot.name}
        </Button>
      )}
      {seated && slot.state !== "not-needed" && <EnterResults slot={slot} lineup={lineup} onEnterResults={onEnterResults} busy={busy} />}
      <CountOther slot={slot} races={races} session={session} eventId={eventId} onAssign={onAssign} busy={busy} />
    </div>
  );
}

// Who flies a race, each on their channel when race control is the timing, and which names are
// provisional.
function Pilots({ lineup, ownTiming, pilotName }) {
  const provisional = lineup.seats.some((s) => s.state === "prov");
  return (
    <div className="rounded-md bg-muted">
      <h3 className="px-3 py-1.5 text-sm font-semibold">Pilots</h3>
      <ul className="flex flex-col gap-1 px-3 py-2">
        {lineup.seats.map((seat, i) => (
          <li key={seat.pilotId ?? `seat-${i}`} className="flex items-center gap-2 text-sm">
            {ownTiming && <ChannelChip frequencyMhz={seat.frequencyMhz} />}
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
// flies it, moving it up to run next, and the races that ran in it. In a dry run,
// `madeUp` is the race's made-up result (null before it is played), and nothing real can be
// done from here.
export default function RacePanel({ slot, view, session, pilotName, onPin, onUnpin, onAssign, onUnassign, onCount, onEnterResults, busy, madeUp }) {
  const dry = madeUp !== undefined;
  const group = view.graph.nodes[slot.group];
  const groupView = view.evaluation.nodes[slot.group];
  const lineup = groupView.lineups[slot.lineup];
  const lineupLabel = group.lineups[slot.lineup]?.label || slot.code;
  const isPinned = session?.pinned === slot.id;
  const canPin = session?.active && !isPinned && (slot.state === "ready" || slot.state === "skipped") && slot.runnable;
  const waitingOn = slot.state === "wait" ? lineup.waitingOn.map((id) => view.graph.nodes[id]?.title || id) : [];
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

      <Pilots lineup={lineup} ownTiming={view.ownTiming} pilotName={pilotName} />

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
          races={view.slotRaces[slot.id] || []}
          lineup={lineup}
          session={session}
          eventId={view.eventId}
          pilotName={pilotName}
          onAssign={onAssign}
          onUnassign={onUnassign}
          onCount={onCount}
          onEnterResults={onEnterResults}
          busy={busy}
        />
      )}
    </div>
  );
}
