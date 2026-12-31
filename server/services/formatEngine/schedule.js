"use strict";

const { slotKey } = require("./evaluate");
const { blocksOf, inTurns } = require("./turns");

// Rounds an open session has so far: the latest round with a race in it, plus the next one
// once the last heat of that round is up, so the next-heat graphic can name it before the
// feed does. A stop fixes the count at the stop round. `lus` are the group's evaluated line-ups.
function openRounds(group, runs, stop, lus) {
  if (stop) return Math.max(0, stop.round);
  let latest = 0;
  Object.keys(runs).forEach((key) => {
    const [groupId, round] = key.split(":");
    if (groupId === group.id) latest = Math.max(latest, Number(round));
  });
  if (latest === 0) return 1;
  const toRun = lus.filter((l) => !l.empty && !runs[slotKey(group.id, latest, l.li)]).length;
  return toRun <= 1 ? latest + 1 : latest;
}

// The ranking groups of a session frame, in the order they race.
function frameGroups(graph, frame) {
  const ids = (frame.running && frame.running.sequence) || frame.nodes || [];
  return ids.map((id) => graph.nodes[id]).filter((n) => n && n.type === "rankingGroup");
}

// A slot's race in full, as commentary calls it. An open round's is its round and line-up,
// "Round 1, Heat 3 of 6"; any other's is its group's title, with a bracket race's stage after it
// ("Race 5, winners round 2"), the race of a group run more than once ("A Final, race 2"), and
// the line-up when the group has several. Line-ups ranked one after another are races in their own
// right, so theirs is the line-up's name, as it is for a final in a group of its own.
function fullSlotName(group, lineupName, round, open) {
  const count = group.lineups.length;
  if (!open && group.rankByLineup) return `${lineupName}${group.repeats === 1 ? "" : `, race ${round}`}`;
  if (open) return `Round ${round}, ${lineupName}${count > 1 ? ` of ${count}` : ""}`;
  const title = group.title || group.code;
  const parts = [title];
  if (group.stage && group.stage !== title) parts.push(group.stage.charAt(0).toLowerCase() + group.stage.slice(1));
  if (group.repeats !== 1) parts.push(`race ${round}`);
  if (count > 1) parts.push(lineupName);
  return parts.join(", ");
}

// A fixed race's code: the group's and the round, with the line-up's when there are several
// ("Q2/H1"); a race that runs once has no round (R5, not R51). A line-up ranked on its own names its
// races as a group does ("A2"), unless its code ends in a number, which the round would run into.
function slotCode(group, round, lu) {
  const times = group.repeats === 1 ? "" : round;
  if (group.rankByLineup && lu.code && !/\d$/.test(lu.code)) return `${lu.code}${times}`;
  return `${group.code || group.title}${times}${group.lineups.length > 1 ? `/${lu.code || ""}` : ""}`;
}

