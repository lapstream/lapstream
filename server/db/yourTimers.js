// Migration 97's conversion of an event's timing, and of one from an old settings file, kept apart from the timing
// as it is now, which goes on changing.

// The timers found by an address, by type, as they are called with a number until someone names them.
const CALLED = { laprf: "LapRF", fpvgate: "FPVGate", rotorhazard: "RotorHazard timer", naetime: "NaeTime timer" };

// A setup or a stopped timer was kept under "virtual", "virtual 2" and so on, or a type and an address.
function timerInKey(key) {
  const [type, ...address] = key.split(" ");
  return CALLED[type] ? { type, address: address.join(" ") } : null;
}

// An event's `timing` with each timer at an address named by its id among your timers, which `idOf({ type, address
// })` gives, adding it if it is new, and its setup and whether it is stopped kept under it. A virtual one stays
// as it was.
function withYourTimers(timing, idOf) {
  const { raceControlTimers = [], raceControlTimerSetups = {}, raceControlStoppedTimers = [] } = timing;
  const course = raceControlTimers.flatMap(({ type, address, number, timingPoint }) => {
    const at = timingPoint ? { timingPoint } : {};
    if (type === "virtual") return [{ type, ...(number ? { number } : {}), ...at }];
    return CALLED[type] ? [{ id: idOf({ type, address: address ?? "" }), ...at }] : [];
  });
  const keyOf = (key) => {
    const timer = timerInKey(key);
    return timer ? `timer ${idOf(timer)}` : key;
  };
  return {
    ...timing,
    raceControlTimers: course,
    raceControlTimerSetups: Object.fromEntries(Object.entries(raceControlTimerSetups).map(([key, setup]) => [keyOf(key), setup])),
    raceControlStoppedTimers: raceControlStoppedTimers.map(keyOf),
  };
}

module.exports = { CALLED, withYourTimers };
