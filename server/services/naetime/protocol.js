"use strict";

// NaeTime's timer protocol, over TCP: packets in and out, and the fields of those the driver reads.
// Written from the timer's own firmware (github.com/Growney/NaeTime, its comms board, December 2026),
// never yet against a timer.
//
// A packet is a command (1 byte), a checksum (2), the payload's length (2) and the payload, all
// little-endian, between a start and an end byte. Any byte inside that could be taken for one of
// those is sent as an escape and itself plus ESCAPED_BY.

const START = 0x5a;
const END = 0x5b;
const ESCAPE = 0x5c;
const ESCAPED_BY = 0x40;
const TO_ESCAPE = new Set([START, END, ESCAPE, 0x03]);
const HEADER_BYTES = 5;
// Well past the longest the timer sends (about 170 bytes): more with no end byte isn't a packet.
const LONGEST_BYTES = 600;

const COMMANDS = {
  tune: 0x01,
  configureNode: 0x02,
  status: 0x03,
  setEnter: 0x04,
  setExit: 0x05,
  setEnabled: 0x06,
  requestSlots: 0x07,
  pass: 0x08,
  timeSync: 0x0e,
  setDetection: 0x0f,
  requestDetection: 0x10,
  detection: 0x11,
  rejected: 0x12,
  response: 0xfc,
  error: 0xfe,
  ack: 0xff,
};

// CRC-16 of `bytes`: the firmware's polynomial, 0x8005, taken from the other end.
function crc16(bytes) {
  let crc = 0xffff;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc & 0x8000 ? (crc << 1) ^ 0xa001 : crc << 1) & 0xffff;
  }
  return crc;
}

// The checksum counts itself as zero.
const checksumOf = (packet) => crc16(Buffer.concat([packet.subarray(0, 1), Buffer.alloc(2), packet.subarray(3)]));

// A packet's bytes before they are escaped, which is how the race log keeps one.
function packetOf(command, payload = Buffer.alloc(0)) {
  const packet = Buffer.alloc(HEADER_BYTES + payload.length);
  packet.writeUInt8(command, 0);
  packet.writeUInt16LE(payload.length, 3);
  payload.copy(packet, HEADER_BYTES);
  packet.writeUInt16LE(checksumOf(packet), 1);
  return packet;
}

// `packet` as it goes on the wire.
const framed = (packet) => Buffer.from([START, ...[...packet].flatMap((byte) => (TO_ESCAPE.has(byte) ? [ESCAPE, byte + ESCAPED_BY] : [byte])), END]);

// A packet, unescaped, as { command, payload }, or null for one damaged on the way.
function decodePacket(packet) {
  if (packet.length < HEADER_BYTES || packet.readUInt16LE(3) !== packet.length - HEADER_BYTES) return null;
  return checksumOf(packet) === packet.readUInt16LE(1) ? { command: packet[0], payload: packet.subarray(HEADER_BYTES) } : null;
}

// Splits the timer's bytes, however they arrive, into packets, unescaped. `push(chunk)` returns
// those it completes, which may be damaged (decodePacket). Bytes outside any packet are dropped.
function createPacketReader() {
  let packet = null;
  let escaped = false;
  function take(byte) {
    if (byte === START) {
      packet = [];
      escaped = false;
      return null;
    }
    if (packet === null) return null;
    if (byte === END) {
      const whole = Buffer.from(packet);
      packet = null;
      return whole;
    }
    if (byte === ESCAPE) {
      escaped = true;
      return null;
    }
    packet.push(escaped ? byte - ESCAPED_BY : byte);
    escaped = false;
    if (packet.length > LONGEST_BYTES) packet = null;
    return null;
  }
  return { push: (chunk) => [...chunk].map(take).filter((whole) => whole !== null) };
}

// The timer's times are microseconds since it was switched on, in 64 bits: a Number holds 285 years.
const timeAt = (payload, offset) => Number(payload.readBigUInt64LE(offset));

// The entries of `bytes` bytes each that fill `payload` from `offset`.
const entriesOf = (payload, offset, bytes) => Array.from({ length: Math.floor((payload.length - offset) / bytes) }, (_, idx) => payload.subarray(offset + idx * bytes, offset + (idx + 1) * bytes));

// Every slot's signal, the highest since the last status: `slots` is how many the timer has, and
// `levels` has those switched on. Slots are numbered from 0 here, as the timer has them.
const statusOf = (payload) => ({
  bootId: payload.readUInt32LE(8),
  slots: payload[12],
  levels: entriesOf(payload, 14, 11).map((entry) => ({ slot: entry[0], level: entry.readUInt16LE(9) })),
});

