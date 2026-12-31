"use strict";

const { dryRun, evaluateFormat } = require("./formatEngine");
const { MAX_RACES } = require("./formatEngine/dryRun");
const { allRaced, framesWaitedOn, isOver } = require("./formatEngine/schedule");
const { dismissState } = require("./formatEngine/checks");
const { refusalOf, planMove } = require("./formatEngine/places");
const { raceNameOf } = require("./raceNames");
const { validateGraph } = require("./formatEngine/validate");
const { serializeEvaluation } = require("./formatEngine/serialize");
const { consumerLineups } = require("./formatEngine/evaluate");
const { applyEdit, EditError } = require("./formatEngine/edits");
const { fitLineups } = require("./formatEngine/fitLineups");
const { carriesRanking } = require("./formatEngine/channels");
const { changedInto, dealAfresh, isUnderWay, keepSeats, keepingDeals, markPlaced, movesAnyone, stillToPlace } = require("./formatEngine/lateEntries");
const { BRACKET_NAMES, IRONMAN_BRACKETS, SINGLE_BRACKETS } = require("./formatEngine/brackets");
const { getPreset, listPresets } = require("./formatEngine/presets");
const { scoringFigure } = require("./raceRanking");
const { readTiming } = require("./settings");
const { joinFormat, nameAfter } = require("./formatEngine/joinFormats");
const { entrantsWires } = require("./disciplines");
const { fitTemplate, matchTemplate, namesFor, problemWith } = require("./templateMatch");

// An error a route can answer with directly.
class FormatError extends Error {
  constructor(message, status = 400, code = "BAD_REQUEST") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const clone = (value) => JSON.parse(JSON.stringify(value));
const sameMembers = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
const isMap = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);

// The most stand-ins a dry run enters.
const MAX_FIELD = 256;

// A session's race types: a team race is a relay, each row of the feed a team (judgingService.js).
const RACE_TYPES = ["individual", "team"];

// A copy of a format with its pilots left out: no hand draws or hand edits, since those name
// pilots. A hand draw becomes a random one.
function withoutPilots(graph) {
  const bare = clone(graph);
  Object.values(bare.nodes).forEach((n) => {
    if (n.type !== "draw") return;
    if (n.seeding === "hand") n.seeding = "random";
    n.hand = {};
    n.pins = {};
    n.withdrawn = [];
    dealAfresh(n);
  });
  return bare;
}

// Made-up pilots for a dry run of a format before its pilots are entered: "Pilot 1" onwards,
// on negative ids so none can be a real pilot's.
function standInsFor(field) {
  return Array.from({ length: field }, (_, i) => ({ pilotId: -(i + 1), name: `Pilot ${i + 1}` }));
}

// `standIns` as those entered in an event with these disciplines, each of them in every one, as nothing says how a field
// would split between them. None has a class.
function enteringStandIns({ disciplines }, standIns) {
  const pilotIds = standIns.map((s) => s.pilotId);
  return { pilotIds, disciplines: disciplines.map((d) => ({ ...d, pilotIds })), classes: [], classOf: {} };
}

// Cuts the wires out of a format's Entrants node that `isCut` picks.
function cutEntrantsWires(graph, isCut) {
  const cut = new Set(entrantsWires(graph).filter(isCut));
  Object.values(graph.nodes).forEach((n) =>
    Object.keys(n.ins || {}).forEach((input) => {
      n.ins[input] = n.ins[input].filter((ref) => !cut.has(ref));
    })
  );
}

