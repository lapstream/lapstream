"use strict";

const { FormatError } = require("./formatError");
const { carriesRanking } = require("./formatEngine/channels");
const { consumerLineups } = require("./formatEngine/evaluate");
const { changesToEdit, handChangesOf } = require("./formatEngine/handChanges");
const { isUnderWay, keepSeats, markPlaced } = require("./formatEngine/lateEntries");

const sameMembers = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

// The line-ups a draw fills, keyed "group:index": the pilots its rule sends to each,
// and whether the line-up is flagged as changed since it was locked.
function lineupsFedBy(result, drawId) {
  const fed = new Map();
  consumerLineups(result.graph, drawId).forEach(({ groupId, li }) => {
    const lineup = result.ev.info[groupId].lus[li];
    fed.set(`${groupId}:${li}`, { groupId, li, up: lineup.up, flagged: Boolean(lineup.conflict) });
  });
  return fed;
}

// Where some pilots are in a draw's hand changes, for a step to put them back.
const whereabouts = ({ pins, withdrawn }, pilotIds) => Object.fromEntries(pilotIds.map((p) => [p, { pin: pins[p] ?? null, withdrawn: withdrawn.includes(p) }]));

// Each makes its change to `changes`, the draw's, for the pilot `p`, and answers what it did, for the undo step.
// `seatedIn` finds the line-up a pilot is in, "rest" for none, and `nameOf` what they are called.
const ACTIONS = {
  move({ changes, draw, p, edit, nameOf }) {
    const to = draw.lineups.find((lu) => lu.key === edit.to);
    if (!to) throw new FormatError("There's no line-up with that key.", 400, "UNKNOWN_LINEUP");
    changes.pins[p] = to.key;
    changes.withdrawn = changes.withdrawn.filter((id) => id !== p);
    return `Moved ${nameOf(p)} to ${to.label}`;
  },
  swap({ changes, p, other, seatedIn, nameOf }) {
    const [a, b] = [seatedIn(p), other && seatedIn(other)];
    if (!b || a === b || a === "rest" || b === "rest") throw new FormatError("Swap needs two pilots in different line-ups.", 400, "BAD_SWAP");
    changes.pins[p] = b;
    changes.pins[other] = a;
    return `Swapped ${nameOf(p)} and ${nameOf(other)}`;
  },
  withdraw({ changes, p, nameOf }) {
    delete changes.pins[p];
    if (!changes.withdrawn.includes(p)) changes.withdrawn.push(p);
    return `Withdrew ${nameOf(p)}`;
  },
  restore({ changes, p, nameOf }) {
    delete changes.pins[p];
    changes.withdrawn = changes.withdrawn.filter((id) => id !== p);
    return changes.sinceDealt[p]?.seat === null ? `Took ${nameOf(p)} out of their line-up` : `Put ${nameOf(p)} back where the rule puts them`;
  },
  clear({ changes }) {
    changes.pins = {};
    changes.withdrawn = [];
    return "Cleared the hand changes";
  },
};

// Keeps the line-ups a hand change changed locked, if they were only locked by hand: the
// operator just asked for the change, so the lock follows it instead of flagging it, and only the
// pilots new to a line-up are given a channel. `before` is lineupsFedBy() from before the edit. A
// line-up the edit didn't change keeps its lock, and one already flagged is left for the operator
// to keep or take.
function relockAfterEdit(raceStore, eventId, drawId, before) {
  const result = raceStore.evaluateEventFormat(eventId);
  const locks = raceStore.listLineupLocks(eventId);
  const idsOf = (seats) => seats.map((s) => Number(s.p));
  const changed = [...lineupsFedBy(result, drawId)].filter(([key, { groupId, li, up }]) => {
    const lock = locks.find((l) => l.nodeId === groupId && l.lineupIndex === li);
    const was = before.get(key);
    if (!lock || lock.reason !== "hand" || !was || was.flagged) return false;
    const upIds = idsOf(up);
    return !sameMembers(upIds, idsOf(was.up)) && up.every((s) => s.p && s.st === "final") && !sameMembers(upIds, lock.pilotIds);
  });
  if (!changed.length) return;
  changed.forEach(([, { groupId, li }]) => raceStore.unlockLineup(eventId, groupId, li));
  const after = raceStore.evaluateEventFormat(eventId);
  changed.forEach(([, { groupId, li }]) => raceStore.lockLineup(eventId, groupId, li, raceStore.seatsToLock(after, groupId, li), "hand"));
}

