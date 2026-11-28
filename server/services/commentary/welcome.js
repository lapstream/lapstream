"use strict";

// The commentary's welcome to the event (docs/design/race-commentary-log.md, "The welcome").

const WELCOME_KINDS = ["welcome", "welcome-back"];

// How long after any welcome a repeat is due: a starting figure, to tune by ear.
const REPEAT_MS = 90 * 60 * 1000;

// Whether a race has just been staged. Not a start called back: that race has already begun. "Up
// next" can't stand in: it is written when the race before ends, even the evening before.
const isStaged = (prev, next) => next.raceFlags?.state === "staging" && !["staging", "racing"].includes(prev.raceFlags?.state);

// Whether two times are the same calendar day on the server's clock: the race-day laptop's.
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();

// Which welcome is due at `nowMs`, given when the last was written (null for none): the first of
// a new day, a repeat once enough time has passed, else null. From the log, so a restart doesn't
// repeat one.
function welcomeKind(lastAtMs, nowMs) {
  if (lastAtMs === null || !sameDay(lastAtMs, nowMs)) return "welcome";
  return nowMs - lastAtMs >= REPEAT_MS ? "welcome-back" : null;
}

// One of the event's words with its "say it as", or null when the event doesn't have it.
const sayable = (written, spoken) => (written ? { written, spoken: spoken || null } : null);

// The moment for a welcome of an event as the store gives it.
function welcomeMoment(kind, event) {
  return {
    kind,
    heatId: null,
    values: {
      event: sayable(event.name, event.spokenName),
      location: sayable(event.location, event.spokenLocation),
      organiser: sayable(event.organiser, event.spokenOrganiser),
    },
  };
}

// The welcome the active event is due at `nowMs`, as a list of moments. Reads the database, so
// called only on a staging, not per update.
function welcomesDue(raceStore, nowMs) {
  const eventId = raceStore.resolveEventId();
  if (!eventId) return [];
  const last = raceStore.latestCommentaryLineOfKinds(eventId, WELCOME_KINDS);
  const kind = welcomeKind(last?.atMs ?? null, nowMs);
  return kind ? [welcomeMoment(kind, raceStore.getEvent(eventId))] : [];
}

module.exports = { isStaged, welcomesDue };
