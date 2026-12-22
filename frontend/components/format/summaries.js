import { COMBINES, LINEUP_COUNTS, SEEDINGS, scoringText } from "./words";

// What each folded section of a node's settings says it is set to. Kept to about 30 characters,
// which is what fits on the line.

// The session a node is in, as `view.sessions` has it. A bracket's session is the one its races are in.
export function sessionOf(n, view) {
  const own = n.type === "nodeGroup" ? Object.values(view.graph.nodes).filter((m) => m.parent === n.id).map((m) => m.id) : [n.id];
  const frame = (view.graph.frames || []).find((f) => (f.nodes || []).some((id) => own.includes(id)));
  return frame && view.sessions.find((s) => s.frame === frame.id);
}

const judged = (n) => (n.judging ? ` · ${n.judging}` : "");

export function raceSummary(n) {
  if (n.type === "nodeGroup") return `${n.raceDistance} laps${judged(n)}`;
  const scoring = n.rankingMode === "race_result" ? `Race result, ${scoringText(n)}` : scoringText(n);
  return scoring + judged(n);
}

export function roundsSummary(n) {
  const ranked = n.rankByLineup ? " · line-up by line-up" : "";
  if (n.combine === "wins") return `First to ${n.wins} win${n.wins === 1 ? "" : "s"}${ranked}`;
  if (n.combine === "position") return `One race${ranked}`;
  const rounds = n.repeats === "open" ? "Open" : n.repeats;
  return `${rounds}, ${n.combine === "points" ? "points" : COMBINES[n.combine].toLowerCase()}${ranked}`;
}

// A group's or a draw's line-ups, and whether any has more pilots than seats. `counts` are their
// pilots, in the line-ups' order.
export function lineupsSummary(n, counts) {
  const over = n.lineups.filter((lu, i) => counts[i] > lu.seats).length;
  if (over) return { warn: true, summary: `${over} ${over === 1 ? "line-up has" : "line-ups have"} more pilots than seats` };
  const { seats } = n.lineups[0];
  const size = n.lineups.every((lu) => lu.seats === seats) ? ` with ${seats} seat${seats === 1 ? "" : "s"}` : ", mixed seats";
  let note = "";
  if (n.enoughForAll) note = ` · ${LINEUP_COUNTS.everyone.toLowerCase()}`;
  if (n.lastLineupFirst) note = " · last flies first";
  return { warn: false, summary: `${n.lineups.length}${size}${note}` };
}

// `event` holds the channels the node takes from the event while it has none of its own.
export function raceControlSummary(n, event) {
  const channels = (n.channelsMhz ?? event.channelsMhz).length;
  return `${channels} channel${channels === 1 ? "" : "s"} · ${n.timeLimitSeconds == null ? "no time limit" : `${n.timeLimitSeconds} s limit`}`;
}

// A group goes by its short name here, as its name heads the panel.
export function namesSummary(n, view) {
  const session = sessionOf(n, view);
  const inSession = session ? `${session.name} session` : "no session";
  return n.type === "rankingGroup" ? `${n.code} · ${inSession}` : `${n.title} · ${inSession}`;
}

export function outputsSummary(n) {
  if (n.outs.length > 1) return `${n.outs.length}: ${n.outs.map((out) => out.label).join(", ")}`;
  const [out] = n.outs;
  if (!out.from && out.to == null) return `${out.label}, everyone`;
  return `${out.label}, places ${(out.from || 0) + 1} to ${out.to ?? "last"}`;
}

export const seedingSummary = (n) => SEEDINGS[n.seeding];

export function bracketSummary(n, view) {
  const name = Object.fromEntries(view.brackets || [])[n.bracket];
  return `${name} · ${n.doubleElimination ? "double elimination" : "single elimination"}`;
}

export function finalSummary(n) {
  const final = n.final === "untilWon" ? "First to two wins" : "One race";
  if (n.ironman) return `${final} · Ironman`;
  return n.reset ? `${final} · can reset` : final;
}