// A pass, with the slot's count of them since the timer was switched on. `us` is the pass's time,
// midway between the two sides of its peak.
const passOf = (payload) => ({ slot: payload[0], count: payload.readUInt16LE(1), bootId: payload.readUInt32LE(19), us: timeAt(payload, 23), peak: payload.readUInt16LE(39) });

// A peak the timer didn't count as a pass, and why.
const REJECTIONS = { 1: "too small", 2: "below typical", 3: "too long" };
const rejectedOf = (payload) => ({
  slot: payload[0],
  why: REJECTIONS[payload[1]] ?? payload[1],
  bootId: payload.readUInt32LE(18),
  us: timeAt(payload, 22),
  peak: payload.readUInt16LE(38),
  floor: payload.readUInt16LE(40),
  typical: payload.readUInt16LE(42),
});

// What each slot's detection is working from: its `floor` (the background as the timer follows it),
// its usual pass height (`typical`, 0 until it has seen one), and the level a pass starts at (`enter`),
// the timer's own unless `manual`.
const detectionOf = (payload) => ({
  bootId: payload.readUInt32LE(8),
  slots: entriesOf(payload, 13, 19).map((entry) => ({
    slot: entry[0],
    manual: (entry[2] & 2) !== 0,
    floor: entry.readUInt16LE(5),
    noise: entry.readUInt16LE(7),
    typical: entry.readUInt16LE(11),
    enter: entry.readUInt16LE(13),
  })),
});

// The answers to requests: each payload starts with the command it answers.
const timeSyncOf = (payload) => ({ sequence: payload.readUInt32LE(1), bootId: payload.readUInt32LE(5), us: (timeAt(payload, 9) + timeAt(payload, 17)) / 2 });
// Each slot's detection settings, as `settings`, the 13 bytes setDetection takes back, the first of
// which is whether the levels are automatic.
const detectionSettingsOf = (payload) => entriesOf(payload, 1, 14).map((entry) => ({ slot: entry[0], settings: Buffer.from(entry.subarray(1)) }));
// The frequency each slot is on, in slot order.
const frequenciesOf = (payload) => entriesOf(payload, 2, 12).map((entry) => entry.readUInt16LE(1));

const bytesOf = (...bytes) => Buffer.from(bytes);
const word = (value) => [value & 0xff, value >> 8];

// The packets the driver sends, not yet framed. The timer answers all but `sendStatus`.
const ALL_SLOTS = 0xff;
const requests = {
  // The band is only for the timer's own screen, which shows Raceband's names.
  tune: (slot, mhz) => packetOf(COMMANDS.tune, bytesOf(slot, 4, ...word(mhz))),
  setEnter: (slot, level) => packetOf(COMMANDS.setEnter, bytesOf(slot, ...word(level))),
  setExit: (slot, level) => packetOf(COMMANDS.setExit, bytesOf(slot, ...word(level))),
  switchOn: (slot) => packetOf(COMMANDS.setEnabled, bytesOf(slot, 1)),
  // `settings` as the timer gave them, with who sets its levels changed.
  setAutomatic: (slot, settings, automatic) => packetOf(COMMANDS.setDetection, bytesOf(slot, automatic ? 1 : 0, ...settings.subarray(1))),
  detectionSettings: () => packetOf(COMMANDS.requestDetection, bytesOf(ALL_SLOTS)),
  slots: () => packetOf(COMMANDS.requestSlots, bytesOf(ALL_SLOTS)),
  timeSync(sequence) {
    const payload = Buffer.alloc(4);
    payload.writeUInt32LE(sequence);
    return packetOf(COMMANDS.timeSync, payload);
  },
  // How many times a second to send its status. The timer's number and its reading rate, which it no
  // longer uses, go in the same message.
  sendStatus(timesASecond) {
    const payload = Buffer.alloc(9);
    payload.writeUInt8(1, 0);
    payload.writeInt32LE(timesASecond, 1);
    payload.writeInt32LE(timesASecond, 5);
    return packetOf(COMMANDS.configureNode, payload);
  },
};

module.exports = {
  COMMANDS,
  packetOf,
  framed,
  decodePacket,
  createPacketReader,
  statusOf,
  passOf,
  rejectedOf,
  detectionOf,
  timeSyncOf,
  detectionSettingsOf,
  frequenciesOf,
  requests,
};
