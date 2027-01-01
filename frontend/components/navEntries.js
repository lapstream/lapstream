import { addressOf, choosingAt, openedBy } from "./format/formatAddress";

// The entries of the top bar that have pages under them (NavMenu.jsx): the track or the format of `event`, the one the
// page is for (null where it is for none), and every one there is. `active` is the active event as the feed has it, and
// `path` and `search` the page's address.

// `own` is the address of the event's, `all` that of every one, and `here` which of the two is open, if either.
function entryWithAll({ key, label, event, active, own, all, here, aboutAll }) {
  const live = active?.name ?? "The active event";
  const places = [
    { href: own, label: `This event's ${key}`, about: event?.name ?? live, here: here === "own" },
    { href: all, label: `All ${key}s`, about: aboutAll, here: here === "all" },
  ];
  // From another event's, the way back to the one being raced.
  if (event && !event.isActive) places.splice(1, 0, { href: `/${key}`, label: `The active event's ${key}`, about: live });
  return { href: own, key, label, places };
}

export function trackEntry({ event, active, path }) {
  const own = event ? `/track/${event.id}` : "/track";
  const isOwn = path === own || path.startsWith(`${own}/`);
  return entryWithAll({
    key: "track",
    label: "Track",
    event,
    active,
    own,
    all: event ? `/track/all?event=${event.id}` : "/track/all",
    here: path === "/track/all" ? "all" : isOwn && "own",
    aboutAll: "Every track you have, from every event",
  });
}

export function formatEntry({ event, active, path, search }) {
  const isAll = path === "/format/all";
  const open = openedBy(search);
  const isOwn = path.startsWith("/format") && open.kind === "event";
  const ofEvent = event ? choosingAt(event.id) : "/format/all";
  return entryWithAll({
    key: "format",
    label: "Format",
    event,
    active,
    own: event && !event.isActive ? addressOf("canvas", { kind: "event", id: event.id }) : "/format",
    // From a saved or built-in format, it opens on that one.
    all: isAll || open.kind === "event" ? ofEvent : `/format/all?${new URLSearchParams({ format: `${open.kind}-${open.id}` })}`,
    here: isAll ? "all" : isOwn && "own",
    aboutAll: "Yours, the built-in ones and past events'",
  });
}
