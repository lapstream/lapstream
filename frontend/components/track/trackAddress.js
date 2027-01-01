// What the Track page has open, as its address says: the active event's track, another event's (`?event=<id>`), a track
// by itself (`?track=<id>`), or a new one to draw (/track/new), for an event if it names one.

// The page for the track an event uses, or its Lights tab with `view` "lights". The active event's has no id in it, so
// that it follows the event.
export const eventTrackAt = ({ id, isActive }, view = "") => `/track${view && `/${view}`}${isActive ? "" : `?event=${id}`}`;

export const trackAt = (id) => `/track?track=${id}`;

// The All tracks page, to choose one for an event.
export const choosingAt = (eventId) => `/track/all?event=${eventId}`;

export const drawingAt = (eventId = null) => `/track/new${eventId === null ? "" : `?event=${eventId}`}`;
