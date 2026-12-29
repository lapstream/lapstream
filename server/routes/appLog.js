"use strict";

const express = require("express");
const { ok, fail } = require("./shared");
const { readRecentLog } = require("../services/appLog");

// GET /api/app-log: the end of the app's log, for the admin to copy into a problem report, or null when there is
// none. Admin only: no line in access.js. LOG_PATH is the desktop app's to give (electron/main.js).
module.exports = function createAppLogRouter() {
  const router = express.Router();
  router.get("/api/app-log", async (req, res) => {
    try {
      ok(res, await readRecentLog(process.env.LOG_PATH));
    } catch (error) {
      fail(res, `The log can't be read: ${error.message}`, 500, "LOG_UNREADABLE");
    }
  });
  return router;
};
