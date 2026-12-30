import { useEffect, useState } from "react";
import { useToast } from "../Toast";
import { api } from "@/lib/api";

// Whether race control checks each pilot is seen on their channel before a race starts, for the
// active event: it depends on the venue, so it is the event's (`checkPads`), not a setting of the
// timer's. Saves at once and isn't locked by a running source; a staged race is staged again with
// it.
export default function PadsCheck() {
  const toast = useToast();
  const [event, setEvent] = useState(null);

  useEffect(() => {
    api
      .get("/api/events/active")
      .then(setEvent)
      .catch((err) => toast(err.message, "error"));
  }, [toast]);

  if (!event) return null;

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
      <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" className="h-4 w-4 accent-primary" checked={Boolean(event.checkPads)} onChange={(e) => change(e.target.checked)} />
        Check each pilot is seen on their channel
      </label>
      <p className="max-w-[560px] text-[13px] leading-normal text-faint-foreground">
        This works when the drones wait within a couple of metres of the timer. The choice is for this event only.
      </p>
    </div>
  );
}
