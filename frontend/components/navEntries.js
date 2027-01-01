import { openedBy } from "./format/formatAddress";

// The entries of the top bar that have pages under them (NavMenu.jsx): the active event's track or format, and every one
// there is. They are the same on every page, so that looking at another event's never changes where they lead. `active`
// is the active event as the feed has it, and `path` and `search` the page's address.

// `isOwn` is whether the active event's is the one that is open.
function entryWithAll({ key, label, active, path, isOwn, aboutAll }) {
  const [own, all] = [`/${key}`, `/${key}/all`];
  const places = [
    { href: own, label: `The active event's ${key}`, about: active?.name ?? "The event being raced", here: isOwn },
    { href: all, label: `All ${key}s`, about: aboutAll, here: path === all },
  ];
  return { href: own, key, label, places };
}

export function trackEntry({ active, path }) {
  const own = `/track/${active?.id}`;
  return entryWithAll({ key: "track", label: "Track", active, path, isOwn: path === own || path.startsWith(`${own}/`), aboutAll: "Every track you have, from every event" });
}

export function formatEntry({ active, path, search }) {
  const { kind, id } = openedBy(search);
  const isOwn = path.startsWith("/format") && path !== "/format/all" && kind === "event" && id === null;
  return entryWithAll({ key: "format", label: "Format", active, path, isOwn, aboutAll: "Yours, the built-in ones and past events'" });
}
