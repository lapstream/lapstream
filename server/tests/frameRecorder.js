// Records a race system's frames through the real cross-reference and store, as the frame ingest
// does, without publishing anything: for tests of how a race finds its pilots, heat and slot,
// and what is written. One recorder is one adapter: it remembers the last flag across frames.
const { createCrossReference } = require("../services/adapters/crossReference");
const { lapsFlown } = require("../services/raceIngest");

function createFrameRecorder(raceStore) {
  const crossReference = createCrossReference({ raceStore });
  // One frame: `finishing` records its result first, as the checkered flag does. Returns the
  // heat the frame was found to be a run of, or null.
  function record(frame, { finishing = false } = {}) {
    const race = crossReference.resolve(frame, { finishing });
    if (finishing) raceStore.recordRaceFinish(race);
    if (race.race.state === "racing" || lapsFlown(race.entrants)) raceStore.recordRaceProgress(race);
    return race.race.heatId ? raceStore.getHeat(race.race.heatId) : null;
  }
  return { record };
}

// A race's checkered flag on its own, as a finished race first seen: its heat found, its result
// recorded and its slot filled. Returns the heat.
function finishFrame(raceStore, frame) {
  return createFrameRecorder(raceStore).record(frame, { finishing: true });
}

module.exports = { createFrameRecorder, finishFrame };
