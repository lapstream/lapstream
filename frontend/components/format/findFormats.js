import { finder } from "@/lib/findByEvent";

// The All formats page's list and its search, over the formats as GET /api/formats gives them.

// The kinds of format, in the order they are listed.
const KINDS = [
  ["saved", "Yours"],
  ["builtin", "Built in"],
  ["event", "Not saved by name"],
];

// Which kind one is: saved by name, built in, or one that only events have.
export function kindOf({ savedFormatId, preset }) {
  if (savedFormatId !== null) return "saved";
  return preset === null ? "event" : "builtin";
}

// What one is called: its own name, or else the event's that raced with it last.
export const titleOf = ({ name, events }) => name ?? events[0].name;

export const isAt = ({ events }, eventId) => events.some(({ id }) => id === eventId);

// What tells one from another, the same however its events change and whichever of them raced last.
export const keyOf = (format) => {
  const kind = kindOf(format);
  return kind === "event" ? `event-${Math.min(...format.events.map(({ id }) => id))}` : `${kind}-${format.savedFormatId ?? format.preset}`;
};

// What the Format page opens for one (formatAddress.js): an event's own in the event that raced with it last.
export const placeOf = (format) => {
  const kind = kindOf(format);
  return { kind, id: kind === "event" ? format.events[0].id : (format.savedFormatId ?? format.preset) };
};

// What building a format from this one sends (POST /api/events/:id/format/build).
export const sourceOf = (format) => ({ saved: { savedFormatId: format.savedFormatId }, builtin: { preset: format.preset }, event: { eventId: format.events[0]?.id } })[kindOf(format)];

// The formats that `find` leaves, under the heading of each kind and in the server's order: `{ heading, items }`, each
// item `{ format, by }`, `by` the event the search found it by (lib/findByEvent.js), or null. With `isForOne`, for
// choosing one discipline's, those with races for several are left out.
export function findFormats(formats, { find, isForOne = false }) {
  const search = finder(find);
  return KINDS.map(([kind, heading]) => ({
    heading,
    items: formats.flatMap((format) => {
      const match = kindOf(format) === kind && !(isForOne && format.disciplines > 1) && search(format);
      return match ? [{ format, by: match.by }] : [];
    }),
  })).filter(({ items }) => items.length);
}
