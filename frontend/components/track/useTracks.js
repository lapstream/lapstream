import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import saveTrackAs from "./saveTrackAs";
import { trackSaved } from "./useTrackEditor";

// Every track there is, as GET /api/tracks lists them, and what is done to them: `tracks`, null until they load, and
// `busy` while a change is on its way. `save(eventId, name)` keeps an event's own track by name and resolves to its id, or
// null. `rename(track, name)` and `remove(track)` resolve to whether they went through. Each reads the list again.
export default function useTracks(toast) {
  const [tracks, setTracks] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      await trackSaved();
      setTracks(await api.get("/api/tracks"));
    } catch (error) {
      toast(error.message, "error");
    }
  }, [toast]);
  useEffect(() => {
    load();
  }, [load]);

  const during = async (work) => {
    setBusy(true);
    const done = await work();
    if (done) await load();
    setBusy(false);
    return done;
  };
  const send = (request, message) =>
    during(async () => {
      try {
        await request();
        toast(message, "success");
        return true;
      } catch (error) {
        toast(error.message, "error");
        return false;
      }
    });

  return {
    tracks,
    busy,
    save: (eventId, name) => during(() => saveTrackAs({ eventId, name, toast })),
    rename: ({ savedTrackId, name }, next) => send(() => api.put(`/api/saved-tracks/${savedTrackId}`, { name: next }), `${name} is now called ${next.trim()}.`),
    remove: ({ savedTrackId, name, events: [last] }) =>
      send(() => api.del(`/api/saved-tracks/${savedTrackId}`), last ? `${name} is deleted. ${last.name} still has its copy, so it's listed under that event.` : `${name} is deleted.`),
  };
}
