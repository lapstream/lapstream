"use strict";

const { slotKey } = require("./evaluate");

// Rounds an open session has so far: the latest round with a race in it, plus the next one
// once the last heat of that round is up, so the next-heat graphic can name it before the
// feed does. A stop fixes the count at the stop round.
function openRounds(group, runs, stop) {
  if (stop) return Math.max(0, stop.round);
  let latest = 0;
  Object.keys(runs).forEach((key) => {
    const [groupId, round] = key.split(":");
    if (groupId === group.id) latest = Math.max(latest, Number(round));
  });
  if (latest === 0) return 1;
  const filled = group.lineups.filter((lu, li) => runs[slotKey(group.id, latest, li)]).length;
  return filled >= group.lineups.length - 1 ? latest + 1 : latest;
}

// The ranking groups of a session frame, in the order they race.
function frameGroups(graph, frame) {
  const ids = (frame.running && frame.running.sequence) || frame.nodes || [];
  return ids.map((id) => graph.nodes[id]).filter((n) => n && n.type === "rankingGroup");
}

// A slot's race in full, as commentary calls it. An open round's is its round and line-up,
// "Round 1, Heat 3 of 6"; any other's is its group's title, with a bracket race's stage after it
// ("Race 5, winners round 2"), the race of a group run more than once ("A Final, race 2"), and
// the line-up when the group has several.
function fullSlotName(group, lineupName, round, open) {
  const count = group.lineups.length;
  if (open) return `Round ${round}, ${lineupName}${count > 1 ? ` of ${count}` : ""}`;
  const title = group.title || group.code;
  const parts = [title];
  if (group.stage && group.stage !== title) parts.push(group.stage.charAt(0).toLowerCase() + group.stage.slice(1));
  if (group.repeats !== 1) parts.push(`race ${round}`);
  if (count > 1) parts.push(lineupName);
  return parts.join(", ");
}

// The planned slots of one session frame, in running order. An open session runs its heats
// round after round, at least to round `reach` unless stopped; a fixed one runs each group its
// set number of times, interleaved (D1 C1 B1 A1 D2...) or one group at a time. A final run until
// someone has won has the rounds so far, plus one more until `ev` says it is decided.
function sessionSlots(graph, frame, state, ev = null, reach = 0) {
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
  if (groups.every((g) => g.repeats === "open")) {
    const rounds = Math.max(stop ? 0 : reach, ...groups.map((g) => openRounds(g, runs, stop)));
    for (let r = 1; r <= rounds; r++) {
      groups.forEach((g) => g.lineups.forEach((lu, li) => make(g, r, li, lu.code || `H${li + 1}`, `R${r}`, true, `Round ${r}`)));
    }
    return slots;
  }
  // A race that runs once is its code alone (R5), not R51.
  const codeFor = (g, r, lu) => `${g.code || g.title}${g.repeats === 1 ? "" : r}${g.lineups.length > 1 ? `/${lu.code || ""}` : ""}`;
  const runsOf = (g) => {
    if (g.repeats !== "untilWon") return g.repeats;
    let latest = 0;
    Object.keys(runs).forEach((key) => {
      const [groupId, round] = key.split(":");
      if (groupId === g.id) latest = Math.max(latest, Number(round));
    });
    const decided = ev && ev.info[g.id] && ev.info[g.id].status === "final";
    return decided ? latest : latest + 1;
  };
  const fixed = groups.filter((g) => g.repeats !== "open").map((g) => ({ g, count: runsOf(g) }));
  if ((frame.running && frame.running.order) === "linear") {
    fixed.forEach(({ g, count }) => {
      const label = g.stage || g.title;
      for (let r = 1; r <= count; r++) {
        g.lineups.forEach((lu, li) => make(g, r, li, codeFor(g, r, lu), label, false, g.repeats === 1 ? label : `${label} round ${r}`));
      }
    });
  } else {
    const most = Math.max(...fixed.map((f) => f.count));
    for (let r = 1; r <= most; r++) {
      fixed.forEach(({ g, count }) => {
        if (r <= count) g.lineups.forEach((lu, li) => make(g, r, li, codeFor(g, r, lu), `Round ${r}`, false, `Round ${r}`));
      });
    }
  }
  return slots;
}

