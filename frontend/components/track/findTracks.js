// The All tracks page's search, filter and orders, over the tracks as GET /api/tracks gives them.

export const SORTS = [
  ["flown", "Last flown"],
  ["name", "Name"],
  ["most", "Most flown"],
  ["short", "Shortest lap"],
  ["long", "Longest lap"],
];

// What a track is called: its saved name, or the event that flew it last for one nobody saved by name.
export const titleOf = (track) => track.name ?? track.events[0].name;

// What tells one track from another, the same however its events change.
export const keyOf = ({ savedTrackId, events }) => (savedTrackId ? `saved-${savedTrackId}` : `event-${Math.min(...events.map(({ id }) => id))}`);

// The events that have raced on a track, the latest first as the server lists them.
export const flownAt = (track) => track.events.filter(({ lastRaceAt }) => lastRaceAt);

export const isAt = (track, eventId) => track.events.some(({ id }) => id === eventId);

// The day a race finished, in the reader's own way of writing it: "14 Nov 2026", or with the whole month.
export const dayOf = (time, month = "short") => new Date(time).toLocaleDateString([], { day: "numeric", month, year: "numeric" });

const searchable = (track, event) => [track.name, event.name, event.location, event.lastRaceAt && dayOf(event.lastRaceAt, "long")].filter(Boolean).join(" ");

const byName = (a, b) => titleOf(a.track).localeCompare(titleOf(b.track), "en", { numeric: true });
const byLastFlown = (a, b) => (b.by?.lastRaceAt ?? "").localeCompare(a.by?.lastRaceAt ?? "") || byName(a, b);
// By the length of a lap, `way` 1 for the shortest first, with the tracks of no known size last.
const byLap = (way) => (a, b) => (a.track.lapMetres === null) - (b.track.lapMetres === null) || way * (a.track.lapMetres - b.track.lapMetres);
const ORDERS = {
  flown: byLastFlown,
  name: byName,
  most: (a, b) => flownAt(b.track).length - flownAt(a.track).length || byLastFlown(a, b),
  short: byLap(1),
  long: byLap(-1),
};

// The tracks that `find` and `show` ("all", "saved" by name or kept only with an "event") leave, in the order `sort`
// says, each as `{ track, by, matched }`. All the words of `find` have to be in the track's name, or in its name with one
// of its events' name, place and date: that event is then `by`, and `matched` true. Otherwise `by` is the event that
// flew it last, or null. The track of the event `eventId` leads the last flown, as it is the one about to be.
export function findTracks(tracks, { find, show, sort, eventId }) {
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const hasAll = (text) => words.every((word) => text.toLowerCase().includes(word));
  const found = tracks.flatMap((track) => {
    if (show !== "all" && (show === "saved") !== Boolean(track.name)) return [];
    if (!words.length || hasAll(track.name ?? "")) return [{ track, by: flownAt(track)[0] ?? null, matched: false }];
    const by = track.events.find((event) => hasAll(searchable(track, event)));
    return by ? [{ track, by, matched: true }] : [];
  });
  const first = ({ track }) => sort === "flown" && !words.length && isAt(track, eventId);
  return found.sort((a, b) => first(b) - first(a) || (ORDERS[sort] ?? byLastFlown)(a, b));
}
