import { useEffect, useState } from "react";
import { Button } from "../ui/button";
import { inputClass } from "../ui/input";
import { useToast } from "../Toast";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

// Puts an earlier event's timers in use at this one (`onTake(eventId)`), with their addresses and
// settings, so timers set up once aren't set up again (docs/design/split-timing.md, decision 7).
// Nothing when no other event has any.
export default function EarlierTimers({ onTake }) {
  const toast = useToast();
  const [events, setEvents] = useState([]);
  const [picked, setPicked] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .get("/api/race-control/timers/other-events")
      .then((list) => {
        setEvents(list);
        setPicked(String(list[0]?.eventId ?? ""));
      })
      .catch((err) => toast(err.message, "error"));
  }, [toast]);

  if (!events.length) return null;
  const take = async (e) => {
    e.preventDefault();
    setBusy(true);
    await onTake(Number(picked));
    setBusy(false);
  };
  return (
    <form onSubmit={take} aria-labelledby="earlier-timers-title" className="mt-5 rounded-[10px] bg-card px-6 py-5">
      <h2 id="earlier-timers-title" className="font-cond text-[21px] font-bold">
        Or use the timers from another event
      </h2>
      <p className="mt-1 max-w-[900px] text-sm leading-snug text-muted-foreground">
        Their addresses and settings come too. Measure the backgrounds again at this venue, as they aren&apos;t copied.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2.5">
        <select aria-label="The event whose timers to use" className={cn(inputClass, "w-auto max-w-full min-w-[280px]")} value={picked} onChange={(e) => setPicked(e.target.value)}>
          {events.map(({ eventId, name, timers }) => (
            <option key={eventId} value={eventId}>
              {name}: {timers.join(", ")}
            </option>
          ))}
        </select>
        <Button type="submit" disabled={busy}>
          Use these timers
        </Button>
      </div>
    </form>
  );
}
