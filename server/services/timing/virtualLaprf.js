"use strict";

const net = require("net");
const { waitingOn } = require("../clock");
const { TYPE, encodeRecord, decodeRecord, createRecordReader } = require("../laprf/protocol");
const { DEFAULT_TIMER, between, bumpLevelAt, noisyBackgrounds, statusRecord, timeRecord, passingRecord } = require("./madeUpRace");

// A LapRF 8-Way with no hardware behind it (docs/design/race-log.md, "The virtual LapRF"): our model of a club
// V1 from the home captures, timing the made-up pilots (madeUpPilots.js). It is in process for
// race control's tests (virtualTimer.js) and on a local port for the LapRF driver, so the driver
// can be tried and tested without a timer: switched off and on, its network dropped, or hung.
//
// Each timer slot sees the transmitters on the frequency it is tuned to. A bump that rises past its
// timer slot's threshold is a passing, timed at its top and reported a little later
// (madeUpRace.js); one within the minimum lap of that timer slot's last is dropped, as block 2c
// suggested a V1 does. Requests are answered as the V1 answered them in the captures; what they
// didn't show is guessed and says so.

const TIMER_SLOTS = 8;
// A V1 as it comes up after being switched on (blocks 2 and 2c, and a capture straight after
// switching on, 15 Nov 13:29): every timer slot on Raceband at gain 59 and threshold 800, status
// every 2 seconds, and a minimum lap of 1500 ms.
const RACEBAND = [5658, 5695, 5732, 5769, 5806, 5843, 5880, 5917];
const POWER_ON = { statusIntervalMs: 2000, minLapMs: 1500 };
const powerOnSlots = () => RACEBAND.map((mhz, idx) => ({ timerSlot: idx + 1, enabled: 1, band: 2, channel: idx + 1, gain: 59, threshold: 800, frequencyMhz: mhz }));
// Its descriptor: firmware 6.0.0.1 as four bytes, and protocol version 2.
const FIRMWARE = Buffer.from([6, 0, 0, 1]).readUInt32LE(0);
const PROTOCOL_VERSION = 2;
// Asked for every timer slot's setup, a V1 sent one every 41 ms.
const SETUP_EVERY_MS = 41;
// A V1 switched back on wasn't answering for a few seconds; how long isn't known.
const BOOT_MS = 3000;

// One timer slot's setup as a V1 sends it, in its field order.
const setupRecord = (slot) =>
  encodeRecord(TYPE.rfSetup, [
    [0x01, "u8", slot.timerSlot],
    [0x20, "u16", slot.enabled],
    [0x22, "u16", slot.band],
    [0x21, "u16", slot.channel],
    [0x24, "u16", slot.gain],
    [0x23, "f32", slot.threshold],
    [0x25, "u16", slot.frequencyMhz],
  ]);

// An RF setup record's fields as each timer slot's: [{ timerSlot, values }], values holding only
// the fields that carried data. A timer slot with no values is being asked for its setup.
function setupsOf(fields) {
  const setups = [];
  for (const field of fields) {
    if (field.name === "slot") setups.push({ timerSlot: field.value, values: {} });
    else if (setups.length && field.name && field.size > 0) setups[setups.length - 1].values[field.name] = field.value;
  }
  return setups;
}

