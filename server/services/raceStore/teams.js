module.exports = (ctx) => {
  const { run, get, query } = ctx.db;

  function getTeam(id) {
    if (!id) return null;
    return get(
      `
        SELECT id, name, color, logoExt
        FROM teams
        WHERE id = @id
      `,
      { id }
    );
  }

  function getTeamByName(name) {
    if (!name) return null;
    return get(
      `
        SELECT id, name, color, logoExt
        FROM teams
        WHERE LOWER(name) = LOWER(@name)
      `,
      { name }
    );
  }

  function ensureTeam(name, color = null) {
    if (!name) return null;

    const existing = getTeamByName(name);
    if (existing) {
      if (color && !existing.color) {
        updateTeam(existing.id, { color });
        return { ...existing, color };
      }
      return existing;
    }

    const res = run(
      `
        INSERT INTO teams (name, color)
        VALUES (@name, @color)
        ON CONFLICT(name) DO UPDATE SET
          color = COALESCE(excluded.color, teams.color)
      `,
      { name, color }
    );

    const teamId = res?.lastInsertRowid;
    return getTeam(teamId) || getTeamByName(name);
  }

  function createTeam(payload = {}) {
    const { name, color } = payload;
    if (!name) throw new Error("Team name is required");

    const res = run(
      `
        INSERT INTO teams (name, color)
        VALUES (@name, @color)
        ON CONFLICT(name) DO UPDATE SET
          color = COALESCE(excluded.color, teams.color)
      `,
      { name, color: color || null }
    );

    const id = res?.lastInsertRowid || getTeamByName(name)?.id;
    return getTeam(id);
  }

  function updateTeam(id, payload = {}) {
    if (!id) throw new Error("Team id is required");
    const allowed = ["name", "color", "logoExt"];
    const sets = [];
    const params = { id };

    allowed.forEach((key) => {
      if (payload[key] !== undefined) {
        sets.push(`${key} = @${key}`);
        params[key] = payload[key];
      }
    });

    if (!sets.length) return getTeam(id);

    run(
      `
        UPDATE teams
        SET ${sets.join(", ")}
        WHERE id = @id
      `,
      params
    );

    return getTeam(id);
  }

  function listTeams() {
    return query("SELECT id, name, color, logoExt FROM teams ORDER BY name ASC");
  }

  return {
    getTeam,
    getTeamByName,
    ensureTeam,
    createTeam,
    updateTeam,
    listTeams,
  };
};
