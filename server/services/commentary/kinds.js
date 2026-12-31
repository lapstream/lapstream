"use strict";

// Every kind of commentary moment, with the placeholders it supplies and each one's type. The
// phrase library is checked against this when it loads, so a template naming a placeholder its
// kind does not supply is an error then, not a "{pilot3}" read out on air.
//
// Values are stored raw (a place as a number, a time in ms, a list of names) and formatted by
// the library for its language, so a kept log can be written again in another language or with
// a better library. A moment may carry other values too, for the record (a result's order by
// pilot id); only these are placeholders.
//
// Types: `name` a pilot's name; `names` a list of them, joined by the language; `number`; `laps`
// a count of laps, said with its noun ("1 lap");
// `ordinal` a place; `ordinals` a list of places; `places` a range of places in the event,
// `{ from, to }`; `time` in ms; `speed` in kph; `race` a race that is run or to run, in full as
// the server calls it (raceNames.js): "Heat 3/6" as its timing system sent it, "Round 1, Heat 3
// of 6" by its slot; `text` any other label from the format ("Qualifying", "A Final"); `part` a
// piece of the line worded by its own section of the library, `{ kind, values }`; `parts` a list
// of them, joined by the language; `sayable` the event's own words, `{ written, spoken }`, spoken
// being its "say it as" or null.

const OFF_PACE = { pilot: "name", lap: "number" };
// A race scored on its finishing order is told by it, with no `winner` once the race has called
// them (the service's readOn); one scored on laps, pilot by pilot.
const RESULT = { race: "race", winner: "name", second: "name", third: "name", order: "names", reviewed: "names", pilots: "parts" };
// Where a place goes: a race of the format, by its group's title.
const RACE_PLACE = { pilot: "name", place: "ordinal", race: "text" };
const STAKES = { places: "ordinals", race: "text" };
// A qualifier's part of a result, and where the race leaves them on the board (`board`, a part).
// A pilot with no score from the race has no board part: their place is not the race's doing.
const HEAT_PILOT = { pilot: "name", laps: "laps", time: "time", board: "part" };
// The end of a lap in a heads-up race: who leads, and the pilot behind them (`gap`, a part).
const LAP_END = { lap: "number", leader: "name", gap: "part" };
// The pilot behind and how far, worded by how close (raceDeltas GAP_BANDS).
const GAP = { pilot: "name", time: "time" };

// The event, said on the day's first staging and at intervals after (welcome.js).
const WELCOME = { event: "sayable", location: "sayable", organiser: "sayable" };

const KINDS = {
  welcome: WELCOME,
  "welcome-back": WELCOME,
  "race-start": { race: "race", pilots: "names" },
  // The race on the feed set up again with no checkered: its next start is a restart.
  "race-called-back": { race: "race" },
  "lead-change": { pilot: "name", lap: "number" },
  "pass": { pilot: "name", passed: "names", place: "ordinal" },
  // A pass into the last place that goes through, as it stands.
  "through-place": { pilot: "name", passed: "names", place: "ordinal" },
  lapped: { pilot: "name", lapped: "name" },
  "lap-end": LAP_END,
  // The end of the lap before the last.
  "final-lap": LAP_END,
  // The end of a lap in a race with a cut: who holds the last place through, and who chases them.
  "lap-end-through": { lap: "number", holder: "name", place: "ordinal", gap: "part" },
  "big-gap": { pilot: "name", behind: "name", time: "time" },
  winner: { pilot: "name", time: "time" },
  "lap-record": { pilot: "name", time: "time", lap: "number" },
  // No `time` when it is the race time the winner's line has said (the service's readOn).
  "consec-record": { pilot: "name", time: "time", laps: "laps" },
  // A pilot beating their own best of the event: a lap, or the figure qualifying scores.
  "lap-pb": { pilot: "name", time: "time" },
  "consec-pb": { pilot: "name", time: "time", laps: "laps" },
  "average-pb": { pilot: "name", time: "time", laps: "laps" },
  "sector-record": { pilot: "name", sector: "number", time: "time" },
  // The fastest speed trap reading of the event, or of the race so far.
  "speed-record": { pilot: "name", speed: "speed" },
  "top-speed": { pilot: "name", speed: "speed" },
  "pit-stop": { pilot: "name", time: "time" },
  "off-pace": OFF_PACE,
  "far-off-pace": OFF_PACE,
  "way-off-pace": OFF_PACE,
  // The result's three wordings: judging off, judging on, and a flag waiting on the head judge.
  result: RESULT,
  "result-provisional": RESULT,
  "result-under-review": RESULT,
  "bracket-through": RACE_PLACE,
  "bracket-drop": RACE_PLACE,
  // A `result` is what one of the event's results is called, where it has several ("Pro"); with only one there is none.
  "bracket-out": { pilot: "name", place: "ordinal", finishes: "places", result: "text" },
  // A final decided: the one that decides the event or one of its results, with second and third, or a lower one.
  "event-won": { pilot: "name", second: "name", third: "name", final: "text", result: "text" },
  "final-won": { pilot: "name", final: "text" },
  // A ranking that seeds later races complete, then the races it seeds and who goes no further.
  "ranking-complete": { ranking: "text" },
  rundown: { race: "text", pilots: "names" },
  "rundown-out": { pilots: "names", finishes: "places", result: "text" },
  "rundown-changed": { race: "text", pilots: "names" },
  // After a heat: the first pilot outside a final's seats, close to the last of them, as it stands.
  "seat-edge": { pilot: "name", final: "text", time: "time", place: "ordinal" },
  // A round's last race run: the top of its group's board, then who climbed most below it.
  "round-board": { round: "number", board: "text", pilots: "parts" },
  "round-climbers": { round: "number", pilots: "parts" },
  // The next race in a later round than the one before it: said once, ahead of `up-next`.
  "round-start": { round: "number" },
  "up-next": { race: "race", pilots: "names" },
  "stakes-through": STAKES,
  "stakes-drop": STAKES,
  "stakes-out": { places: "ordinals", finishes: "places", result: "text" },
  // Corrections, found by the service's check against the log rather than by detection. A
  // `winner` only for a race scored on its finishing order, as the result, and in a changed
  // result only when first place changed.
  "result-changed": { race: "race", winner: "name", order: "names" },
  "result-stands": { race: "race", winner: "name" },

  // Parts, said within another line. A qualifier's result: a score over the scoring window, an
  // average of their fastest laps, too few laps for either, or no lap at all.
  "heat-pilot": HEAT_PILOT,
  "heat-pilot-average": HEAT_PILOT,
  "heat-pilot-short": HEAT_PILOT,
  "heat-pilot-none": { pilot: "name" },
  "heat-pilot-disqualified": { pilot: "name" },
  // The pilot behind the leader at the end of a lap.
  "gap-neck-and-neck": GAP,
  "gap-close": GAP,
  gap: GAP,
  "gap-clear": GAP,
  // A pilot behind on laps, whose time gap is out of date.
  "gap-laps-down": { pilot: "name", laps: "laps" },
  // Where a race leaves a pilot on the board it counts towards.
  "board-new": { place: "ordinal" },
  "board-up": { place: "ordinal", gained: "number" },
  "board-down": { place: "ordinal" },
  "board-held": { place: "ordinal" },
  // A pilot's place at a round's end, with the places the round moved them (one or neither), and
  // a climber below the top.
  standing: { pilot: "name", place: "ordinal", gained: "number", dropped: "number" },
  climber: { pilot: "name", place: "ordinal", gained: "number" },
};

module.exports = { KINDS };
