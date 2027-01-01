"use strict";

const { allRaced, isOver } = require("./formatEngine/schedule");
const { dismissState } = require("./formatEngine/checks");
const { refusalOf, planMove } = require("./formatEngine/places");
const { raceNameOf } = require("./raceNames");
const { validateGraph } = require("./formatEngine/validate");
const { fitLineups } = require("./formatEngine/fitLineups");
const { changesToEdit, withoutLostLineups } = require("./formatEngine/handChanges");
const { activeWith } = require("./formatEngine/turns");
const { turnsView } = require("./formatEngine/turnViews");
const { changedInto, isUnderWay, keepingDeals, movesAnyone, stillToPlace } = require("./formatEngine/lateEntries");
const { readTiming } = require("./settings");
const { joinFormat, nameAfter } = require("./formatEngine/joinFormats");
const { entrantsWires } = require("./disciplines");
const { giveUsualClasses } = require("./entrantGroups");
const { FormatError } = require("./formatError");
const { formatFrom, withoutHandDraws } = require("./formatLibrary");
const { dryRunParams, edited, evaluatedView, placeAmong, placedAsNow, playForward, sessionName, wholePositions, withFrameAt } = require("./formatViews");
const { createHandEdits } = require("./handEdits");
const { enterMadeUp, unracedState } = require("./madeUpPilots");
const { fitFormat, matchFormat, problemWith } = require("./formatMatch");
const { compareTurnouts } = require("./turnouts");

const isMap = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);

// A session's race types: a team race is a relay, each row of the feed a team (judgingService.js).
const RACE_TYPES = ["individual", "team"];

// Cuts the wires out of a format's Entrants node that `isCut` picks.
function cutEntrantsWires(graph, isCut) {
  const cut = new Set(entrantsWires(graph).filter(isCut));
  Object.values(graph.nodes).forEach((n) =>
    Object.keys(n.ins || {}).forEach((input) => {
      n.ins[input] = n.ins[input].filter((ref) => !cut.has(ref));
    })
  );
}

