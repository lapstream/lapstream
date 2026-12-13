const { createCrossReference, isRecording } = require("./crossReference");
const { createArrivals } = require("./arrivals");
const { createRaceIngest } = require("../raceIngest");

// What every race system's adapter does with a race frame once it has one: the cross-reference
// works out what it means in our terms, and the race ingest records it and publishes the feed
// (docs/normalized-schema.md, "Sources and the race frame"). The race-frame file and URL pollers,
// the replay and the mock differ only in where frames come from. What's arriving, for the Timing
// page, is kept beside them (arrivals.js). One per adapter: each part holds state across frames.
function createFrameIngest({ normalizedStore, raceStore, ws, state }) {
  const crossReference = createCrossReference({ raceStore });
  const ingest = createRaceIngest({ normalizedStore, raceStore, ws, state });
  const arrivals = createArrivals({ raceStore });
  let lastCheckeredKey = null;

  // One race frame, or null when the source is on no race. A finished frame records the result
  // once for each `contentKey`, which identifies the frame's content: a checkered frame the feed
  // repeats is recorded once, an amended one again.
  function frame(raceFrame, { contentKey, ...options }) {
    const finishing = raceFrame?.race.state === "finished" && contentKey !== lastCheckeredKey;
    if (finishing) lastCheckeredKey = contentKey;
    const resolved = crossReference.resolve(raceFrame, { finishing });
    arrivals.frame(raceFrame, resolved, Boolean(raceFrame) && isRecording(raceFrame, finishing));
    ingest.race(resolved, { ...options, finishing });
  }

  // Back to idle when the source stops.
  function stop() {
    crossReference.stop();
    ingest.stop();
  }

  // The source failed: a frame it couldn't read, or couldn't fetch, refused saying `why`.
  function fail(why) {
    ingest.setStatus({ state: "error", lastUpdateMs: Date.now(), lastError: why });
    arrivals.refuse(why);
  }

  // A frame read unchanged: it still arrived, though there's nothing new to record.
  function heartbeat(feedStatus) {
    arrivals.heard();
    ingest.heartbeat(feedStatus);
  }

  const { setStatus, getStatus, publish, refresh } = ingest;
  return { setStatus, getStatus, stop, frame, fail, publish, heartbeat, refresh, arriving: arrivals.summary };
}

module.exports = { createFrameIngest };
