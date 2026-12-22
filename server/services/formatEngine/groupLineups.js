"use strict";

// A ranking group's line-ups and how far it has got, for evaluate.js.

const same = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

// The pilots who took a line-up locked as `lock` out of step with those arriving (`up`), or null while
// they match, some aren't settled, or the operator kept the line-up (`kept`, that change's `sig`).
function lateChange(up, lock, kept) {
  const upIds = up.map((i) => i.p);
  if (!up.length || !up.every((i) => i.p && i.st === "final") || same(upIds, lock)) return null;
  const sig = [...upIds].sort().join(",");
  if (kept === sig) return null;
  return { sig, added: upIds.filter((x) => !lock.includes(x)), removed: lock.filter((x) => !upIds.includes(x)) };
}

// One line-up of a group: who is in it, from the pilots arriving (`up`) or its lock, and where that
// leaves it. `toCome` says why more could still arrive (stillToCome.js); a locked one takes no more.
function lineupOf(n, li, { up, lock, kept, toCome }) {
  const lu = n.lineups[li];
  const lockIds = lock && lock.map(String);
  const seats = lock ? lockIds.map((pid) => ({ p: pid, st: "final", locked: true, src: n.id, hand: up.some((u) => u.p === pid && u.hand) })) : up;
  const coming = lock ? [] : toCome;
  const settled = (s) => Boolean(s.p && s.st === "final");
  const ready = seats.length > 0 && seats.every(settled);
  return {
    lu,
    li,
    seats,
    up,
    lock: Boolean(lock),
    conflict: lock ? lateChange(up, lockIds, kept) : null,
    waitingOn: [...new Set(seats.filter((s) => !settled(s)).map((s) => s.src).filter(Boolean))],
    toCome: coming,
    // Nobody is in it and nobody can be, so there is no race.
    empty: !seats.length && !coming.length,
    ready,
    prov: seats.length > 0 && seats.every((s) => s.p) && !ready,
    overflow: seats.length > lu.seats,
  };
}

// Whether a group's ranking is settled: "none" before its first race, "prov", "final", or "skip"
// for a group that won't race. `closed()` says whether an open one's rounds are over. A line-up
// ranked on its own is settled the same way, as the group's only one; a group of them run until
// someone has won goes on until each has a winner.
function groupStatus(n, { cond, lus, runs, ranking }, closed) {
  const racing = lus.filter((l) => !l.empty).length;
  if (cond === "no" || (!racing && !runs.length)) return "skip";
  if (!runs.length) return "none";
  let settled = runs.length >= n.repeats * racing;
  if (n.repeats === "open") settled = closed();
  else if (n.repeats === "untilWon") {
    const rankings = n.rankByLineup ? lus.filter((l) => !l.empty).map((l) => l.ranking) : [ranking];
    settled = rankings.every((ranked) => Boolean(ranked[0] && ranked[0].won));
  }
  return settled ? "final" : "prov";
}

module.exports = { groupStatus, lineupOf };
