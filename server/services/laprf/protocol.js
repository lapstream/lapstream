"use strict";

// The ImmersionRC LapRF's binary protocol (docs/timers/laprf.md): framing, escaping, the CRC,
// records decoded into fields, and the requests the capture tool sends. From ImmersionRC's
// protocol sheet (version 1.2, Aug 2017) and its GPL-3.0 demo;
// none of the demo's code is copied, as that doc explains.
//
// A record on the wire is 0x5A | length u16 | CRC u16 | type u16 | fields | 0x5B, numbers
// little-endian, each field `signature u8 | size u8 | data`. Inside it, 0x5A, 0x5B and 0x5C are
// sent as 0x5C then the byte plus 0x40.

const SOR = 0x5a;
const EOR = 0x5b;
const ESC = 0x5c;
// The demo drops anything this long; a run of bytes past it without an end byte is noise.
const MAX_LENGTH = 1024;

const TYPE = {
  rssi: 0xda01,
  rfSetup: 0xda02,
  stateControl: 0xda04,
  dataDump: 0xda05,
  calibrationLog: 0xda06,
  settings: 0xda07,
  descriptor: 0xda08,
  passing: 0xda09,
  status: 0xda0a,
  detectionCount: 0xda0b,
  time: 0xda0c,
  network: 0xda0d,
  error: 0xffff,
};
const TYPE_NAME = Object.fromEntries(Object.entries(TYPE).map(([name, code]) => [code, name]));

// Fields the sheet says any record may carry. Its times are in microseconds: since the timer
// started, it says for passings and status, and since 1970 for the time record. An unset timer
// (V1, firmware 6.0.0.1, 15 Nov) gave its time since power-on there too, to the millisecond.
const COMMON = { 0x01: ["slot", "u8"], 0x02: ["time", "u64"], 0x03: ["statusFlags", "u16"] };

// Each record type's own fields by signature, from the sheet: [name, how its value reads]. A
// field not listed, or one whose size isn't the one listed, is still decoded, by its size.
const FIELDS = {
  passing: { 0x20: ["decoderId", "u32"], 0x21: ["passingNumber", "u32"], 0x22: ["peakHeight", "u16"], 0x23: ["flags", "u16"] },
  status: { 0x21: ["voltageMv", "u16"], 0x22: ["rssi", "f32"], 0x23: ["gateState", "u8"], 0x24: ["detectionCount", "u32"] },
  rssi: {
    0x20: ["min", "f32"],
    0x21: ["max", "f32"],
    0x22: ["mean", "f32"],
    0x23: ["samples", "u32"],
    0x24: ["enable", "u8"],
    0x25: ["intervalMs", "u32"],
    0x26: ["deviation", "f32"],
  },
  rfSetup: {
    0x20: ["enabled", "u16"],
    0x21: ["channel", "u16"],
    0x22: ["band", "u16"],
    0x23: ["threshold", "f32"],
    0x24: ["gain", "u16"],
    0x25: ["frequencyMhz", "u16"],
  },
  settings: {
    0x20: ["name", "text"],
    0x22: ["statusIntervalMs", "u16"],
    0x25: ["saveSettings", "u8"],
    0x26: ["minLapMs", "u32"],
    0x27: ["moduleEnabled", "u8"],
  },
  descriptor: { 0x20: ["firmware", "version"], 0x21: ["protocolVersion", "u8"] },
  stateControl: { 0x20: ["race", "u8"], 0x21: ["calibration", "u8"], 0x22: ["dataDump", "u8"], 0x23: ["staticCalibration", "u8"] },
  calibrationLog: { 0x20: ["peakHeight", "f32"], 0x21: ["peakNumber", "u16"], 0x22: ["baseline", "u16"] },
  detectionCount: { 0x20: ["count", "u32"], 0x21: ["from", "u32"], 0x22: ["until", "u32"] },
  // The demo also reads a 0x20 here, which the sheet doesn't list.
  time: { 0x20: ["timerTime", "u64"] },
  network: { 0x20: ["ping", "u32"] },
};

const SIZE = { u8: 1, u16: 2, u32: 4, u64: 8, f32: 4, version: 4 };

const hex = (bytes) => Buffer.from(bytes).toString("hex");

// CRC-16/ARC (polynomial 0x8005 reflected, initial value 0, no final XOR), which is what the
// demo's table-driven CRC works out to. Its check value, over "123456789", is 0xBB3D.
function crc16(bytes) {
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? (crc >>> 1) ^ 0xa001 : crc >>> 1;
  }
  return crc;
}

