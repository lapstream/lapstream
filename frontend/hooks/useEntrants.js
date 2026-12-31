import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";

// How often the list is read again, for a pilot who races or is entered on another computer meanwhile.
const REFRESH_MS = 5000;

// Who is entered in an event (GET /api/events/:id/entrants), and everyone on the Roster: `entered`, null until read, and
// `pilots` by id. `change(body, meanwhile)` sends a change and resolves to the list it leaves, or null where the server
// refused it, having said why. `meanwhile`, where given, is the list to show until it answers.
export default function useEntrants(eventId, toast) {
  const [entered, setEntered] = useState(null);
  const [pilots, setPilots] = useState(() => new Map());
  const path = `/api/events/${eventId}/entrants`;
  // The changes made and those still to be answered, as an answer that a newer change has overtaken mustn't be shown.
  const changes = useRef(0);
  const waiting = useRef(0);

  const readPilots = useCallback(async () => setPilots(new Map((await api.get("/api/pilots")).map((pilot) => [pilot.id, pilot]))), []);
  const read = useCallback(async () => {
    const startedAt = changes.current;
    const list = await api.get(path);
    if (startedAt === changes.current && !waiting.current) setEntered(list);
  }, [path]);

  useEffect(() => {
    Promise.all([readPilots(), read()]).catch((error) => toast(error.message, "error"));
    // Said once, when the page opens, and not every few seconds while the server is away.
    const again = () => document.visibilityState === "visible" && read().catch(() => {});
    const timer = setInterval(again, REFRESH_MS);
    return () => clearInterval(timer);
  }, [read, readPilots, toast]);

  const change = async (body, meanwhile = null) => {
    changes.current += 1;
    waiting.current += 1;
    const mine = changes.current;
    if (meanwhile) setEntered(meanwhile);
    try {
      const list = await api.patch(path, body).finally(() => (waiting.current -= 1));
      if (list.entrants.some(({ pilotId }) => !pilots.has(pilotId))) await readPilots();
      if (mine === changes.current) setEntered(list);
      return list;
    } catch (error) {
      toast(error.message, "error");
      if (meanwhile) read().catch(() => {});
      return null;
    }
  };

  return { entered, pilots, change };
}
