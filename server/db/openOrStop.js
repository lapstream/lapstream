"use strict";

// Opens the database as it is loaded, and stops the server, saying why, when this version can't use it
// (upgrade.js). server/index.js loads it before anything else, as services open the database as they
// load. The launcher shows the line and doesn't start the server again (electron/main.js).
try {
  require("./db").getDb();
} catch (error) {
  if (error.code !== "DATABASE_REFUSED") throw error;
  console.error(`Can't open the database: ${error.message}`);
  process.exit(1);
}
