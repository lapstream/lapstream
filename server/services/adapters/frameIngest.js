const { createCrossReference } = require("./crossReference");
const { createRaceIngest } = require("../raceIngest");

// What every race system's adapter does with a race frame once it has one: the cross-reference
// works out what it means in our terms, and the race ingest records it and publishes the feed
// (docs/normalized-schema.md, "Sources and the race frame"). The race-frame file and URL pollers,
// the replay and the mock differ only in where frames come from. One per adapter: both halves
// hold state across frames.
function createFrameIngest({ normalizedStore, raceStore, ws, state }) {
  const crossReference = createCrossReference({ raceStore });
  const ingest = createRaceIngest({ normalizedStore, raceStore, ws, state });
  let lastCheckeredKey = null;

  // One race frame, or null when the source is on no race. A finished frame records the result
  // once for each `contentKey`, which identifies the frame's content: a checkered frame the feed
  // repeats is recorded once, an amended one again.
  function frame(raceFrame, { contentKey, ...options }) {
    const finishing = raceFrame?.race.state === "finished" && contentKey !== lastCheckeredKey;
    if (finishing) lastCheckeredKey = contentKey;
    ingest.race(crossReference.resolve(raceFrame, { finishing }), { ...options, finishing });
  }

  // Back to idle when the source stops.
  function stop() {
    crossReference.stop();
    ingest.stop();
  }

  const { setStatus, getStatus, publish, heartbeat, refresh } = ingest;
  return { setStatus, getStatus, stop, frame, publish, heartbeat, refresh };
}

module.exports = { createFrameIngest };
