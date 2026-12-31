const { createNamedTable, refusal } = require("./namedTable");

// Categories: labels on pilots, such as Club Members, for finding them and for leaderboards of their own
// (docs/ideas/entrants.md, "Categories").
module.exports = (ctx) => {
  const { run, get, query, transaction } = ctx.db;
  const named = createNamedTable(ctx.db, "categories", "category");

  // Every category in the order they were made, each with the ids of the pilots in it.
  function listCategories() {
    const pilotIds = new Map();
    query("SELECT categoryId, pilotId FROM pilot_categories ORDER BY pilotId").forEach(({ categoryId, pilotId }) => {
      pilotIds.set(categoryId, [...(pilotIds.get(categoryId) ?? []), pilotId]);
    });
    return query("SELECT id, name FROM categories ORDER BY id").map((category) => ({ ...category, pilotIds: pilotIds.get(category.id) ?? [] }));
  }

  // One category with its pilots, or null.
  function getCategory(id) {
    const category = get("SELECT id, name FROM categories WHERE id = @id", { id });
    return category ? { ...category, pilotIds: query("SELECT pilotId FROM pilot_categories WHERE categoryId = @id", { id }).map(({ pilotId }) => pilotId) } : null;
  }

  function putIn(categoryId, pilotIds) {
    pilotIds.forEach((pilotId) => {
      if (!get("SELECT id FROM pilots WHERE id = @pilotId", { pilotId })) throw refusal("Pilot not found", 404, "NOT_FOUND");
      run("INSERT OR IGNORE INTO pilot_categories (categoryId, pilotId) VALUES (@categoryId, @pilotId)", { categoryId, pilotId });
    });
  }

  // Makes a category with `pilotIds` in it. `id` puts one that was removed back under the id it had.
  const createCategory = transaction(({ name, pilotIds = [], id = null }) => {
    if (id !== null && getCategory(id)) throw refusal("That category is already there.", 400, "DUPLICATE");
    putIn(named.save(name, id === null ? {} : { id }), pilotIds);
  });

  // Renames a category, puts the pilots in `add` in it and takes those in `remove` out, whichever are given.
  const updateCategory = transaction((id, { name, add = [], remove = [] }) => {
    if (!getCategory(id)) throw refusal("That category doesn't exist.", 404, "NOT_FOUND");
    if (name !== undefined) named.rename(id, name);
    putIn(id, add);
    remove.forEach((pilotId) => run("DELETE FROM pilot_categories WHERE categoryId = @id AND pilotId = @pilotId", { id, pilotId }));
  });

  // Saves a pilot with `save()`, and puts them in `categories` and no others: each an id, or the name of one to make, which may
  // have been made meanwhile. All of it or none.
  const savePilotIn = transaction((categories, save) => {
    const pilot = save();
    if (!pilot) throw refusal("Pilot not found", 404, "NOT_FOUND");
    run("DELETE FROM pilot_categories WHERE pilotId = @id", { id: pilot.id });
    categories.forEach((category) => {
      const isNew = typeof category === "string";
      const known = isNew ? get("SELECT id FROM categories WHERE name = @name", { name: category.trim() }) : getCategory(category);
      if (!known && !isNew) throw refusal("That category doesn't exist.", 404, "NOT_FOUND");
      putIn(known?.id ?? named.save(category, {}), [pilot.id]);
    });
    return pilot;
  });

  return { listCategories, getCategory, createCategory, updateCategory, deleteCategory: named.remove, savePilotIn };
};
