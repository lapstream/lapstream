"use strict";

const { createLaprfDriver } = require("../laprf/driver");
const { DEFAULT_TIMER } = require("./madeUpRace");
const { createMadeUpPilots } = require("./madeUpPilots");
const { createMadeUpLaprfServer } = require("./madeUpLaprf");
const { createMadeUpTimer } = require("./madeUpTimer");
const { blankSetup } = require("./timerSetup");

// The timers race control can run on (docs/design/race-control.md, "As a source"). Each is made from
// `{ clock, random, onLine }` and gives `{ timer, pilots }`: the timer object race control takes
// (docs/design/race-log.md), and the made-up pilots it times, whom race control's staging and
// tone move, or null for a timer real pilots fly past.

// The made-up LapRF's setup before the Timing page changes it: its backgrounds are its own, known
// without measuring.
const MADE_UP_SETUP = blankSetup({ backgrounds: DEFAULT_TIMER.backgrounds });

// The made-up LapRF in process, as race control's own tests run it, on their manual clock.
function madeUpInProcess({ clock, random, onLine }) {
  const pilots = createMadeUpPilots({ clock, random });
  return { pilots, timer: createMadeUpTimer({ clock, random, onLine, pilots }) };
}

// The made-up LapRF on a local port, behind the real LapRF driver, so trying race control from the
// Dashboard without a timer runs the driver's own code.
function madeUpLaprf({ clock, random, onLine }) {
  const pilots = createMadeUpPilots({ clock, random });
  const server = createMadeUpLaprfServer({ clock, random, pilots });
  const driver = createLaprfDriver({ clock, onLine, name: "Made-up LapRF" });
  server.listen().then(({ address, port }) => driver.connect({ host: address, port }));
  const timer = {
    ...driver,
    close() {
      driver.close();
      server.close();
    },
  };
  return { pilots, timer };
}

// A LapRF 8-Way at `address` ("192.168.1.10", with ":port" for one not on the LapRF's 5403),
// through the LapRF driver. Real pilots fly past it, so there are no made-up ones.
function laprfAt(address) {
  const [host, port] = address.split(":");
  return ({ clock, onLine }) => {
    const timer = createLaprfDriver({ clock, onLine, name: `LapRF at ${address}` });
    timer.connect({ host, port: port ? Number(port) : undefined });
    return { timer, pilots: null };
  };
}

// The timer the Timing page's settings choose (`raceControlTimer`, `laprfAddress`): how to make it
// (`make`), the name its setup is saved under (`key`), and its setup before the Timing page sets one.
// A LapRF's setup is kept by its address, which is fixed on the timer's own screen, so each of the
// club's timers keeps its own; its backgrounds aren't known until the Timing page measures them.
function timerFor({ raceControlTimer, laprfAddress }) {
  if (raceControlTimer === "laprf") return { make: laprfAt(laprfAddress), key: `laprf ${laprfAddress}`, defaultSetup: blankSetup() };
  return { make: madeUpLaprf, key: "made-up", defaultSetup: MADE_UP_SETUP };
}

module.exports = { madeUpInProcess, madeUpLaprf, timerFor, MADE_UP_SETUP };
