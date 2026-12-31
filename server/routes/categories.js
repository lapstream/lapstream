"use strict";

const express = require("express");
const { refusal } = require("../services/raceStore/namedTable");
const { byId, ok, fail } = require("./shared");

// A list of ids from a request's body, or `undefined` where it wasn't sent.
function idList(value, what) {
  if (value !== undefined && !(Array.isArray(value) && value.every(Number.isInteger))) throw refusal(`${what} is a list of ids.`, 400, "BAD_VALUE");
  return value;
}

// /api/categories -- the labels on pilots and who has each. Every route answers with the whole list as it now is.
module.exports = function createCategoriesRouter({ raceStore, syncDatabaseState }) {
  const router = express.Router();
  router.use("/api/categories", express.json());

  // Overlays may be showing a category's leaderboard, and their options list the names.
  const changed = () => {
    syncDatabaseState();
    return raceStore.listCategories();
  };

  router
    .route("/api/categories")
    .get((req, res) => ok(res, raceStore.listCategories()))
    .post((req, res) => {
      try {
        const { name, pilotIds, id } = req.body || {};
        if (id !== undefined && !Number.isInteger(id)) throw refusal("An id is a whole number.", 400, "BAD_VALUE");
        raceStore.createCategory({ name, id, pilotIds: idList(pilotIds, "pilotIds") });
        ok(res, changed());
      } catch (error) {
        fail(res, error);
      }
    });

  router
    .route("/api/categories/:id")
    .patch(
      byId("category", (id, { name, add, remove }) => {
        raceStore.updateCategory(id, { name, add: idList(add, "add"), remove: idList(remove, "remove") });
        return changed();
      })
    )
    .delete(
      byId("category", (id) => {
        raceStore.deleteCategory(id);
        return changed();
      })
    );

  return router;
};
