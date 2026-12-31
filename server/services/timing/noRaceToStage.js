"use strict";

const { isOver } = require("../formatEngine/schedule");
const { activeWith, calledTogether } = require("../formatEngine/turns");

// Why the active session, or those taking turns, have no race for race control to stage, and the
// session to set active to go on: `{ why, nextSession }`, `nextSession` as `{ id, name }` when the
// running order's next race is in another session, else null. Its name is that of all it takes turns
// with, which become active too. Race control never changes the active session itself, as races from
// another timing system count in it too: the race bar offers it (docs/design/race-control.md).
function noRaceToStage(raceStore, eventId) {
  const evaluated = raceStore.evaluateEventFormat(eventId);
  if (!evaluated) return { why: "The event has no format yet, so there's no race to stage. Make one on the Format page.", nextSession: null };
  const { graph, order } = evaluated;
  const session = raceStore.getActiveSession(eventId);
  const sessionOf = (frameId) => raceStore.getSession(graph.frames.find((frame) => frame.id === frameId).sessionId);
  const runTogether = (frameId) => graph.frames.filter((frame) => activeWith(graph, frameId).includes(frame.id)).map((frame) => frame.id);
  const nameOf = (frameIds) => calledTogether(frameIds.map((id) => sessionOf(id).name));
  const own = graph.frames.find((frame) => session && frame.sessionId === session.id);
  const active = own ? runTogether(own.id) : [];
  const next = order.next?.frame;
  const nextSession = next && !active.includes(next) ? { id: sessionOf(next).id, name: nameOf(runTogether(next)) } : null;
  return { why: whyNone({ order, session, active, nameOf, nextSession }), nextSession };
}

// The sentence for it. `active` are the frame ids of the sessions active, and `nameOf` what several are called.
function whyNone({ order, session, active, nameOf, nextSession }) {
  if (!session) return "No session is active.";
  if (!active.length) return `${session.name} has no races in the event's format.`;
  const has = active.length > 1 ? "have" : "has";
  const waiting = order.blocked && `${order.blocked.name} in ${nameOf([order.blocked.frame])} can't run yet: it is waiting on another result.`;
  const left = order.slots.some((slot) => active.includes(slot.frame) && !isOver(slot) && slot.state !== "skipped");
  if (!left) return [`${nameOf(active)} ${has} no races left to run.`, waiting].filter(Boolean).join(" ");
  if (nextSession) return `The next race, ${order.next.name}, is in ${nextSession.name}.`;
  return waiting || `${nameOf(active)} ${has} no race ready to run.`;
}

module.exports = { noRaceToStage };
