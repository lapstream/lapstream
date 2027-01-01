"use strict";

const { setImmediate: turn } = require("node:timers/promises");
const { frameGroups } = require("./formatEngine/schedule");
const { FormatError } = require("./formatError");
const { USUAL_ROUNDS, wholeField } = require("./formatViews");
const { USUAL_FIELD } = require("./madeUpPilots");
const { emptyLineups, openRoundsIn } = require("./turnouts");

// How many races a format makes for a number of pilots, and whether it suits that many, for the All formats page
// (docs/design/format-graph.md, "All formats"). Each is found by playing the format to its end, as the turnouts check
// does, so the two agree.

// The numbers tried, in order, for one that fills a format's line-ups. A line-up that the last of them leaves empty is
// taken to be one that nobody can reach.
const TRIED = [8, 16, 32, 64, 128];

// Whether the format is one line-up that flies as often as anyone likes, so that its races can't be counted.
function isOneRace({ nodes }) {
  const groups = Object.values(nodes).filter((n) => n.type === "rankingGroup");
  return groups.length === 1 && groups[0].repeats === "open" && groups[0].lineups.length === 1;
}

// The names of the sessions whose rounds are open, each taken to stop after the usual number.
const openSessionsIn = ({ graph, state }) => (graph.frames || []).filter((frame) => frameGroups(graph, frame).some((group) => group.repeats === "open")).map((frame) => state.sessionNames[frame.id]);

// What is kept of a format once it is played to its end: with the races, whether a line-up stayed empty (`hasEmpty`),
// and how many pilots flew at all (`flew`).
function outcomeOf({ result, dryRun: { races, done, results } }) {
  return {
    races,
    done,
    openRounds: openRoundsIn(result.graph),
    openSessions: openSessionsIn(result),
    isOneRace: isOneRace(result.graph),
    hasEmpty: emptyLineups(result).length > 0,
    flew: new Set(Object.values(results).flatMap((entries) => entries.map(({ pilotId }) => pilotId))).size,
  };
}

// The fewest pilots that fill every line-up, where `field` don't, or null where none of the numbers tried does. Takes it
// that a line-up which some number fills stays filled with more. `outcome(n)` resolves to what `n` pilots come to.
async function fewestToFill(field, outcome) {
  let short = field;
  let enough = null;
  for (const n of TRIED.filter((more) => more > field)) {
    if (!(await outcome(n)).hasEmpty) {
      enough = n;
      break;
    }
    short = n;
  }
  while (enough !== null && enough - short > 1) {
    const middle = Math.floor((short + enough) / 2);
    if ((await outcome(middle)).hasEmpty) short = middle;
    else enough = middle;
  }
  return enough;
}

// How many pilots the format has room for, where only some of `field` flew, or null where it isn't for want of room: a
// format with races for one class leaves the rest out however few they are.
async function roomIn(field, outcome) {
  const { flew } = await outcome(field);
  return flew > 0 && flew < field && (await outcome(flew)).flew === flew ? flew : null;
}

function createRaceCounts({ formatService, savedFormatService }) {
  // What each format has come to so far, by number of pilots, until the format changes. There is one for each format in
  // the library and one for the last file looked at, so nothing clears it but a restart.
  const kept = new Map();

  function toPlay({ savedFormatId = null, preset = null, eventId = null, file = null }) {
    if (file !== null) return { key: "file", ...savedFormatService.toPlay({ file }) };
    if (eventId !== null) return { key: `event:${eventId}`, ...formatService.toPlay(Number(eventId)) };
    if (preset !== null) return { key: `preset:${preset}`, ...savedFormatService.toPlay({ preset }) };
    if (savedFormatId !== null) return { key: `saved:${savedFormatId}`, ...savedFormatService.toPlay({ id: savedFormatId }) };
    throw new FormatError("Say which format's races to count.", 400, "BAD_REQUEST");
  }

  // How many `races` a format makes for `pilots` of them, and whether that is all of them (`done`); how many rounds its
  // open sessions are taken to run (`openRounds`, null with none), and their names (`openSessions`); and `isOneRace`.
  // `needs` is the fewest pilots it takes to fill its line-ups, where these leave one empty, and `room` how many it has
  // room for, where some of these never fly; each is otherwise null. The format is a saved one (`savedFormatId`), a
  // built-in one (`preset`), the one an event has (`eventId`) or what is in a `file`.
  //
  // Playing one takes milliseconds, and thirty at once would hold up the race timing, which runs in the same process.
  // So this counts one format, and the timing has a turn before each time it is played.
  async function count({ pilots, ...source }) {
    const field = wholeField(pilots, USUAL_FIELD);
    const { key, about, play } = toPlay(source);
    if (kept.get(key)?.about !== about) kept.set(key, { about, outcomes: new Map() });
    const { outcomes } = kept.get(key);
    const outcome = async (n) => {
      if (!outcomes.has(n)) {
        await turn();
        outcomes.set(n, outcomeOf(play({ races: 0, rounds: USUAL_ROUNDS, field: n, then: "end" })));
      }
      return outcomes.get(n);
    };
    const { hasEmpty, flew, ...counted } = await outcome(field);
    return { pilots: field, ...counted, needs: hasEmpty ? await fewestToFill(field, outcome) : null, room: await roomIn(field, outcome) };
  }

  return { count };
}

module.exports = { createRaceCounts };
