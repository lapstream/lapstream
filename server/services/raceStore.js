const { getDb, transaction, run, get, query } = require("../db/db");
const state = require("./state");
const modules = require("./raceStore/modules");

function createRaceStore() {
  const store = {};
  const ctx = {
    db: { getDb, transaction, run, get, query },
    state,
    store,
  };

  modules.forEach((factory) => {
    Object.assign(store, factory(ctx));
  });

  return store;
}

module.exports = createRaceStore();
