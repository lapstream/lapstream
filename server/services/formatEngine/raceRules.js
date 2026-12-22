"use strict";

// How race control runs a group's races (docs/design/race-control.md, "The rules"): each seat's channel,
// the time limit, the window to finish a lap in progress, the minimum lap and the countdown. Each
// ranking group and bracket carries them, and a bracket's races take the bracket's. The channels,
// minimum lap and countdown are set on the event, and a node's own, null until it is given one,
// replaces it. They are used only when our own timing runs the race; another timing system has
// its own.

// The standard channel sets, in MHz, by the most seats they serve: Raceband 1, 3, 6 and 8 for four
// pilots or fewer, IMD6 for five or six, and the whole of Raceband for seven or eight. Seat 1 takes
// the first channel. A LapRF has eight timer slots, so no set is longer.
const STANDARD_CHANNELS = [
  { seats: 4, channelsMhz: [5658, 5732, 5843, 5917] },
  { seats: 6, channelsMhz: [5658, 5695, 5760, 5800, 5880, 5917] },
  { seats: 8, channelsMhz: [5658, 5695, 5732, 5769, 5806, 5843, 5880, 5917] },
];

// The standard channels for a race of `seats` pilots.
const standardChannels = (seats) => [...(STANDARD_CHANNELS.find((set) => seats <= set.seats) ?? STANDARD_CHANNELS[2]).channelsMhz];

// A new event's: the standard channels for each race's seats, as one set would put four pilots
// closer together than they need be; a minimum lap that still lets whoop tracks of under 10
// seconds work; and the random countdown, the fairer one when everyone starts together, as
// pilots can't time their take-off to it.
const NEW_EVENT_RULES = { channelsMhz: null, minLapSeconds: 3, countdown: "random" };

// A new group's: the event's, no time limit, and 30 seconds to finish a lap.
const newRaceRules = () => ({
  channelsMhz: null,
  timeLimitSeconds: null,
  windowSeconds: 30,
  minLapSeconds: null,
  countdown: null,
});
const RACE_RULE_FIELDS = Object.keys(newRaceRules());
// "beep, beep, beeeeep", or "starting on the tone in less than five" and a random wait.
const COUNTDOWNS = new Set(["random", "beeps"]);

// A node's race rules, as a bracket hands them to its races.
const raceRulesOf = (n) => Object.fromEntries(RACE_RULE_FIELDS.map((field) => [field, structuredClone(n[field])]));

// The race rules each ranking group and bracket races by, by node id: `rules`, and `fromEvent`,
// the three it takes from the event where its own are null. A bracket's races are channelled
// alike, for its biggest race.
function resolveRaceRules(graph, eventRules = NEW_EVENT_RULES) {
  const nodes = Object.values(graph.nodes || {});
  const ownerOf = (n) => (n.parent && graph.nodes[n.parent] ? n.parent : n.id);
  const seats = {};
  nodes
    .filter((n) => n.type === "rankingGroup")
    .forEach((n) => {
      seats[ownerOf(n)] = Math.max(seats[ownerOf(n)] ?? 0, ...(n.lineups || []).map((lu) => lu.seats));
    });
  return Object.fromEntries(
    nodes
      .filter((n) => n.type === "rankingGroup" || n.type === "nodeGroup")
      .map((n) => {
        const { channelsMhz, minLapSeconds, countdown } = eventRules;
        const fromEvent = { channelsMhz: channelsMhz ?? standardChannels(seats[ownerOf(n)] ?? 0), minLapSeconds, countdown };
        const own = Object.fromEntries(Object.entries(raceRulesOf(n)).filter(([field, value]) => value !== null || !(field in fromEvent)));
        return [n.id, { rules: { ...fromEvent, ...own }, fromEvent }];
      })
  );
}

// The channel a seat races on by its group's resolved `rules`, the seat counted from 0: seat 1
// takes the first. Null when there are fewer channels than seats, which the checks flag.
const channelOfSeat = (rules, seatIndex) => rules.channelsMhz[seatIndex] ?? null;

const isSeconds = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0;

// What is wrong with the three rules an event sets and a node may, as messages for `where`.
function sharedRuleErrors({ channelsMhz, minLapSeconds, countdown }, where) {
  const errors = [];
  if (channelsMhz !== null) {
    if (!Array.isArray(channelsMhz) || !channelsMhz.length || channelsMhz.some((mhz) => !(typeof mhz === "number" && mhz > 0))) {
      errors.push(`${where} needs a channel for each seat, as frequencies in MHz.`);
    } else if (new Set(channelsMhz).size !== channelsMhz.length) errors.push(`${where} gives two seats the same channel.`);
  }
  if (minLapSeconds !== null && !isSeconds(minLapSeconds)) errors.push(`${where} needs a minimum lap, in seconds.`);
  if (countdown !== null && !COUNTDOWNS.has(countdown)) errors.push(`${where} has an unknown countdown "${countdown}".`);
  return errors;
}

// What is wrong with a node's race rules, as messages for `where`.
function raceRuleErrors(n, where) {
  const errors = sharedRuleErrors(n, where);
  if (n.timeLimitSeconds !== null && !(isSeconds(n.timeLimitSeconds) && n.timeLimitSeconds > 0)) {
    errors.push(`${where} has a time limit that isn't a number of seconds.`);
  }
  if (!isSeconds(n.windowSeconds)) errors.push(`${where} needs the window to finish a lap, in seconds.`);
  return errors;
}

module.exports = { NEW_EVENT_RULES, newRaceRules, RACE_RULE_FIELDS, raceRulesOf, resolveRaceRules, channelOfSeat, sharedRuleErrors, raceRuleErrors };
