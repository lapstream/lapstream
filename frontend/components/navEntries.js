import { openedBy } from "./format/formatAddress";

// The entries of the top bar that have pages under them (NavMenu.jsx): the active event, or its track or format, and
// every one there is. They are the same on every page, so that looking at another event's never changes where they
// lead. `active` is the active event as the feed has it, and `path` and `search` the page's address.

// `isOwn` is whether the first of its pages, the one called `own`, is open.
function entryWithAll({ key, label, own, isOwn, all, aboutAll, active, path }) {
  const [href, hrefOfAll] = [`/${key}`, `/${key}/all`];
  const places = [
    { href, label: own, about: active?.name ?? "The event being raced", here: isOwn },
    { href: hrefOfAll, label: all, about: aboutAll, here: path === hrefOfAll },
  ];
  return { href, key, label, places };
}

export function eventsEntry({ active, path }) {
  const [, page, id] = path.split("/");
  const isOwn = page === "events" && id === String(active?.id);
  return entryWithAll({ key: "events", label: "Events", own: "The active event", isOwn, all: "All events", aboutAll: "Find one, or make a new one", active, path });
}

export function trackEntry({ active, path, search }) {
  const isOwn = ["/track", "/track/lights"].includes(path) && !search;
  return entryWithAll({ key: "track", label: "Track", own: "The active event's track", isOwn, all: "All tracks", aboutAll: "Every track you have", active, path });
}

export function formatEntry({ active, path, search }) {
  const { kind, id } = openedBy(search);
  const isOwn = path.startsWith("/format") && path !== "/format/all" && kind === "event" && id === null;
  return entryWithAll({ key: "format", label: "Format", own: "The active event's format", isOwn, all: "All formats", aboutAll: "Yours, the built-in ones and past events'", active, path });
}
