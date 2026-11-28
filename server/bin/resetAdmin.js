#!/usr/bin/env node
//
// For an admin password forgotten at an event (docs/design/logins.md): clears it, signs every
// admin out, and prints a new set-up code to set another with on the sign-in page. Whoever
// can run this on the server's machine is the admin anyway.
//
// Usage: npm --prefix server run reset-admin   (DB_PATH picks the database, as for the server)
//
// Safe while the server runs: SQLite takes the few small writes in turn, and the server reads
// the passwords afresh on every request. The Electron launcher runs this for its "Reset admin
// password" button and reads the code from the line printed below (electron/main.js).

const auth = require("../services/auth");

auth
  .resetAdmin()
  .then((code) => console.log(`Admin set-up code: ${code}`))
  .catch((error) => {
    console.error(`Could not reset the admin password: ${error.message}`);
    process.exitCode = 1;
  });
