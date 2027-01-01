// What All tracks and All formats share: finding one by the events that used it, and what they say about those. Each
// item has its `name`, or null for a format nobody has saved by name, and its `events`, `{ id, name, location,
// lastRaceAt }`, the latest raced first.

// The day a race finished, in the reader's own way of writing it: "14 Nov 2026", or with the whole month.
export const dayOf = (time, month = "short") => new Date(time).toLocaleDateString([], { day: "numeric", month, year: "numeric" });

// Those of its events that have raced.
export const racedAt = ({ events }) => events.filter(({ lastRaceAt }) => lastRaceAt);

// A search for all the words of `find`. It answers null for an item without them, and otherwise `{ by }`: null where
// they are in the item's own name and description, or else the event whose name, place and date have them with the
// item's name.
export function finder(find) {
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const hasAll = (...texts) => {
    const text = texts.filter(Boolean).join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  };
  return ({ name, description, events }) => {
    if (hasAll(name, description)) return { by: null };
    const by = events.find((event) => hasAll(name, event.name, event.location, event.lastRaceAt && dayOf(event.lastRaceAt, "long")));
    return by ? { by } : null;
  };
}
