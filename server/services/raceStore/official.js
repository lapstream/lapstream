const { toSafeNumber } = require("./utils");

// Saved results: what an operator typed in by hand for a slot of the format. They belong to the SLOT, not to the race filling it
// (migration 65; docs/design/results-on-slots.md): a race keeps only the feed's record in
// `laps`/`results`, which nothing here ever writes. The read side scores a slot from its current
// saved result when it has one, and from its race's feed record otherwise, through the
// `v_slot_laps`/`v_slot_results` views (migration 66).
//
// Every save is a version (migration 44): typed in, or a switch back to the timing feed. A
// slot's current result is its newest version. Nothing is overwritten, so any edit or switch is
// undone by restoring the version before it.
//
// A slot is `{ eventId, slotKey }`.
const SOURCES = new Set(["manual", "feed"]);

const round3 = (n) => (Number.isFinite(n) ? Math.round(n * 1000) / 1000 : null);
const toMs = (seconds) => (Number.isFinite(seconds) ? Math.round(seconds * 1000) : null);

// What a result says about each pilot, for comparing two results: keyed by pilot (or, for a
// row matched to nobody, by name), the lap count, each timed lap's time in ms, and whether they
// started. Entries are in `saveResultVersion`'s shape; `nameOf` names a pilot id.
function resultState(entries, nameOf) {
  const state = new Map();
  entries.forEach((entry) => {
    const pilotId = toSafeNumber(entry.pilotId, null);
    const key = pilotId ? `p${pilotId}` : `n${entry.driverName || "?"}`;
    if (state.has(key)) return;
    const laps = entry.laps || [];
    state.set(key, {
      name: pilotId ? nameOf(pilotId) : entry.driverName || "?",
      count: toSafeNumber(entry.scoredLaps, null) ?? laps.length,
      didNotStart: Boolean(entry.didNotStart),
      timed: new Map(
        laps.map((lap, idx) => [lap.lapNumber ?? idx + 1, toMs(lap.lapTime)]).filter(([, ms]) => ms !== null)
      ),
    });
  });
  return state;
}

// What changed between two results, pilot by pilot, as `{ name, kind, ... }`:
//   `added` / `removed`  a pilot in only one of them (`count`: their laps)
//   `lap`               a timed lap retimed, added (`fromMs` null) or removed (`toMs` null)
//   `count`             the lap count moved by more than the timed laps explain: a lap
//                       credited with no time, or taken away
//   `dns`               marked as not starting (`didNotStart`), or no longer
function diffResults(before, after) {
  const changes = [];
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const was = before.get(key);
    const now = after.get(key);
    if (!was || !now) {
      changes.push(was ? { name: was.name, kind: "removed", count: was.count } : { name: now.name, kind: "added", count: now.count });
      continue;
    }
    const lapNumbers = [...new Set([...was.timed.keys(), ...now.timed.keys()])].sort((a, b) => a - b);
    lapNumbers.forEach((lapNumber) => {
      const fromMs = was.timed.get(lapNumber) ?? null;
      const toMsValue = now.timed.get(lapNumber) ?? null;
      if (fromMs !== toMsValue) changes.push({ name: now.name, kind: "lap", lapNumber, fromMs, toMs: toMsValue });
    });
    if (now.count - was.count !== now.timed.size - was.timed.size) {
      changes.push({ name: now.name, kind: "count", from: was.count, to: now.count });
    }
    if (now.didNotStart !== was.didNotStart) changes.push({ name: now.name, kind: "dns", didNotStart: now.didNotStart });
  }
  return changes;
}

