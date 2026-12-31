import { Link } from "react-router-dom";
import { MOVABLE, slotLook } from "./SlotChip";
import { Eyebrow } from "../ui/eyebrow";
import ChannelChip from "../ChannelChip";
import SeatMenu from "../SeatMenu";
import { seconds } from "./words";

// The slot on Race control, where races are run and changed: the races that ran in it, counted,
// or, for one still to run, that it can be moved up there. Race control runs only the active event.
function OnRaceControl({ slot, races, isActive }) {
  if (!isActive) {
    return races.length > 0 && <p className="text-sm text-muted-foreground">{races.length === 1 ? "A race ran in it." : `${races.length} races ran in it.`} To see it on Race control, make this event the active one first.</p>;
  }
  const link = (
    <Link to={`/race-control?slot=${encodeURIComponent(slot.id)}`} className="text-link hover:underline">
      Open on Race control
    </Link>
  );
  if (races.length) {
    return (
      <p className="rounded-md bg-muted px-3 py-2 text-sm">
        {races.length === 1 ? "A race ran in it." : `${races.length} races ran in it.`} {link} to see them, or to count, move, take out or type in a race.
      </p>
    );
  }
  if (!MOVABLE.has(slot.state)) return null;
  return <p className="rounded-md bg-muted px-3 py-2 text-sm">{link} to move it up to run next.</p>;
}

// Who flies a race, each on their channel when race control is the timing, and which names are
// provisional. On Race control their channels can be changed (`channels`, SeatMenu's), but not
// while the line-up is `flying`, which it says.
export function Pilots({ lineup, ownTiming, pilotName, channels = null, flying = false }) {
  const provisional = lineup.seats.some((s) => s.state === "prov");
  return (
    <div className="rounded-md bg-muted">
      <h3 className="px-3 py-1.5 text-sm font-semibold">Pilots</h3>
      <ul className="flex flex-col gap-1 px-3 py-2">
        {lineup.seats.map((seat, i) => (
          <li key={seat.pilotId ?? `seat-${i}`} className="flex items-center gap-2 text-sm">
            {ownTiming && seat.pilotId && (channels ? <SeatMenu seat={seat} seats={lineup.seats} name={pilotName(seat.pilotId)} channels={channels} /> : <ChannelChip frequencyMhz={seat.frequencyMhz} />)}
            {seat.pilotId ? (
              <span className={seat.state === "prov" ? "italic text-muted-foreground" : ""}>{pilotName(seat.pilotId)}</span>
            ) : (
              <span className="font-mono text-[13px] text-faint-foreground">{seat.label || "To be decided"}</span>
            )}
          </li>
        ))}
        {lineup.seats.length === 0 && <li className="text-sm text-muted-foreground">{lineup.empty ? "Nobody is in it, so it won't run." : "Nobody yet."}</li>}
      </ul>
      {flying && <p className="px-3 py-2 text-[13px] text-muted-foreground">This line-up is racing now. You can change its channels once that race is finalised.</p>}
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
// flies it, and the way to it on Race control, where it is run. In a dry run, `madeUp` is the
// race's made-up result (null before it is played).
export default function RacePanel({ slot, view, session, pilotName, madeUp, isActive }) {
  const dry = madeUp !== undefined;
  const group = view.graph.nodes[slot.group];
  const groupView = view.evaluation.nodes[slot.group];
  const lineup = groupView.lineups[slot.lineup];
  const lineupLabel = group.lineups[slot.lineup]?.label || slot.code;
  const isPinned = session?.pinned === slot.id;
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
        {slotLook(slot.state).text}
        {isPinned && " It was moved up by hand."}
        {waitingOn.length > 0 && ` Waiting on ${waitingOn.join(", ")}.`}
      </p>

      <Pilots lineup={lineup} ownTiming={view.ownTiming} pilotName={pilotName} />

      {dry ? madeUp && <MadeUpResult entries={madeUp} pilotName={pilotName} /> : <OnRaceControl slot={slot} races={view.slotRaces[slot.id] || []} isActive={isActive} />}
    </div>
  );
}
