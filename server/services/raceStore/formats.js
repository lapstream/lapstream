const { evaluateFormat, slotForRace, isLineupOf } = require("../formatEngine");
const { movesPast, runningOrder } = require("../formatEngine/schedule");
const { activeWith, inBlocks, turnsOf } = require("../formatEngine/turns");
const { refusalOf, agreement, distanceFrom, rankPlaces } = require("../formatEngine/places");
const { pooledSources } = require("../formatEngine/evaluate");
const { stakesOf } = require("../bracketBoards");
const { namedBySlot, raceNameOf } = require("../raceNames");
const { createVersionTable } = require("./versionTable");
const { flownRace, lastRaceAt } = require("./utils");

// Format graphs and the runtime state around them: versions, slots, line-up locks, and each
// session's stop and pin.
//
// Storage and wiring only -- every rule lives in `services/formatEngine/`, pure and tested on
// plain objects. This module reads the race record into the engine's shape, asks it, and
// writes back what it answers. What the admin API does with a format (saving, hand changes,
// building from a saved or built-in one) is in `services/formatService.js`.
module.exports = (ctx) => {
  const { run, get, query, transaction } = ctx.db;

  const versions = createVersionTable(ctx.db, "format_versions", "eventId", ["savedFormatId", "preset", "changedIn"]);

  // `graph` with its session frames in the order their sessions run, which is the sessions' own
  // orderNumber, not the order the frames were added. The engine runs
  // frames in array order, so this is the one place that order is decided. Those taking turns are side by side, as they
  // run. A frame without a session goes last.
  function inSessionOrder(eventId, graph) {
    const place = new Map(query("SELECT id, orderNumber FROM sessions WHERE eventId = @eventId", { eventId }).map((s) => [s.id, s.orderNumber]));
    const rank = (f) => (f.sessionId == null ? Infinity : (place.get(Number(f.sessionId)) ?? Infinity));
    return { ...graph, frames: inBlocks(graph, [...(graph.frames || [])].sort((a, b) => (rank(a) === rank(b) ? 0 : rank(a) - rank(b)))) };
  }

  // An event's current format: its highest version, or null when it has none.
  function getFormat(eventId) {
    const format = versions.latest(eventId);
    return format && { ...format, graph: inSessionOrder(eventId, format.graph) };
  }

  // Appends a version of an event's format, with its `origin`: the saved format (`savedFormatId`) or built-in one
  // (`preset`) it was built from, neither where it has races from more than one, and `changedIn`, the id of the version
  // that made it different, or null. The copies of a changed one keep that id, so they are one format to All formats.
  // Without an `origin` this is a change to the format there is. Answers the version's number.
  const saveFormatVersion = transaction((eventId, graph, { origin = null, ...options } = {}) => {
    const { savedFormatId = null, preset = null } = origin ?? versions.latest(eventId) ?? {};
    const changedIn = origin?.changedIn ?? null;
    const isOwn = !origin || (changedIn === null && savedFormatId === null && preset === null);
    const version = versions.add(eventId, graph, options);
    run(
      `UPDATE format_versions SET savedFormatId = @savedFormatId, preset = @preset, changedIn = ${isOwn ? "id" : "@changedIn"}
        WHERE eventId = @eventId AND version = @version`,
      { eventId, version, savedFormatId, preset, ...(isOwn ? {} : { changedIn }) }
    );
    return version;
  });

  // The ids of the sessions in any version of an event's format.
  const sessionsOfVersions = (eventId) =>
    query(
      `SELECT DISTINCT json_extract(frame.value, '$.sessionId') AS sessionId FROM format_versions v, json_each(v.graph, '$.frames') frame
        WHERE v.eventId = @eventId AND sessionId IS NOT NULL`,
      { eventId }
    ).map(({ sessionId }) => Number(sessionId));

  // Each event with a format: its `id`, `name`, `location`, when its last race finished (`lastRaceAt`) and the format's
  // origin, as saveFormatVersion has it.
  const listEventFormats = () =>
    query(
      `SELECT e.id, e.name, e.location, ${lastRaceAt("e.id")} AS lastRaceAt, f.savedFormatId, f.preset, f.changedIn
         FROM format_versions f JOIN events e ON e.id = f.eventId
        WHERE f.version = (SELECT MAX(version) FROM format_versions WHERE eventId = f.eventId)`
    );

  // Makes the saved format `savedFormatId` the one the event's format came from, as it has just been saved as that, and
  // the same for the other events that have it: those with the same changed one, or that used the same saved one since
  // deleted.
  const keepFormatSavedAs = transaction((eventId, savedFormatId) => {
    const { version, changedIn, savedFormatId: builtFrom } = versions.latest(eventId);
    run(
      `UPDATE format_versions SET savedFormatId = @savedFormatId, preset = NULL, changedIn = NULL
        WHERE (eventId = @eventId AND version = @version)
           OR changedIn = @changedIn
           OR (@changedIn IS NULL AND changedIn IS NULL AND savedFormatId = @builtFrom AND savedFormatId NOT IN (SELECT id FROM saved_formats))`,
      { eventId, savedFormatId, version, changedIn, builtFrom }
    );
  });

  // Gives the event's Class filters the new names of its classes, `renamed` by old name, in every version of its format: a
  // class's name is the event's, so going back to an earlier version mustn't bring an old one back.
  const renameFormatClasses = transaction((eventId, renamed) => {
    query("SELECT version, graph FROM format_versions WHERE eventId = @eventId", { eventId }).forEach(({ version, graph: saved }) => {
      const graph = JSON.parse(saved);
      const filters = Object.values(graph.nodes).filter((n) => n.type === "classFilter" && n.classes.some((name) => renamed.has(name)));
      if (!filters.length) return;
      filters.forEach((n) => (n.classes = [...new Set(n.classes.map((name) => renamed.get(name) ?? name))]));
      run("UPDATE format_versions SET graph = @graph WHERE eventId = @eventId AND version = @version", { eventId, version, graph: JSON.stringify(graph) });
    });
  });

  // The event's races in slots, in the order they filled them; a fill that didn't move the
  // running order (no `seq`) first.
  function listSlots(eventId) {
    return query("SELECT slotKey, heatId, seq, filledAt FROM slot_races WHERE eventId = @eventId ORDER BY seq", { eventId });
  }

  // Puts a race in a slot, beside the races already there. A race is in one slot at most, so
  // moving it takes it out of its old one, and its pick with it. `movesMarker` gives the fill the
  // next `seq`, so the running order goes on from this slot.
  const fillSlot = transaction((eventId, slotKey, heatId, { movesMarker = true } = {}) => {
    run("DELETE FROM slot_races WHERE heatId = @heatId", { heatId });
    const seq = movesMarker ? get("SELECT COALESCE(MAX(seq), 0) + 1 AS seq FROM slot_races WHERE eventId = @eventId", { eventId }).seq : null;
    run("INSERT INTO slot_races (eventId, slotKey, heatId, seq) VALUES (@eventId, @slotKey, @heatId, @seq)", { eventId, slotKey, heatId, seq });
    // A pin is spent once its race has run, whether the feed or the operator put it here.
    run("UPDATE sessions SET pinnedSlot = NULL WHERE eventId = @eventId AND pinnedSlot = @slotKey", { eventId, slotKey });
  });

  // Count this: the race counts in its slot until another race there is picked or it leaves the
  // slot. A newer race joining doesn't take it over; nothing else clears a pick.
  const pickCountingRace = transaction((eventId, slotKey, heatId) => {
    run("UPDATE slot_races SET countsByHand = 0 WHERE eventId = @eventId AND slotKey = @slotKey AND heatId != @heatId", { eventId, slotKey, heatId });
    run("UPDATE slot_races SET countsByHand = 1 WHERE eventId = @eventId AND slotKey = @slotKey AND heatId = @heatId", { eventId, slotKey, heatId });
  });

  // The race a slot counts, or null for a slot holding none.
  function countingRaceOf(eventId, slotKey) {
    return get("SELECT heatId FROM v_counting_races WHERE eventId = @eventId AND slotKey = @slotKey", { eventId, slotKey })?.heatId ?? null;
  }

  // The slots of an event's running order, each with the session it runs in (`sessionId`): none
  // for an event without a format, or with one that can't be evaluated.
  function orderedSlots(eventId) {
    let result;
    try {
      result = evaluateEventFormat(eventId);
    } catch (error) {
      return [];
    }
    if (!result) return [];
    const sessionOf = new Map((result.graph.frames || []).map((f) => [f.id, f.sessionId == null ? null : Number(f.sessionId)]));
    return result.order.slots.map((sl) => ({ ...sl, sessionId: sessionOf.get(sl.frame) ?? null }));
  }

  // What each of an event's `races` (heat rows with `id`, `label` and `startedAt`) is called, by
  // heat id (raceNames.js): the label its timing system sent, else the slot it is in, counting or
  // not, else its start. The format is evaluated only when one of them has no label.
  function nameRaces(eventId, races) {
    const unlabelled = races.filter((race) => !race.label);
    const slotOf = new Map();
    if (unlabelled.length) {
      const keys = query(
        `SELECT heatId, slotKey FROM slot_races WHERE heatId IN (${unlabelled.map(() => "?").join(",")})`,
        unlabelled.map((race) => race.id)
      );
      const slots = new Map(orderedSlots(eventId).map((sl) => [sl.id, sl]));
      keys.forEach((row) => slotOf.set(row.heatId, slots.get(row.slotKey) || null));
    }
    return new Map(races.map((race) => [race.id, raceNameOf(race, slotOf.get(race.id) || null)]));
  }

  // What the race `heatId` is called (nameRaces), or null when there is no such race.
  function nameOfRace(heatId) {
    const heat = get("SELECT id, eventId, label, startedAt FROM heats WHERE id = @heatId", { heatId });
    return heat ? nameRaces(heat.eventId, [heat]).get(heat.id) : null;
  }

  // Each slot of an event's format by key, with its name, whether or not anything fills it.
  function slotNames(eventId) {
    return new Map(orderedSlots(eventId).map((sl) => [sl.id, sl.name]));
  }

  // `{ eventId, slotKey }` for a write that names a slot, refused unless the event's format has
  // it: the event's figures read every slot of the event, so a result saved under a made-up key
  // would count.
  function requireFormatSlot(eventId, slotKey) {
    if (!slotKey || !slotNames(eventId).has(String(slotKey))) throw new Error("That isn't a race of this event's format");
    return { eventId: Number(eventId), slotKey: String(slotKey) };
  }

  // The session each slot of an event's format runs in, by slot key.
  function slotSessions(eventId) {
    return new Map(orderedSlots(eventId).map((sl) => [sl.id, sl.sessionId]));
  }

  // Takes a race out of its slot, and its pick with it, so the slot's newest race left counts.
  // The race stays in the record, a leftover.
  function takeOutOfSlot(heatId) {
    run("DELETE FROM slot_races WHERE heatId = @heatId", { heatId });
  }

  // The event's finished races in no slot, oldest first, marked Not a race or not (`notARace`),
  // whatever session each was stored under. In no slot, so each is named by its label or its
  // start. A typed-in race left out of its slot may have no session.
  function racesInNoSlot(eventId, notARace) {
    return query(
      `SELECT h.id, h.label, h.startedAt, h.finishedAt, h.source, s.name AS sessionName
         FROM heats h LEFT JOIN sessions s ON s.id = h.sessionId
        WHERE h.eventId = @eventId
          AND h.finishedAt IS NOT NULL
          AND h.notARace = @notARace
          AND NOT EXISTS (SELECT 1 FROM slot_races sl WHERE sl.heatId = h.id)
        ORDER BY h.id`,
      { eventId, notARace: notARace ? 1 : 0 }
    ).map((race) => ({
      heatId: race.id,
      name: raceNameOf(race).name,
      session: race.sessionName || null,
      startedAt: race.startedAt || null,
      finishedAt: race.finishedAt,
      typedIn: race.source === "manual",
    }));
  }

  // The event's leftovers: every finished race in no slot and not marked Not a race, as fitting
  // and moving a race reach any session (docs/design/slot-races.md, "The rules, and why").
  function listUnslottedRaces(eventId) {
    return racesInNoSlot(eventId, false);
  }

  // The races marked Not a race, for the list that undoes it.
  function listNotRaces(eventId) {
    return racesInNoSlot(eventId, true);
  }

  // Marks a race Not a race, taking it out of its slot, or unmarks it (`marked` false), which
  // leaves it a leftover rather than putting it back.
  const markNotARace = transaction((heatId, marked) => {
    run("UPDATE heats SET notARace = @marked WHERE id = @heatId", { heatId, marked: marked ? 1 : 0 });
    if (marked) takeOutOfSlot(heatId);
  });

  // A race's result version, bumped whenever what it shows changes (scoredEntries).
  const raceVersion = (heatId) => get("SELECT version FROM heat_versions WHERE heatId = @heatId", { heatId })?.version ?? 0;

  // The slots race `heatId` can go in by hand, ranked for Move… and a leftover's best guesses,
  // each with its evidence (formatEngine/places.js): its line-up and the race's pilots in common
  // with it, what it holds, a typed-in race in it beside this one, and how far it is from where
  // the race flew. An open session not stopped lists the round after its last, and the race's own
  // round when that is further, so a race can go to a round not listed yet. Its own slot isn't
  // one, nor are those of a session whose results are locked. Null when there is no such race or its event has no format.
  function racePlaces(heatId) {
    const heat = ctx.store.getHeat(heatId);
    const result = heat && evaluateEventFormat(heat.eventId);
    if (!result) return null;
    const order = orderForMoving(result, heat);
    const own = get("SELECT slotKey FROM slot_races WHERE heatId = @heatId", { heatId: heat.id })?.slotKey ?? null;
    const pilots = query("SELECT DISTINCT pilotId FROM v_results WHERE heatId = @heatId AND pilotId IS NOT NULL", { heatId: heat.id }).map((row) => row.pilotId);
    const index = new Map(order.slots.map((sl, i) => [sl.id, i]));
    const typedIn = heat.source === "manual";
    const flewAt = typedIn ? {} : slotsFlownAround(heat);
    const locked = new Set(ctx.store.lockedFrames(heat.eventId, result.graph).map((frame) => frame.id));
    const distance = (sl) => distanceFrom(index.get(sl.id), index.get(flewAt.before) ?? null, index.get(flewAt.after) ?? null);
    const places = order.slots
      .filter((sl) => sl.id !== own && !locked.has(sl.frame) && refusalOf(result.ev, sl) == null)
      .map((sl) => {
        const lineup = result.ev.info[sl.group].lus[sl.li].seats.map((seat) => Number(seat.p));
        const common = pilots.filter((id) => lineup.includes(id));
        const races = (result.state.slotRaces || {})[sl.id] || [];
        return {
          index: index.get(sl.id),
          slotKey: sl.id,
          name: sl.name,
          state: sl.state,
          lineup,
          common,
          exact: common.length === lineup.length && common.length === pilots.length,
          holds: !races.length ? "empty" : races.every((race) => race.typedIn) ? "typedIn" : "timed",
          typedInRace: typedIn ? null : beside(heat, races.filter((race) => race.typedIn), sl, result.graph),
          distance: distance(sl),
        };
      });
    return { heatId: heat.id, slotKey: own, places: rankPlaces(places).map(({ index: _index, ...place }) => place) };
  }

  // The running order a race can be moved in, `heat` (racePlaces, Move…): each open session not
  // stopped lists the round after its last, the race's own round when that is further, and at
  // least `rounds[frameId]` when given, for races brought along past its last.
  function orderForMoving(result, heat, rounds = {}) {
    const lastRound = new Map();
    result.order.slots.filter((sl) => sl.open).forEach((sl) => lastRound.set(sl.frame, Math.max(lastRound.get(sl.frame) || 0, sl.round)));
    const reach = (frameId) => Math.max((lastRound.get(frameId) || 0) + 1, heat.roundNumber || 0, rounds[frameId] || 0);
    return runningOrder(result.graph, result.ev, result.state, { reach });
  }

  // Where races are now, each `{ heatId, slotKey, seq, countsByHand }`, a race in no slot with a
  // null `slotKey`: what Move…'s Undo puts back.
  function placementsOf(heatIds) {
    if (!heatIds.length) return [];
    const rows = new Map(
      query(`SELECT heatId, slotKey, seq, countsByHand FROM slot_races WHERE heatId IN (${heatIds.map(() => "?").join(",")})`, heatIds).map((row) => [row.heatId, row])
    );
    return heatIds.map((heatId) => {
      const row = rows.get(heatId);
      return { heatId, slotKey: row ? row.slotKey : null, seq: row ? row.seq : null, countsByHand: Boolean(row && row.countsByHand) };
    });
  }

  // Puts races where `placements` say (placementsOf's shape), a null `slotKey` taking one out:
  // Move… and its Undo. Each keeps the `seq` given, so the marker goes where its race goes. A pick
  // put back clears any other in its slot, as a slot counts one race. A slot a race goes in spends
  // its pin, as fillSlot does.
  const placeRaces = transaction((eventId, placements) => {
    placements.forEach(({ heatId, slotKey, seq, countsByHand }) => {
      if (slotKey == null) {
        takeOutOfSlot(heatId);
        return;
      }
      run(
        `INSERT INTO slot_races (eventId, slotKey, heatId, seq, countsByHand) VALUES (@eventId, @slotKey, @heatId, @seq, @countsByHand)
         ON CONFLICT(heatId) DO UPDATE SET slotKey = excluded.slotKey, seq = excluded.seq, countsByHand = excluded.countsByHand`,
        { eventId, slotKey, heatId, seq, countsByHand: countsByHand ? 1 : 0 }
      );
      if (countsByHand) run("UPDATE slot_races SET countsByHand = 0 WHERE eventId = @eventId AND slotKey = @slotKey AND heatId != @heatId", { eventId, slotKey, heatId });
      run("UPDATE sessions SET pinnedSlot = NULL WHERE eventId = @eventId AND pinnedSlot = @slotKey", { eventId, slotKey });
    });
  });

  // What `read()` answers once `write()` has written to the database, which is then undone: a
  // preview worked out by the same rules as the change it is of, such as Move…'s.
  const PREVIEWED = Symbol("previewed");
  function tryOut(write, read) {
    let answer;
    try {
      transaction(() => {
        write();
        answer = read();
        throw PREVIEWED;
      })();
    } catch (error) {
      if (error !== PREVIEWED) throw error;
    }
    return answer;
  }

  // The `seq` a race in no slot takes, put in `slotKey` of `order` by hand: the next, moving the
  // marker to it, only when no slot after it holds a race, as for a typed-in race (movesMarker).
  // A race placed late doesn't bring back races skipped on purpose.
  function seqForPlacing(eventId, order, slotKey) {
    return nothingFilledAfter(eventId, order, slotKey) ? get("SELECT COALESCE(MAX(seq), 0) + 1 AS seq FROM slot_races WHERE eventId = @eventId", { eventId }).seq : null;
  }

  // Whether no slot after `slotKey` in `order` holds a race that takes the order past it.
  function nothingFilledAfter(eventId, order, slotKey) {
    const filled = new Set(listSlots(eventId).map((sl) => sl.slotKey));
    const at = order.slots.findIndex((sl) => sl.id === slotKey);
    return !order.slots.slice(at + 1).some((sl) => filled.has(sl.id) && movesPast(sl, order.slots[at]));
  }

  // The slots of the races flown just before and after `heat` that are in one, as `{ before,
  // after }` slot keys, for where in the running order it flew. A race's row is made at its green,
  // so a later id is a later race; a typed-in race's isn't, so none is one of them.
  function slotsFlownAround(heat) {
    const nearest = (direction) =>
      get(
        `SELECT sr.slotKey FROM slot_races sr JOIN heats h ON h.id = sr.heatId
          WHERE sr.eventId = @eventId AND h.id ${direction === "before" ? "<" : ">"} @heatId AND ${flownRace("h")}
          ORDER BY h.id ${direction === "before" ? "DESC" : "ASC"} LIMIT 1`,
        { eventId: heat.eventId, heatId: heat.id }
      )?.slotKey;
    return { before: nearest("before"), after: nearest("after") };
  }

  // Timed race `heat` beside slot `sl`'s typed-in races (`typedIn`, oldest first), each scored by
  // the slot's group's rules (formatEngine/places.js, agreement): the one that agrees, else the
  // newest, with its `heatId`; null when the slot has none.
  function beside(heat, typedIn, sl, graph) {
    if (!typedIn.length) return null;
    const rules = ctx.store.resolveGroupFormat(heat.eventId, graph.nodes[sl.group]);
    const finish = (heatId, version) =>
      [...(scoredEntries(heatId, version, rules) || [])]
        .sort((a, b) => a.position - b.position)
        .map((entry) => ({ pilotId: Number(entry.pilotId), laps: entry.laps, timeMs: entry.didNotStart ? null : entry.totalTimeMs ?? null }));
    const flown = finish(heat.id, `place|${sl.id}|${raceVersion(heat.id)}`);
    const compared = [...typedIn].reverse().map((race) => ({ heatId: race.heatId, ...agreement(flown, finish(race.heatId, `${sl.id}|${raceVersion(race.heatId)}`)) }));
    return compared.find((c) => c.agrees) || compared[0];
  }

  // Every locked line-up at the event, with the pilot ids it was locked with.
  function listLineupLocks(eventId) {
    return query("SELECT nodeId, lineupIndex, pilotIds, reason, keptSignature, lockedAt FROM lineup_locks WHERE eventId = @eventId", { eventId }).map(
      (row) => ({ ...row, pilotIds: JSON.parse(row.pilotIds) })
    );
  }

  // A line-up's pilots with the channel each is given (formatEngine/channels.js), as lockLineup
  // takes them, from an evaluation.
  const seatsToLock = ({ ev, channels }, nodeId, lineupIndex) =>
    ev.info[nodeId].lus[lineupIndex].seats.map((s, i) => ({ pilotId: Number(s.p), frequencyMhz: channels[nodeId][lineupIndex][i] }));

  // The channels given out to line-ups' pilots, as the engine's `channels`: by group, line-up and pilot.
  function givenChannels(eventId) {
    const given = {};
    query("SELECT nodeId, lineupIndex, pilotId, frequencyMhz FROM lineup_channels WHERE eventId = @eventId", { eventId }).forEach((row) => {
      const lineups = (given[row.nodeId] = given[row.nodeId] || {});
      (lineups[row.lineupIndex] = lineups[row.lineupIndex] || {})[row.pilotId] = row.frequencyMhz;
    });
    return given;
  }

  // Gives pilots in a line-up their channels (`seats`, as seatsToLock's), each off anyone in it who
  // had that one. A pilot there was no channel left for has none.
  const giveChannels = transaction((eventId, nodeId, lineupIndex, seats) =>
    seats.forEach(({ pilotId, frequencyMhz }) => {
      const row = { eventId, nodeId, lineupIndex, pilotId, frequencyMhz };
      run(
        `DELETE FROM lineup_channels WHERE eventId = @eventId AND nodeId = @nodeId AND lineupIndex = @lineupIndex
            AND (pilotId = @pilotId OR frequencyMhz = @frequencyMhz)`,
        row
      );
      if (frequencyMhz === null) return;
      run(
        `INSERT INTO lineup_channels (eventId, nodeId, lineupIndex, pilotId, frequencyMhz)
         VALUES (@eventId, @nodeId, @lineupIndex, @pilotId, @frequencyMhz)`,
        row
      );
    })
  );

  // The channels given out to the pilots in a slot's line-up, by pilot id.
  const channelsGivenIn = (eventId, slotKey) => {
    const [nodeId, , li] = slotKey.split(":");
    return givenChannels(eventId)[nodeId]?.[li] ?? {};
  };

  const isLocked = (eventId, nodeId, lineupIndex) =>
    Boolean(get("SELECT 1 AS n FROM lineup_locks WHERE eventId = @eventId AND nodeId = @nodeId AND lineupIndex = @lineupIndex", { eventId, nodeId, lineupIndex }));

  // Locks a line-up with its pilots and their channels (`seats`, as seatsToLock's), replacing any
  // earlier lock, the channels given out before, and anything kept against it.
  const lockLineup = transaction((eventId, nodeId, lineupIndex, seats, reason) => {
    run("DELETE FROM lineup_channels WHERE eventId = @eventId AND nodeId = @nodeId AND lineupIndex = @lineupIndex", { eventId, nodeId, lineupIndex });
    giveChannels(eventId, nodeId, lineupIndex, seats);
    run(
      `INSERT INTO lineup_locks (eventId, nodeId, lineupIndex, pilotIds, reason)
       VALUES (@eventId, @nodeId, @lineupIndex, @pilotIds, @reason)
       ON CONFLICT(eventId, nodeId, lineupIndex) DO UPDATE SET
         pilotIds = excluded.pilotIds, reason = excluded.reason, keptSignature = NULL,
         lockedAt = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
      { eventId, nodeId, lineupIndex, pilotIds: JSON.stringify(seats.map((seat) => seat.pilotId)), reason }
    );
  });

  // Freezes a line-up once a race has run in it. A lock made by hand becomes a raced one,
  // keeping its pilots, their channels and any change already kept against it.
  function markLineupRaced(eventId, nodeId, lineupIndex, seats) {
    if (!isLocked(eventId, nodeId, lineupIndex)) return lockLineup(eventId, nodeId, lineupIndex, seats, "raced");
    run("UPDATE lineup_locks SET reason = 'raced' WHERE eventId = @eventId AND nodeId = @nodeId AND lineupIndex = @lineupIndex", { eventId, nodeId, lineupIndex });
  }

  // Locks the line-up of a race our own timing starts, with the pilots and channels it is started with
  // (`seats`), so that a result corrected while it runs can't change what its record says. Locked as
  // by hand until the race counts (fillRaceSlot).
  function lockAtStart(eventId, slotKey, seats) {
    const [nodeId, , li] = slotKey.split(":");
    if (isLocked(eventId, nodeId, Number(li))) giveChannels(eventId, nodeId, Number(li), seats);
    else lockLineup(eventId, nodeId, Number(li), seats, "hand");
  }

  // A line-up whose only race was taken out of it hasn't raced any more. It stays locked as
  // locked by hand, so its pilots don't move under the operator.
  function unmarkLineupRaced(eventId, nodeId, lineupIndex) {
    run(
      "UPDATE lineup_locks SET reason = 'hand' WHERE eventId = @eventId AND nodeId = @nodeId AND lineupIndex = @lineupIndex AND reason = 'raced'",
      { eventId, nodeId, lineupIndex }
    );
  }

  // Unlocks a line-up so it follows its inputs again; a change kept against it goes too. The pilots
  // who stay in it keep the channels they were given, as they may have set theirs.
  function unlockLineup(eventId, nodeId, lineupIndex) {
    run("DELETE FROM lineup_locks WHERE eventId = @eventId AND nodeId = @nodeId AND lineupIndex = @lineupIndex", { eventId, nodeId, lineupIndex });
  }

  // What is kept of a line-up, by its group and its number there: who is in it, and their channels.
  // A line-up has channels without a lock once it has been unlocked.
  const LINEUP_TABLES = ["lineup_locks", "lineup_channels"];

  // A group's line-ups are numbered by position, so removing one moves what is kept of those after
  // it up to follow them. One line-up at a time, lowest first, so no two ever share a number on the
  // way.
  const shiftLineupLocks = transaction((eventId, nodeId, removedIndex) => {
    LINEUP_TABLES.forEach((table) => {
      run(`DELETE FROM ${table} WHERE eventId = @eventId AND nodeId = @nodeId AND lineupIndex = @removedIndex`, { eventId, nodeId, removedIndex });
      query(`SELECT DISTINCT lineupIndex FROM ${table} WHERE eventId = @eventId AND nodeId = @nodeId AND lineupIndex > @removedIndex ORDER BY lineupIndex`, {
        eventId,
        nodeId,
        removedIndex,
      }).forEach(({ lineupIndex }) =>
        run(`UPDATE ${table} SET lineupIndex = @to WHERE eventId = @eventId AND nodeId = @nodeId AND lineupIndex = @from`, {
          eventId,
          nodeId,
          from: lineupIndex,
          to: lineupIndex - 1,
        })
      );
    });
  });

  // Drops what is kept of line-ups `graph` no longer has: a removed group's, or one past its
  // last. Saving refuses to lose a line-up that has raced, so these are only ever locked by hand.
  function pruneLineupLocks(eventId, graph) {
    LINEUP_TABLES.forEach((table) =>
      query(`SELECT DISTINCT nodeId, lineupIndex FROM ${table} WHERE eventId = @eventId`, { eventId }).forEach(({ nodeId, lineupIndex }) => {
        const n = Object.prototype.hasOwnProperty.call(graph.nodes, nodeId) ? graph.nodes[nodeId] : null;
        if (n && n.type === "rankingGroup" && lineupIndex < n.lineups.length) return;
        run(`DELETE FROM ${table} WHERE eventId = @eventId AND nodeId = @nodeId AND lineupIndex = @lineupIndex`, { eventId, nodeId, lineupIndex });
      })
    );
  }

  // What is done to the line-ups of an event's format beside the format itself, and the checks dismissed about them.
  const BESIDE_THE_FORMAT = [...LINEUP_TABLES, "hand_changes", "undealt_lineups", "hand_change_steps", "check_dismissals"];

  // Forgets all of it, for an event changing to another format.
  const forgetLineups = (eventId) => BESIDE_THE_FORMAT.forEach((table) => run(`DELETE FROM ${table} WHERE eventId = @eventId`, { eventId }));

  // Whether forgetting that would lose a pilot moved or withdrawn by hand, or the channels a line-up has been given.
  const hasLineupChanges = (eventId) => ["hand_changes", "lineup_channels"].some((table) => get(`SELECT 1 AS found FROM ${table} WHERE eventId = @eventId LIMIT 1`, { eventId }));

  // Changes who is in a locked line-up, for a late pilot put in it or taken out; it stays locked as it was.
  function setLockedPilots(eventId, nodeId, lineupIndex, pilotIds) {
    run("UPDATE lineup_locks SET pilotIds = @pilotIds WHERE eventId = @eventId AND nodeId = @nodeId AND lineupIndex = @lineupIndex", {
      eventId,
      nodeId,
      lineupIndex,
      pilotIds: JSON.stringify(pilotIds),
    });
  }

  // Records that the operator saw a change to a locked line-up and kept the line-up as it was.
  function keepLineup(eventId, nodeId, lineupIndex, signature) {
    run(
      "UPDATE lineup_locks SET keptSignature = @signature WHERE eventId = @eventId AND nodeId = @nodeId AND lineupIndex = @lineupIndex",
      { eventId, nodeId, lineupIndex, signature }
    );
  }

  // Stops an open session after `round`, finishing it ("round") or leaving the rest unrun ("now").
  // Null resumes it.
  function setSessionStop(sessionId, stop) {
    run("UPDATE sessions SET stopAfterRound = @round, stopMode = @mode WHERE id = @sessionId", {
      sessionId,
      round: stop ? stop.round : null,
      mode: stop ? stop.mode : null,
    });
  }

  // Makes a slot the session's next race, ahead of the running order; null drops the pin.
  function setSessionPin(sessionId, slotKey) {
    run("UPDATE sessions SET pinnedSlot = @slotKey WHERE id = @sessionId", { sessionId, slotKey: slotKey || null });
  }

  // Pilots as the overlays' cards read them, in the order given: the same shape as the event
  // roster in `standings.pilots`, so a card builds the same whichever list it came off.
  // `headshotId` is the pilot id, which is what the media route addresses portraits by.
  function pilotIdentities(pilotIds) {
    if (!pilotIds.length) return [];
    const rows = query(
      `SELECT p.id, p.name, p.code, p.nickname, p.teamId, p.teamName, p.teamColor, t.logoExt
         FROM pilots p LEFT JOIN teams t ON t.id = p.teamId
        WHERE p.id IN (${pilotIds.map(() => "?").join(",")})`,
      pilotIds
    );
    const byId = new Map(rows.map((row) => [row.id, row]));
    return pilotIds
      .map((id) => byId.get(id))
      .filter(Boolean)
      .map((row) => ({
        id: String(row.id),
        pilotId: String(row.id),
        headshotId: row.id,
        name: row.name || `Pilot ${row.id}`,
        code: row.code || null,
        nickname: row.nickname || null,
        team: row.teamName || null,
        teamId: row.teamId || null,
        teamColor: row.teamColor || null,
        logoExt: row.logoExt || null,
      }));
  }

  // The session frame of a graph that a session runs in, or null.
  const sessionFrame = (graph, sessionId) => (graph.frames || []).find((f) => f.sessionId != null && Number(f.sessionId) === Number(sessionId)) || null;

  // The sessions active at an event, by id, in the order they run: the one made active, and those it takes turns with.
  function activeSessionIds(eventId, graph = getFormat(eventId)?.graph) {
    const marked = ctx.store.getMarkedSession(eventId);
    const frame = graph && marked && sessionFrame(graph, marked.id);
    if (!frame) return marked ? [marked.id] : [];
    const together = activeWith(graph, frame.id);
    return graph.frames.filter((f) => together.includes(f.id)).map((f) => Number(f.sessionId));
  }

  // Of the sessions active at an event, the one whose turn it is: that of the next race, or, when none of them has one,
  // the one made active. Null when only one is active, as there is nothing to work out. Asked on every feed tick, so the
  // answer is kept until something that moves the running order changes.
  let turnKept = null;
  function sessionWhoseTurn(eventId) {
    const graph = getFormat(eventId)?.graph;
    if (!graph?.turns?.length) return null;
    const active = activeSessionIds(eventId, graph);
    if (active.length < 2) return null;
    const mark = `${eventId}|${orderMark(eventId)}`;
    if (turnKept?.mark === mark) return turnKept.sessionId;
    let sessionId = null;
    try {
      const { order } = evaluateEventFormat(eventId);
      const next = order.next || order.blocked;
      const id = next && Number(graph.frames.find((f) => f.id === next.frame).sessionId);
      sessionId = active.includes(id) ? id : null;
    } catch (error) {
      console.warn("[format] could not work out whose turn it is:", error.message);
    }
    turnKept = { mark, sessionId };
    return sessionId;
  }

  // The session, by id, of the race on the feed (`liveRace`, raceIngest's liveRaceOf, null between races): the active one.
  // Of sessions taking turns it is the one with the race its pilots fly, as the turn may have passed to another while the
  // last race is still on the feed.
  function sessionForFeedRace(eventId, liveRace) {
    const current = ctx.store.resolveActiveSessionId(eventId);
    const active = liveRace?.pilotIds.length ? activeSessionIds(eventId) : [];
    if (active.length < 2) return current;
    if (active.includes(liveRace.sessionId)) return liveRace.sessionId;
    try {
      const result = evaluateEventFormat(eventId);
      const slot = feedRaceSlot(eventId, result, { ...liveRace, sessionId: current }, liveRace.pilotIds);
      const id = slot && Number(result.graph.frames.find((f) => f.id === slot.frame).sessionId);
      return active.includes(id) ? id : current;
    } catch (error) {
      console.warn("[format] could not work out which session the race is in:", error.message);
      return current;
    }
  }

  // A slot's counting race's scored entries. Kept until `version` (its slot and its race's
  // version, bumped by triggers: migrations 37, 47 and 79) or its group's rules change, judging
  // among them: a judged race is scored with its penalties. Scoring a race is about 7 ms and the
  // format is evaluated on every feed tick. Not kept from inside a transaction, which could still
  // roll back to the version it was scored at.
  const scoredRaces = new Map();
  function scoredEntries(heatId, version, format) {
    const key = `${version}|${format.rankingMode}|${format.scoringLaps}|${format.raceDistance}|${format.judging}`;
    const kept = scoredRaces.get(heatId);
    if (kept && kept.key === key) return kept.entries;
    const results = ctx.store.getHeatResults(heatId, format);
    const entries = results
      ? results.results.map((r) => ({
          pilotId: r.pilotId,
          position: r.position,
          laps: r.laps,
          totalTimeMs: r.totalTimeMs,
          bestConsecMs: r.bestConsecMs,
          fastestAvgMs: r.fastestAvgMs,
          fastestLapsMs: r.fastestLapsMs,
          // A judged race's seconds, for a group that pools laps across races (rank.js).
          addedMs: (r.adjustments?.secondsAdded || 0) * 1000,
          bestLapMs: r.bestLapMs,
          didNotStart: r.didNotStart,
          disqualified: r.disqualified,
        }))
      : null;
    if (!ctx.db.getDb().inTransaction) scoredRaces.set(heatId, { key, entries });
    return entries;
  }

  // What the engine reads of the entrants themselves, by pilot id: `teamOf`, their teams, and `names`; and `unclassed`, the
  // names of those still to be given a class in an event split into classes, in the order entered. Read fresh from the
  // pilots, so team standings follow a pilot who changes team rather than a copy in the graph.
  function aboutEntrants({ pilotIds, classes, classOf }) {
    const rows = pilotIds.length ? query(`SELECT id, teamId, IFNULL(NULLIF(nickname, ''), name) AS name FROM pilots WHERE id IN (${pilotIds.map(() => "?").join(",")})`, pilotIds) : [];
    const names = Object.fromEntries(rows.map((row) => [row.id, row.name]));
    return {
      teamOf: Object.fromEntries(rows.filter((row) => row.teamId != null).map((row) => [row.id, row.teamId])),
      names,
      unclassed: classes.length ? pilotIds.filter((id) => !classOf[id]).map((id) => names[id]) : [],
    };
  }

  // The teams a format's team standings name, as the team board shows them.
  function teamIdentities(teamIds) {
    if (!teamIds.length) return [];
    return query(`SELECT id, name, color, logoExt FROM teams WHERE id IN (${teamIds.map(() => "?").join(",")})`, teamIds).map((row) => ({
      teamId: row.id,
      name: row.name,
      color: row.color || null,
      logoExt: row.logoExt || null,
    }));
  }

  // The engine's input for an event: who is `entered`, every slot's counting race scored by its group's rules,
  // plus locks, the channels given out, stops, the live session's pin, the leftovers, each
  // entrant's team and name, the sessions' names, and the event's scoring window and race rules. The groups' rules come from `graph`, which may be an
  // edit not saved yet.
  function loadState(eventId, graph, entered) {
    const formats = new Map();
    // A slot's group's rules, or null for a slot of no ranking group the graph has.
    const rulesOf = (slotKey) => {
      const group = graph.nodes[slotKey.split(":")[0]];
      if (!group || group.type !== "rankingGroup") return null;
      if (!formats.has(group.id)) formats.set(group.id, ctx.store.resolveGroupFormat(eventId, group));
      return formats.get(group.id);
    };
    const runs = countingRuns(eventId, rulesOf);
    const slotRaces = slotRacesOf(eventId, rulesOf);
    const locks = {};
    const acks = {};
    listLineupLocks(eventId).forEach((lock) => {
      (locks[lock.nodeId] = locks[lock.nodeId] || {})[lock.lineupIndex] = lock.pilotIds;
      if (lock.keptSignature) acks[`${lock.nodeId}:${lock.lineupIndex}`] = lock.keptSignature;
    });
    const sessions = ctx.store.listSessions(eventId);
    const stops = {};
    const sessionNames = {};
    const active = activeSessionIds(eventId, graph);
    let pinned = null;
    (graph.frames || []).forEach((frame) => {
      const session = sessions.find((s) => s.id === Number(frame.sessionId));
      if (!session) return;
      sessionNames[frame.id] = session.name;
      if (session.stopAfterRound != null) stops[frame.id] = { round: session.stopAfterRound, mode: session.stopMode || "round" };
      if (active.includes(session.id) && session.pinnedSlot) pinned = session.pinnedSlot;
    });
    return {
      entered,
      runs,
      locks,
      acks,
      channels: givenChannels(eventId),
      stops,
      pinned,
      unslotted: listUnslottedRaces(eventId),
      slotRaces,
      dismissals: listDismissals(eventId),
      seed: graph.seed || 0,
      ...aboutEntrants(entered),
      sessionNames,
      scoringLaps: ctx.store.resolveGroupFormat(eventId, null).scoringLaps,
      eventRules: ctx.store.getEvent(eventId),
    };
  }

  // Every slot's counting race scored by its group's rules (`rulesOf`), as the engine's `runs`.
  // A race's saved results bump its `heat_versions` too, so the kept score is good while the race
  // doesn't change and stays in the same slot. A run's `seq` is its slot's newest that moved the
  // running order, which goes on from the highest; a slot none of whose fills moved it (a pinned
  // race, a typed-in race with races after it) has none.
  function countingRuns(eventId, rulesOf) {
    const runs = {};
    query(
      `SELECT c.slotKey, c.heatId, h.startedAt,
              (SELECT MAX(seq) FROM slot_races s WHERE s.eventId = c.eventId AND s.slotKey = c.slotKey) AS seq,
              c.slotKey || '|' || IFNULL(hv.version, 0) AS version
         FROM v_counting_races c
         JOIN heats h ON h.id = c.heatId
         LEFT JOIN heat_versions hv ON hv.heatId = c.heatId
        WHERE c.eventId = @eventId
        ORDER BY seq`,
      { eventId }
    ).forEach((slot) => {
      const rules = rulesOf(slot.slotKey);
      const entries = rules && scoredEntries(slot.heatId, slot.version, rules);
      if (entries) runs[slot.slotKey] = { heatId: slot.heatId, seq: slot.seq, startedAt: slot.startedAt, entries };
    });
    return runs;
  }

  // Each slot's races in the order they arrived, for the checks and the race panel: whether it
  // is typed in, counts, or was picked by hand, what names it (its label and start, which the
  // view names it by with its slot), the session it was stored under, by id and name, and its
  // round and race numbers, its finishing order as its group scores it, by pilot id, of the
  // pilots who flew a lap, and what still needs doing to it: pilots whose lap count disagrees
  // with their laps, and penalties to enter in the timing system, which only a race judged in
  // advisory mode has. Scored as countingRuns scores a slot's counting race, so that one is
  // scored once.
  function slotRacesOf(eventId, rulesOf) {
    const bySlot = {};
    const mismatches = ctx.store.lapCountMismatches(eventId);
    const openPenalties = ctx.store.openPenaltyCounts(eventId);
    query(
      `SELECT sr.slotKey, sr.heatId, sr.countsByHand, h.source, h.label, h.startedAt, h.sessionId, s.name AS sessionName,
              h.roundNumber, h.heatInRound,
              EXISTS (SELECT 1 FROM v_counting_races c WHERE c.heatId = sr.heatId) AS counts,
              sr.slotKey || '|' || IFNULL(hv.version, 0) AS version
         FROM slot_races sr
         JOIN heats h ON h.id = sr.heatId
         LEFT JOIN sessions s ON s.id = h.sessionId
         LEFT JOIN heat_versions hv ON hv.heatId = sr.heatId
        WHERE sr.eventId = @eventId
        ORDER BY sr.heatId`,
      { eventId }
    ).forEach((row) => {
      const rules = rulesOf(row.slotKey);
      if (!rules) return;
      const entries = scoredEntries(row.heatId, row.version, rules) || [];
      (bySlot[row.slotKey] = bySlot[row.slotKey] || []).push({
        heatId: row.heatId,
        label: row.label,
        startedAt: row.startedAt,
        sessionId: row.sessionId,
        sessionName: row.sessionName,
        roundNumber: row.roundNumber,
        heatInRound: row.heatInRound,
        typedIn: row.source === "manual",
        counts: row.counts === 1,
        countsByHand: row.countsByHand === 1,
        finish: entries.filter((entry) => !entry.didNotStart && entry.laps > 0).map((entry) => Number(entry.pilotId)),
        lapCountMismatches: mismatches.get(row.heatId) || 0,
        penaltiesToEnter: rules.judging === "advisory" ? openPenalties.get(row.heatId) || 0 : 0,
      });
    });
    return bySlot;
  }

  // Evaluates an event's format, or `graph` in its place, with those entered in it and its hand changes, or `entered` and
  // `handChanges` in theirs: `{ format, graph, state, ev, order, checks }`, or null when there is no format. With the races already scored this is a few
  // milliseconds even for a big event, so it runs fresh every time.
  function evaluateEventFormat(eventId, graph = null, { entered = ctx.store.getEntered(eventId), handChanges = ctx.store.getHandChanges(eventId) } = {}) {
    const format = getFormat(eventId);
    const g = graph ? inSessionOrder(eventId, graph) : format && format.graph;
    if (!g) return null;
    const state = { ...loadState(eventId, g, entered), handChanges };
    return { format, graph: g, state, ...evaluateFormat(g, state) };
  }

  // Whether the timing system shows `race` as the race `before`: the same label and the same
  // round and race numbers, each compared where both races have one, and at least one compared.
  function shownAsSameRace(race, before) {
    const compared = ["label", "roundNumber", "heatInRound"]
      .map((key) => [race[key], before[key]])
      .filter(([mine, theirs]) => mine != null && mine !== "" && theirs != null && theirs !== "");
    return compared.length > 0 && compared.every(([mine, theirs]) => mine === theirs);
  }

  // The re-run rule (docs/design/slot-races.md, "A race from another timing system"): the slot of
  // the race before, the race in a slot with the highest id, when `race` is its re-run. The
  // pilots who flew must be that slot's line-up as it stands, not the attempt's pilots, and
  // either the running order's next race has another line-up or the timing system shows `race`
  // as the race before. Null when it isn't a re-run.
  function rerunSlot(eventId, result, race, pilotIds) {
    const before = get(
      `SELECT sr.slotKey, h.label, h.roundNumber, h.heatInRound
         FROM slot_races sr JOIN heats h ON h.id = sr.heatId
        WHERE sr.eventId = @eventId AND sr.heatId != @heatId
        ORDER BY sr.heatId DESC LIMIT 1`,
      { eventId, heatId: race.id ?? 0 }
    );
    const slot = before && result.order.slots.find((sl) => sl.id === before.slotKey);
    if (!slot || !isLineupOf(result.ev, slot, pilotIds)) return null;
    const next = result.order.next;
    return !next || !isLineupOf(result.ev, next, pilotIds) || shownAsSameRace(race, before) ? slot : null;
  }

  // The running order with each open session listing rounds as far as `round`, as a race from
  // another timing system can be numbered in a round it doesn't list yet: a late start's first
  // race, R2 H1, before round 1 has run (slotForRace).
  const orderReaching = (result, round) => (round > 0 ? runningOrder(result.graph, result.ev, result.state, { reach: () => round }) : result.order);

  // The slot a race from another timing system fills, decided by this one rule live and at the
  // finish, so the two agree. `race` is a race row, or the race being flown with what its frame
  // says ({ id, sessionId, label, roundNumber, heatInRound }, `id` null until it has a row), and
  // `pilotIds` the pilots matched on it. In order: a race already in a slot keeps it, as the
  // checkered comes again whenever the source amends a race, and a race that finished before is
  // fitted no more, so one taken out by hand stays out; a re-run joins the slot of the race it
  // re-ran (rerunSlot); else the race its pilots fit anywhere in the event (slotForRace). Either
  // can be in another session than the one the race was stored under. Null for a race stored
  // under a session the format doesn't run, such as a practice flown in the qualifying heats,
  // which ranks nothing, and it joins no slot of a session whose results are locked.
  function feedRaceSlot(eventId, result, race, pilotIds) {
    const known =
      race.id != null && get("SELECT h.finishedAt, sr.slotKey FROM heats h LEFT JOIN slot_races sr ON sr.heatId = h.id WHERE h.id = @heatId", { heatId: race.id });
    if (known && known.slotKey) return result.order.slots.find((sl) => sl.id === known.slotKey) || null;
    if (known && known.finishedAt) return null;
    const frame = sessionFrame(result.graph, race.sessionId);
    if (!frame) return null;
    const locked = new Set(ctx.store.lockedFrames(eventId, result.graph).map(({ id }) => id));
    const rerun = pilotIds.length ? rerunSlot(eventId, result, race, pilotIds) : null;
    if (rerun) return locked.has(rerun.frame) ? null : rerun;
    const reached = orderReaching(result, race.roundNumber);
    const order = { ...reached, slots: reached.slots.filter((sl) => !locked.has(sl.frame)) };
    const choice = slotForRace(order, result.ev, pilotIds, { roundNumber: race.roundNumber, frameId: frame.id });
    return choice ? choice.slot : null;
  }

  // The slot a finished race from another timing system fills, by key (feedRaceSlot): the
  // cross-reference asks at the checkered, before it stamps the race finished. Null when it fills
  // none.
  function slotForFeedRace(heat, pilotIds = []) {
    const result = evaluateEventFormat(heat.eventId);
    const slot = result && feedRaceSlot(heat.eventId, result, heat, pilotIds);
    return slot ? slot.id : null;
  }

  // Whether a race filling `slotKey` moves the marker to it. A timed race does, so after a race
  // flown out of turn the next one flown brings the order back, unless it is the pinned race: a
  // detour, after which the order goes on from where it was. A typed-in race does only when no
  // slot after it in the running order holds a race, so a missed race typed in late doesn't bring
  // back races skipped on purpose.
  function movesMarker(eventId, result, slotKey, typedIn) {
    return typedIn ? nothingFilledAfter(eventId, result.order, slotKey) : result.state.pinned !== slotKey;
  }

  // Counts a finished race in its slot, beside any races there already, such as the attempt a
  // re-run follows. The slot may be in a round of an open session not listed until the race fills
  // it, found as feedRaceSlot found it, by the race's round. The slot's first race freezes its
  // line-up as raced. Nothing changes when the race is in the slot already. A savepoint of its
  // own, so a fault here can't take the race record down with it.
  const fillRaceSlot = transaction((heat, slotKey) => {
    const holds = (sql) => Boolean(get(sql, { eventId: heat.eventId, slotKey, heatId: heat.id }));
    if (holds("SELECT 1 AS n FROM slot_races WHERE heatId = @heatId AND slotKey = @slotKey")) return;
    const first = !holds("SELECT 1 AS n FROM slot_races WHERE eventId = @eventId AND slotKey = @slotKey");
    const result = evaluateEventFormat(heat.eventId);
    const slot = result && orderReaching(result, heat.roundNumber).slots.find((sl) => sl.id === slotKey);
    if (!slot) return;
    fillSlot(heat.eventId, slotKey, heat.id, { movesMarker: movesMarker(heat.eventId, result, slotKey, heat.source === "manual") });
    if (first) markLineupRaced(heat.eventId, slot.group, slot.li, seatsToLock(result, slot.group, slot.li));
  });

  // The running order's next race in a session, or in one it takes turns with: the evaluated format, the slot and the seats of
  // its line-up, with its name and numbers. Null for a session the format doesn't run or whose
  // results are locked, while the race after this one can't be named, or when the format can't be evaluated, which is reported.
  function nextInSession(sessionId) {
    const session = sessionId ? ctx.store.getSession(sessionId) : null;
    if (!session) return null;
    const format = getFormat(session.eventId);
    const frame = format && sessionFrame(format.graph, session.id);
    if (!frame) return null;
    let result;
    try {
      result = evaluateEventFormat(session.eventId);
    } catch (error) {
      console.warn("[format] could not work out the next race:", error.message);
      return null;
    }
    const next = result.order.next;
    if (!next || !activeWith(result.graph, frame.id).includes(next.frame)) return null;
    const { sessionId: nextSessionId } = result.graph.frames.find((f) => f.id === next.frame);
    if (ctx.store.lockedSessions(session.eventId).has(Number(nextSessionId))) return null;
    return {
      result,
      next,
      seats: result.ev.info[next.group].lus[next.li].seats,
      ...raceNumbers(result, next),
    };
  }

  // The round and race numbers a slot's race is given: its round, and its place among its
  // round's races in its session. With the round it names the race: the A and B finals are both
  // their own group's first run.
  function raceNumbers(result, slot) {
    const round = result.order.slots.filter((sl) => sl.frame === slot.frame && sl.round === slot.round);
    return { roundNumber: slot.round, heatInRound: round.findIndex((sl) => sl.id === slot.id) + 1 };
  }

  // Enter results by hand, once formatService.enterResults has checked the slot can take them: a
  // typed-in race in the slot's session, numbered as race control numbers the slot's race, its
  // results its first version, filling the slot as a finished race does. One transaction, so a
  // result refused leaves no race behind. Answers the race's id.
  const typeInRace = transaction((eventId, slotKey, entries) => {
    const result = evaluateEventFormat(eventId);
    const slot = result.order.slots.find((sl) => sl.id === slotKey);
    const frame = result.graph.frames.find((f) => f.id === slot.frame);
    const heat = ctx.store.createTypedInRace({ sessionId: Number(frame.sessionId), ...raceNumbers(result, slot) });
    ctx.store.saveResultVersion(heat.id, { source: "manual", entries });
    fillRaceSlot(heat, slotKey);
    return heat.id;
  });

  // Each dismissed check of an event, by "code|subject", with the state it was dismissed at.
  function listDismissals(eventId) {
    const rows = query("SELECT code, subject, state FROM check_dismissals WHERE eventId = @eventId", { eventId });
    return Object.fromEntries(rows.map((row) => [`${row.code}|${row.subject}`, row.state]));
  }

  // Records a check dismissed at `state`, what its subject is now (formatEngine/checks.js).
  function dismissCheck(eventId, code, subject, state) {
    run(
      `INSERT INTO check_dismissals (eventId, code, subject, state) VALUES (@eventId, @code, @subject, @state)
       ON CONFLICT(eventId, code, subject) DO UPDATE SET state = excluded.state, dismissedAt = excluded.dismissedAt`,
      { eventId, code, subject, state }
    );
  }

  // The next heat for the overlays and commentary, in the shape `derived.nextHeat` publishes,
  // named by its slot. Null whenever nextInSession is: the graphic shows nothing rather than a
  // guess, and the checkered that asks carries on.
  function getNextHeat(sessionId) {
    const found = nextInSession(sessionId);
    if (!found) return null;
    const { result, next, seats, roundNumber, heatInRound } = found;
    return {
      slot: next.id,
      ...namedBySlot(next),
      roundNumber,
      heatInRound,
      pilots: pilotIdentities(seats.map((s) => Number(s.p))),
      source: result.state.pinned === next.id ? "pinned" : "order",
      // Where each place goes, for a bracket race; null for any other.
      stakes: stakesOf(result.graph, next.group),
    };
  }

  // The next race in a session as race control stages it (docs/design/race-control.md): its
  // slot, names and numbers, the group whose rules it runs by and the node they are set on (its
  // bracket, for a bracket's race), and each seat's pilot with their channel and the seat's place
  // in the line-up, which gives it its timer slot. An empty seat is left out, and the seats after
  // it keep their places. Null whenever nextInSession is.
  function getRaceToStage(sessionId) {
    const found = nextInSession(sessionId);
    if (!found) return null;
    const { result, next, seats, roundNumber, heatInRound } = found;
    const group = result.graph.nodes[next.group];
    // A bracket's races take their rules from the bracket, so its settings are set there.
    const rulesNode = group.parent ? result.graph.nodes[group.parent] : group;
    return {
      slotKey: next.id,
      ...namedBySlot(next),
      roundNumber,
      heatInRound,
      group,
      raceRules: result.raceRules[group.id].rules,
      rulesNode: { id: rulesNode.id, title: rulesNode.title || rulesNode.id },
      seats: seats.map((s, seatIndex) => ({ seatIndex, pilotId: Number(s.p), frequencyMhz: result.channels[next.group][next.li][seatIndex] })).filter((s) => Number.isInteger(s.pilotId) && s.pilotId > 0),
    };
  }

  // The race after `slotKey` in its session, or in one taking turns with it, for the pilots who will ask the race director their
  // channel while `slotKey` runs: the running order worked out again as though `slotKey` were
  // filled, so it follows a pin or a skip as the real order will; after the pinned race, that is
  // the race after the marker. Its slot, names and round, its session where that takes turns, as it may not be this one,
  // whether it can run yet (`waiting`, for one waiting on a result, or a race run only if needed),
  // and each seat's pilot with their channel, or where they will come from (`label`). Null when
  // nothing after it runs in the session. Race control asks on every update, so the answer is kept
  // until something that moves the running order, or gives out other channels, changes.
  let raceAfterKept = null;
  function getRaceAfter(sessionId, slotKey) {
    const session = ctx.store.getSession(sessionId);
    const mark = session && `${orderMark(session.eventId)}|${ctx.store.getEvent(session.eventId).channelsMhz}|${sessionId}|${slotKey}`;
    if (raceAfterKept?.mark === mark) return raceAfterKept.answer;
    let answer = null;
    try {
      answer = session && raceAfter(session, slotKey);
    } catch (error) {
      console.warn("[format] could not work out the race after this one:", error.message);
    }
    raceAfterKept = { mark, answer };
    return answer;
  }

  // getRaceAfter's answer, worked out afresh.
  function raceAfter(session, slotKey) {
    const result = evaluateEventFormat(session.eventId);
    const frame = result && sessionFrame(result.graph, session.id);
    if (!frame) return null;
    const seq = movesMarker(session.eventId, result, slotKey, false) ? Number.MAX_SAFE_INTEGER : null;
    const runs = { ...result.state.runs, [slotKey]: { heatId: null, seq } };
    const order = runningOrder(result.graph, result.ev, { ...result.state, runs });
    const after = order.next || order.blocked;
    if (!after || !activeWith(result.graph, frame.id).includes(after.frame)) return null;
    return {
      slotKey: after.id,
      ...namedBySlot(after),
      sessionId: turnsOf(result.graph, after.frame) ? Number(result.graph.frames.find((f) => f.id === after.frame).sessionId) : null,
      roundNumber: after.round,
      waiting: after !== order.next,
      seats: result.ev.info[after.group].lus[after.li].seats.map((s, seatIndex) => ({
        pilotId: Number(s.p) > 0 ? Number(s.p) : null,
        label: s.label || null,
        frequencyMhz: result.channels[after.group][after.li][seatIndex],
      })),
    };
  }

  // What decides which race is next and its pilots' channels: the saved version, the races in slots
  // and their results, the locks and channels given out, the changes made by hand, and each session's stop, pin and live flag.
  // The race being flown is in no slot yet, so its laps don't change this. Null without a format.
  function orderMark(eventId) {
    const row = get(
      `SELECT (SELECT MAX(version) FROM format_versions WHERE eventId = @eventId) AS version,
              (SELECT COUNT(*) || ':' || IFNULL(MAX(sr.seq), 0) || ':' || IFNULL(SUM(hv.version), 0)
                 FROM slot_races sr LEFT JOIN heat_versions hv ON hv.heatId = sr.heatId WHERE sr.eventId = @eventId) AS slots,
              (SELECT COUNT(*) || ':' || IFNULL(MAX(lockedAt), '') FROM lineup_locks WHERE eventId = @eventId) AS locks,
              (SELECT group_concat(nodeId || '/' || lineupIndex || '/' || pilotId || '/' || frequencyMhz, ',')
                 FROM lineup_channels WHERE eventId = @eventId) AS channels,
              (SELECT group_concat(pilotId || '/' || IFNULL(classId, ''), ',') FROM event_entrants WHERE eventId = @eventId) AS entrants,
              (SELECT group_concat(disciplineId || '/' || pilotId, ',') FROM entrant_disciplines WHERE eventId = @eventId) AS flying,
              (SELECT group_concat(nodeId || '/' || pilotId || '/' || IFNULL(lineupKey, '') || '/' || withdrawn || '/' || IFNULL(seatDealt, ''), ',')
                 FROM hand_changes WHERE eventId = @eventId) AS byHand,
              (SELECT group_concat(id || '/' || IFNULL(stopAfterRound, '') || '/' || IFNULL(stopMode, '') || '/' ||
                      IFNULL(pinnedSlot, '') || '/' || isActive, ',')
                 FROM sessions WHERE eventId = @eventId) AS sessions`,
      { eventId }
    );
    return row.version == null ? null : `${row.version}|${row.slots}|${row.locks}|${row.channels}|${row.entrants}|${row.flying}|${row.byHand}|${row.sessions}`;
  }

  // The slot the race running in a session frame is taken to be: the race the running order
  // says is next there, else the one it waits on, else the last one that ran, else the first.
  function liveSlotOf(result, frame) {
    const own = (sl) => (sl && sl.frame === frame.id ? sl : null);
    const inFrame = result.order.slots.filter((sl) => sl.frame === frame.id);
    const lastRan = inFrame
      .filter((sl) => sl.state === "done" && result.state.runs[sl.id].seq != null)
      .sort((a, b) => result.state.runs[b.id].seq - result.state.runs[a.id].seq)[0];
    return own(result.order.next) || own(result.order.blocked) || lastRan || inFrame[0] || null;
  }

  // The slot of the race on the feed (`liveRace`, raceIngest's liveRaceOf) in `session`: its
  // `slotKey` when it has one (race control's race, and the mock's, each the race it staged),
  // else the slot its checkered will fill (feedRaceSlot), so a race run out of turn or flown again
  // is scored and ranked as itself while it runs. Null with no race on the feed, or no pilots on
  // it yet.
  function liveRaceSlot(result, session, liveRace) {
    if (!liveRace) return null;
    if (liveRace.slotKey) return result.order.slots.find((sl) => sl.id === liveRace.slotKey) || null;
    if (!liveRace.pilotIds.length) return null;
    return feedRaceSlot(session.eventId, result, { ...liveRace, sessionId: liveRace.sessionId ?? session.id }, liveRace.pilotIds);
  }

  // What the overlays' boards are built from (services/boards.js): the format with its scored
  // races, the slot a race running now would fill, the group the live board shows, and the
  // slot of the movement heat when it counts in one. `liveRace` is the race on the feed, whose
  // slot is the one running (liveRaceSlot); `raceSlot` is that slot alone, without the next race
  // `liveSlot` falls back to, for the feed to say which race is on it. Null for an event without a format, and for one
  // that can't be evaluated, which is reported once rather than stopping the feed. Built on
  // every feed tick; a few milliseconds once the races are scored.
  let boardFault = null;
  function getBoardInputs({ eventId = null, sessionId = null, movementHeatId = null, liveRace = null } = {}) {
    const resolvedEventId = ctx.store.resolveEventId(eventId);
    let result = null;
    try {
      result = resolvedEventId ? evaluateEventFormat(resolvedEventId) : null;
    } catch (error) {
      if (error.message !== boardFault) console.warn("[format] could not build the boards:", error.message);
      boardFault = error.message;
    }
    if (!result) return null;
    const session = sessionId ? ctx.store.getSession(sessionId) : ctx.store.getActiveSession(resolvedEventId);
    const frame = session && session.eventId === resolvedEventId ? sessionFrame(result.graph, session.id) : null;
    const placed = frame ? liveRaceSlot(result, session, liveRace) : null;
    const next = placed || (frame && result.order.next && result.order.next.frame === frame.id ? result.order.next : null);
    const shown = placed || (frame ? liveSlotOf(result, frame) : null);
    const movementSlot = Object.keys(result.state.runs).find((key) => result.state.runs[key].heatId === movementHeatId) || null;
    const movementSlotted =
      movementHeatId != null && Boolean(get("SELECT 1 AS n FROM slot_races WHERE heatId = @heatId", { heatId: movementHeatId }));
    const formats = {};
    Object.values(result.graph.nodes)
      .filter((n) => n.type === "rankingGroup")
      .forEach((n) => {
        formats[n.id] = ctx.store.resolveGroupFormat(resolvedEventId, n);
      });
    // A Pooled ranking is scored as the groups it pools are.
    Object.values(result.graph.nodes)
      .filter((n) => n.type === "pooled")
      .forEach((n) => {
        const [first] = pooledSources(result.graph.nodes, n);
        if (first) formats[n.id] = formats[first];
      });
    return {
      graph: result.graph,
      state: result.state,
      // The running order, for a board to name the last race it counts.
      slots: result.order.slots,
      liveSlot: next ? { id: next.id, group: next.group } : null,
      raceSlot: placed ? placed.id : null,
      liveGroupId: shown ? shown.group : null,
      liveLineup: shown ? shown.li : null,
      movementSlot,
      // The movement heat is the race running now, else the last to finish; once it is in a slot,
      // the race on the feed is already there, counting or not, and must not be added again live.
      liveRaceSlotted: movementSlotted,
      formats,
      // The entrants as the overlays' cards read them, for a bracket naming pilots who have
      // not raced yet and so are not on the event roster.
      pilots: pilotIdentities(result.state.entered.pilotIds),
      // The entrants' teams, for team standings.
      teams: teamIdentities([...new Set(Object.values(result.state.teamOf))]),
    };
  }

  // What scores the race running in a session: `group`, the group of the slot of the race on
  // the feed (`liveRace`, liveRaceSlot), else of `liveSlotOf`; null when the event has no format
  // (`hasFormat` false), the format doesn't run the session, or the format can't be evaluated
  // (`fault`, its message). Without a group the race gets the default rules. Asked on every feed
  // tick, so the answer is kept until the race on the feed or something that moves the running
  // order changes; the laps of the race in progress don't.
  const liveAnswers = new Map();
  function liveScoring(session, liveRace = null) {
    const order = orderMark(session.eventId);
    if (order == null) return { hasFormat: false, group: null, fault: null };
    const { slotKey, id, label, roundNumber, heatInRound, pilotIds = [] } = liveRace || {};
    const mark = `${order}|${JSON.stringify([slotKey, id, label, roundNumber, heatInRound, pilotIds.map(String).sort()])}`;
    const kept = liveAnswers.get(session.id);
    if (kept && kept.mark === mark) return kept.answer;
    const answer = { hasFormat: true, group: null, fault: null };
    try {
      const result = evaluateEventFormat(session.eventId);
      const frame = sessionFrame(result.graph, session.id);
      const slot = frame ? liveRaceSlot(result, session, liveRace) || liveSlotOf(result, frame) : null;
      answer.group = slot ? result.graph.nodes[slot.group] : null;
    } catch (error) {
      console.warn("[format] could not work out the live race's rules:", error.message);
      answer.fault = error.message;
    }
    liveAnswers.set(session.id, { mark, answer });
    return answer;
  }

  // The rules a race is ranked by: its slot's group's. Null for a race in no slot, which has no
  // ranking -- it is its pilots and their times, ranked by whichever slot's rules it is moved into
  // (docs/design/format-graph.md). Not the session's next slot's: they aren't this race's.
  function resolveHeatFormat(heat) {
    const slot = get("SELECT slotKey FROM slot_races WHERE heatId = @heatId", { heatId: heat.id });
    const format = slot ? getFormat(heat.eventId) : null;
    const group = format && format.graph.nodes[slot.slotKey.split(":")[0]];
    return group && group.type === "rankingGroup" ? ctx.store.resolveGroupFormat(heat.eventId, group) : null;
  }

  // Whether any race of the event's format is judged (advisory or judged). Judging is set on
  // the format's groups, so an event without a format has none.
  function eventUsesJudging(eventId) {
    const format = eventId ? getFormat(eventId) : null;
    return Object.values(format?.graph.nodes || {}).some((n) => n.type === "rankingGroup" && n.judging);
  }

  return {
    eventUsesJudging,
    getFormat,
    getFormatVersion: versions.at,
    listFormatVersions: versions.list,
    saveFormatVersion,
    sessionsOfVersions,
    listEventFormats,
    keepFormatSavedAs,
    moveFormatNodes: versions.moveNodes,
    rewriteFormat: versions.rewrite,
    renameFormatClasses,
    listSlots,
    fillSlot,
    pickCountingRace,
    countingRaceOf,
    slotNames,
    requireFormatSlot,
    slotSessions,
    nameRaces,
    nameOfRace,
    takeOutOfSlot,
    typeInRace,
    dismissCheck,
    listUnslottedRaces,
    listNotRaces,
    markNotARace,
    racePlaces,
    orderForMoving,
    orderReaching,
    placementsOf,
    placeRaces,
    tryOut,
    seqForPlacing,
    listLineupLocks,
    seatsToLock,
    giveChannels,
    channelsGivenIn,
    lockLineup,
    lockAtStart,
    markLineupRaced,
    unmarkLineupRaced,
    unlockLineup,
    setLockedPilots,
    shiftLineupLocks,
    pruneLineupLocks,
    forgetLineups,
    hasLineupChanges,
    keepLineup,
    setSessionStop,
    setSessionPin,
    pilotIdentities,
    teamIdentities,
    evaluateEventFormat,
    slotForFeedRace,
    activeSessionIds,
    sessionWhoseTurn,
    sessionForFeedRace,
    fillRaceSlot,
    getNextHeat,
    getRaceToStage,
    getRaceAfter,
    liveScoring,
    getBoardInputs,
    resolveHeatFormat,
  };
};
