import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Copy, Trash2 } from "lucide-react";
import { dayOf } from "@/lib/findByEvent";
import ChosenPanel, { AskDelete } from "../ChosenPanel";
import { Button, buttonClass } from "../ui/button";
import ActiveBadge from "./ActiveBadge";
import MakeActive from "./MakeActive";
import useIsTiming from "./useIsTiming";

// What is known of the event, leaving out what isn't.
function Facts({ event }) {
  const { location, organiser, lastRaceAt, createdAt, pilots, races, trackName } = event;
  const facts = [
    ["Place", location],
    ["Organiser", organiser],
    lastRaceAt ? ["Last raced", dayOf(lastRaceAt, "long")] : ["Made", dayOf(createdAt, "long")],
    ["Pilots", pilots],
    ["Races", races || "None yet"],
    ["Track", trackName],
  ];
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
      {facts
        .filter(([, text]) => text)
        .map(([name, text]) => (
          <div key={name} className="contents">
            <dt className="text-muted-foreground">{name}</dt>
            <dd className="wrap-anywhere">{text}</dd>
          </div>
        ))}
    </dl>
  );
}

// Which event is active, apart from the rest: looking at an event changes nothing, and this changes what the overlays
// show and where the races go. `active` is the active event, if there is one.
const Activity = ({ event, active, list }) => (
  <section aria-label="The active event" className="grid justify-items-start gap-2 rounded-md bg-muted p-3 text-sm">
    {event.isActive ? (
      <p>Races are recorded at this event, and the overlays show it.</p>
    ) : (
      <>
        <p>{active ? `${active.name} is the active event.` : "No event is active."} If you make this one active, races will be recorded at it, and the overlays will show it.</p>
        <MakeActive event={event} list={list} />
      </>
    )}
  </section>
);

// What deleting an event takes with it.
function lossOf({ name, races, isActive }) {
  const withIt = races ? ` Its ${races === 1 ? "race goes" : `${races} races go`} with it.` : "";
  return `Delete ${name}?${withIt}${isActive ? " It's the active event, so no event will be active until you make one active." : ""}`;
}

// The event chosen on the All events page: what it was, opening it, making it the active one, and copying or deleting
// it. `active` is the active event, if there is one, and `list` useEvents'.
export default function ChosenEvent({ event, active, list }) {
  const [isAsking, setIsAsking] = useState(false);
  const navigate = useNavigate();
  const isTiming = useIsTiming();
  const isKept = Boolean(event.isActive) && isTiming;
  const duplicate = async () => {
    const copy = await list.duplicate(event);
    if (copy) navigate(`/events/${copy.id}`);
  };
  return (
    <ChosenPanel label="The event chosen" className="gap-3">
      <div className="flex items-start gap-2">
        <h2 className="min-w-0 flex-1 font-cond text-[21px] font-semibold leading-tight wrap-anywhere">{event.name}</h2>
        {Boolean(event.isActive) && <ActiveBadge />}
      </div>
      <Facts event={event} />
      <Link to={`/events/${event.id}`} title="Its details, entrants, images and colours" className={buttonClass({ tone: "primary", size: "lg", className: "w-full" })}>
        Open
      </Link>
      <Activity event={event} active={active} list={list} />
      {isAsking ? (
        <AskDelete busy={list.busy} onDelete={() => list.remove(event)} onKeep={() => setIsAsking(false)}>
          {lossOf(event)}
        </AskDelete>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          <Button disabled={list.busy} onClick={duplicate} title="A new event set up like this one: its details, format, penalties, timers, track map, lights and branding, with no races">
            <Copy size={14} aria-hidden="true" />
            Duplicate
          </Button>
          <Button tone="danger" disabled={isKept || list.busy} onClick={() => setIsAsking(true)} title={isKept ? "Stop the timing before deleting the active event" : undefined}>
            <Trash2 size={14} aria-hidden="true" />
            Delete
          </Button>
        </div>
      )}
    </ChosenPanel>
  );
}
