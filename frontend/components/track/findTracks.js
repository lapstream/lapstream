import { finder, racedAt } from "@/lib/findByEvent";

// The All tracks page's search and orders, over the tracks as GET /api/tracks gives them.

export const SORTS = [
  ["flown", "Last flown"],
  ["name", "Name"],
  ["most", "Most flown"],
  ["short", "Shortest lap"],
  ["long", "Longest lap"],
];

// Whether the event uses the track now. One that has changed to another since is still among those that have flown it.
export const isUsedAt = ({ events }, eventId) => events.some(({ id, usesIt }) => usesIt && id === eventId);

const byName = (a, b) => a.track.name.localeCompare(b.track.name, "en", { numeric: true });
const byLastFlown = (a, b) => (b.by?.lastRaceAt ?? "").localeCompare(a.by?.lastRaceAt ?? "") || byName(a, b);
// By the length of a lap, `way` 1 for the shortest first, with the tracks of no known size last.
const byLap = (way) => (a, b) => (a.track.lapMetres === null) - (b.track.lapMetres === null) || way * (a.track.lapMetres - b.track.lapMetres);
const ORDERS = {
  flown: byLastFlown,
  name: byName,
  most: (a, b) => racedAt(b.track).length - racedAt(a.track).length || byLastFlown(a, b),
  short: byLap(1),
  long: byLap(-1),
};

// The tracks that `find` leaves, in the order `sort` says, each as `{ track, by, matched }`. `by` is the event the search
// found it by (lib/findByEvent.js), and `matched` true, or else the one that flew it last, or null. The track of the event
// `eventId` leads the last flown, as it is the one about to be.
export function findTracks(tracks, { find, sort, eventId }) {
  const search = finder(find);
  const found = tracks.flatMap((track) => {
    const match = search(track);
    return match ? [{ track, by: match.by ?? racedAt(track)[0] ?? null, matched: Boolean(match.by) }] : [];
  });
  const first = ({ track }) => sort === "flown" && !find.trim() && isUsedAt(track, eventId);
  return found.sort((a, b) => first(b) - first(a) || (ORDERS[sort] ?? byLastFlown)(a, b));
}