// What the admin API does with a format: save it safely, build it from a saved or built-in one, and the
// live controls on it. Reading the race record into the engine is raceStore/formats.js.
function createFormatService({ raceStore }) {
  // What the admin page reads: the graph, its version, who is entered, its evaluation and its sessions.
  function view(eventId) {
    const result = raceStore.evaluateEventFormat(eventId);
    return result && viewOf(eventId, result);
  }

  // The page's view of one evaluation, real or played forward by a dry run. `ownTiming` is whether race control
  // times the event, the only time the pilots' channels are the ones flown: another timing system
  // gives out its own.
  function viewOf(eventId, result) {
    return {
      eventId,
      ...evaluatedView(raceStore, result),
      ownTiming: readTiming(raceStore.getEventTiming(eventId)).source === "race-control",
      undo: undoOf(eventId),
      sessions: sessionsView(eventId, result),
      slotRaces: slotRacesView(result),
      // The races that count nowhere, oldest first. None has a winner: a race in no slot has no ranking.
      leftovers: result.state.unslotted || [],
      notRaces: raceStore.listNotRaces(eventId),
    };
  }

  // The last change made to a line-up by hand, for Undo to name, or null when there is none to undo.
  function undoOf(eventId) {
    const step = raceStore.lastHandStep(eventId);
    return step && { id: step.id, note: step.note };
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

  // The format played forward with made-up results from where the event is now
  // (formatEngine/dryRun.js): the page's view of where that leaves it, plus `dryRun` with each
  // made-up race's results. Nothing is saved, so it can run mid-event as a "what if".
  //
  // With a `field` size it plays the format as a saved format would be, from the start, with that many made-up pilots
  // entered in place of the event's, for trying a format before anyone is entered.
  function dryRunView(eventId, query = {}) {
    const saved = raceStore.evaluateEventFormat(eventId);
    if (!saved) throw new FormatError("This event has no format yet.", 404, "NO_FORMAT");
    const params = dryRunParams(query);
    const { result, dryRun } = played(eventId, saved, params);
    return { ...viewOf(eventId, { ...result, format: saved.format }), dryRun };
  }

  function played(eventId, saved, params) {
    const start = params.field ? madeUpStart(saved, params.field) : saved;
    return playForward(start.graph, start.state, params, (group) => raceStore.resolveGroupFormat(eventId, group));
  }

  // The event's format to play from its start with made-up pilots, as savedFormats.js's toPlay.
  function toPlay(eventId) {
    const saved = raceStore.evaluateEventFormat(eventId);
    if (!saved) throw new FormatError("This event has no format yet.", 404, "NO_FORMAT");
    const { seed, scoringLaps, eventRules, sessionNames, entered } = saved.state;
    const { disciplines, classes } = entered;
    const about = JSON.stringify([saved.graph, seed, scoringLaps, eventRules, sessionNames, disciplines.map(({ key, name }) => [key, name]), classes]);
    return { about, play: (params) => played(eventId, saved, params) };
  }

  // The event's format compared at two turnouts (turnouts.js).
  const turnoutsView = (eventId, query) => compareTurnouts(query, toPlay(eventId).play);

  // The event's format as it would start with `field` made-up pilots.
  function madeUpStart({ graph, state }, field) {
    const { seed, scoringLaps, eventRules, sessionNames } = state;
    const start = unracedState(enterMadeUp(field, state.entered), seed, { scoringLaps, eventRules, sessionNames });
    return { graph: fitLineups(withoutHandDraws(graph), start).graph, state: start };
  }

  // Each session frame's session: its name and race type, whether races attach to it now, which is only in the active event, its
  // stop, whether it can be stopped (only open rounds can), whether its results are locked, by
  // whom and when, or can be, and the race pinned to run next. A pin only counts in the live session, and only while its race is still to run.
  function sessionsView(eventId, result) {
    const sessions = new Map(raceStore.listSessions(eventId).map((s) => [s.id, s]));
    const locked = raceStore.lockedSessions(eventId);
    const active = raceStore.activeSessionIds(eventId, result.graph);
    const turns = turnsView(result.graph, result.ev, result.state);
    const isActiveEvent = Boolean(raceStore.getEvent(eventId)?.isActive);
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
          active: isActiveEvent && active.includes(session.id),
          stop: result.state.stops[f.id] || null,
          resultsLocked: locked.get(session.id) ?? null,
          resultsLockable: !locked.has(session.id) && allRaced(slots),
          stoppable: slots.length > 0 && slots.every((s) => s.open),
          ...turns.get(f.id),
          pinned: result.order.pinned?.frame === f.id ? result.order.pinned.id : null,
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
  const changedIn = (before, after, groupId, li) => new Set([before, after].flatMap(({ graph, state }) => [...changedInto(graph, state.handChanges, groupId, li).keys()]));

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
    const skipped = sessionSkippedByTurns(before, after);
    if (skipped) {
      throw new FormatError(`${sessionNamed(eventId, after.graph, skipped)} still has races to run, which that would skip. If you want to end it, stop it on Race control: the others carry on.`, 422, "RACED");
    }
  }

  // The frame id of a session with a race still to run that a change to which sessions take turns would skip, or null. Once
  // they are run one after another, the order has gone past an earlier one when a later one has flown.
  function sessionSkippedByTurns(before, after) {
    if (JSON.stringify(before.graph.turns || []) === JSON.stringify(after.graph.turns || [])) return null;
    const alreadySkipped = new Set(before.order.slots.filter((sl) => sl.state === "skipped").map((sl) => sl.id));
    return after.order.slots.find((sl) => sl.state === "skipped" && !alreadySkipped.has(sl.id))?.frame ?? null;
  }

  // The name of the session of one of a graph's frames.
  const sessionNamed = (eventId, graph, frameId) => raceStore.listSessions(eventId).find((s) => s.id === Number(graph.frames.find((f) => f.id === frameId).sessionId)).name;

  // Leaves the line-ups new to a draw under way out of its deal, to be filled by hand, where dealing to them would move
  // anyone. Adds them to `handChanges`, and answers what they are called.
  function leaveOutOfDeal(eventId, before, graph, handChanges) {
    return Object.values(graph.nodes)
      .filter((n) => n.type === "draw" && isUnderWay(before, n.id))
      .flatMap((draw) => {
        const had = new Set(before.graph.nodes[draw.id].lineups.map((lu) => lu.key));
        const added = draw.lineups.filter((lu) => !had.has(lu.key));
        if (!added.length || !movesAnyone(before, raceStore.evaluateEventFormat(eventId, graph, { handChanges }), draw.id)) return [];
        changesToEdit(handChanges, draw.id).undealt.push(...added.map((lu) => lu.key));
        return added.map((lu) => lu.label);
      });
  }

  // Saves a new version after checking it: structure first, then that it has no loop, changes no
  // line-up that has already raced and leaves no race outside its group's Repeats. Draws that make
  // enough line-ups for everyone are given them here, which the note then says. Locks of
  // line-ups the new version no longer has go, and so do hand changes to them; `moveLocks` first moves any locks that a
  // removed line-up shifted. `origin` is what the format was built from, unless this is a change to the one there is
  // (raceStore/formats.js, saveFormatVersion).
  function saveGraph(eventId, asked, { baseVersion = null, note = null, origin = null, moveLocks = null } = {}) {
    const sessionIds = raceStore.listSessions(eventId).map((s) => s.id);
    const { disciplines } = raceStore.getEntered(eventId);
    const errors = validateGraph(asked, { sessionIds, disciplines });
    if (errors.length) throw new FormatError(errors.join(" "), 400, "INVALID_FORMAT");
    const before = raceStore.evaluateEventFormat(eventId);
    const { kept: handChanges, lost } = withoutLostLineups(raceStore.getHandChanges(eventId), asked);
    const { ev, state } = raceStore.evaluateEventFormat(eventId, asked, { handChanges });
    if (ev.errors.length) throw new FormatError("That would make a loop: pilots would feed back into a race they came from.", 422, "LOOP");
    const toFill = before ? leaveOutOfDeal(eventId, before, asked, handChanges) : [];
    const { graph, notes } = fitLineups(asked, { ...state, handChanges });
    if (before) checkRaced(eventId, before, raceStore.evaluateEventFormat(eventId, graph, { handChanges }));
    if (toFill.length) notes.push(`Move pilots into ${toFill.join(" and ")} by hand`);
    if (lost) notes.push(`That also cleared ${lost} hand change${lost === 1 ? "" : "s"}`);
    return raceStore.keptTogether(() => {
      const version = saveVersion(eventId, graph, { baseVersion, origin, note: [note, ...notes].filter(Boolean).join(". ") || null });
      if (moveLocks) moveLocks();
      raceStore.pruneLineupLocks(eventId, graph);
      raceStore.saveHandChanges(eventId, handChanges);
      raceStore.pruneHandSteps(eventId, graph);
      if (before) seatChangedPilots(eventId, before);
      return version;
    });
  }

  // Adds the version, refused where somebody else has saved one since `baseVersion`.
  function saveVersion(eventId, graph, options) {
    try {
      return raceStore.saveFormatVersion(eventId, graph, options);
    } catch (error) {
      if (error.code === "CONFLICT") throw new FormatError(error.message, 409, "CONFLICT");
      throw error;
    }
  }

  // Saves who is `entered` and the `handChanges` made to the line-ups, either left as it is unless given, with the
  // line-ups the draws then make. That isn't a change to the format, so it is no new version. A draw under way keeps to
  // its deal. Refused where it would change a line-up that has raced.
  function saveArriving(eventId, before, changed) {
    const { graph: format } = raceStore.getFormat(eventId);
    const state = { ...before.state, ...changed };
    const { entered } = state;
    const handChanges = keepingDeals(format, before, state);
    const { graph } = fitLineups(format, { ...state, handChanges });
    const raced = racedLineupChanged(eventId, before, raceStore.evaluateEventFormat(eventId, graph, { entered, handChanges }), graph);
    if (raced) throw new FormatError(`That would change ${raced}, which has already raced.`, 422, "RACED");
    raceStore.keptTogether(() => {
      raceStore.saveEntered(eventId, entered);
      raceStore.saveHandChanges(eventId, handChanges);
      raceStore.rewriteFormat(eventId, graph);
      raceStore.pruneLineupLocks(eventId, graph);
      seatChangedPilots(eventId, before);
    });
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

  // Makes `entered` who is entered in the event (raceStore/entrants.js), its draws making line-ups enough for them. In a
  // draw under way a pilot new to it waits for somebody to put them in a line-up, and one who goes leaves their seat
  // empty. Refused where it would change a line-up that has raced, or lose a discipline the format has wired. `renamedClasses` has the new name of each class
  // that has one, by its old name.
  function saveEntered(eventId, entered, renamedClasses = new Map()) {
    const before = raceStore.evaluateEventFormat(eventId);
    if (!before) {
      raceStore.saveEntered(eventId, entered);
      return;
    }
    const wired = before.state.entered.disciplines.find(({ key }) => !entered.disciplines.some((d) => d.key === key) && entrantsWires(before.graph).some((ref) => ref.out === key));
    if (wired) throw new FormatError(`The event's format has races for ${wired.name}. On the Format page, cut the wires from ${wired.name} on the Entrants node first.`, 422, "IN_USE");
    if (renamedClasses.size) raceStore.renameFormatClasses(eventId, renamedClasses);
    saveArriving(eventId, before, { entered });
  }

  // Goes back to an earlier version by saving it again, so the step back is in the history too.
  // Positions aren't versioned, so a node that is still on the canvas stays where it is. Wires from a discipline the
  // event has removed since are cut, as nobody flies in it.
  function restoreVersion(eventId, version, baseVersion) {
    const old = raceStore.getFormatVersion(eventId, Number(version));
    if (!old) throw new FormatError("That version doesn't exist.", 404, "NOT_FOUND");
    const current = raceStore.getFormat(eventId).graph;
    const graph = placedAsNow(old.graph, current);
    const offered = raceStore.getEntered(eventId).disciplines.map(({ key }) => key);
    const lost = entrantsWires(graph).some((ref) => !offered.includes(ref.out));
    if (lost) cutEntrantsWires(graph, (ref) => !offered.includes(ref.out));
    const save = () => saveGraph(eventId, graph, { baseVersion, origin: old, note: `Went back to version ${old.version}${lost ? ", without the wires from a discipline the event no longer has" : ""}` });
    return isAnotherFormat(graph, current) ? changingFormat(eventId, graph, save) : save();
  }

  const sessionsIn = (graph) => (graph.frames || []).filter((f) => f.sessionId != null).map((f) => Number(f.sessionId));

  // Whether two versions of an event's format are two formats, and not one that has been edited: each format built is
  // given sessions of its own (sessionFinder).
  function isAnotherFormat(graph, other) {
    const [its, others] = [graph, other].map(sessionsIn);
    return its.length > 0 && others.length > 0 && !its.some((id) => others.includes(id));
  }

  // Has `save` save `graph` as the event's format in place of a different one. What was done by hand to that one's
  // line-ups goes first, as built-in formats call their nodes the same and it would be done to this one's. This one's
  // sessions then lead the event's, its first the active one. The other's stay, out of use, for going back to it.
  const changingFormat = (eventId, graph, save) =>
    raceStore.keptTogether(() => {
      raceStore.forgetLineups(eventId);
      const version = save();
      const its = new Set(sessionsIn(graph));
      const ids = raceStore.listSessions(eventId).map(({ id }) => id);
      const inOrder = [...ids.filter((id) => its.has(id)), ...ids.filter((id) => !its.has(id))];
      raceStore.reorderSessions(eventId, inOrder);
      if (its.size) raceStore.setActiveSession(inOrder[0]);
      return version;
    });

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
    if ("name" in edit.set) raceStore.updateSession(Number(frame.sessionId), { name: sessionName(edit.set.name) });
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
  // moved above a raced one would have every race skipped. Sessions taking turns can swap places among themselves, as each
  // keeps its own, and move past another together. Nor can one run before one it waits for (withFrameAt).
  function moveSession(eventId, graph, frame, place, sessionOf) {
    const frames = (graph.frames || []).filter((f) => f.sessionId != null && sessionOf(f));
    const from = frames.indexOf(frame);
    const to = placeAmong(frames, place);
    if (to === from) return;
    const together = activeWith(graph, frame.id);
    const passed = frames.slice(Math.min(from, to), Math.max(from, to) + 1);
    const inTheWay = together.includes(frames[to].id) ? [] : frames.filter((f) => passed.includes(f) || together.includes(f.id));
    const raced = inTheWay.find((f) => racedGroupsIn(eventId, graph, f.id).length);
    if (raced && together.includes(raced.id)) throw new FormatError(`${sessionOf(raced).name} has already raced, so it stays where it is.`, 422, "RACED");
    if (raced) throw new FormatError(`${sessionOf(raced).name} has already raced, so ${sessionOf(frame).name} can't move past it.`, 422, "RACED");
    const order = withFrameAt(graph, frames, frame, to, (f) => sessionOf(f).name);
    raceStore.reorderSessions(eventId, order.map((f) => Number(f.sessionId)));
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
      const name = sessionName(edit.name);
      const framed = new Set((graph.frames || []).map((f) => Number(f.sessionId)));
      const named = (s) => s.name.toLowerCase() === name.toLowerCase();
      if (sessions.some((s) => framed.has(s.id) && named(s))) throw new FormatError(`The format already has a session called ${name}.`, 400, "DUPLICATE");
      const free = sessions.find((s) => !framed.has(s.id) && named(s));
      request = { ...edit, name, sessionId: free ? free.id : raceStore.createSession(eventId, { name }).id };
    }
    const result = edited(graph, request, { sessionNames, disciplines: raceStore.getEntered(eventId).disciplines });
    const removed = result.removedLineup;
    const version = raceStore.keptTogether(() => {
      // Sessions that start taking turns are brought together, and their order is the sessions' own.
      if (edit.op === "setTurns") raceStore.reorderSessions(eventId, result.graph.frames.filter(sessionOf).map((f) => Number(f.sessionId)));
      return saveGraph(eventId, result.graph, {
        baseVersion: edit.baseVersion ?? null,
        note: result.note,
        moveLocks: removed ? () => raceStore.shiftLineupLocks(eventId, removed.node, removed.index) : null,
      });
    });
    return { version, nodeId: result.nodeId || null, nodeIds: result.nodeIds || null, frameId: result.frameId || null };
  }

  // Moves nodes on the canvas: `positions` is { nodeId: { x, y } }. Not a version.
  function moveNodes(eventId, positions) {
    if (raceStore.moveFormatNodes(eventId, wholePositions(positions)) == null) throw new FormatError("This event has no format yet.", 404, "NO_FORMAT");
  }

  // The event's discipline to be started from a format by its key, `wanted`, beside those its format has races for.
  // Refused where it has races itself, or where that format is for several.
  function disciplineToStart(eventId, wanted, format) {
    const current = raceStore.getFormat(eventId);
    if (!current) throw new FormatError("This event has no format yet.", 404, "NO_FORMAT");
    const discipline = raceStore.getEntered(eventId).disciplines.find(({ key }) => key === wanted);
    if (!discipline) throw new FormatError(`The event has no discipline "${wanted}".`, 404, "NOT_FOUND");
    if (entrantsWires(current.graph).some((ref) => ref.out === wanted)) throw new FormatError(`The format already has races for ${discipline.name ?? "everyone"}.`, 400, "HAS_RACES");
    if (format.disciplines) throw new FormatError("That format has races for several disciplines. Choose one that is for a single discipline.", 400, "SEVERAL_DISCIPLINES");
    return { discipline, current };
  }

  // The format that an event's, or its races for one `discipline`, are to be built from (formatFrom). One discipline's
  // can be the event's own, which has another's.
  function sourceFor(eventId, discipline, source) {
    if (discipline === null && source.eventId != null && Number(source.eventId) === Number(eventId)) throw new FormatError("The event has this format already.", 400, "OWN_FORMAT");
    return formatFrom(raceStore, source);
  }

  // What starting from one asks about the event's disciplines and classes, and what it changes there (formatMatch.js).
  // `discipline`, a key, is as for buildFrom. `replaces` is what goes with the format there is, or null where nothing
  // does: its `version`, the names of the `disciplines` it has races for, where there are several, and whether it
  // `hasLineupChanges`, pilots moved by hand or given their channels.
  function buildQuestions(eventId, { discipline = null, ...source }) {
    const { graph } = sourceFor(eventId, discipline, source);
    if (discipline !== null) disciplineToStart(eventId, discipline, graph);
    const entered = raceStore.getEntered(eventId);
    return { ...matchFormat(graph, entered, { isChosen: discipline !== null }), replaces: discipline === null ? replacedBy(eventId, entered) : null };
  }

  // What building another format replaces (buildQuestions). Refused once a race has been run, as it is one of this
  // format's.
  function replacedBy(eventId, { disciplines }) {
    const current = raceStore.getFormat(eventId);
    if (!current) return null;
    if (raceStore.hasRaced(eventId)) {
      throw new FormatError(`${raceStore.getEvent(eventId).name} has raced, so it can't change to another format. If that was only a test, mark the race Not a race on Race control first.`, 422, "RACED");
    }
    const wired = new Set(entrantsWires(current.graph).map((ref) => ref.out));
    const its = disciplines.filter(({ key }) => wired.has(key)).map(({ name }) => name);
    return { version: current.version, disciplines: its.length > 1 ? its : [], hasLineupChanges: raceStore.hasLineupChanges(eventId) };
  }

  // Finds a session of each name a new format asks for: one already called that, else an empty default one
  // ("Session 1", made with every new event), renamed, else a new one. None that a version of the event's format has, as
  // going back to it brings back its sessions as they were.
  function sessionFinder(eventId) {
    const sessions = raceStore.listSessions(eventId);
    const taken = new Set(raceStore.sessionsOfVersions(eventId));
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

  // Builds an event's format from another (sourceFor), for whoever is entered, with `answers` to what it asks
  // (buildQuestions). Until the first race it can replace one the event has. With a `discipline`, by its key, it is
  // added to that one, as that discipline's races. All of it or nothing, as the event can gain disciplines, classes and
  // sessions with it. Answers the version, and `nodeIds`, the nodes added to a format there was.
  const buildFrom = (eventId, { discipline: wanted = null, ...source }, answers = {}, baseVersion = null) =>
    raceStore.keptTogether(() => {
      const { graph: format, note, origin } = sourceFor(eventId, wanted, source);
      const { discipline, current } = wanted === null ? {} : disciplineToStart(eventId, wanted, format);
      const replaces = discipline ? null : replacedBy(eventId, raceStore.getEntered(eventId));
      const problem = problemWith(matchFormat(format, raceStore.getEntered(eventId), { isChosen: Boolean(discipline) }), answers);
      if (problem) throw new FormatError(problem, 400, "UNANSWERED");
      const { graph: fitted, entered } = fitFormat(format, raceStore.getEntered(eventId), discipline ? { ...answers, discipline: wanted } : answers);
      const wasOpen = !raceStore.getEntered(eventId).classes.length;
      if (wasOpen) giveUsualClasses(entered, entered.pilotIds, (id) => raceStore.getPilot(id).usualClass);
      raceStore.saveEntered(eventId, entered);
      const its = entered.disciplines.find(({ key }) => key === (wanted ?? answers.discipline));
      if (its?.name && !format.disciplines) nameAfter(fitted, its.name, entered.disciplines.filter((d) => d !== its).map((d) => d.name));
      const sessionFor = sessionFinder(eventId);
      fitted.frames = (fitted.frames || []).map(({ label, ...frame }) => ({ ...frame, sessionId: sessionFor(label || frame.id) }));
      // Fitted before saving, so the note doesn't call a new format's first line-ups a change.
      const { graph } = fitLineups(fitted, { entered });
      if (!discipline) {
        const save = () => saveGraph(eventId, graph, { baseVersion, note, origin });
        return { version: replaces ? changingFormat(eventId, graph, save) : save() };
      }
      const nodeIds = joinFormat(current.graph, graph, entered.disciplines);
      return { version: saveGraph(eventId, current.graph, { baseVersion, origin: {}, note: `${discipline.name ?? "Races"}: ${note.charAt(0).toLowerCase()}${note.slice(1)}` }), nodeIds };
    });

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
    const handChanges = keepingDeals(now.graph, now, now.state);
    if (fitLineups(now.graph, { ...now.state, handChanges }).notes.length) saveArriving(eventId, now, {});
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
  // unrun. A round that hasn't started isn't run either way. Of sessions taking turns, one whose turn is still to come in a
  // round the others have started flies it, so that everyone has flown as many.
  function stopSession(eventId, frameId, mode) {
    if (!["round", "now"].includes(mode)) throw new FormatError('Stop "round" or "now".', 400, "BAD_MODE");
    const result = raceStore.evaluateEventFormat(eventId);
    const frame = result && (result.graph.frames || []).find((f) => f.id === frameId && f.sessionId != null);
    if (!frame) throw new FormatError("That session isn't in the format.", 404, "NOT_FOUND");
    const slots = result.order.slots.filter((s) => s.frame === frameId);
    if (!slots.length || !slots.every((s) => s.open)) throw new FormatError("Only sessions with open rounds can be stopped.", 400, "NOT_OPEN");
    const rounds = [...new Set(slots.map((s) => s.round))].sort((a, b) => a - b);
    const current = rounds.find((r) => slots.some((s) => s.round === r && s.state !== "done")) ?? rounds[rounds.length - 1];
    const turn = slots.find((s) => s.round === current);
    const started = result.order.slots.some((s) => s.state === "done" && (s.frame === frameId ? s.round === current : Boolean(s.set) && s.set === turn.set && s.turn === turn.turn));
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
    const active = raceStore.activeSessionIds(eventId, result.graph);
    if (!session || !active.includes(session.id)) throw new FormatError("Only races in the live session can be moved up.", 400, "NOT_LIVE");
    if (raceStore.lockedSessions(eventId).has(session.id)) throw new FormatError(`${session.name}'s results are locked. Unlock them to run another race.`, 409, "RESULTS_LOCKED");
    // Of sessions taking turns, another may have one, and only one race runs next.
    active.forEach((id) => raceStore.setSessionPin(id, id === session.id ? slotKey : null));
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
    toPlay,
    turnoutsView,
    saveGraph,
    saveEntered,
    racedPilotIds,
    pilotsToPlace,
    restoreVersion,
    editStructure,
    moveNodes,
    buildFrom,
    buildQuestions,
    ...createHandEdits({ raceStore, saveArriving }),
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

module.exports = { createFormatService };
