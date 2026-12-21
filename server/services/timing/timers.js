"use strict";

const { createLaprfDriver } = require("../laprf/driver");
const { DEFAULT_TIMER } = require("./madeUpRace");
const { createMadeUpPilots } = require("./madeUpPilots");
const { createVirtualLaprfServer } = require("./virtualLaprf");
const { createVirtualTimer } = require("./virtualTimer");
const { LAPRF_RECEIVER_FIELDS, LAPRF_TIMER_SLOT_FIELDS, blankSetup, normalizeSetup } = require("./timerSetup");

// The timers race control can run on (docs/design/race-control.md, "As a source"). Each is made from
// `{ clock, random, onLine }` and gives `{ timer, pilots }`: the timer object race control takes
// (docs/design/race-log.md), and the made-up pilots it times, whom race control's staging and
// tone move, or null for a timer real pilots fly past.

// The virtual LapRF's setup before the Timing page changes it: its backgrounds are its own, known
// without measuring.
const VIRTUAL_SETUP = blankSetup({ backgrounds: DEFAULT_TIMER.backgrounds });

// The virtual LapRF in process, as race control's own tests run it, on their manual clock.
function virtualInProcess({ clock, random, onLine }) {
  const pilots = createMadeUpPilots({ clock, random });
  return { pilots, timer: createVirtualTimer({ clock, random, onLine, pilots }) };
}

// The virtual LapRF on a local port, behind the real LapRF driver, so trying race control from the
// Dashboard without a timer runs the driver's own code.
function virtualLaprf({ clock, random, onLine }) {
  const pilots = createMadeUpPilots({ clock, random });
  const server = createVirtualLaprfServer({ clock, random, pilots });
  const driver = createLaprfDriver({ clock, onLine, name: "Virtual LapRF" });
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

// One of race control's timers as the settings keep it (`{ type, address }`, settings.js): how to
// make it (`make`), the name its setup is saved under (`key`), its setup before the Timing page
// sets one, and what each of its timer slots and receivers is set with (`timerSlotFields`,
// `receiverFields`, timerSetup.js). A LapRF's setup is kept by its address, which is fixed on the
// timer's own screen, so each of the club's timers keeps its own; its backgrounds aren't known
// until the Timing page measures them. The settings route starts race control only with a timer,
// so `timer` is one.
function timerFor(timer) {
  const fields = { timerSlotFields: LAPRF_TIMER_SLOT_FIELDS, receiverFields: LAPRF_RECEIVER_FIELDS };
  if (timer.type === "laprf") return { make: laprfAt(timer.address), key: `laprf ${timer.address}`, defaultSetup: blankSetup(), ...fields };
  return { make: virtualLaprf, key: "virtual", defaultSetup: VIRTUAL_SETUP, ...fields };
}

// `timer`'s setup as `saved(key)` gives it, the settings' own, or as it starts before the Timing
// page sets one. Race control runs on the setup saved, and saves every change to it, so this is
// the setup while it runs as well.
function setupOf(timer, saved) {
  const { key, defaultSetup } = timerFor(timer);
  return normalizeSetup(saved(key), defaultSetup);
}

// Race control's timers as the Timing page's strip shows them (docs/design/timing-page.md, 12 and
// 16): in the settings' order, which is the course's, each with the key its setup is kept under,
// its role from its place, its setup (`saved` as for setupOf), and what its timer slots and
// receivers are set with.
function timersOnCourse(timers, saved) {
  return timers.map((timer, idx) => {
    const { key, timerSlotFields, receiverFields } = timerFor(timer);
    return {
      key,
      type: timer.type,
      address: timer.address ?? null,
      role: idx === 0 ? "Start/finish line" : `Split ${idx}`,
      setup: setupOf(timer, saved),
      timerSlotFields,
      receiverFields,
    };
  });
}

module.exports = { virtualInProcess, virtualLaprf, timerFor, setupOf, timersOnCourse, VIRTUAL_SETUP };
