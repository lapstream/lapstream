// The race commentary's log (docs/design/race-commentary-log.md): a sentence per row, kept with
// its event. A historic record: written once and never edited, a correction is a new line, and
// the lines go only when their event is deleted (a cascade).
module.exports = (ctx) => {
  const { run, get, query, transaction } = ctx.db;

  // A row as callers see it, its values parsed back from their JSON.
  const lineOf = (row) => ({
    id: row.id,
    eventId: row.eventId,
    heatId: row.heatId,
    atMs: row.atMs,
    kind: row.kind,
    text: row.text,
    spoken: row.spoken,
    values: JSON.parse(row.valuesJson),
  });

  // Writes `lines` ({ heatId, atMs, kind, text, spoken, values }) to the end of an event's log, in
  // order, and returns them with their ids.
  const addCommentaryLines = transaction((eventId, lines) =>
    lines.map((line) => {
      const { lastInsertRowid } = run(
        `
          INSERT INTO commentary_lines (eventId, heatId, atMs, kind, text, spoken, valuesJson)
          VALUES (@eventId, @heatId, @atMs, @kind, @text, @spoken, @valuesJson)
        `,
        { eventId, heatId: line.heatId ?? null, atMs: line.atMs, kind: line.kind, text: line.text, spoken: line.spoken, valuesJson: JSON.stringify(line.values || {}) }
      );
      return { id: Number(lastInsertRowid), eventId, heatId: line.heatId ?? null, atMs: line.atMs, kind: line.kind, text: line.text, spoken: line.spoken, values: line.values || {} };
    })
  );

  // An event's whole log, oldest first.
  function listCommentaryLines(eventId) {
    return query("SELECT * FROM commentary_lines WHERE eventId = @eventId ORDER BY id", { eventId }).map(lineOf);
  }

  // An event's latest `limit` lines, newest first.
  function latestCommentaryLines(eventId, limit) {
    return query("SELECT * FROM commentary_lines WHERE eventId = @eventId ORDER BY id DESC LIMIT @limit", { eventId, limit }).map(lineOf);
  }

  // The latest line of an event's log of one of `kinds`, or null.
  function latestCommentaryLineOfKinds(eventId, kinds) {
    const params = { eventId };
    kinds.forEach((kind, i) => {
      params[`k${i}`] = kind;
    });
    const row = get(`SELECT * FROM commentary_lines WHERE eventId = @eventId AND kind IN (${kinds.map((_, i) => `@k${i}`).join(", ")}) ORDER BY id DESC LIMIT 1`, params);
    return row ? lineOf(row) : null;
  }

  // How many lines an event's log holds.
  function countCommentaryLines(eventId) {
    return get("SELECT COUNT(*) AS n FROM commentary_lines WHERE eventId = @eventId", { eventId }).n;
  }

  // The latest line of one of `kinds` for each heat of an event: what the log last said about
  // each heat, for the correction check.
  function latestCommentaryLinesByHeat(eventId, kinds) {
    if (!kinds.length) return [];
    const params = { eventId };
    kinds.forEach((kind, i) => {
      params[`k${i}`] = kind;
    });
    return query(
      `
        SELECT * FROM commentary_lines WHERE id IN (
          SELECT MAX(id) FROM commentary_lines
           WHERE eventId = @eventId AND heatId IS NOT NULL AND kind IN (${kinds.map((_, i) => `@k${i}`).join(", ")})
           GROUP BY heatId
        )
      `,
      params
    ).map(lineOf);
  }

  return { addCommentaryLines, listCommentaryLines, latestCommentaryLines, latestCommentaryLineOfKinds, countCommentaryLines, latestCommentaryLinesByHeat };
};
