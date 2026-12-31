// The factories merged into raceStore, in order. Shared with raceStoreSurface.test.js so
// the test checks every module's exports without keeping a list of its own.
module.exports = [
  require("./events"),
  require("./yourTimers"),
  require("./tracks"),
  require("./savedTracks"),
  require("./looks"),
  require("./lights"),
  require("./branding"),
  require("./sessions"),
  require("./teams"),
  require("./pilots"),
  require("./heats"),
  require("./formats"),
  require("./resultsLocks"),
  require("./official"),
  require("./history"),
  require("./standings"),
  require("./judging"),
  require("./penalties"),
  require("./recordings"),
  require("./commentary"),
];
