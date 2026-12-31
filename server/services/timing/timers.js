"use strict";

const { createLaprfDriver } = require("../laprf/driver");
const { createFpvgateDriver } = require("../fpvgate/driver");
const { createRotorhazardDriver } = require("../rotorhazard/driver");
const { createNaetimeDriver } = require("../naetime/driver");
const { DEFAULT_TIMER } = require("./madeUpRace");
const { createMadeUpPilots } = require("./madeUpPilots");
const { createVirtualLaprfServer } = require("./virtualLaprf");
const { createVirtualTimer } = require("./virtualTimer");
const { LAPRF_SHAPE, FPVGATE_SHAPE, ROTORHAZARD_SHAPE, NAETIME_SHAPE, blankSetup, needsMeasuringAgain, normalizeSetup } = require("./timerSetup");
const { timerKey } = require("../settings");
const { calledAlways, identityOf } = require("./timerIdentity");

// The timers race control can run on (docs/design/race-control.md, "As a source"). Each is made from
// `{ clock, random, onLine }` and gives `{ timer, pilots }`: the timer object race control takes
// (docs/design/race-log.md), and the made-up pilots it times, whom race control's staging and
// tone move, or null for a timer real pilots fly past. A virtual split timer is given the pilots to watch
// (`watched`, madeUpPilots.js), who are the virtual start/finish timer's.

// The virtual LapRF's setup before the Timing page changes it: its backgrounds are its own, known
// without measuring.
const VIRTUAL_SETUP = blankSetup(LAPRF_SHAPE, { backgrounds: DEFAULT_TIMER.backgrounds });

// The virtual LapRF in process, as race control's own tests run it, on their manual clock.
function virtualInProcess({ clock, random, onLine, watched = null }) {
  const pilots = watched ? null : createMadeUpPilots({ clock, random });
  return { pilots, timer: createVirtualTimer({ clock, random, onLine, pilots: pilots ?? watched }) };
}

// The virtual LapRF on a local port, behind the real LapRF driver, so trying race control from the
// Dashboard without a timer runs the driver's own code.
function virtualBehindDriver({ clock, random, onLine, watched = null }) {
  const pilots = watched ? null : createMadeUpPilots({ clock, random });
  const server = createVirtualLaprfServer({ clock, random, pilots: pilots ?? watched });
  const driver = createLaprfDriver({ clock, onLine });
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

// The timers found by their address on the network, by type: how its driver is made, the shape of
// its setup (timerSetup.js), and, where it gives itself an ID, that ID in one of its lines (`idIn`).
const AT_AN_ADDRESS = {
  laprf: { createDriver: createLaprfDriver, shape: LAPRF_SHAPE },
  fpvgate: { createDriver: createFpvgateDriver, shape: FPVGATE_SHAPE, idIn: ({ kind, record, raw }) => (kind === "device" && record === "hello" && raw.gateId) || null },
  rotorhazard: { createDriver: createRotorhazardDriver, shape: ROTORHAZARD_SHAPE },
  naetime: { createDriver: createNaetimeDriver, shape: NAETIME_SHAPE },
};

// A timer at `address` through `createDriver`: "192.168.1.10", with ":port" for one not
// on the driver's own port (a LapRF's 5403, FPVGate's 80, RotorHazard's 5000, NaeTime's 5005). Real
// pilots fly past it, so there are no made-up ones.
function timerAt(createDriver, address) {
  const [host, port] = address.split(":");
  return ({ clock, onLine }) => {
    const timer = createDriver({ clock, onLine });
    timer.connect({ host, port: port ? Number(port) : undefined });
    return { timer, pilots: null };
  };
}

const nameOf = ({ name, number }) => name ?? ["Virtual LapRF", number].filter(Boolean).join(" ");

// One of race control's timers as the settings have it (settings.readTiming): how to make it (`make`), what its
// setup is kept under (`key`), the shape of its setup (timerSetup.js), and its setup before the Timing page
// sets one, with no backgrounds until the page measures them. `keyInOldLogs` is what a race log called it before
// timers had names. The settings route starts race control only with a timer, so `timer` is one.
function timerFor(timer) {
  const { type, address } = timer;
  const key = timerKey(timer);
  if (type === "virtual") return { make: virtualBehindDriver, key, keyInOldLogs: key, shape: LAPRF_SHAPE, defaultSetup: VIRTUAL_SETUP };
  const { createDriver, shape } = AT_AN_ADDRESS[type];
  return { make: timerAt(createDriver, address), key, keyInOldLogs: `${type} ${address}`, shape, defaultSetup: blankSetup(shape) };
}

// Which timer it is, by its name and the ID it gives itself (timerIdentity.js).
const timerIdentity = (timer, raceStore) => (timer.type === "virtual" ? calledAlways(nameOf(timer)) : identityOf({ raceStore, id: timer.id, idIn: AT_AN_ADDRESS[timer.type].idIn }));

// Why `timers` can't be on one course, or null: the same one twice, or two at one address, which are one timer.
function sameTimerTwice(timers) {
  const placeOf = ({ type, address, number }) => `${type} ${address ?? number}`;
  const again = timers.find((timer, idx) => timer.address !== "" && timers.findIndex((other) => placeOf(other) === placeOf(timer)) < idx);
  if (!again) return null;
  return `${again.address ? `Two timers have the address ${again.address}` : "The same virtual timer is there twice"}: each has to be a different timer`;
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
// its role from its place, the timing point it stands at (`timingPoint`, null for none, as withTimingPoints
// gave it), whether it is stopped by itself (`stopped`, the keys of those that are), its name, the ID it gives itself, null for
// none yet, and whether it is of a type that has one and will be called by it (`willTakeId`), its
// setup (`saved` as for setupOf), whether its backgrounds need measuring again (`measureAgain`), whether a custom threshold on it is worked out from its
// background (`needsBackground`, customThresholds.js), and what its timer slots, its receivers and the whole timer are set
// with.
function timersOnCourse(timers, saved, stopped) {
  return timers.map((timer, idx) => {
    const { key, shape } = timerFor(timer);
    const setup = setupOf(timer, saved);
    return {
      key,
      id: timer.id ?? null,
      name: nameOf(timer),
      type: timer.type,
      address: timer.address ?? null,
      reportedId: timer.reportedId ?? null,
      willTakeId: Boolean(AT_AN_ADDRESS[timer.type]?.idIn) && timer.reportedId === null && !timer.nameTyped,
      role: idx === 0 ? "Start/finish line" : `Split ${idx}`,
      timingPoint: timer.timingPoint ?? null,
      stopped: stopped.includes(key),
      setup,
      measureAgain: needsMeasuringAgain(setup, shape),
      needsBackground: !shape.levels.thresholdAboveBackground && setup.levelsSetBy !== "timer",
      timerSlotFields: shape.timerSlotFields,
      receiverFields: shape.receiverFields,
      timerFields: shape.timerFields,
    };
  });
}

// Whether a timer of `type` gives itself an ID.
const givesId = (type) => Boolean(AT_AN_ADDRESS[type].idIn);

module.exports = { virtualInProcess, timerFor, timerIdentity, sameTimerTwice, givesId, setupOf, timersOnCourse, VIRTUAL_SETUP };
