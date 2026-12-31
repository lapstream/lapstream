"use strict";

const { allRaced, isOver } = require("./formatEngine/schedule");
const { framesWaitedOn } = require("./formatEngine/turns");
const { FormatError } = require("./formatError");

// Locking a session's results (docs/design/scoring-again.md, "Locking a session's results"), and
// holding them there. A correction to a race is refused before it is made
// (raceStore.refuseLockedRace), as it may write to the race's log. Any change to the format or the
// event is made, compared and taken back if it moved something (`guarded`), so no list of the
// settings that can move a ranking has to be kept.

// What a session frame's results are, to tell whether a change moved any: its groups' rankings, and
// each slot with its counting race as it is scored, or whether it is still to run. Null once the
// frame has gone.
function resultsOf(result, frameId) {
  const frame = result && (result.graph.frames || []).find((f) => f.id === frameId);
  if (!frame) return null;
  const groups = (frame.nodes || []).filter((id) => result.graph.nodes[id]?.type === "rankingGroup").sort();
  const slots = result.order.slots.filter((slot) => slot.frame === frameId);
  return JSON.stringify({
    session: frame.sessionId,
    rankings: groups.map((id) => [id, result.ev.info[id].ranking.map((ranked) => ranked.p)]),
    races: slots.map((slot) => [slot.id, isOver(slot), result.state.runs[slot.id]?.heatId, result.state.runs[slot.id]?.entries]),
  });
}

function createResultsLock({ raceStore }) {
  // The format as it stands and its frame `frameId`, with the frame's session.
  function sessionIn(eventId, frameId) {
    const result = raceStore.evaluateEventFormat(eventId);
    const frame = result && (result.graph.frames || []).find((f) => f.id === frameId && f.sessionId != null);
    if (!frame) throw new FormatError("That session isn't in the format.", 404, "NOT_FOUND");
    return { result, session: raceStore.getSession(Number(frame.sessionId)) };
  }

  // Locks the line-ups whose pilots are known and come only from sessions with locked results, with
  // their channels, so they can be read out. Answers how many.
  function lockLineupsFilled(eventId) {
    const result = raceStore.evaluateEventFormat(eventId);
    const locked = new Set(raceStore.lockedFrames(eventId, result.graph).map((frame) => frame.id));
    const groups = Object.values(result.graph.nodes).filter((n) => n.type === "rankingGroup");
    const ready = groups.flatMap((group) =>
      group.lineups
        .map((_, li) => ({ groupId: group.id, li, lineup: result.ev.info[group.id].lus[li] }))
        .filter(({ li, lineup }) => {
          if (lineup.lock || !lineup.runnable) return false;
          const from = [...framesWaitedOn(result.graph, { nodes: ((group.ins || {})[`lu${li}`] || []).map((ref) => ref.node) })];
          return from.length > 0 && from.every((frameId) => locked.has(frameId));
        })
    );
    ready.forEach(({ groupId, li }) => raceStore.lockLineup(eventId, groupId, li, raceStore.seatsToLock(result, groupId, li), "hand"));
    return ready.length;
  }

  // Locks the results of the session in `frameId`, once it has raced and has no race left to run,
  // and the line-ups they fill. Answers { session (its name), lineups (how many) }.
  function lock(eventId, frameId, by) {
    const { result, session } = sessionIn(eventId, frameId);
    if (raceStore.lockedSessions(eventId).has(session.id)) throw new FormatError(`${session.name}'s results are already locked.`, 409, "RESULTS_LOCKED");
    if (!allRaced(result.order.slots.filter((slot) => slot.frame === frameId))) throw new FormatError(`${session.name} still has races to run. Its results can be locked once they have all run.`, 409, "NOT_FINISHED");
    return raceStore.keptTogether(() => {
      raceStore.setResultsLock(session.id, { locked: true, by });
      return { session: session.name, lineups: lockLineupsFilled(eventId) };
    });
  }

  // Unlocks them. The line-ups stay locked, as they may have been read out: a correction that moves
  // one flags it, for the race director to take or not.
  function unlock(eventId, frameId, by) {
    const { session } = sessionIn(eventId, frameId);
    if (!raceStore.lockedSessions(eventId).has(session.id)) throw new FormatError(`${session.name}'s results aren't locked.`, 409, "NOT_LOCKED");
    raceStore.setResultsLock(session.id, { locked: false, by });
  }

  // Makes a change to event `eventId`'s format or settings, `write()`, and answers what it does;
  // taken back and refused if it moves anything in a session whose results are locked. `write` may
  // only change the database, as only that can be taken back.
  function guarded(eventId, write) {
    const frames = eventId ? raceStore.lockedFrames(eventId) : [];
    if (!frames.length) return write();
    const names = frames.map((frame) => raceStore.getSession(Number(frame.sessionId)).name);
    return raceStore.keptTogether(() => {
      const now = () => {
        const result = raceStore.evaluateEventFormat(eventId);
        return frames.map((frame) => resultsOf(result, frame.id));
      };
      const before = now();
      const answer = write();
      const after = now();
      const moved = names.find((_, idx) => before[idx] !== after[idx]);
      if (moved) throw new FormatError(`That would change ${moved}'s results, which are locked. Unlock them first.`, 409, "RESULTS_LOCKED");
      return answer;
    });
  }

  return { lock, unlock, guarded };
}

module.exports = { createResultsLock };
