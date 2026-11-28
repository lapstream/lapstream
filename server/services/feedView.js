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

// The live feed as one connection may see it (docs/design/logins.md, "The live feed"). An open
// connection -- an overlay, OBS -- gets no judging queue and no race control: the race bar is
// for the admin pages, and the overlays show the race as the feed's race. A sign-in gets race
// control and the judging queue as derivedFor allows. `session` is the connection's ({ id,
// level }), or null. `derived.underReview` stays for everyone: the overlays show it.
function feedFor(message, session) {
  const normalized = message?.normalized;
  const hidesRaceControl = !session && normalized?.raceControl !== undefined;
  if (!normalized?.derived?.judgingQueueAll && !hidesRaceControl) return message;
  const { raceControl, ...open } = normalized;
  const shaped = hidesRaceControl ? open : { ...normalized };
  if (normalized.derived?.judgingQueueAll) shaped.derived = derivedFor(normalized.derived, session);
  return { ...message, normalized: shaped };
}

module.exports = { feedFor };