// A virtual LapRF on `clock`, sending its records to `transmit(bytes)`, timing `pilots`. `setup`
// overrides how it comes up ({ statusIntervalMs, minLapMs }), for a virtual LapRF that stands in
// for a driver's setup too.
function createVirtualLaprf({ clock, random = Math.random, pilots, transmit, setup = {} }) {
  const model = DEFAULT_TIMER;
  const loops = waitingOn(clock);
  const held = waitingOn(clock);
  let slots;
  let statusIntervalMs;
  let minLapMs;
  let bootAtMs = clock.now() - model.poweredOnBeforeMs;
  // Its passings since it was switched on, by number, and each timer slot's last passing's top.
  let reported = [];
  let lastTopAtMs = new Map();
  // The network's drop this race ({ fromMs, untilMs } or null); hung, it says and does nothing; off,
  // between being switched off and coming back.
  let drop = null;
  let hung = false;
  let on = true;
  let closed = false;

  const dropped = () => drop !== null && clock.now() >= drop.fromMs && clock.now() < drop.untilMs;
  const send = (bytes) => on && !hung && !dropped() && transmit(bytes);
  const timerMs = (atMs) => Math.round((atMs - bootAtMs) * (1 + model.driftPpm / 1e6));

  // The circuit `timerSlot` reads through, whose background it has: a V1 hands its circuits to the
  // timer slots switched on, in order, so one switched off moves every timer slot above it down a
  // circuit (laprf.md, "What blocks A and B showed").
  const circuitOf = (timerSlot) => slots.slice(0, timerSlot - 1).filter((slot) => slot.enabled).length;

  // Each timer slot's level now, as the status record sends it: its circuit's background and noise,
  // the bumps on its frequency, and a transmitter on the pads. A timer slot switched off reads 0.
  function levels(atMs) {
    const circuits = noisyBackgrounds(model, random);
    const near = pilots.bumpsNear(atMs);
    return slots.map((slot) => {
      if (!slot.enabled) return 0;
      let level = circuits[circuitOf(slot.timerSlot)];
      for (const bump of near) if (bump.frequencyMhz === slot.frequencyMhz) level += bumpLevelAt(bump, atMs, model);
      return Math.round(level) + Math.round(pilots.padOn(slot.frequencyMhz, atMs));
    });
  }

  // Nothing is drawn while the network is down, as the record is lost anyway.
  function status() {
    if (!on || hung || dropped()) return;
    send(statusRecord(levels(clock.now()), reported.length));
  }

  function setStatusInterval(ms) {
    statusIntervalMs = ms;
    loops.cancelAll();
    loops.every(statusIntervalMs, status);
  }

  function powerOn(given = {}) {
    slots = powerOnSlots();
    minLapMs = given.minLapMs ?? POWER_ON.minLapMs;
    reported = [];
    lastTopAtMs = new Map();
    setStatusInterval(given.statusIntervalMs ?? POWER_ON.statusIntervalMs);
  }

  const sendTime = () => send(timeRecord(timerMs(clock.now())));

  // One timer slot's setup changed: whichever of `enabled`, `frequencyMhz`, `threshold`, `gain`,
  // `band` and `channel` are given. Gain is kept and changes nothing: on a V1 it leaves the
  // background where it is and lowers a pass's peak (block 2d), which the made-up bumps don't model.
  function tune(timerSlot, values) {
    const slot = slots[timerSlot - 1];
    if (!slot) return null;
    for (const key of ["enabled", "frequencyMhz", "threshold", "gain", "band", "channel"]) if (values[key] !== undefined) slot[key] = values[key];
    return slot;
  }

  // An RF setup record: each timer slot named with values is changed and answers with its setup at
  // once, as a V1 did; one named alone is asked for, and they answer in turn.
  function rfSetup(fields) {
    let asked = 0;
    for (const { timerSlot, values } of setupsOf(fields)) {
      const slot = slots[timerSlot - 1];
      if (!slot) continue;
      if (Object.keys(values).length) {
        send(setupRecord(tune(timerSlot, values)));
        continue;
      }
      held.at(clock.now() + asked * SETUP_EVERY_MS, () => send(setupRecord(slot)));
      asked += 1;
    }
  }

  // A settings record: a status interval or a minimum lap with a value sets it, unanswered, except
  // that a minimum lap of 0 is answered with the one in force, as a V1 did. The name isn't
  // answered, as nothing reads it.
  function settings(values) {
    if (values.statusIntervalMs) setStatusInterval(values.statusIntervalMs);
    if (values.minLapMs === 0) send(encodeRecord(TYPE.settings, [[0x26, "u32", minLapMs]]));
    else if (values.minLapMs) minLapMs = values.minLapMs;
  }

  // A record from a client, answered as a V1 answers it. State control, saving and the signal
  // statistics are never asked for, and do nothing here.
  function receive(raw) {
    if (!on || hung) return;
    const decoded = decodeRecord(raw);
    if (!decoded.fields || !decoded.crcOk || !decoded.lengthOk) return;
    const values = Object.fromEntries(decoded.fields.filter((f) => f.name && f.size > 0).map((f) => [f.name, f.value]));
    if (decoded.name === "descriptor") send(encodeRecord(TYPE.descriptor, [[0x20, "u32", FIRMWARE], [0x21, "u8", PROTOCOL_VERSION]]));
    else if (decoded.name === "time") sendTime();
    else if (decoded.name === "network") send(encodeRecord(TYPE.network, [[0x20, "u32", values.ping]]));
    else if (decoded.name === "rfSetup") rfSetup(decoded.fields);
    else if (decoded.name === "settings") settings(values);
    else if (decoded.name === "detectionCount" && values.until) {
      reported.filter((p) => p.number >= (values.from ?? 1) && p.number <= values.until).forEach((p) => send(passingRecord({ ...p, resent: true })));
    }
  }

  // At a bump's top, each timer slot tuned to it takes it as a passing if it rises past the
  // timer slot's threshold then, and isn't within the minimum lap of its last, and reports it some
  // time later, numbered as it is sent: held while the network is down.
  function judge(bump) {
    if (!on || hung) return;
    for (const slot of slots) {
      if (!slot.enabled || slot.frequencyMhz !== bump.frequencyMhz || bump.height <= slot.threshold) continue;
      const last = lastTopAtMs.get(slot.timerSlot);
      if (minLapMs > 0 && last !== undefined && bump.atMs - last < minLapMs) continue;
      lastTopAtMs.set(slot.timerSlot, bump.atMs);
      const peak = model.backgrounds[circuitOf(slot.timerSlot)] + bump.height;
      const reportAtMs = clock.now() + between(random, model.reportAfterMs);
      const heldUntilMs = drop !== null && reportAtMs >= drop.fromMs && reportAtMs < drop.untilMs ? drop.untilMs : reportAtMs;
      held.at(heldUntilMs, () => {
        const passing = { timerSlot: slot.timerSlot, number: reported.length + 1, timerMs: timerMs(bump.atMs), peak };
        reported.push(passing);
        send(passingRecord(passing));
      });
    }
  }

  powerOn(setup);

  return {
    name: "Virtual LapRF",
    timerSlots: TIMER_SLOTS,
    backgrounds: [...model.backgrounds],
    receive,
    judge,
    tune,
    sendTime,
    tuning: () => slots.map(({ timerSlot, enabled, frequencyMhz, threshold, gain }) => ({ timerSlot, enabled: enabled === 1, frequencyMhz, threshold, gain })),
    dropNetwork(range) {
      drop = range;
    },
    hang() {
      hung = true;
    },
    // Switched off and on: everything it held goes, it is back after `bootMs` as it comes up, its
    // clock from 0 and its passings from 1.
    restart(bootMs = BOOT_MS) {
      loops.cancelAll();
      held.cancelAll();
      on = false;
      hung = false;
      drop = null;
      clock.schedule(() => {
        if (closed) return;
        on = true;
        bootAtMs = clock.now();
        powerOn();
      }, bootMs);
    },
    close() {
      loops.cancelAll();
      held.cancelAll();
      on = false;
      closed = true;
    },
  };
}