// The planned slots of one session frame, in running order. An open session runs its heats
// round after round, at least to round `reach` unless stopped; a fixed one runs each group its
// set number of times, interleaved (D1 C1 B1 A1 D2...) or one group at a time. A final run until
// someone has won has the rounds so far, plus one more until `ev` says it is decided.
function sessionSlots(graph, frame, state, ev, reach = 0) {
  const runs = state.runs || {};
  const stop = (state.stops || {})[frame.id] || null;
  const groups = frameGroups(graph, frame);
  const slots = [];
  // `name` says which race it is on its own: an open round's code ("H3") needs its round.
  // `fullName` is the race in full, for commentary, and `nameInRound` the line-up's own name,
  // which a graphic shows beside the round. `roundName` names the round it is in, which the row
  // `label` doesn't when one group's rounds share a row.
  const make = (group, round, li, code, label, open, roundName) => {
    const nameInRound = group.lineups[li].label || code;
    slots.push({
      id: slotKey(group.id, round, li),
      frame: frame.id,
      group: group.id,
      li,
      code,
      round,
      label,
      roundName,
      open,
      name: open ? `${label} ${code}` : code,
      fullName: fullSlotName(group, nameInRound, round, open),
      nameInRound,
    });
  };
  if (!groups.length) return slots;
  // Calls `fn(lineup, index)` for each of a group's line-ups, in the order they fly in a round.
  const eachLineup = (g, fn) => {
    const inOrder = g.lineups.map((lu, li) => [lu, li]);
    (g.lastLineupFirst ? inOrder.reverse() : inOrder).forEach(([lu, li]) => fn(lu, li));
  };
  if (groups.every((g) => g.repeats === "open")) {
    const rounds = Math.max(stop ? 0 : reach, ...groups.map((g) => openRounds(g, runs, stop, ev.info[g.id].lus)));
    for (let r = 1; r <= rounds; r++) {
      groups.forEach((g) => eachLineup(g, (lu, li) => make(g, r, li, lu.code || `H${li + 1}`, `R${r}`, true, `Round ${r}`)));
    }
    return slots;
  }
  const runsOf = (g) => {
    if (g.repeats !== "untilWon") return g.repeats;
    let latest = 0;
    Object.keys(runs).forEach((key) => {
      const [groupId, round] = key.split(":");
      if (groupId === g.id) latest = Math.max(latest, Number(round));
    });
    const decided = ev.info[g.id].status === "final";
    return decided ? latest : latest + 1;
  };
  const fixed = groups.filter((g) => g.repeats !== "open").map((g) => ({ g, count: runsOf(g) }));
  if ((frame.running && frame.running.order) === "linear") {
    fixed.forEach(({ g, count }) => {
      const label = g.stage || g.title;
      for (let r = 1; r <= count; r++) {
        eachLineup(g, (lu, li) => make(g, r, li, slotCode(g, r, lu), label, false, g.repeats === 1 ? label : `${label} round ${r}`));
      }
    });
  } else {
    const most = Math.max(...fixed.map((f) => f.count));
    for (let r = 1; r <= most; r++) {
      fixed.forEach(({ g, count }) => {
        if (r <= count) eachLineup(g, (lu, li) => make(g, r, li, slotCode(g, r, lu), `Round ${r}`, false, `Round ${r}`));
      });
    }
  }
  return slots;
}

// Whether a line-up ranked on its own already has its winner, while others in the group race on.
const wonAlready = (group, lu) => group.repeats === "untilWon" && lu.status === "final";

// A session's slots as its rounds, in order: qualifying's rounds, or a bracket's stages.
function inRounds(slots) {
  const rounds = [];
  slots.forEach((sl, i) => {
    if (i && slots[i - 1].roundName === sl.roundName) rounds[rounds.length - 1].push(sl);
    else rounds.push([sl]);
  });
  return rounds;
}

// The slots of the sessions taking turns in `block`, in one order, each with the `turn` it is in, counted from 1, and `set`,
// which names the block. An open session lists as many rounds as the furthest on of the others, or one that
// has yet to fly would have no races for the turns to come.
function slotsInTurns(graph, block, state, ev, reach) {
  const runs = state.runs || {};
  const list = (frame, to) => inRounds(sessionSlots(graph, frame, state, ev, to));
  const isOpen = (rounds) => rounds.length > 0 && rounds[0][0].open;
  const lastFlown = (rounds) => rounds.findLastIndex((slots) => slots.some((sl) => runs[sl.id])) + 1;
  const own = block.frames.map((frame) => list(frame, reach(frame.id)));
  const reached = Math.max(0, ...own.map((rounds, i) => (isOpen(rounds) && !(state.stops || {})[block.frames[i].id] ? rounds.length : lastFlown(rounds))));
  const rounds = block.frames.map((frame, i) => (own[i].length < reached ? list(frame, Math.max(reached, reach(frame.id))) : own[i]));
  return inTurns(rounds, block.by).map((sl) => ({ ...sl, set: block.frames[0].id }));
}

