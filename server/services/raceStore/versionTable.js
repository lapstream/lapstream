const { refusal } = require("./namedTable");

// The saved versions of a format graph, one row of `table` each, numbered from 1 for each owner: an event or a saved
// format, whose id is in the column `owner`. `extras` are the columns only this table has, read with the rest.
function createVersionTable({ run, get, query, transaction }, table, owner, extras = []) {
  const parse = (row) =>
    row ? { [owner]: row[owner], version: row.version, graph: JSON.parse(row.graph), note: row.note, createdAt: row.createdAt, ...Object.fromEntries(extras.map((column) => [column, row[column]])) } : null;
  const numberOf = (id) => get(`SELECT MAX(version) AS version FROM ${table} WHERE ${owner} = @id`, { id })?.version ?? 0;

  // The newest version, or null when there is none.
  const latest = (id) => parse(get(`SELECT * FROM ${table} WHERE ${owner} = @id ORDER BY version DESC LIMIT 1`, { id }));

  // One saved version, or null.
  const at = (id, version) => parse(get(`SELECT * FROM ${table} WHERE ${owner} = @id AND version = @version`, { id, version }));

  // The history, newest first, without the graphs.
  const list = (id) => query(`SELECT version, note, createdAt FROM ${table} WHERE ${owner} = @id ORDER BY version DESC`, { id });

  // Appends a version. `baseVersion` is the version the caller edited; saving over a newer one is refused, so two screens
  // can't silently overwrite each other.
  const add = transaction((id, graph, { baseVersion = null, note = null } = {}) => {
    const current = numberOf(id);
    if (baseVersion != null && Number(baseVersion) !== current) throw refusal("The format changed since it was loaded. Reload it and try again.", 409, "CONFLICT");
    run(`INSERT INTO ${table} (${owner}, version, graph, note) VALUES (@id, @version, @graph, @note)`, { id, version: current + 1, graph: JSON.stringify(graph), note });
    return current + 1;
  });

  // Puts `graph` in place of the newest version, for what isn't a change to the format.
  const rewrite = (id, graph) => run(`UPDATE ${table} SET graph = @graph WHERE ${owner} = @id AND version = @version`, { id, version: numberOf(id), graph: JSON.stringify(graph) });

  // Puts nodes where the canvas left them, in the newest version. Positions aren't versioned (decided 1 Oct 2026), so a
  // move rewrites that version instead of adding one. Ids it doesn't hold are skipped: a node removed from another
  // screen meanwhile. Null when there is no version.
  const moveNodes = transaction((id, positions) => {
    const newest = latest(id);
    if (!newest) return null;
    Object.entries(positions).forEach(([nodeId, { x, y }]) => {
      if (Object.hasOwn(newest.graph.nodes, nodeId)) Object.assign(newest.graph.nodes[nodeId], { x, y });
    });
    rewrite(id, newest.graph);
    return newest.version;
  });

  return { latest, at, list, add, rewrite, moveNodes };
}

module.exports = { createVersionTable };
