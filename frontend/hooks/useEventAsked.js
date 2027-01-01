import { useSearchParams } from "react-router-dom";
import useEvents from "./useEvents";

// The event a page is for, as something is often made ready for an event before it is active: the one `?event=` names, or
// the active one without it. `event` is undefined while the events load, and null when none is active. `loadEvents`
// reads them again.
export default function useEventAsked(toast) {
  const [params] = useSearchParams();
  const { events, loadEvents } = useEvents(toast);
  if (events === null) return { event: undefined, loadEvents };
  const event = events.find(({ id }) => id === Number(params.get("event"))) ?? events.find(({ isActive }) => isActive) ?? null;
  return { event, loadEvents };
}
