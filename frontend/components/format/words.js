// How the Format page puts a node's settings and states into words. Formatting only: every
// state here is one the server worked out.

// One of the lists below as a drop-down's [value, label] pairs.
export const choices = (words) => Object.entries(words);

// What can be in a session, the server's IN_SESSION. A bracket joins by its races, and a draw only
// so that the session's box goes around it.
export const IN_SESSION = new Set(["rankingGroup", "nodeGroup", "draw"]);

export const SEEDINGS = {
  hand: "Drawn by hand",
  inorder: "In ranking order",
  snake: "Snake seeding",
  bracket: "Bracket seeding",
  random: "Random draw",
  seeds: "Seeded by number",
};

// How many line-ups a draw has, and how it fills them.
export const LINEUP_COUNTS = {
  list: "A list you make",
  everyone: "Enough for everyone",
};
export const FILLS = {
  top: "From the top",
  even: "Spread evenly",
};

export const RANKING_MODES = {
  race_result: "Race result",
  consecutive: "Best consecutive laps",
  fastest_laps: "Average of fastest laps",
};

// How race control counts a group's races down to the start tone, and what each sounds like.
export const COUNTDOWNS = {
  random: "Random delay",
  beeps: "Beep, beep, beeeep",
};
export const COUNTDOWN_TIP =
  'Random delay says "Starting on the tone in less than five", then sounds the tone 1 to 5 seconds later. Beep, beep, beeeep is two beeps a second apart, then the tone.';

// How a group's races are judged (docs/design/judging-penalties.md).
export const JUDGING_MODES = {
  "": "Off",
  advisory: "Advisory",
  judged: "Judged",
};

export const COMBINES = {
  points: "Points, added up",
  best: "Best result",
  position: "Single race",
  wins: "First to win N",
};

// How a group with several line-ups ranks its pilots, and which line-up flies first in each round.
export const LINEUP_RANKINGS = {
  together: "All together",
  byLineup: "Line-up by line-up",
};
export const FLYING_ORDERS = {
  first: "First line-up first",
  last: "Last line-up first",
};

// How pilots knocked out at the same stage are placed.
export const RULES = {
  tie: "Tie: share the place",
  seed: "By qualifying ranking",
  position: "By race position, then qualifying",
};

// How Team standings score a team.
export const TEAM_SCORING = {
  places: "Lowest sum of places",
  points: "Points per place",
};

// A team standings node's rule in words: "Best 3, lowest sum of places".
export function teamRuleText(n) {
  return `${n.counting ? `Best ${n.counting}` : "Every pilot"}, ${TEAM_SCORING[n.scoring].toLowerCase()}`;
}

export const ORDERS = {
  linear: "One group at a time",
  interleave: "Take turns, round by round",
};

// How sessions that take turns swap.
export const SWAPS = {
  round: "Round by round",
  race: "Race by race",
};

const GROUP_STATES = {
  done: "Done",
  next: "Next",
  running: "Racing",
  ready: "Ready",
  provisional: "Provisional",
  waiting: "Waiting",
  conflict: "Changed",
  "not-needed": "Not needed",
  "not-started": "Not started",
};

// The badge on a node's header, wherever the node is shown: a group's state, how settled a
// draw's pilots are, or whether a reset is needed. Null for the other kinds of node.
export function nodeBadge(n, v) {
  if (n.type === "rankingGroup") return v.state ? GROUP_STATES[v.state] || v.state : null;
  if (n.type === "draw") return { prov: "Provisional", none: "Waiting" }[v.inputStatus] || null;
  if (n.type === "switch") return { yes: "Reset needed", no: "No reset" }[v.condition] || "Waiting";
  return null;
}

// How far a group or bracket has raced, wherever it is shown: "6 of 18 raced", or for a bracket
// "10 of 14 raced · R11 next". Null for the other kinds of node.
export function racedText(n, v) {
  if (n.type === "rankingGroup") return `${v.runsDone} of ${v.runsPlanned} raced`;
  if (n.type === "nodeGroup") return `${v.racesDone} of ${v.racesPlanned} raced${v.next ? ` · ${v.next} next` : ""}`;
  return null;
}

// "1 pilot", "2 pilots".
export const countOf = (n, thing) => `${n} ${thing}${n === 1 ? "" : "s"}`;

// How many pilots a draw has placed: "18 pilots in 3 line-ups · 4 not in one". `apart` is how many of
// those not in one are said elsewhere.
export function placedText(n, v, apart = 0) {
  const pilotsIn = (key) => v.outputs[key].seats.filter((seat) => seat.pilotId).length;
  const seated = n.lineups.reduce((sum, lu) => sum + pilotsIn(lu.key), 0);
  const resting = pilotsIn("rest") - apart;
  return `${countOf(seated, "pilot")} in ${countOf(n.lineups.length, "line-up")}${resting > 0 ? ` · ${resting} not in one` : ""}`;
}

// What decides one race of a ranking group: "3 laps", or "Best 3 consecutive laps".
export function scoringText(group) {
  if (group.rankingMode === "race_result") return `${group.raceDistance} laps`;
  if (group.rankingMode === "fastest_laps") return group.scoringLaps ? `Average of ${group.scoringLaps} fastest laps` : "Average of fastest laps";
  return group.scoringLaps ? `Best ${group.scoringLaps} consecutive laps` : "Best consecutive laps";
}

// How a ranking group scores, from its own settings: "3 laps, 3 rounds, points 10-7-5-3-1-0, ranked
// line-up by line-up".
export function rulesText(group) {
  let rounds = group.repeats === "open" ? "open rounds" : `${group.repeats} round${group.repeats === 1 ? "" : "s"}`;
  if (group.repeats === "untilWon") rounds = `until someone has won ${group.wins}`;
  const points = group.combine === "points" && group.points?.length ? `, points ${group.points.join("-")}` : "";
  const ranked = group.rankByLineup ? ", ranked line-up by line-up" : "";
  return `${scoringText(group)}, ${rounds}${points}${ranked}`;
}

// Milliseconds as seconds to the thousandth, the way lap times read elsewhere.
export const seconds = (ms) => (ms == null ? "-" : `${(ms / 1000).toFixed(3)}s`);

// A day as "27 Dec", with its year when that isn't this one, and a moment as "27 Dec, 14:05". Nothing for no date.
const inWords = (iso, options) => {
  const at = iso ? new Date(iso) : null;
  if (!at || Number.isNaN(at.getTime())) return "";
  return at.toLocaleString([], { day: "numeric", month: "short", ...(at.getFullYear() !== new Date().getFullYear() && { year: "numeric" }), ...options });
};
export const dayOf = (iso) => inWords(iso);
export const savedAt = (iso) => inWords(iso, { hour: "2-digit", minute: "2-digit" });

// Where a stopped session stopped (`session.stop`), wherever the session is shown.
export const stopText = (stop) => {
  if (stop.round === 0) return "Stopped before its first round.";
  return stop.mode === "now" ? `Stopped during round ${stop.round}; its other races won't run.` : `Ends after round ${stop.round}.`;
};
