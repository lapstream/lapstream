import { eventKey, finder, isAt, racedAt, titleOf } from "@/lib/findByEvent";

// The All tracks page's search, filter and orders, over the tracks as GET /api/tracks gives them.

export const SORTS = [
  ["flown", "Last flown"],
  ["name", "Name"],
  ["most", "Most flown"],
  ["short", "Shortest lap"],
  ["long", "Longest lap"],
];

// What tells one track from another, the same however its events change.
export const keyOf = (track) => (track.savedTrackId ? `saved-${track.savedTrackId}` : eventKey(track));

const byName = (a, b) => titleOf(a.track).localeCompare(titleOf(b.track), "en", { numeric: true });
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

// The tracks that `find` and `show` ("all", "saved" by name or kept only with an "event") leave, in the order `sort`
// says, each as `{ track, by, matched }`. `by` is the event the search found it by (lib/findByEvent.js), and `matched`
// true, or else the one that flew it last, or null. The track of the event `eventId` leads the last flown, as it is the
// one about to be.
export function findTracks(tracks, { find, show, sort, eventId }) {
  const search = finder(find);
  const found = tracks.flatMap((track) => {
    const match = (show === "all" || (show === "saved") === Boolean(track.name)) && search(track);
    return match ? [{ track, by: match.by ?? racedAt(track)[0] ?? null, matched: Boolean(match.by) }] : [];
  });
  const first = ({ track }) => sort === "flown" && !find.trim() && isAt(track, eventId);
  return found.sort((a, b) => first(b) - first(a) || (ORDERS[sort] ?? byLastFlown)(a, b));
}