// The virtual LapRF on a TCP port of `host` (127.0.0.1) for the LapRF driver, timing `pilots`;
// `port` 0 lets the system choose. Like a V1 it serves only its newest connection: an older one
// stays open and hears nothing; and of several records that arrive together it takes the first.
// `listen()` resolves to the address it listens on. `restart()`
// drops every connection and refuses new ones until it is back; `hang()` leaves them open and
// silent.
function createVirtualLaprfServer({ clock, random, pilots, host = "127.0.0.1", port = 0, bootMs = BOOT_MS }) {
  const sockets = new Set();
  let newest = null;
  let booting = false;
  const device = createVirtualLaprf({ clock, random, pilots, transmit: (bytes) => newest?.writable && newest.write(bytes) });
  pilots.watchedBy(device);

  const server = net.createServer((socket) => {
    if (booting) return socket.destroy();
    sockets.add(socket);
    newest = socket;
    const records = createRecordReader();
    // Of the records that arrive together, a V1 takes only the first (laprf.md, "What block E
    // showed").
    socket.on("data", (chunk) => {
      const [first] = records.push(chunk).filter((item) => item.raw);
      if (first && socket === newest) device.receive(first.raw);
    });
    socket.on("close", () => {
      sockets.delete(socket);
      if (newest === socket) newest = null;
    });
    // A client going away mid-write is the client's business.
    socket.on("error", () => {});
  });

  return {
    device,
    listen: () =>
      new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => resolve(server.address()));
      }),
    restart() {
      sockets.forEach((socket) => socket.destroy());
      newest = null;
      booting = true;
      device.restart(bootMs);
      clock.schedule(() => {
        booting = false;
      }, bootMs);
    },
    hang: () => device.hang(),
    close: () =>
      new Promise((resolve) => {
        device.close();
        sockets.forEach((socket) => socket.destroy());
        server.close(() => resolve());
      }),
  };
}

module.exports = { createVirtualLaprf, createVirtualLaprfServer };