// What the admin API does with a format: save it safely, build it from a template, and the
// live controls on it. Reading the race record into the engine is raceStore/formats.js.
function createFormatService({ raceStore }) {
  // What the admin page reads: the graph, its version, who is entered, its evaluation and its sessions.
  function view(eventId) {
    const result = raceStore.evaluateEventFormat(eventId);
    return result && viewOf(eventId, result);
  }

  // The page's view of one evaluation, real or played forward by a dry run. `brackets` are the
  // brackets a node group can be built as, for its settings (`ironmanBrackets` the ones that
  // offer Ironman, `singleBrackets` the ones that can be single elimination), and `teams` the
  // entrants' teams, for team standings to name. `ownTiming` is whether race control
  // times the event, the only time the pilots' channels are the ones flown: another timing system
  // gives out its own.
  function viewOf(eventId, result) {
    return {
      eventId,
      version: result.format.version,
      note: result.format.note,
      savedAt: result.format.createdAt,
      ownTiming: readTiming(raceStore.getEventTiming(eventId)).source === "race-control",
      graph: result.graph,
      entered: result.state.entered,
      evaluation: serializeEvaluation(result.graph, result),
      sessions: sessionsView(eventId, result),
      brackets: Object.entries(BRACKET_NAMES),
      ironmanBrackets: IRONMAN_BRACKETS,
      singleBrackets: SINGLE_BRACKETS,
      teams: raceStore.teamIdentities([...new Set(Object.values(result.state.teamOf || {}))]),
      slotRaces: slotRacesView(result),
      // The races that count nowhere, oldest first. None has a winner: a race in no slot has no ranking.
      leftovers: result.state.unslotted || [],
      notRaces: raceStore.listNotRaces(eventId),
    };
  }

  // Each slot's races for its race panel, the counting one first and the rest newest first, each
  // named (raceNames.js, by its label or its slot) and with its winner's pilot id.
  function slotRacesView(result) {
    const slots = new Map(result.order.slots.map((sl) => [sl.id, sl]));
    const listed = (races, slot) =>
      [...races]
        .sort((a, b) => Number(b.counts) - Number(a.counts) || b.heatId - a.heatId)
        .map((race) => ({
          heatId: race.heatId,
          name: raceNameOf({ id: race.heatId, label: race.label, startedAt: race.startedAt }, slot).name,
          typedIn: race.typedIn,
          counts: race.counts,
          countsByHand: race.countsByHand,
          winner: race.finish[0] ?? null,
        }));
    return Object.fromEntries(Object.entries(result.state.slotRaces || {}).map(([slotKey, races]) => [slotKey, listed(races, slots.get(slotKey) || null)]));
  }

  // A whole number from a query string within [min, max], or `fallback` when it is missing.
  function wholeParam(value, fallback, min, max, what) {
    if (value == null || value === "") return fallback;
    const n = Number(value);
    if (!Number.isInteger(n) || n < min || n > max) throw new FormatError(`${what} has to be a whole number from ${min} to ${max}.`, 400, "BAD_DRY_RUN");
    return n;
  }

  // The format played forward with made-up results from where the event is now
  // (formatEngine/dryRun.js): the page's view of where that leaves it, plus `dryRun` with each
  // made-up race's results. Nothing is saved, so it can run mid-event as a "what if".
  //
  // With a `field` size it plays the format as a template would be, from the start, with that
  // many stand-ins entered in place of the event's pilots -- for trying a format before anyone
  // is entered. The stand-ins' names come back in `dryRun.standIns`.
  function dryRunView(eventId, params = {}) {
    const result = raceStore.evaluateEventFormat(eventId);
    if (!result) throw new FormatError("This event has no format yet.", 404, "NO_FORMAT");
    const races = wholeParam(params.races, 0, 0, MAX_RACES, "The number of races");
    const rounds = wholeParam(params.rounds, 3, 1, 50, "Open rounds");
    const field = wholeParam(params.field, null, 1, MAX_FIELD, "The field size");
    const then = params.then || null;
    if (then && !["round", "end"].includes(then)) throw new FormatError('A dry run carries on to the "round" or the "end".', 400, "BAD_DRY_RUN");
    const standIns = field ? standInsFor(field) : [];
    const entered = field ? enteringStandIns(result.state.entered, standIns) : result.state.entered;
    const graph = field ? fitLineups(withoutPilots(result.graph), { entered }).graph : result.graph;
    const start = field
      ? { entered, runs: {}, locks: {}, acks: {}, stops: {}, pinned: null, unslotted: [], seed: result.state.seed, teamOf: {}, scoringLaps: result.state.scoringLaps, eventRules: result.state.eventRules }
      : result.state;
    const formats = {};
    Object.values(graph.nodes)
      .filter((n) => n.type === "rankingGroup")
      .forEach((n) => {
        formats[n.id] = raceStore.resolveGroupFormat(eventId, n);
      });
    // One fixed set of made-up results, so a format can be compared before and after an edit.
    const sim = dryRun(graph, start, { formats, races, then, rounds });
    const played = { format: result.format, graph, state: sim.state, ...evaluateFormat(graph, sim.state) };
    const results = Object.fromEntries(
      Object.entries(sim.results).map(([slot, entries]) => [
        slot,
        entries.map((e) => ({
          pilotId: e.pilotId,
          position: e.position,
          laps: e.laps,
          timeMs: e.totalTimeMs,
          scoreMs: scoringFigure(formats[slot.split(":")[0]] || {}, e),
        })),
      ])
    );
    const progress = { races: sim.races, lastRace: sim.lastRace, nextRound: sim.nextRound, done: sim.done };
    return { ...viewOf(eventId, played), dryRun: { ...progress, rounds, field, standIns, results } };
  }

  // Each session frame's session: its name and race type, whether races attach to it now, its
  // stop, whether it can be stopped (only open rounds can), whether its results are locked, by
  // whom and when, or can be, and the race pinned to run next. A pin only counts in the live session, and only while its race is still to run.
  function sessionsView(eventId, result) {
    const sessions = new Map(raceStore.listSessions(eventId).map((s) => [s.id, s]));
    const locked = raceStore.lockedSessions(eventId);
    return (result.graph.frames || [])
      .filter((f) => f.sessionId != null && sessions.has(Number(f.sessionId)))
      .map((f) => {
        const session = sessions.get(Number(f.sessionId));
        const slots = result.order.slots.filter((s) => s.frame === f.id);
        return {
          frame: f.id,
          sessionId: session.id,
          name: session.name,
          raceType: session.raceType,
          active: Boolean(session.isActive),
          stop: result.state.stops[f.id] || null,
          resultsLocked: locked.get(session.id) ?? null,
          resultsLockable: !locked.has(session.id) && allRaced(slots),
          stoppable: slots.length > 0 && slots.every((s) => s.open),
          pinned: session.isActive && result.order.pinned ? result.order.pinned.id : null,
        };
      });
  }

  // Line-ups with a race in any of their slots, as "groupId:lineupIndex".
  const racedLineups = (eventId) => {
    const raced = new Set();
    raceStore.listSlots(eventId).forEach((slot) => {
      const [groupId, , li] = slot.slotKey.split(":");
      raced.add(`${groupId}:${li}`);
    });
    return raced;
  };

  // The pilots of a line-up changed since they were dealt, in either of two evaluated formats, by id.
  const changedIn = (before, after, groupId, li) => new Set([before, after].flatMap(({ graph }) => [...changedInto(graph, groupId, li).keys()]));

  // The pilots who have flown in one of a line-up's races, by id.
  const flownIn = ({ ev }, groupId, li) =>
    new Set(ev.info[groupId].runs.filter((r) => Number(r.key.split(":")[2]) === li).flatMap((r) => r.entries.filter((e) => !e.didNotStart).map((e) => String(e.pilotId))));

  // The name of a line-up that has raced whose incoming pilots this edit would change, or null: its
  // group's title, or its own when the group ranks its line-ups one after another. Taken from before the edit if the edit
  // removes the group. A pilot changed since they were dealt may join one, and leave it until they have flown in it.
  function racedLineupChanged(eventId, before, after, afterGraph) {
    const raced = racedLineups(eventId);
    for (const key of raced) {
      const [groupId, li] = key.split(":");
      const was = before.ev.info[groupId] && before.ev.info[groupId].lus[Number(li)];
      const now = after.ev.info[groupId] && after.ev.info[groupId].lus[Number(li)];
      if (!was) continue;
      const wasIds = was.up.map((s) => s.p);
      const nowIds = now ? now.up.map((s) => s.p) : [];
      const changed = changedIn(before, after, groupId, Number(li));
      const flew = flownIn(before, groupId, Number(li));
      const left = wasIds.some((p) => !nowIds.includes(p) && !(changed.has(p) && !flew.has(p)));
      const joined = nowIds.some((p) => !wasIds.includes(p) && !changed.has(p));
      if (!left && !joined) continue;
      const group = afterGraph.nodes[groupId] || before.graph.nodes[groupId];
      return (group.rankByLineup && was.lu.label) || group.title || groupId;
    }
    return null;
  }

  // A group whose Repeats would stop short of a round with a race in it, with that round, or null.
  // The ranking counts every race in the group's slots, but the running order only shows those up
  // to Repeats, so such a race would go on scoring with nothing on the page to take it out from.
  function raceBeyondRepeats(eventId, graph) {
    let beyond = null;
    raceStore.listSlots(eventId).forEach((slot) => {
      const [groupId, round] = slot.slotKey.split(":");
      const n = graph.nodes[groupId];
      if (!n || !Number.isInteger(n.repeats) || Number(round) <= n.repeats) return;
      if (!beyond || Number(round) > beyond.round) beyond = { title: n.title || groupId, round: Number(round) };
    });
    return beyond;
  }

  // Refuses a format that changes a line-up that has raced, or leaves a race outside its group's Repeats.
  function checkRaced(eventId, before, after) {
    const changed = racedLineupChanged(eventId, before, after, after.graph);
    if (changed) throw new FormatError(`That would change ${changed}, which has already raced.`, 422, "RACED");
    const beyond = raceBeyondRepeats(eventId, after.graph);
    if (beyond) {
      throw new FormatError(`${beyond.title} has raced in round ${beyond.round}, so it needs at least ${beyond.round} rounds. Take the races out of the later rounds first.`, 422, "RACED");
    }
  }

  // Saves a new version after checking it: structure first, then that it has no loop, changes no
  // line-up that has already raced and leaves no race outside its group's Repeats. Draws that make
  // enough line-ups for everyone are given them here, which the note then says. Locks of
  // line-ups the new version no longer has go; `moveLocks` first moves any that a removed line-up
  // shifted. With `placing`, a change to who is in a draw's line-ups, the later draws under way keep to their deals.
  function saveGraph(eventId, asked, { baseVersion = null, note = null, moveLocks = null, placing = false } = {}) {
    const sessionIds = raceStore.listSessions(eventId).map((s) => s.id);
    const { disciplines } = raceStore.getEntered(eventId);
    const errors = validateGraph(asked, { sessionIds, disciplines });
    if (errors.length) throw new FormatError(errors.join(" "), 400, "INVALID_FORMAT");
    const before = raceStore.evaluateEventFormat(eventId);
    const wanted = placing ? keepingDeals(asked, before, before.state) : asked;
    const { graph, notes } = fitLineups(wanted, raceStore.evaluateEventFormat(eventId, wanted).state);
    const after = raceStore.evaluateEventFormat(eventId, graph);
    if (after.ev.errors.length) throw new FormatError("That would make a loop: pilots would feed back into a race they came from.", 422, "LOOP");
    if (before) checkRaced(eventId, before, after);
    let version;
    try {
      version = raceStore.saveFormatVersion(eventId, graph, { baseVersion, note: [note, ...notes].filter(Boolean).join(". ") || null });
    } catch (error) {
      if (error.code === "CONFLICT") throw new FormatError(error.message, 409, "CONFLICT");
      throw error;
    }
    if (moveLocks) moveLocks();
    raceStore.pruneLineupLocks(eventId, graph);
    if (before) seatChangedPilots(eventId, before);
    return version;
  }

  // Has the locked line-ups follow the pilots put in them or taken out since `before`, an evaluation, and gives those
  // put in a channel. Nobody else in them changes.
  function seatChangedPilots(eventId, before) {
    const after = raceStore.evaluateEventFormat(eventId);
    const joining = [];
    raceStore.listLineupLocks(eventId).forEach(({ nodeId, lineupIndex: li, pilotIds }) => {
      const changed = changedIn(before, after, nodeId, li);
      if (!changed.size) return;
      const up = after.ev.info[nodeId].lus[li].up.map((s) => s.p);
      const flew = flownIn(after, nodeId, li);
      const staying = pilotIds.filter((id) => up.includes(String(id)) || !changed.has(String(id)) || flew.has(String(id)));
      const joined = up.filter((p) => changed.has(p) && !pilotIds.includes(Number(p))).map(Number);
      if (!joined.length && staying.length === pilotIds.length) return;
      raceStore.setLockedPilots(eventId, nodeId, li, [...staying, ...joined]);
      joining.push({ nodeId, li, joined });
    });
    if (!joining.length) return;
    const seated = raceStore.evaluateEventFormat(eventId);
    joining.forEach(({ nodeId, li, joined }) => raceStore.giveChannels(eventId, nodeId, li, raceStore.seatsToLock(seated, nodeId, li).filter((seat) => joined.includes(seat.pilotId))));
  }

  // The pilots who arrived at a draw after it was under way and are still to be put in one of its line-ups.
  function pilotsToPlace(eventId) {
    const result = raceStore.evaluateEventFormat(eventId);
    return new Set(result ? [...stillToPlace(result.graph, result.ev)].map(Number) : []);
  }

  // Everyone who has raced at the event.
  const racedPilotIds = (eventId) => new Set(raceStore.listRacedPilotIds(eventId));

  // Makes `entered` who is entered in the event (raceStore/entrants.js), its draws making line-ups enough for them. That
  // isn't a change to the format, so it is no new version. A draw under way keeps to its deal: a pilot new to it waits
  // for somebody to put them in a line-up, and one who goes leaves their seat empty. Refused where it would change a
  // line-up that has raced, or lose a discipline the format has wired. `renamedClasses` has the new name of each class
  // that has one, by its old name.
  function saveEntered(eventId, entered, renamedClasses = new Map()) {
    const before = raceStore.evaluateEventFormat(eventId);
    if (!before) {
      raceStore.saveEntered(eventId, entered);
      return;
    }
    const wired = before.state.entered.disciplines.find(({ key }) => !entered.disciplines.some((d) => d.key === key) && entrantsWires(before.graph).some((ref) => ref.out === key));
    if (wired) throw new FormatError(`The event's format has races for ${wired.name}. On the Format page, cut the wires from ${wired.name} on the Entrants node first.`, 422, "IN_USE");
    const state = { ...before.state, entered };
    if (renamedClasses.size) raceStore.renameFormatClasses(eventId, renamedClasses);
    const { graph } = fitLineups(keepingDeals(raceStore.getFormat(eventId).graph, before, state), state);
    const changed = racedLineupChanged(eventId, before, raceStore.evaluateEventFormat(eventId, graph, entered), graph);
    if (changed) throw new FormatError(`That would change ${changed}, which has already raced.`, 422, "RACED");
    raceStore.keptTogether(() => {
      raceStore.saveEntered(eventId, entered);
      raceStore.rewriteFormat(eventId, graph);
      raceStore.pruneLineupLocks(eventId, graph);
      seatChangedPilots(eventId, before);
    });
  }

  // Goes back to an earlier version by saving it again, so the step back is in the history too.
  // Positions aren't versioned, so a node that is still on the canvas stays where it is, and so do a draw's
  // pilots changed since it was dealt. Wires from a discipline the event has removed since are cut, as nobody flies in it.
  function restoreVersion(eventId, version, baseVersion) {
    const old = raceStore.getFormatVersion(eventId, Number(version));
    if (!old) throw new FormatError("That version doesn't exist.", 404, "NOT_FOUND");
    const current = raceStore.getFormat(eventId);
    Object.values(old.graph.nodes).forEach((n) => {
      const now = current && current.graph.nodes[n.id];
      if (!now) return;
      n.x = now.x;
      n.y = now.y;
      if (n.type === "draw") keepChanged(n, now);
    });
    const offered = raceStore.getEntered(eventId).disciplines.map(({ key }) => key);
    const lost = entrantsWires(old.graph).some((ref) => !offered.includes(ref.out));
    if (lost) cutEntrantsWires(old.graph, (ref) => !offered.includes(ref.out));
    return saveGraph(eventId, old.graph, { baseVersion, note: `Went back to version ${old.version}${lost ? ", without the wires from a discipline the event no longer has" : ""}` });
  }

  // Gives an earlier version of a draw the pilots changed since it was dealt, where they are `now`.
  function keepChanged(draw, now) {
    delete draw.sinceDealt;
    if (!now.sinceDealt) return;
    const keys = draw.lineups.map((lu) => lu.key);
    const isChanged = (p) => String(p) in now.sinceDealt;
    const pinsOf = ({ pins = {} }, wanted) => Object.entries(pins).filter(([p, key]) => isChanged(p) === wanted && keys.includes(key));
    draw.sinceDealt = Object.fromEntries(Object.entries(now.sinceDealt).map(([p, kept]) => [p, { ...kept, seat: typeof kept.seat === "string" && !keys.includes(kept.seat) ? null : kept.seat }]));
    draw.pins = Object.fromEntries([...pinsOf(draw, false), ...pinsOf(now, true)]);
    draw.withdrawn = [...(draw.withdrawn || []).filter((p) => !isChanged(p)), ...(now.withdrawn || []).filter(isChanged)];
  }

  // The ids of a session frame's groups that have raced.
  function racedGroupsIn(eventId, graph, frameId) {
    const frame = (graph.frames || []).find((f) => f.id === frameId);
    const raced = new Set([...racedLineups(eventId)].map((key) => key.split(":")[0]));
    return frame ? (frame.nodes || []).filter((id) => raced.has(id)) : [];
  }

  // The settings of updateSession that belong to the session itself rather than the format:
  // its name, its race type and its `place` in the event's running order. Saved on the session
  // straight away, not as a version. Answers the rest of `set`, for the format, or null when nothing is left.
  function setSessionOwnFields(eventId, graph, edit, sessionOf) {
    const own = ["name", "place", "raceType"].filter((key) => key in edit.set);
    if (!own.length) return edit.set;
    const frame = (graph.frames || []).find((f) => f.id === edit.session && f.sessionId != null);
    if (!frame || !sessionOf(frame)) throw new FormatError("That session isn't in the format.", 404, "NOT_FOUND");
    if ("name" in edit.set) {
      const name = typeof edit.set.name === "string" ? edit.set.name.trim() : "";
      if (!name) throw new FormatError("A session needs a name.", 400, "BAD_VALUE");
      raceStore.updateSession(Number(frame.sessionId), { name });
    }
    if ("raceType" in edit.set) {
      if (!RACE_TYPES.includes(edit.set.raceType)) throw new FormatError(`A session's race type is ${RACE_TYPES.join(" or ")}.`, 400, "BAD_VALUE");
      raceStore.updateSession(Number(frame.sessionId), { raceType: edit.set.raceType });
    }
    if ("place" in edit.set) moveSession(eventId, graph, frame, edit.set.place, sessionOf);
    const rest = { ...edit.set };
    own.forEach((key) => delete rest[key]);
    return Object.keys(rest).length ? rest : null;
  }

  // Moves a session to `place` (1 is first) among the format's sessions, by their order numbers
  // (graph.frames is already in that order). A session that has raced stays put and nothing
  // moves past one: the running order skips any race before the last one run, so a session
  // moved above a raced one would have every race skipped. Nor can a session run before one it
  // waits for (framesWaitedOn), where the running order would stop.
  function moveSession(eventId, graph, frame, place, sessionOf) {
    const frames = (graph.frames || []).filter((f) => f.sessionId != null && sessionOf(f));
    const from = frames.indexOf(frame);
    const to = Number(place) - 1;
    if (!Number.isInteger(to) || to < 0 || to >= frames.length) throw new FormatError(`A session's place is from 1 to ${frames.length}.`, 400, "BAD_VALUE");
    if (to === from) return;
    const raced = frames.slice(Math.min(from, to), Math.max(from, to) + 1).find((f) => racedGroupsIn(eventId, graph, f.id).length);
    if (raced === frame) throw new FormatError(`${sessionOf(frame).name} has already raced, so it stays where it is.`, 422, "RACED");
    if (raced) throw new FormatError(`${sessionOf(raced).name} has already raced, so ${sessionOf(frame).name} can't move past it.`, 422, "RACED");
    const order = frames.filter((f) => f !== frame);
    order.splice(to, 0, frame);
    order.forEach((earlier, i) => {
      const waited = framesWaitedOn(graph, earlier);
      const later = order.slice(i + 1).find((f) => waited.has(f.id));
      if (later) throw new FormatError(`${sessionOf(earlier).name} waits for ${sessionOf(later).name}'s results, so it can't run before it.`, 422, "WAITS");
    });
    raceStore.reorderSessions(eventId, order.map((f) => Number(f.sessionId)));
  }

  // Leaves a line-up just added to a draw under way out of the deal, to be filled by hand, where dealing to it would move
  // anyone. Answers whether it did.
  function fillByHand(eventId, graph, drawId) {
    const before = raceStore.evaluateEventFormat(eventId);
    if (graph.nodes[drawId]?.type !== "draw" || !isUnderWay(before, drawId)) return false;
    if (!movesAnyone(before, raceStore.evaluateEventFormat(eventId, graph), drawId)) return false;
    graph.nodes[drawId].lineups.at(-1).filledByHand = true;
    return true;
  }

  // A structural edit (formatEngine/edits.js), saved as a new version with the note it wrote.
  // Session frames are backed by the event's sessions: adding one takes an unframed session of
  // that name or makes one, and a session's name and place are its own (setSessionOwnFields). A
  // group that has raced keeps its session. Answers what the edit added: `nodeId`, `nodeIds` or `frameId`.
  function editStructure(eventId, edit = {}) {
    const current = raceStore.getFormat(eventId);
    if (!current) throw new FormatError("This event has no format yet.", 404, "NO_FORMAT");
    // Checked before a session is made, which saving would otherwise refuse too late.
    if (edit.baseVersion != null && Number(edit.baseVersion) !== current.version) {
      throw new FormatError("The format changed since it was loaded. Reload it and try again.", 409, "CONFLICT");
    }
    const graph = current.graph;
    const sessions = raceStore.listSessions(eventId);
    const sessionOf = (frame) => sessions.find((s) => s.id === Number(frame.sessionId));
    const sessionNames = Object.fromEntries((graph.frames || []).map((f) => [f.id, (sessionOf(f) || {}).name || f.id]));
    let request = edit;
    if (edit.op === "setSession" && Object.prototype.hasOwnProperty.call(graph.nodes, edit.node)) {
      // A node group's races are what sit in the session, so they are what may have raced.
      const races = graph.nodes[edit.node].type === "nodeGroup" ? Object.keys(graph.nodes).filter((id) => graph.nodes[id].parent === edit.node) : [edit.node];
      const from = (graph.frames || []).find((f) => (f.nodes || []).some((id) => races.includes(id)));
      if (from && from.id !== edit.session && racedGroupsIn(eventId, graph, from.id).some((id) => races.includes(id))) {
        throw new FormatError(`${graph.nodes[edit.node].title} has already raced in ${sessionNames[from.id]}, so it stays there.`, 422, "RACED");
      }
    }
    if (edit.op === "removeSession") {
      const raced = racedGroupsIn(eventId, graph, edit.session).map((id) => graph.nodes[id].title || id);
      if (raced.length) throw new FormatError(`${raced.join(" and ")} already raced in ${sessionNames[edit.session]}, so the session stays.`, 422, "RACED");
    }
    if (edit.op === "updateSession" && isMap(edit.set)) {
      const rest = setSessionOwnFields(eventId, graph, edit, sessionOf);
      if (!rest) return { version: current.version, nodeId: null, nodeIds: null, frameId: null };
      request = { ...edit, set: rest };
    }
    if (edit.op === "addSession") {
      const name = typeof edit.name === "string" ? edit.name.trim() : "";
      if (!name) throw new FormatError("A session needs a name.", 400, "BAD_VALUE");
      const framed = new Set((graph.frames || []).map((f) => Number(f.sessionId)));
      const named = (s) => s.name.toLowerCase() === name.toLowerCase();
      if (sessions.some((s) => framed.has(s.id) && named(s))) throw new FormatError(`The format already has a session called ${name}.`, 400, "DUPLICATE");
      const free = sessions.find((s) => !framed.has(s.id) && named(s));
      request = { ...edit, name, sessionId: free ? free.id : raceStore.createSession(eventId, { name }).id };
    }
    let result;
    try {
      result = applyEdit(graph, request, { sessionNames, disciplines: raceStore.getEntered(eventId).disciplines });
    } catch (error) {
      if (error instanceof EditError) throw new FormatError(error.message, error.code === "NOT_FOUND" ? 404 : 400, error.code);
      throw error;
    }
    const removed = result.removedLineup;
    const byHand = edit.op === "addItem" && fillByHand(eventId, result.graph, edit.node);
    const version = saveGraph(eventId, result.graph, {
      baseVersion: edit.baseVersion ?? null,
      note: byHand ? `${result.note}. Move pilots into it by hand` : result.note,
      moveLocks: removed ? () => raceStore.shiftLineupLocks(eventId, removed.node, removed.index) : null,
    });
    return { version, nodeId: result.nodeId || null, nodeIds: result.nodeIds || null, frameId: result.frameId || null };
  }

  // Moves nodes on the canvas: `positions` is { nodeId: { x, y } }. Not a version.
  function moveNodes(eventId, positions) {
    if (!isMap(positions) || !Object.keys(positions).length) throw new FormatError("Say which nodes moved, and where to.", 400, "BAD_POSITION");
    const rounded = {};
    Object.entries(positions).forEach(([id, p]) => {
      if (!isMap(p) || !Number.isFinite(p.x) || !Number.isFinite(p.y)) throw new FormatError("A node's place needs an x and a y.", 400, "BAD_POSITION");
      rounded[id] = { x: Math.round(p.x), y: Math.round(p.y) };
    });
    if (raceStore.moveFormatNodes(eventId, rounded) == null) throw new FormatError("This event has no format yet.", 404, "NO_FORMAT");
  }

  // What an event's format can start from: a built-in one (`preset`, its key) or a saved template (`templateId`).
  function templateFrom({ preset = null, templateId = null }) {
    const saved = templateId != null ? raceStore.getFormatTemplate(Number(templateId)) : null;
    if (templateId != null && !saved) throw new FormatError("That template doesn't exist.", 404, "NOT_FOUND");
    const builtIn = preset != null ? getPreset(String(preset)) : null;
    if (preset != null && !builtIn) throw new FormatError(`There's no built-in format called "${preset}".`, 404, "NOT_FOUND");
    if (!saved && !builtIn) throw new FormatError("Say which format to start from.", 400, "BAD_REQUEST");
    return { graph: clone((saved || builtIn).graph), note: saved ? `Built from the template ${saved.name}` : `Built from ${builtIn.name}` };
  }

  // The event's discipline to be started from a template by its key, `wanted`, beside those its format has races for. Refused
  // where it has races itself, or where the template is for several.
  function disciplineToStart(eventId, wanted, template) {
    const current = raceStore.getFormat(eventId);
    if (!current) throw new FormatError("This event has no format yet.", 404, "NO_FORMAT");
    const discipline = raceStore.getEntered(eventId).disciplines.find(({ key }) => key === wanted);
    if (!discipline) throw new FormatError(`The event has no discipline "${wanted}".`, 404, "NOT_FOUND");
    if (entrantsWires(current.graph).some((ref) => ref.out === wanted)) throw new FormatError(`The format already has races for ${discipline.name ?? "everyone"}.`, 400, "HAS_RACES");
    if (template.disciplines) throw new FormatError("That template has races for several disciplines. Choose one that is for a single discipline.", 400, "SEVERAL_DISCIPLINES");
    return { discipline, current };
  }

  // What starting from one asks about the event's disciplines and classes, and what it changes there (templateMatch.js).
  // `discipline`, a key, is as for createFromTemplate.
  function templateQuestions(eventId, { discipline = null, ...source }) {
    const { graph } = templateFrom(source);
    if (discipline !== null) disciplineToStart(eventId, discipline, graph);
    return matchTemplate(graph, raceStore.getEntered(eventId), { isChosen: discipline !== null });
  }

  // Finds a session of each name a new format asks for: one already called that, else an empty default one
  // ("Session 1", made with every new event), renamed, else a new one.
  // None in `framed`, which other races are in.
  function sessionFinder(eventId, framed) {
    const sessions = raceStore.listSessions(eventId);
    const taken = new Set(framed);
    return (wanted) => {
      const named = sessions.find((s) => !taken.has(s.id) && s.name.toLowerCase() === wanted.toLowerCase());
      const spare = sessions.find((s) => !taken.has(s.id) && s.heatCount === 0 && /^Session \d+$/.test(s.name));
      let sessionId;
      if (named) sessionId = named.id;
      else if (spare) sessionId = raceStore.updateSession(spare.id, { name: wanted }).id;
      else sessionId = raceStore.createSession(eventId, { name: wanted }).id;
      taken.add(sessionId);
      return sessionId;
    };
  }

  // Builds an event's format from a template (templateFrom), for whoever is entered, with `answers` to what it asks
  // (templateQuestions). With a `discipline`, by its key, it is added to the format the event has, as that one's races.
  // All of it or nothing, as the event can gain disciplines, classes and sessions with it. Answers the version, and
  // `nodeIds`, the nodes added to a format there was.
  const createFromTemplate = (eventId, { discipline: wanted = null, ...source }, answers = {}, baseVersion = null) =>
    raceStore.keptTogether(() => {
      const { graph: template, note } = templateFrom(source);
      const { discipline, current } = wanted === null ? {} : disciplineToStart(eventId, wanted, template);
      const problem = problemWith(matchTemplate(template, raceStore.getEntered(eventId), { isChosen: Boolean(discipline) }), answers);
      if (problem) throw new FormatError(problem, 400, "UNANSWERED");
      const { graph: fitted, entered } = fitTemplate(template, raceStore.getEntered(eventId), discipline ? { ...answers, discipline: wanted } : answers);
      raceStore.saveEntered(eventId, entered);
      const its = entered.disciplines.find(({ key }) => key === (wanted ?? answers.discipline));
      if (its?.name && !template.disciplines) nameAfter(fitted, its.name, entered.disciplines.filter((d) => d !== its).map((d) => d.name));
      const sessionFor = sessionFinder(eventId, (current?.graph.frames || []).map((f) => Number(f.sessionId)));
      fitted.frames = (fitted.frames || []).map(({ label, ...frame }) => ({ ...frame, sessionId: sessionFor(label || frame.id) }));
      // Fitted before saving, so the note doesn't call a new format's first line-ups a change.
      const { graph } = fitLineups(fitted, { entered });
      if (!discipline) return { version: saveGraph(eventId, graph, { baseVersion, note }) };
      const nodeIds = joinFormat(current.graph, graph, entered.disciplines);
      return { version: saveGraph(eventId, current.graph, { baseVersion, note: `${discipline.name ?? "Races"}: ${note.charAt(0).toLowerCase()}${note.slice(1)}` }), nodeIds };
    });

  // A format made into a template: no hand draw or hand edits, the names of its disciplines and classes where it separates
  // them, and each session frame keeps its session's name as `label` in place of the session, so any
  // event can use it.
  function templateOf(eventId, graph) {
    const sessions = raceStore.listSessions(eventId);
    const template = withoutPilots(graph);
    template.frames = (template.frames || []).map(({ sessionId, ...frame }) => {
      const session = sessions.find((s) => s.id === Number(sessionId));
      return { ...frame, label: session ? session.name : frame.label || frame.id, sessionId: null };
    });
    delete template.seed;
    return { ...template, ...namesFor(graph, raceStore.getEntered(eventId)) };
  }

  // Saves the event's current format as a template for any event to start from. With
  // `replace`, a template already called `name` is overwritten instead of refused.
  function saveTemplate(eventId, name, { replace = false } = {}) {
    const current = raceStore.getFormat(eventId);
    if (!current) throw new FormatError("This event has no format yet.", 404, "NO_FORMAT");
    return raceStore.saveFormatTemplate(name, templateOf(eventId, current.graph), { replace });
  }

  // What the page says about a template's graph: the sessions it makes and how many ranking
  // groups and disciplines it has.
  const summaryOf = (graph) => ({
    sessions: (graph.frames || []).map((f) => f.label).filter(Boolean),
    groups: Object.values(graph.nodes).filter((n) => n.type === "rankingGroup").length,
    disciplines: graph.disciplines?.length ?? 1,
  });

  // The saved templates as the page offers them.
  function listTemplates() {
    return raceStore.listFormatTemplates().map((t) => ({ id: t.id, name: t.name, createdAt: t.createdAt, ...summaryOf(t.graph) }));
  }

  // The built-in formats as the page offers them, in its order.
  function listBuiltIns() {
    return listPresets().map((p) => ({ key: p.key, name: p.name, description: p.description, ...summaryOf(p.graph) }));
  }

  // The line-ups a draw fills, keyed "group:index": the pilots its rule sends to each,
  // and whether the line-up is flagged as changed since it was locked.
  function lineupsFedBy(result, genId) {
    const fed = new Map();
    consumerLineups(result.graph, genId).forEach(({ groupId, li }) => {
      const lineup = result.ev.info[groupId].lus[li];
      fed.set(`${groupId}:${li}`, { groupId, li, up: lineup.up, flagged: Boolean(lineup.conflict) });
    });
    return fed;
  }

  // Keeps the line-ups a hand edit changed locked, if they were only locked by hand: the
  // operator just asked for the change, so the lock follows it instead of flagging it, and only the
  // pilots new to a line-up are given a channel. `before` is lineupsFedBy() from before the edit. A
  // line-up the edit didn't change keeps its lock, and one already flagged is left for the operator
  // to keep or take.
  function relockAfterEdit(eventId, genId, before) {
    const result = raceStore.evaluateEventFormat(eventId);
    const locks = raceStore.listLineupLocks(eventId);
    const idsOf = (seats) => seats.map((s) => Number(s.p));
    const changed = [...lineupsFedBy(result, genId)].filter(([key, { groupId, li, up }]) => {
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

  // Saves a hand edit to a draw. Under way, it moves nobody else where the draw deals the entrants as they were entered:
  // that was settled when racing began. In a draw from a ranking the next pilot moves up into the seat of
  // one withdrawn, unless that would change a line-up that has raced, and nobody is moved into one of those.
  function savePlacing(eventId, graph, before, edit, note) {
    const genId = edit.draw;
    const moved = { move: [edit.pilotId], swap: [edit.pilotId, edit.withPilotId], withdraw: [edit.pilotId] }[edit.action] ?? [];
    const save = (keep) => {
      const next = clone(graph);
      const draw = next.nodes[genId];
      if (keep) keepSeats(draw, before, moved);
      markPlaced(draw, edit.action === "clear" ? Object.keys(draw.sinceDealt || {}) : [edit.pilotId, edit.withPilotId].filter(Boolean));
      return saveGraph(eventId, next, { baseVersion: edit.baseVersion ?? null, note, placing: true });
    };
    if (!isUnderWay(before, genId)) return save(false);
    if (!carriesRanking(graph.nodes, graph.nodes[genId].ins?.in?.[0])) return save(true);
    try {
      return save(false);
    } catch (error) {
      if (error.code !== "RACED" || edit.action !== "withdraw") throw error;
      return save(true);
    }
  }

  // A hand edit on a draw: move, swap, withdraw, restore or clear. Each is a new version.
  function editLineups(eventId, genId, edit = {}) {
    const current = raceStore.getFormat(eventId);
    if (!current) throw new FormatError("This event has no format yet.", 404, "NO_FORMAT");
    const graph = clone(current.graph);
    const draw = graph.nodes[genId];
    if (!draw || draw.type !== "draw") throw new FormatError("Line-ups can only be edited on a draw.", 400, "NOT_A_DRAW");
    if (draw.seeding === "bracket" || draw.seeding === "seeds") throw new FormatError("Bracket seats aren't edited by hand.", 400, "BRACKET");
    const evaluation = raceStore.evaluateEventFormat(eventId);
    const keyOf = (pilotId) => Object.keys(evaluation.ev.info[genId].outs).find((k) => evaluation.ev.info[genId].outs[k].items.some((i) => i.p === String(pilotId)));
    const nick = (pilotId) => {
      const p = raceStore.getPilot(pilotId);
      return (p && (p.nickname || p.name)) || `pilot ${pilotId}`;
    };
    const labelOf = (key) => (draw.lineups.find((lu) => lu.key === key) || {}).label || key;
    const idOf = (v) => (Number.isInteger(v) ? v : null);
    const pilotId = idOf(edit.pilotId);
    draw.pins = { ...(draw.pins || {}) };
    draw.withdrawn = [...(draw.withdrawn || [])];
    let note;
    if (edit.action !== "clear" && (!pilotId || !keyOf(pilotId))) throw new FormatError("That pilot isn't in these line-ups.", 400, "UNKNOWN_PILOT");
    switch (edit.action) {
      case "move":
        if (!draw.lineups.some((lu) => lu.key === edit.to)) throw new FormatError("There's no line-up with that key.", 400, "UNKNOWN_LINEUP");
        draw.pins[pilotId] = edit.to;
        draw.withdrawn = draw.withdrawn.filter((x) => x !== pilotId);
        note = `Moved ${nick(pilotId)} to ${labelOf(edit.to)}`;
        break;
      case "swap": {
        const otherId = idOf(edit.withPilotId);
        const a = keyOf(pilotId);
        const b = otherId && keyOf(otherId);
        if (!b || a === b || a === "rest" || b === "rest") throw new FormatError("Swap needs two pilots in different line-ups.", 400, "BAD_SWAP");
        draw.pins[pilotId] = b;
        draw.pins[otherId] = a;
        note = `Swapped ${nick(pilotId)} and ${nick(otherId)}`;
        break;
      }
      case "withdraw":
        delete draw.pins[pilotId];
        if (!draw.withdrawn.includes(pilotId)) draw.withdrawn.push(pilotId);
        note = `Withdrew ${nick(pilotId)}`;
        break;
      case "restore":
        delete draw.pins[pilotId];
        draw.withdrawn = draw.withdrawn.filter((x) => x !== pilotId);
        note = draw.sinceDealt?.[pilotId]?.seat === null ? `Took ${nick(pilotId)} out of their line-up` : `Put ${nick(pilotId)} back where the rule puts them`;
        break;
      case "clear":
        draw.pins = {};
        draw.withdrawn = [];
        note = "Cleared the hand changes";
        break;
      default:
        throw new FormatError(`Unknown line-up edit "${edit.action}".`, 400, "UNKNOWN_EDIT");
    }
    const version = savePlacing(eventId, graph, evaluation, { ...edit, draw: genId }, note);
    relockAfterEdit(eventId, genId, lineupsFedBy(evaluation, genId));
    return version;
  }

  // Keeps a locked line-up as it is after the pilots arriving at it changed.
  function keepLineup(eventId, groupId, li) {
    const result = raceStore.evaluateEventFormat(eventId);
    const lineup = result && result.ev.info[groupId] && result.ev.info[groupId].lus[li];
    if (!lineup || !lineup.conflict) throw new FormatError("That line-up has no change to keep or take.", 400, "NO_CHANGE");
    raceStore.keepLineup(eventId, groupId, li, lineup.conflict.sig);
  }

  // Takes the new pilots into a locked line-up, the others keeping their channels. Refused once it
  // has raced. A draw that makes its own line-ups kept to its number while this was locked, so it may
  // now need another, and with no other locked, everyone is dealt again, its late pilots with the rest.
  function useNewLineup(eventId, groupId, li) {
    if (racedLineups(eventId).has(`${groupId}:${li}`)) throw new FormatError("Races have already run with this line-up, so it stays.", 422, "RACED");
    raceStore.unlockLineup(eventId, groupId, li);
    const now = raceStore.evaluateEventFormat(eventId);
    const graph = keepingDeals(now.graph, now, now.state);
    if (fitLineups(graph, now.state).notes.length) saveGraph(eventId, graph, { note: "Used a new line-up" });
  }

  // The line-up whose channels are to be changed, in evaluation `result`. Refused with no race left
  // to run, as a change would do nothing.
  function lineupTakingChannels(result, groupId, li) {
    const info = result && Object.prototype.hasOwnProperty.call(result.ev.info, groupId) ? result.ev.info[groupId] : null;
    const lineup = info?.lus?.[li];
    if (!lineup) throw new FormatError("That line-up isn't in the format.", 404, "NOT_FOUND");
    const toRun = result.order.slots.some((sl) => sl.group === groupId && sl.li === li && !isOver(sl));
    if (!toRun) throw new FormatError("That line-up has no race left to run.", 400, "NOT_PENDING");
    return lineup;
  }

  // Puts a pilot on another of their group's channels by hand (docs/design/channels.md, "Changing one
  // by hand"), for every race still to run of the line-up, and answers with the pilot they swapped
  // with, or null. It is kept as given out, which the rule leaves alone. So are the others', once
  // the line-up is known, as they may have been told theirs; before that they follow the ranking.
  function giveChannel(eventId, groupId, li, { pilotId, frequencyMhz } = {}) {
    const result = raceStore.evaluateEventFormat(eventId);
    const lineup = lineupTakingChannels(result, groupId, li);
    if (!result.raceRules[groupId].rules.channelsMhz.includes(frequencyMhz)) throw new FormatError("That isn't one of the group's channels.", 400, "UNKNOWN_CHANNEL");
    const seats = raceStore.seatsToLock(result, groupId, li).filter((seat, i) => lineup.seats[i].p);
    const pilot = seats.find((seat) => seat.pilotId === pilotId);
    if (!pilot) throw new FormatError("That pilot isn't in this line-up.", 400, "UNKNOWN_PILOT");
    const changed = [pilot];
    const other = seats.find((seat) => seat !== pilot && seat.frequencyMhz === frequencyMhz);
    if (other) {
      other.frequencyMhz = pilot.frequencyMhz;
      changed.push(other);
    }
    pilot.frequencyMhz = frequencyMhz;
    raceStore.giveChannels(eventId, groupId, li, lineup.ready ? seats : changed);
    return { swappedWith: other?.pilotId ?? null };
  }

  // Stops an open session. "round" finishes the round in progress; "now" leaves its other heats
  // unrun. A round that hasn't started isn't run either way.
  function stopSession(eventId, frameId, mode) {
    if (!["round", "now"].includes(mode)) throw new FormatError('Stop "round" or "now".', 400, "BAD_MODE");
    const result = raceStore.evaluateEventFormat(eventId);
    const frame = result && (result.graph.frames || []).find((f) => f.id === frameId && f.sessionId != null);
    if (!frame) throw new FormatError("That session isn't in the format.", 404, "NOT_FOUND");
    const slots = result.order.slots.filter((s) => s.frame === frameId);
    if (!slots.length || !slots.every((s) => s.open)) throw new FormatError("Only sessions with open rounds can be stopped.", 400, "NOT_OPEN");
    const rounds = [...new Set(slots.map((s) => s.round))].sort((a, b) => a - b);
    const current = rounds.find((r) => slots.some((s) => s.round === r && s.state !== "done")) ?? rounds[rounds.length - 1];
    const started = slots.some((s) => s.round === current && s.state === "done");
    const round = started ? current : current - 1;
    raceStore.setSessionStop(Number(frame.sessionId), { round, mode: started ? mode : "round" });
    return { round };
  }

  // Undoes a stop, so the session's open rounds carry on.
  function resumeSession(eventId, frameId) {
    const format = raceStore.getFormat(eventId);
    const frame = format && (format.graph.frames || []).find((f) => f.id === frameId && f.sessionId != null);
    if (!frame) throw new FormatError("That session isn't in the format.", 404, "NOT_FOUND");
    raceStore.setSessionStop(Number(frame.sessionId), null);
  }

  // Makes a slot the next race. It has to be able to run, and be in the live session.
  function pinSlot(eventId, slotKey) {
    const result = raceStore.evaluateEventFormat(eventId);
    const slot = result && result.order.slots.find((s) => s.id === slotKey);
    if (!slot) throw new FormatError("That race isn't in the running order.", 404, "NOT_FOUND");
    if (slot.state === "done" || slot.state === "unused") throw new FormatError(`${slot.code} isn't waiting to run.`, 400, "NOT_PENDING");
    if (!slot.runnable) throw new FormatError(`${slot.code} can't run yet: its pilots aren't known.`, 400, "NOT_READY");
    const frame = result.graph.frames.find((f) => f.id === slot.frame);
    const session = raceStore.listSessions(eventId).find((s) => s.id === Number(frame.sessionId));
    if (!session || !session.isActive) throw new FormatError("Only races in the live session can be moved up.", 400, "NOT_LIVE");
    if (raceStore.lockedSessions(eventId).has(session.id)) throw new FormatError(`${session.name}'s results are locked. Unlock them to run another race.`, 409, "RESULTS_LOCKED");
    raceStore.setSessionPin(session.id, slotKey);
  }

  // Move…: race `heatId` into slot `slotKey`, joining whatever it holds and keeping its pick
  // unless the slot has its own; with `bringAfter`, the timed races in the slots after it in its
  // session move the same number of places, each slot's together (formatEngine/places.js,
  // planMove). A race keeps its `seq`, so the marker goes where it goes; one from no slot takes
  // seqForPlacing's. With `preview` nothing changes and the answer is `{ preview }`, what would;
  // otherwise `{ eventId, undo }`, `undo` the placements before, for restorePlacements.
  function moveRace(heatId, { slotKey, bringAfter = false, preview = false } = {}) {
    const heat = raceStore.getHeat(heatId);
    if (!heat) throw new FormatError("Race not found", 404, "NOT_FOUND");
    if (heat.notARace) throw new FormatError("That race is marked Not a race: undo that first.", 400, "NOT_A_RACE");
    if (!slotKey) throw new FormatError("Say which slot the race goes in.");
    const result = raceStore.evaluateEventFormat(heat.eventId);
    const [{ slotKey: from }] = raceStore.placementsOf([heat.id]);
    let order = result && raceStore.orderForMoving(result, heat);
    const target = slotTakingRace(result, String(slotKey), order);
    if (bringAfter) order = raceStore.orderForMoving(result, heat, roundsToBring(order, from, target));
    const racesIn = (key) => (result.state.slotRaces || {})[key] || [];
    const plan = planMove(order.slots, racesIn, { heatId: heat.id, from, to: target.id, bringAfter });
    if (plan.refusal) throw new FormatError(plan.refusal, 400, "CANT_BRING");
    plan.moves.forEach((move) => slotTakingRace(result, move.to, order));

    const moving = new Set(plan.moves.map((move) => move.heatId));
    const before = raceStore.placementsOf([...moving]);
    const keepsPick = (key) => racesIn(key).some((race) => race.countsByHand && !moving.has(race.heatId));
    const dropped = before.filter((was, i) => was.countsByHand && keepsPick(plan.moves[i].to)).map((was) => was.heatId);
    const after = before.map((was, i) => ({
      heatId: was.heatId,
      slotKey: plan.moves[i].to,
      seq: was.slotKey ? was.seq : raceStore.seqForPlacing(heat.eventId, order, plan.moves[i].to),
      countsByHand: was.countsByHand && !dropped.includes(was.heatId),
    }));
    if (preview) return { preview: previewOf(heat.eventId, result, order, { moves: plan.moves, after, dropped }) };
    raceStore.placeRaces(heat.eventId, after);
    settleLineups(heat.eventId, result, after, before);
    return { eventId: heat.eventId, undo: { placements: before } };
  }

  // The rounds an open session must list for the races after `from` to move on as far as `to` is
  // from it, a round more for each round moved, as `{ [frameId]: round }`; none when they move
  // back, or `to` is in another session or one of fixed rounds.
  function roundsToBring(order, from, to) {
    const fromSlot = order.slots.find((sl) => sl.id === from);
    if (!fromSlot || fromSlot.frame !== to.frame || !to.open) return {};
    const session = order.slots.filter((sl) => sl.frame === to.frame);
    const by = session.indexOf(to) - session.indexOf(fromSlot);
    if (by <= 0) return {};
    const perRound = session.filter((sl) => sl.round === session[0].round).length;
    return { [to.frame]: session[session.length - 1].round + Math.ceil(by / perRound) };
  }

  // What a move would change, worked out by making it and undoing it (raceStore.tryOut): each
  // race moving, each slot a race leaves or joins with the race counting there before and after,
  // where the running order goes on before and after, and the picks dropped because the slot a
  // race joins has its own.
  function previewOf(eventId, result, order, { moves, after, dropped }) {
    const touched = [...new Set(moves.flatMap((move) => [move.from, move.to]).filter(Boolean))];
    const counting = (r) => Object.fromEntries(touched.map((key) => [key, (r.state.runs[key] || {}).heatId ?? null]));
    const then = raceStore.tryOut(() => raceStore.placeRaces(eventId, after), () => {
      const r = raceStore.evaluateEventFormat(eventId);
      return { counting: counting(r), next: r.order.next ? { slotKey: r.order.next.id, name: r.order.next.name } : null };
    });
    const names = new Map(order.slots.map((sl) => [sl.id, sl.name]));
    const slot = (key) => (key ? { slotKey: key, name: names.get(key) || key } : null);
    const race = (id) => (id == null ? null : { heatId: id, name: raceStore.nameOfRace(id).name });
    const now = counting(result);
    return {
      moves: moves.map((move) => ({ race: race(move.heatId), from: slot(move.from), to: slot(move.to) })),
      slots: touched.map((key) => ({ slot: slot(key), before: race(now[key]), after: race(then.counting[key]) })),
      next: { before: result.order.next ? slot(result.order.next.id) : null, after: then.next },
      picksDropped: dropped.map(race),
    };
  }

  // Undo for Move…: puts races back where `placements` say (moveRace's `undo`), picks and marker
  // with them. Each must be a race of the event, and each slot one of its format's.
  function restorePlacements(eventId, placements) {
    if (!Array.isArray(placements) || !placements.length) throw new FormatError("There are no placements to put back.");
    const result = raceStore.evaluateEventFormat(eventId);
    if (!result) throw new FormatError("This event has no format yet.", 404, "NO_FORMAT");
    const furthest = Math.max(0, ...placements.map((p) => Number(String(p.slotKey ?? "").split(":")[1]) || 0));
    const known = new Set(raceStore.orderReaching(result, furthest).slots.map((sl) => sl.id));
    const wanted = placements.map((p) => {
      const heat = Number.isInteger(p.heatId) ? raceStore.getHeat(p.heatId) : null;
      if (!heat || heat.eventId !== eventId) throw new FormatError("That race isn't part of this event.", 400, "BAD_HEAT");
      if (p.slotKey != null && !known.has(p.slotKey)) throw new FormatError("That race isn't in the running order.", 404, "NOT_FOUND");
      if (p.seq != null && !Number.isInteger(p.seq)) throw new FormatError("A race's place in the order is a whole number.");
      return { heatId: heat.id, slotKey: p.slotKey ?? null, seq: p.seq ?? null, countsByHand: Boolean(p.countsByHand) };
    });
    const was = raceStore.placementsOf(wanted.map((p) => p.heatId));
    raceStore.placeRaces(eventId, wanted);
    settleLineups(eventId, result, wanted, was);
  }

  // After races change slots (`now`, from `was`): a line-up gaining a race freezes as raced, and
  // one left with none goes back to being locked by hand.
  function settleLineups(eventId, result, now, was) {
    new Set(now.map((p) => p.slotKey).filter(Boolean)).forEach((key) => {
      const [groupId, , li] = key.split(":");
      raceStore.markLineupRaced(eventId, groupId, Number(li), raceStore.seatsToLock(result, groupId, Number(li)));
    });
    new Set(was.map((p) => p.slotKey).filter(Boolean)).forEach((key) => unraceIfEmpty(eventId, key));
  }

  // The slot a race is to go in by hand, of `order` (the running order, unless one listing more
  // rounds). Refused for a slot not in it, one its session was stopped short of, or one with a
  // seat no pilot fills yet (formatEngine/places.js, refusalOf).
  function slotTakingRace(result, slotKey, order = result && result.order) {
    if (!result) throw new FormatError("This event has no format yet.", 404, "NO_FORMAT");
    const slot = order.slots.find((s) => s.id === slotKey);
    if (!slot) throw new FormatError("That race isn't in the running order.", 404, "NOT_FOUND");
    const refusal = refusalOf(result.ev, slot);
    if (refusal === "stopped") throw new FormatError(`${slot.code} won't run: its session was stopped.`, 400, "NOT_PENDING");
    if (refusal === "pilots") throw new FormatError(`${slot.code} can't take a race yet: its pilots aren't known.`, 400, "NOT_READY");
    return slot;
  }

  // Enter results by hand: a typed-in race in a slot, for a race the timing recorded nothing
  // for, or recorded the wrong race in its place. Refused, as putting a race in by hand is, and
  // for a race that runs only if needed and isn't. Answers the new race's id.
  function enterResults(eventId, slotKey, entries) {
    const slot = slotTakingRace(raceStore.evaluateEventFormat(eventId), slotKey);
    if (slot.state === "not-needed") throw new FormatError(`${slot.code} won't run: it isn't needed.`, 400, "NOT_PENDING");
    return { heatId: raceStore.typeInRace(eventId, slotKey, entries) };
  }

  // Dismiss, on a check whose cause can rightly stand: it stays away until what it is about
  // changes (formatEngine/checks.js).
  function dismissCheck(eventId, code, subject) {
    const result = raceStore.evaluateEventFormat(eventId);
    const check = result && result.checks.find((c) => c.code === code && c.subject != null && c.subject === subject);
    if (!check) throw new FormatError("There's no such check to dismiss.", 404, "NOT_FOUND");
    raceStore.dismissCheck(eventId, code, subject, dismissState(check, result.state.slotRaces));
  }

  // Count this: one of a slot's races counts there, whichever is newest, until another is picked
  // or it leaves the slot.
  function countRace(eventId, slotKey, heatId) {
    const inSlot = raceStore.listSlots(eventId).some((s) => s.slotKey === slotKey && s.heatId === heatId);
    if (!inSlot) throw new FormatError("That race isn't in this slot.", 400, "NOT_IN_SLOT");
    raceStore.pickCountingRace(eventId, slotKey, heatId);
  }

  // Take out: a race leaves its slot by hand and becomes a leftover, keeping its results and
  // corrections. The slot's newest race left counts in its place, and the marker goes back with
  // the race's own move of it. Answers the race's event.
  function takeOut(heatId) {
    const heat = raceStore.getHeat(heatId);
    if (!heat) throw new FormatError("Race not found", 404, "NOT_FOUND");
    const slot = raceStore.listSlots(heat.eventId).find((s) => s.heatId === heat.id);
    if (!slot) throw new FormatError("That race isn't in a slot.", 400, "NOT_IN_SLOT");
    raceStore.takeOutOfSlot(heat.id);
    unraceIfEmpty(heat.eventId, slot.slotKey);
    return heat.eventId;
  }

  // Not a race, for test laps the timing system recorded and the like: the race stays on record,
  // out of its slot, and nothing that lists, scores or learns from races reads it. `marked`
  // false undoes it, leaving a leftover. The race being flown can't be marked, as what it did
  // live already happened. Answers the race's event.
  function markNotARace(heatId, marked) {
    const heat = raceStore.getHeat(heatId);
    if (!heat) throw new FormatError("Race not found", 404, "NOT_FOUND");
    if (marked && !heat.finishedAt) throw new FormatError("That race hasn't finished.", 400, "NOT_FINISHED");
    const slot = raceStore.listSlots(heat.eventId).find((s) => s.heatId === heat.id);
    raceStore.markNotARace(heat.id, marked);
    if (marked && slot) unraceIfEmpty(heat.eventId, slot.slotKey);
    return heat.eventId;
  }

  // Where a race can go by hand, ranked, for Move… and a leftover's best guesses, each with its
  // evidence (raceStore.racePlaces).
  function places(heatId) {
    if (!raceStore.getHeat(heatId)) throw new FormatError("Race not found", 404, "NOT_FOUND");
    const answer = raceStore.racePlaces(heatId);
    if (!answer) throw new FormatError("This event has no format yet.", 404, "NO_FORMAT");
    return answer;
  }

  // A line-up no race has run in any more goes back to being locked by hand.
  function unraceIfEmpty(eventId, slotKey) {
    const [groupId, , li] = slotKey.split(":");
    if (!racedLineups(eventId).has(`${groupId}:${li}`)) raceStore.unmarkLineupRaced(eventId, groupId, Number(li));
  }

  // Drops the pin in every session of the event, so the running order decides again.
  function unpin(eventId) {
    raceStore.listSessions(eventId).forEach((s) => {
      if (s.pinnedSlot) raceStore.setSessionPin(s.id, null);
    });
  }

  return {
    view,
    dryRunView,
    saveGraph,
    saveEntered,
    racedPilotIds,
    pilotsToPlace,
    restoreVersion,
    editStructure,
    moveNodes,
    createFromTemplate,
    templateQuestions,
    listBuiltIns,
    saveTemplate,
    listTemplates,
    editLineups,
    keepLineup,
    useNewLineup,
    giveChannel,
    stopSession,
    resumeSession,
    pinSlot,
    unpin,
    moveRace,
    restorePlacements,
    enterResults,
    dismissCheck,
    countRace,
    takeOut,
    markNotARace,
    places,
  };
}

module.exports = { createFormatService, FormatError };