// Whether a race in slot `later` moves the order past slot `sl`, before it. Not one of a session that `sl`'s takes turns
// with: each keeps its own place, so one that has fallen behind still flies its rounds.
const movesPast = (later, sl) => !sl.set || later.set !== sl.set || later.frame === sl.frame;

// Where the running order has got to, as a test of whether a slot is still ahead: past the slot whose fill last moved the
// marker, or among sessions taking turns, past the last to in its own session. A fill that didn't (a
// pinned race, a typed-in race with races after it) has no `seq`, so it can't skip the races
// ahead or bring back the races before.
function aheadOf(slots, runs) {
  const lastIn = (isIn) =>
    slots.reduce((last, sl, i) => {
      const seq = runs[sl.id]?.seq;
      return seq != null && isIn(sl) && (last === -1 || seq > runs[slots[last].id].seq) ? i : last;
    }, -1);
  const last = lastIn(() => true);
  const set = slots[last]?.set;
  if (!set) return (sl, i) => i > last;
  const lastOf = new Map(slots.filter((sl) => sl.set === set).map(({ frame }) => [frame, lastIn((sl) => sl.frame === frame)]));
  return (sl, i) => i > (lastOf.get(sl.frame) ?? last);
}

// The whole event's running order: every session frame in turn, those taking turns mixed together, each slot with its state, and
// the slot that runs next, and the pin while it still counts. A race that only runs if needed
// is `if-needed` until that is known, then `not-needed` or ready to run. One nobody can be in is
// `not-needed` too, as is a race of a line-up ranked on its own that is already won. Next is the pinned slot when it can run, otherwise the first empty
// slot after the most recently filled one. A slot the order moved past is `skipped` and is not
// offered again until pinned, so a catch-up is always a deliberate choice. With `reach(frameId)`,
// each open session not stopped lists rounds at least that far, for a race numbered in a round
// not listed yet (slotForRace) or moved to one.
function runningOrder(graph, ev, state = {}, { reach = () => 0 } = {}) {
  const runs = state.runs || {};
  const frames = (graph.frames || []).filter((f) => f.sessionId != null);
  const slots = blocksOf(graph, frames).flatMap((block) => (block.by ? slotsInTurns(graph, block, state, ev, reach) : sessionSlots(graph, block.frames[0], state, ev, reach(block.frames[0].id))));
  slots.forEach((sl) => {
    const stop = (state.stops || {})[sl.frame];
    const { cond, lus } = ev.info[sl.group];
    const lu = lus[sl.li];
    sl.runnable = lu.runnable;
    if (runs[sl.id]) {
      sl.state = "done";
      sl.heatId = runs[sl.id].heatId;
    } else if (sl.open && stop && (sl.round > stop.round || (stop.mode === "now" && sl.round === stop.round))) sl.state = "unused";
    else if (cond === "no" || lu.empty || wonAlready(graph.nodes[sl.group], lu)) sl.state = "not-needed";
    else if (cond === "pending") sl.state = "if-needed";
    else sl.state = sl.runnable ? "ready" : "wait";
  });
  const isAhead = aheadOf(slots, runs);
  slots.forEach((sl, i) => {
    if (!isAhead(sl, i) && (sl.state === "ready" || sl.state === "wait")) sl.state = "skipped";
  });
  let next = null;
  let blocked = null;
  const pinned = state.pinned ? slots.find((sl) => sl.id === state.pinned && !["done", "unused", "not-needed"].includes(sl.state)) : null;
  if (pinned) {
    if (pinned.runnable) next = pinned;
    else blocked = pinned;
  } else {
    const upcoming = slots.find((sl, i) => isAhead(sl, i) && ["ready", "wait", "if-needed"].includes(sl.state));
    if (upcoming && upcoming.state === "ready") next = upcoming;
    else if (upcoming) blocked = upcoming;
  }
  if (next) next.state = "next";
  return { slots, next, blocked, pinned, repeats: repeatItems(graph, ev, state, slots) };
}