// A whole unescaped record as sent: the start and end bytes stay as they are.
function escape(record) {
  const out = [record[0]];
  for (const byte of record.subarray(1, record.length - 1)) {
    if (byte === SOR || byte === EOR || byte === ESC) out.push(ESC, byte + 0x40);
    else out.push(byte);
  }
  out.push(record[record.length - 1]);
  return Buffer.from(out);
}

// The other way. A trailing escape byte with nothing after it is dropped.
function unescape(raw) {
  const out = [];
  for (let i = 0; i < raw.length; i += 1) {
    if (raw[i] !== ESC) out.push(raw[i]);
    else if (i + 1 < raw.length) out.push(raw[(i += 1)] - 0x40);
  }
  return Buffer.from(out);
}

// One field's bytes: signature, size, then the value as `kind` says ("empty" sends no data,
// which is how the demo asks for the time).
function fieldBytes(signature, kind, value) {
  if (kind === "empty") return Buffer.from([signature, 0]);
  const data = Buffer.alloc(SIZE[kind]);
  if (kind === "u8") data.writeUInt8(value);
  else if (kind === "u16") data.writeUInt16LE(value);
  else if (kind === "u32") data.writeUInt32LE(value);
  else if (kind === "u64") data.writeBigUInt64LE(BigInt(value));
  else data.writeFloatLE(value);
  return Buffer.concat([Buffer.from([signature, data.length]), data]);
}

// A record ready to send, escaped. `fields` are [signature, kind, value].
function encodeRecord(type, fields = []) {
  const body = Buffer.concat(fields.map(([signature, kind, value]) => fieldBytes(signature, kind, value)));
  const record = Buffer.alloc(8 + body.length);
  record[0] = SOR;
  record.writeUInt16LE(record.length, 1);
  record.writeUInt16LE(type, 5);
  body.copy(record, 7);
  record[record.length - 1] = EOR;
  record.writeUInt16LE(crc16(record), 3);
  return escape(record);
}

// A field's value: as `kind` reads it when the size fits, else as an unsigned number of
// whatever size it has. A u64 is a string, since JSON can't hold one as a number; a version is
// its four bytes as "1.2.3.4"; text is the characters up to the first zero.
function fieldValue(data, kind) {
  if (kind === "text") return data.toString("latin1").replace(/\0.*$/s, "");
  if (kind === "version" && data.length === 4) return [...data].join(".");
  const as = kind && SIZE[kind] === data.length ? kind : { 1: "u8", 2: "u16", 4: "u32", 8: "u64" }[data.length];
  if (as === "u8") return data.readUInt8(0);
  if (as === "u16") return data.readUInt16LE(0);
  if (as === "u32") return data.readUInt32LE(0);
  if (as === "u64") return data.readBigUInt64LE(0).toString();
  if (as === "f32") return Math.round(data.readFloatLE(0) * 1000) / 1000;
  return null;
}

// The fields of a record's body. Every field is kept, named or not, with its raw bytes; one
// that runs past the end of the record stops the reading and is reported.
function readFields(body, typeName) {
  const known = { ...COMMON, ...FIELDS[typeName] };
  const fields = [];
  let i = 0;
  while (i < body.length) {
    const signature = body[i];
    const size = body[i + 1];
    if (size === undefined || i + 2 + size > body.length) {
      fields.push({ signature, error: "runs past the end of the record", hex: hex(body.subarray(i)) });
      break;
    }
    const data = body.subarray(i + 2, i + 2 + size);
    const [name, kind] = known[signature] || [null, null];
    // A request names a field with no data, so a size of 0 is a question, not a fault.
    const sizeOk = !kind || !SIZE[kind] || size === 0 || SIZE[kind] === size;
    fields.push({ signature, name, size, value: fieldValue(data, kind), hex: hex(data), ...(sizeOk ? {} : { unexpectedSize: true }) });
    i += 2 + size;
  }
  return fields;
}

// One record as received, from its start byte to its end byte: its type, whether its length
// and CRC check out, and its fields.
function decodeRecord(raw) {
  const record = unescape(raw);
  if (record.length < 8) return { error: "too short to be a record", hex: hex(raw) };
  const crc = record.readUInt16LE(3);
  const type = record.readUInt16LE(5);
  const zeroed = Buffer.from(record);
  zeroed.writeUInt16LE(0, 3);
  return {
    type: `0x${type.toString(16).padStart(4, "0")}`,
    name: TYPE_NAME[type] || null,
    lengthOk: record.readUInt16LE(1) === record.length,
    crcOk: crc16(zeroed) === crc,
    fields: readFields(record.subarray(7, record.length - 1), TYPE_NAME[type]),
  };
}

