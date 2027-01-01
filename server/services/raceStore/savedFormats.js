const { createNamedTable, refusal } = require("./namedTable");
const { createVersionTable } = require("./versionTable");

// The formats saved for any event to start from, each with a version history, as an event's format has
// (services/savedFormats.js).
module.exports = (ctx) => {
  const { run, get, query, transaction } = ctx.db;
  const named = createNamedTable(ctx.db, "saved_formats", "saved format");
  const versions = createVersionTable(ctx.db, "saved_format_versions", "savedFormatId");

  // A saved format with its newest version's graph, number, note and when it was saved.
  function withLatest(row) {
    if (!row) return null;
    const { graph, version, note, createdAt } = versions.latest(row.id);
    return { ...row, graph, version, note, savedAt: createdAt };
  }

  // The saved formats, by name.
  const listSavedFormats = () => query("SELECT * FROM saved_formats ORDER BY name COLLATE NOCASE").map(withLatest);

  // One saved format, or null.
  const getSavedFormat = (id) => withLatest(get("SELECT * FROM saved_formats WHERE id = @id", { id }));

  // Saves `graph` as a format called `name` and answers its id. A taken name is refused, unless `replace` says to make
  // it that one's newest version. `description` is left as it was unless given.
  const saveFormatAs = transaction((name, graph, { replace = false, note = null, description } = {}) => {
    const id = named.save(name, description === undefined ? {} : { description }, { replace });
    versions.add(id, graph, { note });
    return id;
  });

  // Changes a saved format's name or its description, whichever is given. An empty description is none.
  const updateSavedFormat = transaction((id, { name, description }) => {
    if (name !== undefined) named.rename(id, name);
    if (description === undefined) return;
    if (description !== null && typeof description !== "string") throw refusal("A saved format's description is text.", 400, "BAD_VALUE");
    const { changes } = run("UPDATE saved_formats SET description = @text WHERE id = @id", { id, text: description?.trim() || null });
    if (!changes) throw refusal("That saved format doesn't exist.", 404, "NOT_FOUND");
  });

  return {
    listSavedFormats,
    getSavedFormat,
    saveFormatAs,
    updateSavedFormat,
    deleteSavedFormat: named.remove,
    getSavedFormatVersion: versions.at,
    listSavedFormatVersions: versions.list,
    addSavedFormatVersion: versions.add,
    moveSavedFormatNodes: versions.moveNodes,
  };
};
