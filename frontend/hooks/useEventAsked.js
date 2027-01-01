import { useSearchParams } from "react-router-dom";
import useEvents from "./useEvents";

// The event a page one level above the events' own is for, as something is often chosen for an event before it is
// active: the one `?event=` names, or the active one without it. Undefined while the events load, and null when there
// are none.
export default function useEventAsked(toast) {
  const [params] = useSearchParams();
  const { events, opening } = useEvents(toast);
  if (events === null) return undefined;
  return events.find(({ id }) => id === Number(params.get("event"))) ?? opening ?? null;
}