// Changes made to a draw's line-ups by hand (docs/ideas/entrants.md): move, swap, withdraw or restore a pilot, clear them
// all, and undo the last. They are the event's, so none is a version of its format. `saveArriving` is formatService's.
function createHandEdits({ raceStore, saveArriving }) {
  const nameOf = (p) => {
    const pilot = raceStore.getPilot(Number(p));
    return (pilot && (pilot.nickname || pilot.name)) || `pilot ${p}`;
  };

  // Saves a draw's `changes`, those of `placed` being put where they are now. With `moved`, those pilots keep the seats
  // they had `before`, so that nobody else moves.
  function save(eventId, before, drawId, changes, { placed, moved = [] }) {
    const handChanges = { ...before.state.handChanges, [drawId]: changes };
    const edited = changesToEdit(handChanges, drawId);
    keepSeats(edited, before, drawId, moved);
    markPlaced(edited, placed);
    saveArriving(eventId, before, { handChanges });
    relockAfterEdit(raceStore, eventId, drawId, lineupsFedBy(before, drawId));
  }

  // Saves a hand change to a draw. Under way, it moves nobody else where the draw deals the entrants as they were entered:
  // that was settled when racing began. In a draw from a ranking the next pilot moves up into the seat of
  // one withdrawn, unless that would change a line-up that has raced, and nobody is moved into one of those.
  function savePlacing(eventId, before, drawId, changes, { action, pilots }) {
    const { nodes } = before.graph;
    const moved = action === "restore" || action === "clear" ? [] : pilots;
    if (!isUnderWay(before, drawId)) return save(eventId, before, drawId, changes, { placed: pilots });
    if (!carriesRanking(nodes, nodes[drawId].ins?.in?.[0])) return save(eventId, before, drawId, changes, { placed: pilots, moved });
    try {
      return save(eventId, before, drawId, changes, { placed: pilots });
    } catch (error) {
      if (error.code !== "RACED" || action !== "withdraw") throw error;
      return save(eventId, before, drawId, changes, { placed: pilots, moved });
    }
  }

  // A hand change on a draw: move, swap, withdraw, restore or clear.
  function editLineups(eventId, drawId, edit = {}) {
    const before = raceStore.evaluateEventFormat(eventId);
    if (!before) throw new FormatError("This event has no format yet.", 404, "NO_FORMAT");
    const draw = Object.prototype.hasOwnProperty.call(before.graph.nodes, drawId) ? before.graph.nodes[drawId] : null;
    if (!draw || draw.type !== "draw") throw new FormatError("Line-ups can only be edited on a draw.", 400, "NOT_A_DRAW");
    if (draw.seeding === "bracket" || draw.seeding === "seeds") throw new FormatError("Bracket seats aren't edited by hand.", 400, "BRACKET");
    if (!Object.prototype.hasOwnProperty.call(ACTIONS, edit.action)) throw new FormatError(`Unknown line-up edit "${edit.action}".`, 400, "UNKNOWN_EDIT");
    const { outs } = before.ev.info[drawId];
    const seatedIn = (id) => Object.keys(outs).find((key) => outs[key].items.some((it) => it.p === id));
    const idOf = (id) => (Number.isInteger(id) ? String(id) : null);
    const [p, other] = [idOf(edit.pilotId), idOf(edit.withPilotId)];
    if (edit.action !== "clear" && (!p || !seatedIn(p))) throw new FormatError("That pilot isn't in these line-ups.", 400, "UNKNOWN_PILOT");

    const was = handChangesOf(before.state.handChanges, drawId);
    const changes = changesToEdit({ ...before.state.handChanges }, drawId);
    const pilots = { swap: [p, other], clear: [...new Set([...Object.keys(was.pins), ...was.withdrawn])] }[edit.action] ?? [p];
    const note = ACTIONS[edit.action]({ changes, draw, p, other, seatedIn, edit, nameOf });
    raceStore.keptTogether(() => {
      savePlacing(eventId, before, drawId, changes, { action: edit.action, pilots });
      if (pilots.length) raceStore.addHandStep(eventId, { nodeId: drawId, note, pilots: whereabouts(was, pilots) });
    });
  }

  // Undoes the last change by hand, putting its pilots where they were. `stepId` is the step being undone, so that a
  // change made on another screen meanwhile isn't undone in its place. Refused where a line-up it would change has raced.
  function undoLast(eventId, stepId) {
    const step = raceStore.lastHandStep(eventId);
    if (!step || step.id !== stepId) throw new FormatError("Somebody has changed the line-ups since. Look at them again before you undo.", 409, "CONFLICT");
    const before = raceStore.evaluateEventFormat(eventId);
    const { lineups } = before.graph.nodes[step.nodeId];
    const changes = changesToEdit({ ...before.state.handChanges }, step.nodeId);
    const pilots = Object.keys(step.pilots);
    pilots.forEach((p) => {
      const { pin, withdrawn } = step.pilots[p];
      delete changes.pins[p];
      if (lineups.some((lu) => lu.key === pin)) changes.pins[p] = pin;
      changes.withdrawn = changes.withdrawn.filter((id) => id !== p).concat(withdrawn ? [p] : []);
    });
    raceStore.keptTogether(() => {
      save(eventId, before, step.nodeId, changes, { placed: pilots });
      raceStore.dropHandStep(step.id);
    });
  }

  return { editLineups, undoLast };
}

module.exports = { createHandEdits };
