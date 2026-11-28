// A race frame as a resolved race with nobody matched to our pilots, for tests of the figures
// alone: the real cross-reference over a store that knows no pilots and no heats, so each
// entrant keeps the source's own id, as an unmatched one does live.
const { createCrossReference } = require("../services/adapters/crossReference");

const NOBODY = { syncLivePilots: () => null, startHeatRun: () => null, resolveHeatForLive: () => null };

function unmatchedRace(frame) {
  return createCrossReference({ raceStore: NOBODY }).resolve(frame);
}

module.exports = { unmatchedRace };
