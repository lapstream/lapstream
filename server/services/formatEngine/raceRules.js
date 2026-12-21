"use strict";

// How race control runs a group's races (docs/design/race-control.md, "The rules"): each seat's channel,
// the time limit, the window to finish a lap in progress, the minimum lap and the countdown. Each
// ranking group and bracket carries them, and a bracket's races take the bracket's. They are used
// only when our own timing runs the race; another timing system has its own.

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

// A new group's race rules, for races of `seats` pilots: a channel for each seat,
// from the standard set; no time limit; 30 seconds to finish a lap; a minimum lap that still lets
// whoop tracks of under 10 seconds work; and the random countdown, the fairer one when everyone
// starts together, as pilots can't time their take-off to it.
const newRaceRules = (seats) => ({
  channelsMhz: standardChannels(seats),
  timeLimitSeconds: null,
  windowSeconds: 30,
  minLapSeconds: 3,
  countdown: "random",
});
const RACE_RULE_FIELDS = Object.keys(newRaceRules(1));
// "beep, beep, beeeeep", or "starting on the tone in less than five" and a random wait.
const COUNTDOWNS = new Set(["random", "beeps"]);

// A node's race rules, as a bracket hands them to its races.
const raceRulesOf = (n) => Object.fromEntries(RACE_RULE_FIELDS.map((field) => [field, structuredClone(n[field])]));

// The channel a group's seat races on, the seat counted from 0: seat 1 takes the first of the
// group's channels. Null when the group has fewer channels than seats, which the checks flag.
const channelOfSeat = (group, seatIndex) => group.channelsMhz[seatIndex] ?? null;

// What is wrong with a node's race rules, as messages for `where`.
function raceRuleErrors(n, where) {
  const errors = [];
  const seconds = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0;
  const channels = n.channelsMhz;
  if (!Array.isArray(channels) || !channels.length || channels.some((mhz) => !(typeof mhz === "number" && mhz > 0))) {
    errors.push(`${where} needs a channel for each seat, as frequencies in MHz.`);
  } else if (new Set(channels).size !== channels.length) errors.push(`${where} gives two seats the same channel.`);
  if (n.timeLimitSeconds !== null && !(seconds(n.timeLimitSeconds) && n.timeLimitSeconds > 0)) {
    errors.push(`${where} has a time limit that isn't a number of seconds.`);
  }
  if (!seconds(n.windowSeconds)) errors.push(`${where} needs the window to finish a lap, in seconds.`);
  if (!seconds(n.minLapSeconds)) errors.push(`${where} needs a minimum lap, in seconds.`);
  if (!COUNTDOWNS.has(n.countdown)) errors.push(`${where} has an unknown countdown "${n.countdown}".`);
  return errors;
}

module.exports = { newRaceRules, RACE_RULE_FIELDS, raceRulesOf, channelOfSeat, raceRuleErrors };
