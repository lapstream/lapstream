const { manualClock } = require("../services/clock");
const { createVirtualLaprfServer } = require("../services/timing/virtualLaprf");
const { createMadeUpPilots } = require("../services/timing/madeUpPilots");

// The virtual LapRF on a local port, for the tests of it and of the LapRF driver.

const START = Date.parse("2026-11-16T10:00:00Z");

// Lets the bytes written on loopback arrive.
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

// The virtual LapRF listening on a port of its own, closed when test `t` ends, on a manual clock
// from START, back 3 s after being switched off. Its pilots draw 0.5 every time: no trouble in a
// race, so each pass is one crossing.
async function servedVirtualLaprf(t) {
  const clock = manualClock(START);
  const pilots = createMadeUpPilots({ clock, random: () => 0.5 });
  const server = createVirtualLaprfServer({ clock, random: () => 0.5, pilots, bootMs: 3000 });
  t.after(() => server.close());
  const address = await server.listen();
  return { clock, pilots, server, address };
}

module.exports = { START, settle, servedVirtualLaprf };
