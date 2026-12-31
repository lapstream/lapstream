const { createNamedTable, refusal } = require("./namedTable");
const { createVersionTable } = require("./versionTable");

// The formats saved for any event to start from, each with a version history, as an event's format has
// (services/formatTemplates.js).
module.exports = (ctx) => {
  const { run, get, query, transaction } = ctx.db;
  const named = createNamedTable(ctx.db, "format_templates", "template");
  const versions = createVersionTable(ctx.db, "format_template_versions", "templateId");

  // A template with its newest version's graph, number, note and when it was saved.
  function withLatest(row) {
    if (!row) return null;
    const { graph, version, note, createdAt } = versions.latest(row.id);
    return { ...row, graph, version, note, savedAt: createdAt };
  }

  // The saved templates, by name.
  const listFormatTemplates = () => query("SELECT * FROM format_templates ORDER BY name COLLATE NOCASE").map(withLatest);

  // One saved template, or null.
  const getFormatTemplate = (id) => withLatest(get("SELECT * FROM format_templates WHERE id = @id", { id }));

  // Saves `graph` as a template called `name` and answers its id. A taken name is refused, unless `replace` says to make
  // it that template's newest version. `description` is left as it was unless given.
  const saveFormatTemplate = transaction((name, graph, { replace = false, note = null, description } = {}) => {
    const id = named.save(name, description === undefined ? {} : { description }, { replace });
    versions.add(id, graph, { note });
    return id;
  });

  // Changes a template's name or its description, whichever is given. An empty description is none.
  const updateFormatTemplate = transaction((id, { name, description }) => {
    if (name !== undefined) named.rename(id, name);
    if (description === undefined) return;
    if (description !== null && typeof description !== "string") throw refusal("A template's description is text.", 400, "BAD_VALUE");
    const { changes } = run("UPDATE format_templates SET description = @text WHERE id = @id", { id, text: description?.trim() || null });
    if (!changes) throw refusal("That template doesn't exist.", 404, "NOT_FOUND");
  });

  return {
    listFormatTemplates,
    getFormatTemplate,
    saveFormatTemplate,
    updateFormatTemplate,
    deleteFormatTemplate: named.remove,
    getTemplateVersion: versions.at,
    listTemplateVersions: versions.list,
    saveTemplateVersion: versions.add,
    moveTemplateNodes: versions.moveNodes,
  };
};
