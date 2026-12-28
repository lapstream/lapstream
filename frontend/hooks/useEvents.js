import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";

// Every event, for a page that shows one of them: `events`, null until they load, `opening`, the one a
// page opens when its address names none (the active one, or else the first), and `loadEvents` to read them
// again. A failure is a `toast`.
export default function useEvents(toast) {
  const [events, setEvents] = useState(null);

  const loadEvents = useCallback(async () => {
    try {
      setEvents((await api.get("/api/events")) || []);
    } catch (err) {
      toast(err.message, "error");
    }
  }, [toast]);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  return { events, opening: events?.find((event) => event.isActive) || events?.[0], loadEvents };
}
