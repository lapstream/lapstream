"use strict";

const { createLaprfDriver } = require("../laprf/driver");
const { createFpvgateDriver } = require("../fpvgate/driver");
const { createRotorhazardDriver } = require("../rotorhazard/driver");
const { createNaetimeDriver } = require("../naetime/driver");
const { DEFAULT_TIMER } = require("./madeUpRace");
const { createMadeUpPilots } = require("./madeUpPilots");
const { createVirtualLaprfServer } = require("./virtualLaprf");
const { createVirtualTimer } = require("./virtualTimer");
const { LAPRF_SHAPE, FPVGATE_SHAPE, ROTORHAZARD_SHAPE, NAETIME_SHAPE, blankSetup, normalizeSetup } = require("./timerSetup");
const { TIMERS_AT_AN_ADDRESS } = require("../settings");

// The timers race control can run on (docs/design/race-control.md, "As a source"). Each is made from
// `{ clock, random, onLine }` and gives `{ timer, pilots }`: the timer object race control takes
// (docs/design/race-log.md), and the made-up pilots it times, whom race control's staging and
// tone move, or null for a timer real pilots fly past.

// The virtual LapRF's setup before the Timing page changes it: its backgrounds are its own, known
// without measuring.
const VIRTUAL_SETUP = blankSetup(LAPRF_SHAPE, { backgrounds: DEFAULT_TIMER.backgrounds });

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

// A timer found by its address on the network, through `createDriver`, named `${named} at
// ${address}`: `address` is "192.168.1.10", with ":port" for one not on the driver's own port
// (a LapRF's 5403, FPVGate's 80, RotorHazard's 5000, NaeTime's 5005). Real pilots fly past it, so there are no made-up ones.
function timerAt(createDriver, named) {
  return (address) => {
    const [host, port] = address.split(":");
    return ({ clock, onLine }) => {
      const timer = createDriver({ clock, onLine, name: `${named} at ${address}` });
      timer.connect({ host, port: port ? Number(port) : undefined });
      return { timer, pilots: null };
    };
  };
}

const laprfAt = timerAt(createLaprfDriver, TIMERS_AT_AN_ADDRESS.laprf);
const fpvgateAt = timerAt(createFpvgateDriver, TIMERS_AT_AN_ADDRESS.fpvgate);
const rotorhazardAt = timerAt(createRotorhazardDriver, TIMERS_AT_AN_ADDRESS.rotorhazard);
const naetimeAt = timerAt(createNaetimeDriver, TIMERS_AT_AN_ADDRESS.naetime);

// One of race control's timers as the settings keep it (`{ type, address }`, settings.js): how to
// make it (`make`), the name its setup is saved under (`key`), the shape of its setup
// (timerSetup.js), and its setup before the Timing page sets one. The setup of a timer at an address
// is kept by it, as each of the club's timers keeps its own; their backgrounds aren't
// known until the Timing page measures them. The settings route starts race control only with a
// timer, so `timer` is one.
function timerFor(timer) {
  if (timer.type === "laprf") return { make: laprfAt(timer.address), key: `laprf ${timer.address}`, shape: LAPRF_SHAPE, defaultSetup: blankSetup(LAPRF_SHAPE) };
  if (timer.type === "fpvgate") return { make: fpvgateAt(timer.address), key: `fpvgate ${timer.address}`, shape: FPVGATE_SHAPE, defaultSetup: blankSetup(FPVGATE_SHAPE) };
  if (timer.type === "rotorhazard") return { make: rotorhazardAt(timer.address), key: `rotorhazard ${timer.address}`, shape: ROTORHAZARD_SHAPE, defaultSetup: blankSetup(ROTORHAZARD_SHAPE) };
  if (timer.type === "naetime") return { make: naetimeAt(timer.address), key: `naetime ${timer.address}`, shape: NAETIME_SHAPE, defaultSetup: blankSetup(NAETIME_SHAPE) };
  return { make: virtualLaprf, key: "virtual", shape: LAPRF_SHAPE, defaultSetup: VIRTUAL_SETUP };
}

// `timer`'s setup as `saved(key)` gives it, the settings' own, or as it starts before the Timing
// page sets one. Race control runs on the setup saved, and saves every change to it, so this is
// the setup while it runs as well.
function setupOf(timer, saved) {
  const { key, shape, defaultSetup } = timerFor(timer);
  return normalizeSetup(saved(key), defaultSetup, shape);
}

// Race control's timers as the Timing page's strip shows them (docs/design/timing-page.md, 12 and
// 16): in the settings' order, which is the course's, each with the key its setup is kept under,
// its role from its place, its setup (`saved` as for setupOf), and what its timer slots, its
// receivers and the whole timer are set with.
function timersOnCourse(timers, saved) {
  return timers.map((timer, idx) => {
    const { key, shape } = timerFor(timer);
    return {
      key,
      type: timer.type,
      address: timer.address ?? null,
      role: idx === 0 ? "Start/finish line" : `Split ${idx}`,
      setup: setupOf(timer, saved),
      timerSlotFields: shape.timerSlotFields,
      receiverFields: shape.receiverFields,
      timerFields: shape.timerFields,
    };
  });
}

module.exports = { virtualInProcess, virtualLaprf, timerFor, setupOf, timersOnCourse, VIRTUAL_SETUP };
