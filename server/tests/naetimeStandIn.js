const net = require("net");
const { once } = require("events");
const { COMMANDS, createPacketReader, decodePacket, framed, packetOf } = require("../services/naetime/protocol");

// A stand-in NaeTime timer on this machine, talking as its firmware's source does, and the packets it
// sends, for the tests of the driver and of race control on one.

const u16 = (value) => [value & 0xff, value >> 8];
const u32 = (value) => [...u16(value & 0xffff), ...u16(value >>> 16)];
const u64 = (value) => [...u32(value >>> 0), ...u32(Math.floor(value / 2 ** 32))];
const eight = (valueOf) => Array.from({ length: 8 }, (_, slot) => valueOf(slot));

// The timer's packets, not framed. `levels` and `slots` are by slot, null for one switched off.
const packets = {
  status: ({ bootId = 1, us = 0, levels = eight(() => 4000) } = {}) =>
    packetOf(COMMANDS.status, Buffer.from([...u64(us), ...u32(bootId), levels.length, 0xff, ...levels.flatMap((level, slot) => (level === null ? [] : [slot, ...u64(us), ...u16(level)]))])),
  detection: ({ bootId = 1, slots }) =>
    packetOf(
      COMMANDS.detection,
      Buffer.from([
        ...u64(0),
        ...u32(bootId),
        slots.length,
        ...slots.flatMap(({ manual = false, floor = 4000, noise = 50, typical = 0, enter }, slot) => [slot, 0, manual ? 2 : 0, ...[floor, floor, noise, 0, typical, enter, enter - 1000, 0].flatMap(u16)]),
      ])
    ),
  pass: ({ slot, count, us, bootId = 1, peak = 30000 }) =>
    packetOf(COMMANDS.pass, Buffer.from([slot, ...u16(count), ...u64(us - 1000), ...u64(us + 1000), ...u32(bootId), ...u64(us), ...u64(us), ...u16(peak), ...u16(4000), ...u16(29000)])),
  rejected: ({ slot, why, us, bootId = 1, peak }) =>
    packetOf(COMMANDS.rejected, Buffer.from([slot, why, ...u64(us - 1000), ...u64(us + 1000), ...u32(bootId), ...u64(us), ...u64(us), ...u16(peak), ...u16(4000), ...u16(29000)])),
  clock: ({ sequence, us, bootId = 1 }) => packetOf(COMMANDS.response, Buffer.from([COMMANDS.timeSync, ...u32(sequence), ...u32(bootId), ...u64(us), ...u64(us)])),
};

// What a slot has of its own on the timer, as a club might have left it: the last eleven bytes of
// `settings`, after whether its levels are automatic, are nothing Lapstream may change.
const slotAsLeft = (slot) => ({ mhz: 5658 + slot * 37, enter: 20000, exit: 18000, on: false, settings: Buffer.from([1, 65, 50, 50, 50, ...u16(5000 + slot), ...u16(1000), ...u16(300), ...u16(250)]) });

// Takes the change in `packet` for one of `slots`: what each command writes, in the timer's own setup.
const WRITES = {
  [COMMANDS.tune]: (slot, payload) => (slot.mhz = payload.readUInt16LE(2)),
  [COMMANDS.setEnter]: (slot, payload) => (slot.enter = payload.readUInt16LE(1)),
  [COMMANDS.setExit]: (slot, payload) => (slot.exit = payload.readUInt16LE(1)),
  [COMMANDS.setEnabled]: (slot, payload) => (slot.on = payload[1] === 1),
  [COMMANDS.setDetection]: (slot, payload) => (slot.settings = Buffer.from(payload.subarray(1))),
};

// What the timer answers a request with, by command, for its `slots`.
const answerTo = {
  [COMMANDS.requestDetection]: (slots) => slots.flatMap(({ settings }, slot) => [slot, ...settings]),
  [COMMANDS.requestSlots]: (slots) => [0xff, ...slots.flatMap(({ mhz, enter, exit }) => [4, ...u16(mhz), ...u16(enter), ...u16(exit), 0, 0, 0, ...u16(0)])],
  [COMMANDS.timeSync]: (slots, payload, us, bootId) => [...payload, ...u32(bootId), ...u64(us), ...u64(us)],
};

// The stand-in, with `receivers` of them, on firmware that knows the commands `knows(command)` holds
// for. `replyTo(command, slot)` says how a change is answered: true, false to refuse it, changing
// nothing, or null for no answer. As the timer does, it serves one client and hangs up on any other;
// `busy` has it hang up on the first. `nowUs()` is its clock, and
// `bootId` what it calls this time it was switched on. `slots` is its setup, `changes(command)` the payloads it has had
// for one, and `send(packet)` sends its client one of `packets`.
async function standInNaetime({ receivers = 8, knows = () => true, replyTo = () => true, busy = false, nowUs = () => 5000, bootId = 1 } = {}) {
  const slots = Array.from({ length: receivers }, (_, slot) => slotAsLeft(slot));
  const heard = [];
  let client = null;
  const send = (packet) => client?.write(framed(packet));

  function write(command, payload) {
    const taken = payload[0] < receivers && replyTo(command, payload[0]);
    if (taken) WRITES[command](slots[payload[0]], payload);
    if (taken !== null) send(packetOf(taken ? COMMANDS.ack : COMMANDS.error, Buffer.from([command, ...payload])));
  }
  function take(raw) {
    const { command, payload } = decodePacket(raw);
    heard.push({ command, payload: [...payload] });
    if (!knows(command)) return;
    if (WRITES[command]) write(command, payload);
    else if (answerTo[command]) send(packetOf(COMMANDS.response, Buffer.from([command, ...answerTo[command](slots, payload, nowUs(), bootId)])));
  }

  const server = net.createServer((socket) => {
    socket.on("error", () => {});
    if (client || busy) return socket.end();
    client = socket;
    const reader = createPacketReader();
    socket.on("data", (chunk) => reader.push(chunk).forEach(take));
    socket.on("close", () => (client = null));
    return send(packets.status({ bootId, levels: slots.map(() => 4000) }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    port: server.address().port,
    slots,
    send,
    heard,
    changes: (command) => heard.filter((had) => had.command === command).map(({ payload }) => payload),
    dropConnection: () => client.destroy(),
    close() {
      client?.destroy();
      server.close();
    },
  };
}

module.exports = { packets, standInNaetime };
