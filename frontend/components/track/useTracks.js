import { api } from "@/lib/api";
import useEditedList from "../../hooks/useEditedList";
import saveTrackAs from "./saveTrackAs";
import { trackSaved } from "./useTrackEditor";

// Every track there is, as GET /api/tracks lists them, and what is done to them: `tracks`, null until they load, and
// `busy` while a change is on its way. `save(eventId, name)` keeps an event's own track by name and resolves to its id, or
// null. `rename(track, name)` and `remove(track)` resolve to null where they were refused.
export default function useTracks(toast) {
  const { list, busy, during, send } = useEditedList("/api/tracks", toast, trackSaved);
  return {
    tracks: list,
    busy,
    save: (eventId, name) => during(() => saveTrackAs({ eventId, name, toast })),
    rename: ({ savedTrackId, name }, next) => send(() => api.put(`/api/saved-tracks/${savedTrackId}`, { name: next }), `${name} is now called ${next.trim()}.`),
    remove: ({ savedTrackId, name, events: [last] }) =>
      send(() => api.del(`/api/saved-tracks/${savedTrackId}`), last ? `${name} is deleted. ${last.name} still has its copy, so it's listed under that event.` : `${name} is deleted.`),
  };
}
