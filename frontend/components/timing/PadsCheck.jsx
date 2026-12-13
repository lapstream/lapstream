import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useToast } from "../Toast";
import { api } from "@/lib/api";

// Whether race control checks each pilot is seen on their channel before a race starts, for the
// active event: it depends on the venue, so it is the event's (`checkPads`), not a setting of the
// timer's. Saves at once and isn't locked by a running source; a staged race is staged again with
// it. With no event active there is nothing to set, and it says where to make one.
export default function PadsCheck() {
  const toast = useToast();
  // Undefined until read, then the active event or null.
  const [event, setEvent] = useState(undefined);

  useEffect(() => {
    api
      .get("/api/events/active")
      .then(setEvent)
      .catch((err) => toast(err.message, "error"));
  }, [toast]);

  if (event === undefined) return null;
  if (event === null) {
    return (
      <p className="text-sm text-muted-foreground">
        No event is active, and the pads check is each event&apos;s own.{" "}
        <Link to="/events" className="text-link underline underline-offset-2 hover:text-foreground">
          Make or choose one on the Events page.
        </Link>
      </p>
    );
  }

  // Ticks at once, and back if the save is refused.
  const change = async (checkPads) => {
    const before = event;
    setEvent({ ...event, checkPads });
    try {
      setEvent(await api.put(`/api/events/${event.id}`, { checkPads }));
      toast(checkPads ? "Pilots will be checked before each start" : "Pilots won't be checked before the start", "success");
    } catch (err) {
      setEvent(before);
      toast(err.message, "error");
    }
  };

  return (
    <div className="space-y-1">
      <label className="flex items-center gap-2 text-[15px] font-medium">
        <input type="checkbox" className="h-4 w-4 accent-primary" checked={Boolean(event.checkPads)} onChange={(e) => change(e.target.checked)} />
        Check each pilot is seen on their channel before a race starts
      </label>
      <p className="ml-6 max-w-[900px] text-[13px] leading-normal text-faint-foreground">
        For this event, {event.name}. A LapRF&apos;s antennas point upwards and see only close by, so this is worth it at a whoop event, with the pads a couple of metres from the timer. At an
        outdoor event the pads are too far away to be seen, so leave it off.
      </p>
    </div>
  );
}
