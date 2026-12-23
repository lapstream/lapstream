"use strict";

const { isOver } = require("../formatEngine/schedule");

// Why the active session has no race for race control to stage, and the session to set active to go
// on: `{ why, nextSession }`, `nextSession` as `{ id, name }` when the running order's next race is
// in another session, else null. Race control never changes the active session itself, as races from
// another timing system count in it too: the race bar offers it (docs/design/race-control.md).
function noRaceToStage(raceStore, eventId) {
  const evaluated = raceStore.evaluateEventFormat(eventId);
  if (!evaluated) return { why: "The event has no format yet, so there's no race to stage. Make one on the Format page.", nextSession: null };
  const { graph, order } = evaluated;
  const session = raceStore.getActiveSession(eventId);
  const sessionOf = (slot) => raceStore.getSession(graph.frames.find((frame) => frame.id === slot.frame).sessionId);
  const next = order.next && sessionOf(order.next);
  const nextSession = next && next.id !== session?.id ? { id: next.id, name: next.name } : null;
  return { why: whyNone({ graph, order, session, sessionOf, nextSession }), nextSession };
}

function whyNone({ graph, order, session, sessionOf, nextSession }) {
  if (!session) return "No session is active.";
  const frame = graph.frames.find((candidate) => candidate.sessionId === session.id);
  if (!frame) return `${session.name} has no races in the event's format.`;
  const waiting = order.blocked && `${order.blocked.name} in ${sessionOf(order.blocked).name} can't run yet: it is waiting on another result.`;
  const left = order.slots.some((slot) => slot.frame === frame.id && !isOver(slot) && slot.state !== "skipped");
  if (!left) return [`${session.name} has no races left to run.`, waiting].filter(Boolean).join(" ");
  if (nextSession) return `The next race, ${order.next.name}, is in ${nextSession.name}.`;
  return waiting || `${session.name} has no race ready to run.`;
}

module.exports = { noRaceToStage };