// Where the running order goes on past its last slot: an open session not stopped ("Round repeats
// until the session is stopped"), and a final run until someone has won that isn't decided ("Race
// repeats until someone has won twice"). Not slots, so nothing that walks the slots meets them; each
// names the slot it follows (`after`). Sessions taking turns go on together, so their open rounds have one, after the last
// of all their races.
function repeatItems(graph, ev, state, slots) {
  const items = [];
  (graph.frames || [])
    .filter((f) => f.sessionId != null)
    .forEach((frame) => {
      const inFrame = slots.filter((sl) => sl.frame === frame.id);
      if (!inFrame.length) return;
      if (inFrame.every((sl) => sl.open)) {
        const last = inFrame[0].set ? slots.findLast((sl) => sl.set === inFrame[0].set) : inFrame[inFrame.length - 1];
        const isSaid = items.some((item) => item.repeats === "open" && item.after === last.id);
        if (!(state.stops || {})[frame.id] && !isSaid) {
          items.push({ after: last.id, frame: frame.id, group: null, repeats: "open", text: "Round repeats until the session is stopped" });
        }
        return;
      }
      frameGroups(graph, frame)
        .filter((g) => g.repeats === "untilWon" && ev.info[g.id] && !["final", "skip"].includes(ev.info[g.id].status))
        .forEach((g) => {
          const own = inFrame.filter((sl) => sl.group === g.id);
          if (!own.length) return;
          const wins = g.wins || 2;
          items.push({
            after: own[own.length - 1].id,
            frame: frame.id,
            group: g.id,
            repeats: "untilWon",
            text: `Race repeats until someone has won ${wins === 2 ? "twice" : `${wins} times`}`,
          });
        });
    });
  return items;
}

// Whether a slot's race has run, or won't.
const isOver = (slot) => ["done", "unused", "not-needed"].includes(slot.state);

// Whether a session (its `slots`) has raced and has no race left to run. A race the order moved past
// isn't left to run, as it only comes back by hand.
const allRaced = (slots) => slots.some((slot) => slot.state === "done") && slots.every((slot) => isOver(slot) || slot.state === "skipped");

// Whether `pilotIds` are exactly the line-up of the slot `sl`, as `ev` seats it now.
function isLineupOf(ev, sl, pilotIds) {
  const flown = new Set((pilotIds || []).map(String));
  const seats = ev.info[sl.group].lus[sl.li].seats.map((s) => s.p);
  return seats.length === flown.size && seats.every((p) => flown.has(p));
}

// The slot a race from another timing system fills by its pilots, searched across the whole
// event (docs/design/slot-races.md, "A race from another timing system"): a race still to run
// whose pilots are known and are the pilots who flew; of several, those in the race's round
// (`roundNumber`) when that leaves any, then the first in the running order. A provisional
// line-up waits, so is never searched, and a skipped race only comes back by a pin, so a match
// never rewinds the order. When the pilots fit none, the running order's next if it is in the
// race's session frame (`frameId`), with `matched` false for the checks to flag; else null, a
// leftover, as a race doesn't go to another session's slot on no evidence.
function slotForRace(order, ev, pilotIds, { roundNumber = null, frameId = null } = {}) {
  const fits = order.slots.filter((sl) => (sl.state === "ready" || sl.state === "next") && isLineupOf(ev, sl, pilotIds));
  const inRound = fits.filter((sl) => sl.round === roundNumber);
  const [slot] = inRound.length ? inRound : fits;
  if (slot) return { slot, matched: true };
  return order.next && order.next.frame === frameId ? { slot: order.next, matched: false } : null;
}

module.exports = { runningOrder, frameGroups, isOver, allRaced, slotForRace, isLineupOf, movesPast };
