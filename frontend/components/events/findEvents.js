import { dayOf, finder } from "@/lib/findByEvent";

// The All events page's list and its search, over the events as GET /api/events gives them.

// What the search finds an event by, beside its name: where it was, who ran it, and when it last raced.
const descriptionOf = ({ location, organiser, lastRaceAt }) => [location, organiser, lastRaceAt && dayOf(lastRaceAt, "long")].filter(Boolean).join(" ");

// The heading an event is listed under.
function headingOf({ isActive, lastRaceAt }) {
  if (isActive) return "The active event";
  return lastRaceAt ? String(new Date(lastRaceAt).getFullYear()) : "Not raced yet";
}

// The active event, then those still to race, the newest first, as they are the ones being got ready, and then the rest,
// the latest raced first.
const inOrder = (a, b) =>
  Number(b.isActive) - Number(a.isActive) || Number(!b.lastRaceAt) - Number(!a.lastRaceAt) || (b.lastRaceAt ?? "").localeCompare(a.lastRaceAt ?? "") || b.id - a.id;

// The events that `find` leaves, as `{ heading, items }`: the active one, those not raced yet, and each year's.
export function findEvents(events, find) {
  const search = finder(find);
  const found = events.filter((event) => search({ name: event.name, description: descriptionOf(event), events: [] }));
  const groups = new Map();
  found.sort(inOrder).forEach((event) => {
    const heading = headingOf(event);
    groups.set(heading, [...(groups.get(heading) ?? []), event]);
  });
  return [...groups].map(([heading, items]) => ({ heading, items }));
}
