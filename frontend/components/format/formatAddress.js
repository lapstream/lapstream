// What the Format page has open, as its address says: an event's format (`?event=<id>`, or the active event's without one),
// a saved template (`?template=<id>`) or a built-in format (`?builtin=<key>`).

export const ACTIVE_EVENT = { kind: "event", id: null };

export function openedBy(search) {
  const params = new URLSearchParams(search);
  if (params.has("template")) return { kind: "template", id: Number(params.get("template")) };
  if (params.has("builtin")) return { kind: "builtin", id: params.get("builtin") };
  return { kind: "event", id: Number(params.get("event")) || null };
}

// The page's address for one, on the view `layout`. The active event's has none of its own, so that it follows the event.
export const addressOf = (layout, { kind, id }) => `/format/${layout}${id === null ? "" : `?${kind}=${encodeURIComponent(id)}`}`;

const PATHS = { event: "events", template: "format-templates", builtin: "format-presets" };

// Where the API answers for its format.
export const apiOf = ({ kind, id }) => `/api/${PATHS[kind]}/${encodeURIComponent(id)}/format`;

// Whether what is open (`open`, useFormatView.js) is an event's, active or not.
export const isEvent = ({ kind }) => kind === "active" || kind === "event";
