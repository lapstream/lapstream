import { api } from "@/lib/api";
import useEditedList from "../../hooks/useEditedList";

// Every track there is, as GET /api/tracks lists them, and what is done to them: `tracks`, null until they load, and
// `busy` while a change is on its way. `rename(track, name)` and `remove(track)` resolve to null where they were refused.
export default function useTracks(toast) {
  const { list, busy, send } = useEditedList("/api/tracks", toast);
  return {
    tracks: list,
    busy,
    rename: ({ id, name }, next) => send(() => api.put(`/api/tracks/${id}/name`, { name: next }), `${name} is now called ${next.trim()}.`),
    remove: ({ id, name }) => send(() => api.del(`/api/tracks/${id}`), `${name} is deleted.`),
  };
}