module.exports = (ctx) => {
  const { run, get, query, transaction } = ctx.db;

  const pilotName = (pilotId) => {
    const pilot = get("SELECT name, nickname FROM pilots WHERE id = @id", { id: pilotId });
    return pilot ? pilot.nickname || pilot.name : `Pilot ${pilotId}`;
  };

  // `{ eventId, slotKey }` from anything carrying them, checked.
  function slotRef(slot) {
    const eventId = toSafeNumber(slot?.eventId, null);
    const slotKey = slot?.slotKey ? String(slot.slotKey) : null;
    if (!eventId || !slotKey) throw new Error("A result belongs to a race of the format, and none was given");
    return { eventId, slotKey };
  }

  // The race filling a slot, whose feed record the slot falls back on; null when none does.
  function raceOf(slot) {
    return get("SELECT heatId FROM slots WHERE eventId = @eventId AND slotKey = @slotKey", slotRef(slot))?.heatId ?? null;
  }

  // The slot's newest version of its result, or null when it has only ever been scored from
  // the timing feed.
  function currentVersion(slot) {
    return get("SELECT * FROM v_current_versions WHERE eventId = @eventId AND slotKey = @slotKey", slotRef(slot)) || null;
  }

  // Writes one version's rows. A pilot listed twice keeps the first row; the second is stored
  // unlinked so it shows up rather than double-scoring anybody. A pilot who did not start flew
  // no laps.
  function writeRows(versionId, entries) {
    const linked = new Set();
    let matched = 0;
    const unmatched = [];

    entries.forEach((entry, idx) => {
      let pilotId = toSafeNumber(entry.pilotId, null);
      if (pilotId && !get("SELECT id FROM pilots WHERE id = @id", { id: pilotId })) pilotId = null;
      if (pilotId && linked.has(pilotId)) pilotId = null;
      if (pilotId) {
        linked.add(pilotId);
        matched += 1;
      } else {
        unmatched.push(entry.driverName || `Row ${idx + 1}`);
      }

      const laps = (entry.laps || []).map((lap, lapIdx) => ({
        lapNumber: toSafeNumber(lap.lapNumber, null) ?? lapIdx + 1,
        lapTime: round3(toSafeNumber(lap.lapTime, null)),
      }));
      if (entry.didNotStart && laps.length) throw new Error(`Row ${idx + 1} did not start, so it has no laps`);
      const timed = laps.filter((lap) => Number.isFinite(lap.lapTime));
      const totalTime =
        round3(toSafeNumber(entry.totalTime, null)) ??
        (timed.length ? round3(timed.reduce((sum, lap) => sum + lap.lapTime, 0)) : null);
      const bestLap =
        round3(toSafeNumber(entry.bestLap, null)) ??
        (timed.length ? Math.min(...timed.map((lap) => lap.lapTime)) : null);

      const inserted = run(
        `
          INSERT INTO official_results
            (versionId, pilotId, driverName, carNumber, position, scoredLaps, totalTime, bestLap, didNotStart)
          VALUES
            (@versionId, @pilotId, @driverName, @carNumber, @position, @scoredLaps, @totalTime, @bestLap, @didNotStart)
        `,
        {
          versionId,
          pilotId,
          driverName: entry.driverName || null,
          carNumber: entry.carNumber != null ? String(entry.carNumber) : null,
          position: toSafeNumber(entry.position, null),
          scoredLaps: toSafeNumber(entry.scoredLaps, null) ?? laps.length,
          totalTime,
          bestLap,
          didNotStart: entry.didNotStart ? 1 : 0,
        }
      );
      laps.forEach((lap) => {
        run(
          `
            INSERT INTO official_laps (resultId, lapNumber, lapTime)
            VALUES (@resultId, @lapNumber, @lapTime)
          `,
          { resultId: inserted.lastInsertRowid, ...lap }
        );
      });
    });

    return { matched, unmatched };
  }

  // Saves a new version of a slot's result, which becomes its current one. `entries` are
  //   { pilotId?, driverName?, carNumber?, position?, scoredLaps?, totalTime?, bestLap?,
  //     didNotStart?, laps: [{ lapNumber?, lapTime }] }
  // with times in SECONDS; a lap with no time is a credited lap, which counts but is not
  // timed. `manual` needs at least one entry; `feed` has none and puts the slot
  // back on its race's feed record. `restoredFrom` is the version a restore copies.
  const saveResultVersion = transaction(
    (slot, { source, entries = [], restoredFrom = null } = {}) => {
      const { eventId, slotKey } = slotRef(slot);
      if (!ctx.store.getEvent(eventId)) throw new Error("Event not found");
      if (!SOURCES.has(source)) throw new Error(`Unknown result source "${source}"`);
      if (source === "feed" && entries.length) throw new Error("A switch to the timing feed carries no results");
      if (source !== "feed" && !entries.length) throw new Error("A result needs at least one pilot");

      const versionId = run(
        `
          INSERT INTO result_versions (eventId, slotKey, source, restoredFrom)
          VALUES (@eventId, @slotKey, @source, @restoredFrom)
        `,
        {
          eventId,
          slotKey,
          source,
          restoredFrom: toSafeNumber(restoredFrom, null),
        }
      ).lastInsertRowid;
      const written = source === "feed" ? { matched: 0, unmatched: [] } : writeRows(versionId, entries);
      return { eventId, slotKey, versionId, ...written };
    }
  );

  // Puts a slot back on its race's feed record. What it was scored from stays in its history.
  // Refused for a slot filled by a typed-in result alone: with no race there is no feed record, and the
  // switch would quietly empty it.
  function useTimingFeed(slot) {
    if (!raceOf(slot)) throw new Error("The timing feed has no record of this race");
    const current = currentVersion(slot);
    if (!current || current.source === "feed") throw new Error("This race is already scored from the timing feed");
    return saveResultVersion(slot, { source: "feed" });
  }

  // One version's rows, in `saveResultVersion`'s entry shape.
  function versionEntries(versionId) {
    return query(
      `
        SELECT id, pilotId, driverName, carNumber, position, scoredLaps, totalTime, bestLap, didNotStart
          FROM official_results WHERE versionId = @versionId ORDER BY id
      `,
      { versionId }
    ).map(({ id, ...row }) => ({
      ...row,
      laps: query("SELECT lapNumber, lapTime FROM official_laps WHERE resultId = @id ORDER BY lapNumber", { id }),
    }));
  }

  // Saves an earlier version again: it becomes current, and the history keeps both.
  const restoreResultVersion = transaction((slot, versionId) => {
    const version = get(
      "SELECT * FROM result_versions WHERE id = @versionId AND eventId = @eventId AND slotKey = @slotKey",
      { versionId: Number(versionId), ...slotRef(slot) }
    );
    if (!version) throw new Error("No such version of this race's result");
    if (version.source === "feed") return useTimingFeed(slot);
    if (version.id === currentVersion(slot)?.id) throw new Error("That version is already the current one");
    return saveResultVersion(slot, {
      source: version.source,
      entries: versionEntries(version.id),
      restoredFrom: version.id,
    });
  });

  // The live capture as entries, as the scoring reads it: the laps the feed listed, then an
  // untimed credited lap for each one its scored count has beyond them, with the pilot's
  // position and the feed's own did-not-start flag.
  function feedEntries(heatId) {
    const byPilot = new Map();
    const entryOf = (pilotId) => {
      if (!byPilot.has(pilotId)) byPilot.set(pilotId, { pilotId, position: null, didNotStart: false, laps: [] });
      return byPilot.get(pilotId);
    };
    const scored = new Map();
    query("SELECT pilotId, scoredLaps, feedPosition, didNotStart FROM results WHERE heatId = @heatId", { heatId }).forEach(
      (row) => {
        Object.assign(entryOf(row.pilotId), { position: row.feedPosition, didNotStart: Boolean(row.didNotStart) });
        scored.set(row.pilotId, row.scoredLaps || 0);
      }
    );
    query("SELECT pilotId, lapNumber, lapTime FROM laps WHERE heatId = @heatId ORDER BY lapNumber", { heatId }).forEach(
      (lap) => entryOf(lap.pilotId).laps.push({ lapNumber: lap.lapNumber, lapTime: lap.lapTime })
    );
    byPilot.forEach((entry) => {
      for (let n = entry.laps.length; n < (scored.get(entry.pilotId) || 0); n += 1) {
        entry.laps.push({ lapNumber: n + 1, lapTime: null });
      }
    });
    return [...byPilot.values()];
  }

  // What a slot is scored from now, as entries: its current saved version's, else its race's
  // feed record (none without a race). The copy a hand change starts from.
  function countingEntries(slot) {
    const current = currentVersion(slot);
    if (current && current.source !== "feed") return versionEntries(current.id);
    const heatId = raceOf(slot);
    return heatId ? feedEntries(heatId) : [];
  }

  // Marks a pilot as not starting the race, or not, as a new version of the slot's result: a
  // copy of what it is scored from now, with that one change. A pilot who flew a lap started.
  const setDidNotStart = transaction((slot, pilotId, didNotStart) => {
    const entries = countingEntries(slot);
    const entry = entries.find((e) => Number(e.pilotId) === Number(pilotId));
    if (!entry) throw new Error("That pilot isn't in this race");
    if (Boolean(entry.didNotStart) === Boolean(didNotStart)) {
      throw new Error(didNotStart ? "That pilot is already marked as not starting" : "That pilot isn't marked as not starting");
    }
    if (didNotStart && entry.laps.length) throw new Error("That pilot flew a lap in this race, so they started");
    entry.didNotStart = Boolean(didNotStart);
    return saveResultVersion(slot, { source: "manual", entries });
  });

  // A version's result as compared in the history: a switch to the feed compares as the
  // feed record of race `heatId` (nothing without one).
  const stateOf = (heatId, version) =>
    resultState(version.source === "feed" ? (heatId ? feedEntries(heatId) : []) : versionEntries(version.id), pilotName);

  // The timing feed's own entry in a history: what the race was scored from before any
  // version, with the laps the feed changed while it ran (`feed_lap_changes`).
  function feedHistoryEntry(heat, { current, restorable }) {
    const changes = query(
      `
        SELECT f.pilotId, f.lapNumber, f.fromMs, f.toMs, f.changedAt
          FROM feed_lap_changes f WHERE f.heatId = @id ORDER BY f.id
      `,
      { id: heat.id }
    ).map((change) => ({ name: pilotName(change.pilotId), kind: "lap", ...change }));
    return { versionId: null, source: "feed", finishedAt: heat.finishedAt || null, current, restorable, changes };
  }

  // A race's history when it fills no slot: only the feed's record, which counts nowhere.
  function getFeedHistory(heatId) {
    const heat = ctx.store.getHeat(Number(heatId));
    return heat ? [feedHistoryEntry(heat, { current: true, restorable: false })] : [];
  }

  // Everything that changed a slot's result, newest first, for the Program page. One entry
  // per version, saying what it changed from the result before it, then the timing feed's
  // record of the race filling the slot. `restorable` is false on the current entry and, while
  // the slot is on the feed, on every feed entry.
  function getResultHistory(slot) {
    const ref = slotRef(slot);
    const heatId = raceOf(ref);
    const heat = heatId ? ctx.store.getHeat(heatId) : null;
    const versions = query("SELECT * FROM result_versions WHERE eventId = @eventId AND slotKey = @slotKey ORDER BY id", ref);
    const onFeed = !versions.length || versions.at(-1).source === "feed";
    const versionById = new Map(versions.map((v) => [v.id, v]));

    let before = resultState(heatId ? feedEntries(heatId) : [], pilotName);
    const entries = versions.map((version, idx) => {
      const after = stateOf(heatId, version);
      const changes = diffResults(before, after);
      before = after;
      const current = idx === versions.length - 1;
      const restored = versionById.get(version.restoredFrom);
      return {
        versionId: version.id,
        source: version.source,
        savedAt: version.savedAt,
        restoredFrom: restored ? { source: restored.source, savedAt: restored.savedAt } : null,
        current,
        restorable: !current && !(version.source === "feed" && onFeed),
        changes,
      };
    });

    const feed = heat ? [feedHistoryEntry(heat, { current: !versions.length, restorable: !onFeed })] : [];
    return [...entries.reverse(), ...feed];
  }

  // Where a slot's current saved result came from, plus every row that is not linked to a
  // pilot (and therefore not scoring). Null when the slot is scored from the timing feed.
  function getOfficialSummary(slot) {
    const version = currentVersion(slot);
    if (!version || version.source === "feed") return null;
    const rows = query(
      `
        SELECT id, pilotId, driverName, carNumber, position, scoredLaps, totalTime
          FROM official_results WHERE versionId = @versionId
         ORDER BY COALESCE(position, 999), id
      `,
      { versionId: version.id }
    );
    const lapsFor = (resultId) =>
      query("SELECT lapNumber, lapTime FROM official_laps WHERE resultId = @resultId ORDER BY lapNumber", {
        resultId,
      }).map((lap) => ({ lapNumber: lap.lapNumber, lapTimeMs: toMs(lap.lapTime) }));
    return {
      versionId: version.id,
      source: version.source,
      // When it was saved here, typed in or restored.
      savedAt: version.savedAt,
      rows: rows.length,
      unmatched: rows
        .filter((row) => !row.pilotId)
        .map((row) => ({
          driverName: row.driverName,
          carNumber: row.carNumber,
          position: row.position,
          scoredLaps: row.scoredLaps,
          totalTimeMs: toMs(row.totalTime),
          lapList: lapsFor(row.id),
        })),
    };
  }

  // Re-resolve unlinked official rows against the roster -- after an alias is added, a
  // callsign that matched nobody may now match somebody. Every version is relinked, so the
  // history names the pilot too. Only fills blanks; never moves a row that is already linked.
  const relinkOfficialResults = transaction((eventId = null) => {
    const resolvedEventId = ctx.store.resolveEventId(eventId);
    if (!resolvedEventId) return { linked: 0 };
    const rows = query(
      `
        SELECT o.id, o.versionId, o.driverName, o.carNumber FROM official_results o
          JOIN result_versions v ON v.id = o.versionId
         WHERE v.eventId = @eventId AND o.pilotId IS NULL AND o.driverName IS NOT NULL
      `,
      { eventId: resolvedEventId }
    );
    let linked = 0;
    rows.forEach((row) => {
      const pilotId = ctx.store.matchPilot(resolvedEventId, { callsign: row.driverName, number: row.carNumber })?.pilot?.id;
      if (!pilotId) return;
      const taken = get("SELECT 1 FROM official_results WHERE versionId = @versionId AND pilotId = @pilotId", {
        versionId: row.versionId,
        pilotId,
      });
      if (taken) return;
      run("UPDATE official_results SET pilotId = @pilotId WHERE id = @id", { id: row.id, pilotId });
      linked += 1;
    });
    return { linked };
  });

  // The slot a race fills, as `{ eventId, slotKey }`, or null when it fills none: the slot its
  // saved results belong to.
  function slotOfHeat(heatId) {
    return get("SELECT eventId, slotKey FROM slots WHERE heatId = @heatId", { heatId: Number(heatId) }) || null;
  }

  return {
    currentVersion,
    saveResultVersion,
    useTimingFeed,
    restoreResultVersion,
    countingEntries,
    setDidNotStart,
    getResultHistory,
    getFeedHistory,
    getOfficialSummary,
    relinkOfficialResults,
    slotOfHeat,
  };
};
