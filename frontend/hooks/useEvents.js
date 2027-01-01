import { api } from "@/lib/api";
import useEditedList from "./useEditedList";

// Every event, as GET /api/events lists them, and what is done to them: `events`, null until they load, `loadEvents` to
// read them again, and `busy` while a change is on its way. `create({ name, isActive })` and `duplicate(event)` resolve
// to the new event, and like `makeActive(event)` and `remove(event)` to null where they were refused.
export default function useEvents(toast) {
  const { list, busy, load, send } = useEditedList("/api/events", toast);
  return {
    events: list,
    busy,
    loadEvents: load,
    create: (wanted) => send(() => api.post("/api/events", wanted), ({ name, isActive }) => `Made ${name}.${isActive ? " It is the active event now." : ""}`),
    duplicate: ({ id }) => send(() => api.post(`/api/events/${id}/duplicate`), (copy) => `Made ${copy.name}.`),
    makeActive: ({ id, name }) => send(() => api.post(`/api/events/${id}/activate`), `${name} is the active event now.`),
    remove: ({ id, name }) => send(() => api.del(`/api/events/${id}`), `${name} is deleted.`),
  };
}