// Cuts a byte stream into records. `push(chunk)` returns what the chunk completed, in order:
// `{ raw }` for a record from its start byte to its end byte, `{ junk }` for bytes outside any
// record (or a record cut short by a new start byte, or one that never ended).
function createRecordReader() {
  let record = null;
  let junk = [];
  return {
    push(chunk) {
      const out = [];
      const flushJunk = () => {
        if (junk.length) out.push({ junk: Buffer.from(junk) });
        junk = [];
      };
      for (const byte of chunk) {
        if (byte === SOR) {
          if (record) junk.push(...record);
          flushJunk();
          record = [byte];
        } else if (!record) {
          junk.push(byte);
        } else {
          record.push(byte);
          if (byte === EOR) {
            out.push({ raw: Buffer.from(record) });
            record = null;
          } else if (record.length > 2 * MAX_LENGTH) {
            junk.push(...record);
            record = null;
          }
        }
      }
      flushJunk();
      return out;
    },
  };
}

const ALL_SLOTS = [1, 2, 3, 4, 5, 6, 7, 8];

// What the capture tool can ask the timer, as the sheet and the demo ask it. Nothing here
// touches state control, whose race values include "shutdown" and "reset".
const requests = {
  // The timer's clock, read now.
  time: () => encodeRecord(TYPE.time, [[0x02, "empty"]]),
  // The firmware and protocol versions. The sheet says the timer sends its descriptor "on
  // empty message"; an empty descriptor record is our reading of that.
  version: () => encodeRecord(TYPE.descriptor),
  // A number the timer sends straight back, for timing the round trip.
  ping: (value) => encodeRecord(TYPE.network, [[0x20, "u32", value]]),
  // Each slot's frequency setup: the slots are named, with no values.
  rfSetup: (slots = ALL_SLOTS) => encodeRecord(TYPE.rfSetup, slots.map((slot) => [0x01, "u8", slot])),
  // One slot switched on at a frequency in MHz. This changes the timer's setup.
  setSlot: (slot, frequencyMhz) =>
    encodeRecord(TYPE.rfSetup, [
      [0x01, "u8", slot],
      [0x20, "u16", 1],
      [0x25, "u16", frequencyMhz],
    ]),
  // One slot switched off. Untried on a timer: the sheet doesn't say whether `enabled` 0 needs
  // the frequency beside it, as the demo sends it when switching on, so it can be given.
  slotOff: (slot, frequencyMhz = null) =>
    encodeRecord(TYPE.rfSetup, [
      [0x01, "u8", slot],
      [0x20, "u16", 0],
      ...(frequencyMhz === null ? [] : [[0x25, "u16", frequencyMhz]]),
    ]),
  // One slot's detection threshold, in ADC codes. This changes the timer's setup.
  setThreshold: (slot, codes) =>
    encodeRecord(TYPE.rfSetup, [
      [0x01, "u8", slot],
      [0x23, "f32", codes],
    ]),
  // One slot's gain, 0 (the lowest, 31.5 dB of attenuation) to 63. This changes the timer's setup.
  setGain: (slot, gain) =>
    encodeRecord(TYPE.rfSetup, [
      [0x01, "u8", slot],
      [0x24, "u16", gain],
    ]),
  // A status record every `ms` milliseconds.
  statusInterval: (ms) => encodeRecord(TYPE.settings, [[0x22, "u16", ms]]),
  // Settings asked for as the sheet asks for the time: each field with no data. The sheet doesn't
  // say how settings are read; asked for together, a V1 sent back only the name (15 Nov).
  settings: () =>
    encodeRecord(TYPE.settings, [
      [0x20, "empty"],
      [0x22, "empty"],
      [0x26, "empty"],
    ]),
  // The minimum lap time in milliseconds. This changes the timer's setup.
  minLap: (ms) => encodeRecord(TYPE.settings, [[0x26, "u32", ms]]),
  // Passings `from` to `until` by number, sent again.
  resend: (from, until) =>
    encodeRecord(TYPE.detectionCount, [
      [0x21, "u32", from],
      [0x22, "u32", until],
    ]),
  // Signal strength every `ms` milliseconds; 0 turns it off, sent as the demo sends it.
  rssiStream: (ms) =>
    encodeRecord(TYPE.rssi, [
      [0x24, "u8", ms ? 1 : 0],
      [0x25, "u32", ms || 1000],
    ]),
};

module.exports = { TYPE, crc16, encodeRecord, decodeRecord, createRecordReader, requests };
