const test = require("node:test");
const assert = require("node:assert");
const { TYPE, crc16, encodeRecord, decodeRecord, createRecordReader, requests } = require("../services/laprf/protocol");

// The LapRF's framing and fields as docs/timers/laprf.md describes them. Nothing here has met a
// real timer yet; these pin down the reading of ImmersionRC's demo, so a capture that disagrees
// shows where the reading was wrong.

const fieldsOf = (record) => record.fields.map(({ name, value }) => [name, value]);

// A record around a body of fields built by hand, for a field the encoder has no kind for.
function recordWithBody(type, body) {
  const raw = Buffer.alloc(8 + body.length);
  raw[0] = 0x5a;
  raw.writeUInt16LE(raw.length, 1);
  raw.writeUInt16LE(type, 5);
  body.copy(raw, 7);
  raw[raw.length - 1] = 0x5b;
  raw.writeUInt16LE(crc16(raw), 3);
  return raw;
}

test("the CRC is CRC-16/ARC", () => {
  assert.strictEqual(crc16(Buffer.from("123456789")), 0xbb3d);
});

test("a request matches the worked example in ImmersionRC's protocol sheet", () => {
  // "Query RF Setup for slot 1": its CRC's 0x5A goes out escaped as 5c 9a.
  assert.strictEqual(requests.rfSetup([1]).toString("hex"), "5a0b00195c9a02da0101015b");
});

test("a passing record survives the round trip, escaped bytes included", () => {
  // Slot 0x5B and a passing number holding 0x5A and 0x5C, all three escaped on the wire.
  const sent = encodeRecord(TYPE.passing, [
    [0x01, "u8", 0x5b],
    [0x21, "u32", 0x5c5a],
    [0x02, "u64", "123456789012"],
  ]);
  assert.strictEqual(sent.indexOf(0x5b), sent.length - 1, "the only raw end byte is the last");
  assert.strictEqual(sent.lastIndexOf(0x5a), 0, "the only raw start byte is the first");

  const record = decodeRecord(sent);
  assert.deepStrictEqual([record.name, record.crcOk, record.lengthOk], ["passing", true, true]);
  assert.deepStrictEqual(fieldsOf(record), [
    ["slot", 0x5b],
    ["passingNumber", 0x5c5a],
    ["time", "123456789012"],
  ]);
});

test("a damaged record is decoded and flagged, and an unknown field is kept by its size", () => {
  const sent = Buffer.from(encodeRecord(TYPE.status, [[0x21, "u16", 12000], [0x7e, "u32", 7]]));
  // The unknown field's low byte, the fourth from the end: 7 arrives as 6.
  sent[sent.length - 5] ^= 0x01;
  const record = decodeRecord(sent);
  assert.strictEqual(record.crcOk, false);
  assert.deepStrictEqual(fieldsOf(record), [
    ["voltageMv", 12000],
    [null, 6],
  ]);
});

test("the reader cuts a stream into records, across chunks, and reports stray bytes", () => {
  const one = encodeRecord(TYPE.time, [[0x02, "u64", 5]]);
  const two = requests.rfSetup([1]);
  const stream = Buffer.concat([Buffer.from([0x01, 0x02]), one, two]);
  const reader = createRecordReader();
  const items = [...reader.push(stream.subarray(0, 6)), ...reader.push(stream.subarray(6))];
  assert.deepStrictEqual(items[0], { junk: Buffer.from([0x01, 0x02]) });
  assert.deepStrictEqual(
    items.slice(1).map((item) => decodeRecord(item.raw).name),
    ["time", "rfSetup"]
  );
});

test("the requests are laid out as the demo sends them", () => {
  const time = decodeRecord(requests.time());
  assert.deepStrictEqual(time.fields.map(({ signature, size }) => [signature, size]), [[0x02, 0]], "a time field with no data");
  assert.deepStrictEqual(fieldsOf(decodeRecord(requests.rfSetup())).map(([, slot]) => slot), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepStrictEqual(fieldsOf(decodeRecord(requests.setSlot(3, 5732))), [
    ["slot", 3],
    ["enabled", 1],
    ["frequencyMhz", 5732],
  ]);
  assert.deepStrictEqual(fieldsOf(decodeRecord(requests.rssiStream(0))), [
    ["enable", 0],
    ["intervalMs", 1000],
  ]);
  assert.deepStrictEqual(fieldsOf(decodeRecord(requests.statusInterval(500))), [["statusIntervalMs", 500]]);
  assert.deepStrictEqual(fieldsOf(decodeRecord(requests.setThreshold(6, 1000))), [
    ["slot", 6],
    ["threshold", 1000],
  ]);
  assert.deepStrictEqual(fieldsOf(decodeRecord(requests.setGain(2, 40))), [
    ["slot", 2],
    ["gain", 40],
  ]);
  assert.deepStrictEqual(fieldsOf(decodeRecord(requests.slotOff(4))), [
    ["slot", 4],
    ["enabled", 0],
  ]);
  assert.deepStrictEqual(fieldsOf(decodeRecord(requests.slotOff(4, 5769))), [
    ["slot", 4],
    ["enabled", 0],
    ["frequencyMhz", 5769],
  ]);
  assert.deepStrictEqual(
    decodeRecord(requests.settings()).fields.map(({ name, size }) => [name, size]),
    [
      ["name", 0],
      ["statusIntervalMs", 0],
      ["minLapMs", 0],
    ],
    "each setting asked for with no data"
  );
  assert.deepStrictEqual(fieldsOf(decodeRecord(requests.minLap(3000))), [["minLapMs", 3000]]);
  assert.deepStrictEqual(fieldsOf(decodeRecord(requests.resend(3, 7))), [
    ["from", 3],
    ["until", 7],
  ]);
  assert.deepStrictEqual(fieldsOf(decodeRecord(requests.ping(42))), [["ping", 42]]);
  assert.deepStrictEqual(decodeRecord(requests.version()).fields, [], "an empty descriptor record");
});

test("the sheet's fields are named, a version reads as dotted numbers and a name as text", () => {
  const descriptor = encodeRecord(TYPE.descriptor, [[0x20, "u32", 0x04030201], [0x21, "u8", 1]]);
  assert.deepStrictEqual(fieldsOf(decodeRecord(descriptor)), [
    ["firmware", "1.2.3.4"],
    ["protocolVersion", 1],
  ]);
  const passing = encodeRecord(TYPE.passing, [[0x22, "u16", 900], [0x23, "u16", 1]]);
  assert.deepStrictEqual(fieldsOf(decodeRecord(passing)), [
    ["peakHeight", 900],
    ["flags", 1],
  ]);
  // Ten bytes, the name and then zeros.
  const name = Buffer.alloc(12);
  name.writeUInt8(0x20, 0);
  name.writeUInt8(10, 1);
  name.write("LapRF", 2, "latin1");
  const settings = decodeRecord(recordWithBody(TYPE.settings, name));
  assert.deepStrictEqual(fieldsOf(settings), [["name", "LapRF"]]);
});
