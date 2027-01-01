// What the Format page has open, as its address says: an event's format (`?event=<id>`, or the active event's without one),
// a saved format (`?saved=<id>`) or a built-in format (`?builtin=<key>`).

export const ACTIVE_EVENT = { kind: "event", id: null };

export function openedBy(search) {
  const params = new URLSearchParams(search);
  if (params.has("saved")) return { kind: "saved", id: Number(params.get("saved")) };
  if (params.has("builtin")) return { kind: "builtin", id: params.get("builtin") };
  return { kind: "event", id: Number(params.get("event")) || null };
}

// The page's address for one, on the view `layout`, with a `node` of it selected if one is given. The active event's
// has none of its own, so that it follows the event.
export function addressOf(layout, { kind, id }, node = null) {
  const query = new URLSearchParams({ ...(id !== null && { [kind]: id }), ...(node && { node }) }).toString();
  return `/format/${layout}${query && `?${query}`}`;
}

// The All formats page's address for an event, by its id, to choose its format or that of one `discipline`, by its key.
export const choosingAt = (eventId, discipline = null) => `/format/all?${new URLSearchParams({ event: eventId, ...(discipline && { discipline }) })}`;

const PATHS = { event: "events", saved: "saved-formats", builtin: "format-presets" };

// Where the API answers for its format.
export const apiOf = ({ kind, id }) => `/api/${PATHS[kind]}/${encodeURIComponent(id)}/format`;

// Whether what is open (`open`, useFormatView.js) is an event's, active or not.
export const isEvent = ({ kind }) => kind === "active" || kind === "event";
