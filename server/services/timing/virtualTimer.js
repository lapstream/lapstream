"use strict";

const { waitingOn } = require("../clock");
const { createLaprfReader, PARKED_MHZ } = require("../laprf/driver");
const { createVirtualLaprf } = require("./virtualLaprf");

// How often the clock is read, as the LapRF driver will read a timer's.
const CLOCK_EVERY_MS = 10000;

// The virtual LapRF (virtualLaprf.js) in process, as race control's timer, for race control's tests,
// the demo, and trying race control with no hardware. It takes the driver interface's commands
// (docs/design/race-log.md) and hands every driver line to `onLine` through the LapRF reader on
// `clock`, race control's own. It stands in for a driver's setup too: status every 50 ms, no
// minimum lap, a timer slot out of use parked where the driver parks one, and the clock read every
// 10 s. It times `pilots` (madeUpPilots.js), whom race control's staging and tone move, not its
// commands: start and stop do nothing, as on a LapRF.
function createVirtualTimer({ clock, onLine, random = Math.random, pilots }) {
  const reader = createLaprfReader({ clock, onLine });
  reader.connected();
  const device = createVirtualLaprf({ clock, random, pilots, transmit: (bytes) => reader.bytes(bytes), setup: { statusIntervalMs: 50, minLapMs: 0 } });
  pilots.watchedBy(device);
  const clockReads = waitingOn(clock);
  clockReads.every(CLOCK_EVERY_MS, device.sendTime);

  return {
    name: device.name,
    timerSlots: device.timerSlots,
    recall: reader.recall,
    setFrequency(timerSlot, mhz) {
      device.tune(timerSlot, { enabled: 1, frequencyMhz: mhz ?? PARKED_MHZ });
    },
    setThreshold(timerSlot, value) {
      device.tune(timerSlot, { threshold: value });
    },
    // The virtual LapRF has a receiver for each timer slot, as a LapRF has.
    setGain(receiver, gain) {
      if (gain !== null) device.tune(receiver, { gain });
    },
    start() {},
    stop() {},
    // The source is going: nothing more is sent.
    close() {
      clockReads.cancelAll();
      device.close();
      reader.disconnected();
    },
  };
}

module.exports = { createVirtualTimer };
