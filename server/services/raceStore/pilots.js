const { normalizeToken } = require("./utils");

// A pilot as the routes give one: their team's colour and name from the team where they have one.
const PILOT_SELECT = `
  SELECT
    p.id,
    p.name,
    p.code,
    COALESCE(t.color, p.teamColor) as teamColor,
    COALESCE(t.name, p.teamName) as teamName,
    p.nickname,
    p.spokenName,
    p.teamId,
    t.logoExt
  FROM pilots p
  LEFT JOIN teams t ON t.id = p.teamId
`;

// "Say it as": how the commentary voice says a pilot's name, or null to say it as written.
const spokenNameOf = (value) => (value || "").trim() || null;

module.exports = (ctx) => {
  const { transaction, run, get, query } = ctx.db;

  function listPilots() {
    return query(`${PILOT_SELECT} ORDER BY p.name ASC`);
  }

  function getPilot(id) {
    return get(`${PILOT_SELECT} WHERE p.id = @id`, { id });
  }

  function getPilotByCode(code) {
    if (!code) return null;
    return get(`${PILOT_SELECT} WHERE LOWER(p.code) = LOWER(@code)`, { code });
  }

  function getPilotByNickname(nickname) {
    if (!nickname) return null;
    const normalizedNickname = normalizeToken(nickname);
    if (!normalizedNickname) return null;
    const candidates = query(
      `
        SELECT id, nickname
        FROM pilots
        WHERE nickname IS NOT NULL AND TRIM(nickname) != ''
      `
    );
    const match = candidates.find((row) => normalizeToken(row.nickname) === normalizedNickname);
    return match?.id ? getPilot(match.id) : null;
  }

  function listPilotAliases(eventId = null, needsReview = null, pilotId = null) {
    const params = {};
    const where = [];
    if (eventId) {
      where.push("a.eventId = @eventId");
      params.eventId = Number(eventId);
    }
    if (needsReview !== null) {
      where.push("a.needsReview = @needsReview");
      params.needsReview = needsReview ? 1 : 0;
    }
    if (pilotId) {
      where.push("a.pilotId = @pilotId");
      params.pilotId = Number(pilotId);
    }
    const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";

    return query(
      `
        SELECT
          a.*,
          p.name as pilotName,
          p.code as pilotCode,
          e.name as eventName
        FROM pilot_aliases a
        LEFT JOIN pilots p ON p.id = a.pilotId
        LEFT JOIN events e ON e.id = a.eventId
        ${clause}
        ORDER BY a.updatedAt DESC, a.createdAt DESC
      `,
      params
    );
  }

  function updatePilotAlias(id, payload = {}) {
    const allowed = ["pilotId", "needsReview", "matchedBy", "confidence"];
    const sets = [];
    const params = { id };
    allowed.forEach((key) => {
      if (payload[key] !== undefined) {
        sets.push(`${key} = @${key}`);
        params[key] = key === "needsReview" ? (payload[key] ? 1 : 0) : payload[key];
      }
    });
    if (!sets.length) return get("SELECT * FROM pilot_aliases WHERE id = @id", { id });
    sets.push("updatedAt = (strftime('%Y-%m-%dT%H:%M:%fZ','now'))");
    run(`UPDATE pilot_aliases SET ${sets.join(", ")} WHERE id = @id`, params);
    return get("SELECT * FROM pilot_aliases WHERE id = @id", { id });
  }

  function recordAlias(eventId, pilotId = null, driverData = {}, matchInfo = {}) {
    const rawName = driverData.rawName || null;
    const rawNickname = driverData.rawNickname || null;
    const rawCode = driverData.rawCode || null;
    const sourcePilotId = driverData.sourcePilotId || null;
    const normalizedName = normalizeToken(rawName);
    const normalizedNickname = normalizeToken(rawNickname);
    const normalizedCode = normalizeToken(rawCode);
    const confidence = matchInfo.confidence ?? 0;
    const matchedBy = matchInfo.matchedBy || "unknown";
    const needsReview = matchInfo.needsReview ? 1 : 0;

    const existing = normalizedNickname
      ? get(
          `
          SELECT id, pilotId as existingPilotId, needsReview as existingNeedsReview, matchedBy as existingMatchedBy, confidence as existingConfidence
          FROM pilot_aliases
          WHERE normalizedNickname = @normalizedNickname
          ORDER BY updatedAt DESC, createdAt DESC
          LIMIT 1
        `,
          { normalizedNickname }
        )
      : null;

    if (existing?.id) {
      const resolved = existing.existingNeedsReview === 0 || existing.existingMatchedBy === "manual";
      const nextPilotId = pilotId ?? existing.existingPilotId ?? null;
      const nextNeedsReview = resolved ? 0 : needsReview;
      const nextMatchedBy = resolved ? existing.existingMatchedBy || matchedBy : matchedBy;
      const nextConfidence = resolved ? Math.max(existing.existingConfidence ?? 0, confidence) : confidence;

      run(
        `
          UPDATE pilot_aliases
          SET pilotId = @pilotId,
            rawName = @rawName,
            rawNickname = @rawNickname,
            rawCode = @rawCode,
            normalizedName = @normalizedName,
            normalizedNickname = @normalizedNickname,
            normalizedCode = @normalizedCode,
            confidence = @confidence,
            matchedBy = @matchedBy,
            needsReview = @needsReview,
            updatedAt = (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
          WHERE id = @id
        `,
        {
          id: existing.id,
          pilotId: nextPilotId,
          rawName,
          rawNickname,
          rawCode,
          normalizedName,
          normalizedNickname,
          normalizedCode,
          confidence: nextConfidence,
          matchedBy: nextMatchedBy,
          needsReview: nextNeedsReview,
        }
      );
      return existing.id;
    }

    const res = run(
      `
        INSERT INTO pilot_aliases (
          eventId, pilotId, sourcePilotId,
          rawName, rawNickname, rawCode,
          normalizedName, normalizedNickname, normalizedCode,
          confidence, matchedBy, needsReview
        )
        VALUES (
          @eventId, @pilotId, @sourcePilotId,
          @rawName, @rawNickname, @rawCode,
          @normalizedName, @normalizedNickname, @normalizedCode,
          @confidence, @matchedBy, @needsReview
        )
      `,
      {
        eventId: eventId || null,
        pilotId,
        sourcePilotId,
        rawName,
        rawNickname,
        rawCode,
        normalizedName,
        normalizedNickname,
        normalizedCode,
        confidence,
        matchedBy,
        needsReview,
      }
    );
    return res?.lastInsertRowid || null;
  }

  // Clears the aliases waiting on review for a nickname a pilot now has: the feed matches that
  // pilot directly from here on (matchPilot), so nothing would ever resolve them.
  function clearSettledAliases(nickname) {
    const normalizedNickname = normalizeToken(nickname);
    if (normalizedNickname) run("DELETE FROM pilot_aliases WHERE needsReview = 1 AND normalizedNickname = @normalizedNickname", { normalizedNickname });
  }

  function updatePilot(id, payload) {
    if (payload?.code !== undefined) assertCodeAvailable(payload.code, Number(id));
    const allowed = ["name", "nickname", "code"];
    const sets = [];
    const params = { id };

    allowed.forEach((key) => {
      if (payload[key] !== undefined) {
        sets.push(`${key} = @${key}`);
        params[key] = key === "name" || key === "nickname" || key === "code" ? (payload[key] || "").trim() : payload[key];
      }
    });

    if (payload.spokenName !== undefined) {
      sets.push("spokenName = @spokenName");
      params.spokenName = spokenNameOf(payload.spokenName);
    }

    if (payload.teamId !== undefined) {
      const teamId = payload.teamId ? Number(payload.teamId) : null;
      const team = teamId ? ctx.store.getTeam(teamId) : null;
      sets.push("teamId = @teamId");
      sets.push("teamName = @teamName");
      sets.push("teamColor = @teamColor");
      params.teamId = team?.id || null;
      params.teamName = team?.name || null;
      params.teamColor = team?.color || null;
    }

    if (!sets.length) return null;

    run(
      `UPDATE pilots SET ${sets.join(", ")} WHERE id = @id`,
      params
    );
    clearSettledAliases(payload.nickname);

    return getPilot(id);
  }

  // The pilot a timing system's entrant is: `{ callsign, number, ref }`, as a race frame's
  // entrant carries them (typed-in results give the first two). By
  // callsign, then by an alias someone settled by hand; `driverData` is what an alias records.
  function matchPilot(eventId, entrant) {
    const rawNickname = entrant?.callsign || null;
    const rawCode = entrant?.number ? String(entrant.number) : null;
    const normalizedNickname = normalizeToken(rawNickname);
    const sourcePilotId = entrant?.ref != null ? Number(entrant.ref) : null;

    if (normalizedNickname) {
      const pilot = getPilotByNickname(rawNickname);
      if (pilot?.id) {
        return {
          pilot,
          confidence: 1,
          matchedBy: "nickname",
          driverData: { rawName: null, rawNickname, rawCode, sourcePilotId },
        };
      }

      const alias = get(
        `
          SELECT pilotId FROM pilot_aliases
          WHERE normalizedNickname = @normalizedNickname
            AND needsReview = 0
            AND matchedBy = 'manual'
          ORDER BY updatedAt DESC, createdAt DESC
          LIMIT 1
        `,
        { normalizedNickname }
      );
      if (alias?.pilotId) {
        return {
          pilot: getPilot(alias.pilotId),
          confidence: 1,
          matchedBy: "nickname-alias",
          driverData: { rawName: null, rawNickname, rawCode, sourcePilotId },
        };
      }
    }

    return {
      pilot: null,
      confidence: 0,
      matchedBy: "new",
      driverData: { rawName: null, rawNickname, rawCode, sourcePilotId },
    };
  }

  // The pilot an entrant is, recording the alias that matched it, or a needs-review alias when
  // nobody does. Never creates a pilot.
  function ensurePilot(eventId, entrant) {
    const match = matchPilot(eventId, entrant);
    if (!match.driverData?.rawNickname) {
      return null;
    }
    if (match.pilot) {
      if (match.matchedBy !== "nickname") {
        recordAlias(eventId, match.pilot.id, match.driverData, {
          confidence: match.confidence,
          matchedBy: match.matchedBy,
          needsReview: false,
        });
      }
      return match.pilot;
    }

    recordAlias(eventId, null, match.driverData, {
      confidence: 0,
      matchedBy: "unmatched",
      needsReview: true,
    });
    return null;
  }

  // A race frame's entrants matched to our pilots, as a map from the source's id to the pilot;
  // null with no event to match in.
  function syncLivePilots(frame, eventId = null) {
    if (!Array.isArray(frame?.entrants)) return null;

    let resolvedEventId = ctx.store.resolveEventId(eventId);
    if (!resolvedEventId) {
      const active = ctx.store.ensureActiveEvent();
      resolvedEventId = active?.id || null;
    }
    if (!resolvedEventId) return null;

    const pilotMap = new Map();
    frame.entrants.forEach((entrant) => {
      const pilot = ensurePilot(resolvedEventId, entrant);
      if (pilot?.id && entrant.ref != null) pilotMap.set(Number(entrant.ref), pilot);
    });

    return pilotMap;
  }

  // Short codes identify pilots on the overlays, most importantly on the live track
  // graphic where a duplicate label would point at two people. Compared case-insensitively
  // and ignoring surrounding space, matching the unique index in db.js migration 16 --
  // this exists so the failure is a readable message rather than a raw constraint error.
  function assertCodeAvailable(code, excludePilotId = null) {
    const trimmed = (code || "").trim();
    if (!trimmed) return;
    const clash = get(
      `SELECT id, name FROM pilots
        WHERE UPPER(TRIM(code)) = UPPER(@code) AND (@excludeId IS NULL OR id <> @excludeId)
        LIMIT 1`,
      { code: trimmed, excludeId: excludePilotId }
    );
    if (clash) {
      throw new Error(`Short code "${trimmed}" is already used by ${clash.name}`);
    }
  }

  function createPilot(payload = {}) {
    const name = (payload.name || "").trim();
    if (!name) throw new Error("Pilot name is required");
    const nickname = (payload.nickname || "").trim() || null;
    const code = payload.code ? String(payload.code).trim() : null;
    assertCodeAvailable(code);
    const teamId = payload.teamId ? Number(payload.teamId) : null;
    const team = teamId ? ctx.store.getTeam(teamId) : null;

    const res = run(
      `
        INSERT INTO pilots (name, code, nickname, spokenName, teamId, teamName, teamColor)
        VALUES (@name, @code, @nickname, @spokenName, @teamId, @teamName, @teamColor)
      `,
      {
        name,
        code,
        nickname,
        spokenName: spokenNameOf(payload.spokenName),
        teamId: team?.id || null,
        teamName: team?.name || null,
        teamColor: team?.color || null,
      }
    );
    clearSettledAliases(nickname);
    const pilotId = res.lastInsertRowid;
    return getPilot(pilotId);
  }

  function createPilotAlias(payload = {}) {
    const pilotId = payload.pilotId ? Number(payload.pilotId) : null;
    const eventId = null;
    const driverData = {
      rawNickname: payload.rawNickname || null,
      sourcePilotId: payload.sourcePilotId !== undefined ? Number(payload.sourcePilotId) : null,
    };
    if (!driverData.rawNickname) {
      throw new Error("Alias nickname is required");
    }
    const matchInfo = {
      confidence: payload.confidence ?? 0,
      matchedBy: payload.matchedBy || "manual",
      needsReview: payload.needsReview ?? false,
    };
    const aliasId = recordAlias(eventId, pilotId, driverData, matchInfo);
    return get("SELECT * FROM pilot_aliases WHERE id = @id", { id: aliasId });
  }

  function deletePilotAlias(id) {
    if (!id) throw new Error("Alias id is required");
    run("DELETE FROM pilot_aliases WHERE id = @id", { id });
    return true;
  }

  const deletePilot = transaction((id) => {
    if (!id) throw new Error("Pilot id is required");
    const existing = getPilot(id);
    if (!existing) throw new Error("Pilot not found");
    // A format names its entrants by id inside its graph, where no foreign key reaches: the
    // format would be left naming a pilot who no longer exists, and every later save refused.
    const entrantOf = query("SELECT DISTINCT eventId FROM format_versions").some(({ eventId }) =>
      Object.values(ctx.store.getFormat(eventId).graph.nodes || {}).some(
        (node) => node.type === "entrants" && (node.pilots || []).includes(existing.id)
      )
    );
    if (entrantOf) throw new Error("This pilot is an entrant in an event's format. Take them out of it first.");
    // EVERY table that references `pilots` without a cascade has to be cleared here, or the
    // delete fails outright with "FOREIGN KEY constraint failed". This list went stale twice
    // -- once when lap corrections were added, again when the running order was -- and both
    // times the symptom was the same: most pilots delete, a few refuse, with nothing saying
    // why. `raceStoreDeletes.test.js` now reads the schema and fails if a new one appears.
    //
    // `judging_events` and `relay_stints` are deliberately absent: both are ON DELETE SET
    // NULL, so the rows survive with the pilot detached, which is what you want for a
    // judging record.
    run("DELETE FROM laps WHERE pilotId = @id", { id });
    run("DELETE FROM results WHERE pilotId = @id", { id });
    // An official row outlives its pilot as an unmatched name, like the judging rows below.
    run("UPDATE official_results SET pilotId = NULL WHERE pilotId = @id", { id });
    run("DELETE FROM speed_traps WHERE pilotId = @id", { id });
    run("DELETE FROM pit_stops WHERE pilotId = @id", { id });
    run("DELETE FROM feed_lap_changes WHERE pilotId = @id", { id });
    run("DELETE FROM penalties WHERE pilotId = @id", { id });
    run("DELETE FROM pilot_aliases WHERE pilotId = @id", { id });
    run("DELETE FROM pilots WHERE id = @id", { id });
    return true;
  });

  return {
    listPilots,
    getPilot,
    getPilotByCode,
    updatePilot,
    listPilotAliases,
    updatePilotAlias,
    createPilotAlias,
    deletePilotAlias,
    createPilot,
    matchPilot,
    deletePilot,
    ensurePilot,
    syncLivePilots,
  };
};
