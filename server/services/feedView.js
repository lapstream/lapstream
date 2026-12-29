"use strict";

const { atLeast } = require("./auth");

// One flag as a connection sees it: `mine` when its own sign-in raised it, which the Judge
// Panel lists, and without the session id it was raised from, which stays on the server.
function flagFor({ createdBySessionId, ...flag }, session) {
  return { ...flag, mine: createdBySessionId === session.id };
}

// The judging queue (`derived.judgingQueueAll`) as one connection may see it: an open
// connection gets none of it, a judge gets the flags their own sign-in raised, and the head
// judge and an admin get every flag.
function derivedFor(derived, session) {
  const { judgingQueueAll, ...rest } = derived;
  if (!session) return rest;
  const flags = judgingQueueAll.map((flag) => flagFor(flag, session));
  return { ...rest, judgingQueueAll: atLeast(session.level, "headJudge") ? flags : flags.filter((flag) => flag.mine) };
}

// `object` with the value at `path` null, copied on the way down so the original isn't changed; `object`
// itself when there is nothing there.
function blanked(object, [key, ...rest]) {
  if (!object?.[key]) return object;
  const value = rest.length ? blanked(object[key], rest) : null;
  return value === object[key] ? object : { ...object, [key]: value };
}

// What may name this computer's files or a race feed's address, which can hold a key: the source's error,
// the recorder's, and the paths of the race-frame file and the speech file. That something failed shows without them.
const DETAILS = [
  ["status", "lastError"],
  ["normalized", "status", "lastError"],
  ["normalized", "derived", "recording", "error"],
  ["normalized", "meta", "adapterMeta", "path"],
  ["normalized", "derived", "speech", "file"],
];
const withoutDetails = (message) => DETAILS.reduce(blanked, message);

// The live feed as one connection may see it (docs/design/logins.md, "The live feed"). An open
// connection -- an overlay, OBS -- gets no judging queue and no race control: the race bar is
// for the admin pages, and the overlays show the race as the feed's race. A sign-in gets race
// control and the judging queue as derivedFor allows. `session` is the connection's ({ id,
// level }), or null. Only an admin's has the details of what went wrong (withoutDetails).
// `derived.underReview` stays for everyone: the overlays show it.
function feedFor(full, session) {
  const message = atLeast(session?.level, "admin") ? full : withoutDetails(full);
  const { normalized } = message;
  const hidesRaceControl = !session && normalized?.raceControl !== undefined;
  if (!normalized?.derived?.judgingQueueAll && !hidesRaceControl) return message;
  const { raceControl, ...open } = normalized;
  const shaped = hidesRaceControl ? open : { ...normalized };
  if (normalized.derived?.judgingQueueAll) shaped.derived = derivedFor(normalized.derived, session);
  return { ...message, normalized: shaped };
}

module.exports = { feedFor };
