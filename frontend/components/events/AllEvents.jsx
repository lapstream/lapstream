import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import useEvents from "../../hooks/useEvents";
import useLooking from "../../hooks/useLooking";
import FindPage, { FindBox, PAGE_TITLE } from "../FindPage";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import ChosenEvent from "./ChosenEvent";
import EventRows from "./EventRows";
import NewEventForm from "./NewEventForm";
import { findEvents } from "./findEvents";

const LOOKING = { find: "", event: "" };
const NONE = [];

// With no event anywhere, there is nothing to find, only one to make.
const NoEvents = ({ list }) => (
  <>
    <h1 className={cn(PAGE_TITLE, "px-1 pb-2")}>All events</h1>
    <div className="grid justify-items-center gap-4 rounded-lg bg-card px-3 py-10">
      <p className="text-muted-foreground">There are no events yet. Name one to start.</p>
      <div className="w-full max-w-md">
        <NewEventForm list={list} />
      </div>
    </div>
  </>
);

// Every event, to find one, look at it, open it or make it the active one, and to make a new one
// (docs/design/dashboard-and-navigation.md, "All events").
export default function AllEvents({ toast }) {
  const list = useEvents(toast);
  const [looking, look] = useLooking(LOOKING);
  const [isMaking, setIsMaking] = useState(false);
  const events = list.events ?? NONE;
  const groups = useMemo(() => findEvents(events, looking.find), [events, looking.find]);
  if (list.events === null) return <p className="p-4 text-sm text-muted-foreground">Loading…</p>;
  if (!events.length) return <NoEvents list={list} />;

  const found = groups.flatMap(({ items }) => items);
  const chosen = found.find(({ id }) => String(id) === looking.event) ?? found[0];
  return (
    <>
      <FindPage
        title="All events"
        what="event"
        found={found.length}
        all={events.length}
        action={
          <Button tone="primary" onClick={() => setIsMaking(true)}>
            <Plus size={14} aria-hidden="true" />
            New event
          </Button>
        }
        columns="roomy:grid-cols-[minmax(0,1fr)_380px]"
        tools={<FindBox what="event" placeholder="Find an event by name, place or month" value={looking.find} onChange={(find) => look({ find })} className="max-w-[460px] flex-1" />}
        chosen={chosen && <ChosenEvent key={chosen.id} event={chosen} active={events.find(({ isActive }) => isActive)} list={list} />}
        listClass="px-2 pb-3"
      >
        {chosen ? (
          <EventRows groups={groups} picked={String(chosen.id)} onPick={(event) => look({ event })} />
        ) : (
          <div className="grid justify-items-center gap-3 px-3 py-10 text-muted-foreground">
            <p>No event matches that.</p>
            <Button onClick={() => look({ find: "" })}>Show every event</Button>
          </div>
        )}
      </FindPage>
      {isMaking && (
        <Dialog title="New event" onClose={() => setIsMaking(false)}>
          <NewEventForm list={list} />
        </Dialog>
      )}
    </>
  );
}