// The whole event's running order: every session frame in turn, each slot with its state, and
// the slot that runs next, and the pin while it still counts. A race that only runs if needed
// is `if-needed` until that is known, then `not-needed` or ready to run. Next is the pinned slot when it
// can run, otherwise the first empty
// slot after the most recently filled one. A slot the order moved past is `skipped` and is not
// offered again until pinned, so a catch-up is always a deliberate choice. With `reach(frameId)`,
// each open session not stopped lists rounds at least that far, for a race numbered in a round
// not listed yet (slotForRace) or moved to one.
function runningOrder(graph, ev, state = {}, { reach = () => 0 } = {}) {
  const runs = state.runs || {};
  const frames = (graph.frames || []).filter((f) => f.sessionId != null);
  const slots = [];
  frames.forEach((f) => sessionSlots(graph, f, state, ev, reach(f.id)).forEach((sl) => slots.push(sl)));
  slots.forEach((sl) => {
    const stop = (state.stops || {})[sl.frame];
    const lu = ev.info[sl.group] && ev.info[sl.group].lus && ev.info[sl.group].lus[sl.li];
    sl.runnable = Boolean(lu && lu.runnable);
    if (runs[sl.id]) {
      sl.state = "done";
      sl.heatId = runs[sl.id].heatId;
    } else if (sl.open && stop && (sl.round > stop.round || (stop.mode === "now" && sl.round === stop.round))) sl.state = "unused";
    else if (ev.info[sl.group] && ev.info[sl.group].cond === "no") sl.state = "not-needed";
    else if (ev.info[sl.group] && ev.info[sl.group].cond === "pending") sl.state = "if-needed";
    else sl.state = sl.runnable ? "ready" : "wait";
  });
  // The order goes on from the slot whose fill last moved the marker. A fill that didn't (a
  // pinned race, a typed-in race with races after it) has no `seq`, so it can't skip the races
  // ahead or bring back the races before.
  let lastIndex = -1;
  let lastSeq = -Infinity;
  slots.forEach((sl, i) => {
    const run = runs[sl.id];
    if (run && run.seq != null && run.seq > lastSeq) {
      lastSeq = run.seq;
      lastIndex = i;
    }
  });
  slots.forEach((sl, i) => {
    if (i < lastIndex && (sl.state === "ready" || sl.state === "wait")) sl.state = "skipped";
  });
  let next = null;
  let blocked = null;
  const pinned = state.pinned ? slots.find((sl) => sl.id === state.pinned && !["done", "unused", "not-needed"].includes(sl.state)) : null;
  if (pinned) {
    if (pinned.runnable) next = pinned;
    else blocked = pinned;
  } else {
    const upcoming = slots.slice(lastIndex + 1).find((sl) => ["ready", "wait", "if-needed"].includes(sl.state));
    if (upcoming && upcoming.state === "ready") next = upcoming;
    else if (upcoming) blocked = upcoming;
  }
  if (next) next.state = "next";
  return { slots, next, blocked, pinned, repeats: repeatItems(graph, ev, state, slots) };
}

// Where the running order goes on past its last slot: an open session not stopped ("Round repeats
// until the session is stopped"), and a final run until someone has won that isn't decided ("Race
// repeats until someone has won twice"). Not slots, so nothing that walks the slots meets them; each
// names the slot it follows (`after`).
function repeatItems(graph, ev, state, slots) {
  const items = [];
  (graph.frames || [])
    .filter((f) => f.sessionId != null)
    .forEach((frame) => {
      const inFrame = slots.filter((sl) => sl.frame === frame.id);
      if (!inFrame.length) return;
      if (inFrame.every((sl) => sl.open)) {
        if (!(state.stops || {})[frame.id]) {
          items.push({ after: inFrame[inFrame.length - 1].id, frame: frame.id, group: null, repeats: "open", text: "Round repeats until the session is stopped" });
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

// The ids of the other session frames `frame`'s races wait for: those holding a ranking group
// upstream of anything in `frame`, through any wire. A bracket's races reach outside it through
// the bracket's own input. Running `frame` before one of these would stop the running order at
// its first race, waiting for pilots who can't be known yet.
function framesWaitedOn(graph, frame) {
  const frameOf = new Map();
  (graph.frames || []).forEach((f) => (f.nodes || []).forEach((id) => frameOf.set(id, f.id)));
  const waited = new Set();
  const seen = new Set();
  const stack = [...(frame.nodes || [])];
  while (stack.length) {
    const id = stack.pop();
    const n = graph.nodes[id];
    if (!n || seen.has(id)) continue;
    seen.add(id);
    const home = frameOf.get(id);
    if (home && home !== frame.id && n.type === "rankingGroup") waited.add(home);
    Object.values(n.ins || {}).forEach((refs) => (refs || []).forEach((ref) => stack.push(ref.node)));
    if (n.type === "groupInput" && n.parent) stack.push(n.parent);
  }
  return waited;
}

module.exports = { runningOrder, frameGroups, slotForRace, isLineupOf, framesWaitedOn };
