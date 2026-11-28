const test = require("node:test");
const assert = require("node:assert");
const { colorForFrequency, channelColorBand, CHANNEL_COLOR_BANDS } = require("../services/channelColor");
const { enrichPilots } = require("../services/adapters/adapterUtils");

// Every channel a club actually flies, against the published LED colour table. Written
// out in full rather than derived from the same ranges the implementation uses, so the
// test would catch a boundary being moved by one.
const CHANNELS = [
  ["R1", 5658, "WHITE"],
  ["R2", 5695, "RED"],
  ["R3", 5732, "ORANGE"],
  ["F1", 5740, "ORANGE"],
  ["F2", 5760, "YELLOW"],
  // R4 is absent from the published Channels column but its frequency lands here.
  ["R4", 5769, "YELLOW"],
  ["F3", 5780, "YELLOW"],
  ["F4", 5800, "GREEN"],
  ["R5", 5806, "GREEN"],
  ["F5", 5820, "GREEN"],
  ["F6", 5840, "BLUE"],
  ["R6", 5843, "BLUE"],
  ["F7", 5860, "BLUE"],
  ["R7", 5880, "DARK_VIOLET"],
  ["F8", 5880, "DARK_VIOLET"],
  ["R8", 5917, "DEEP_PINK"],
];

test("every race channel maps to its published LED colour", () => {
  CHANNELS.forEach(([label, mhz, expected]) => {
    assert.strictEqual(
      channelColorBand(mhz)?.name,
      expected,
      `${label} (${mhz} MHz) should be ${expected}`
    );
  });
});

// R7 and F8 are the same 5880 MHz channel under two band names. Keying on the label
// rather than the frequency would hand two pilots on one channel two different colours.
test("two names for one frequency give one colour", () => {
  assert.strictEqual(colorForFrequency(5880), colorForFrequency(5880));
  assert.strictEqual(channelColorBand(5880).name, "DARK_VIOLET");
});

// The table is published as "> lower <= upper", so each boundary belongs to the band
// below it. Off-by-one here would silently recolour a channel sitting on an edge.
test("band boundaries are inclusive at the top, exclusive at the bottom", () => {
  assert.strictEqual(channelColorBand(5672).name, "WHITE");
  assert.strictEqual(channelColorBand(5673).name, "RED");
  assert.strictEqual(channelColorBand(5711).name, "RED");
  assert.strictEqual(channelColorBand(5712).name, "ORANGE");
  assert.strictEqual(channelColorBand(5906).name, "DARK_VIOLET");
  assert.strictEqual(channelColorBand(5907).name, "DEEP_PINK");
});

test("no frequency yields no colour rather than a meaningless one", () => {
  [null, undefined, 0, -1, "", "not a number", NaN].forEach((value) => {
    assert.strictEqual(colorForFrequency(value), null, `${JSON.stringify(value)} should give null`);
  });
});

test("the bands are ordered and every one carries a hex", () => {
  CHANNEL_COLOR_BANDS.forEach((band, idx) => {
    assert.match(band.hex, /^#[0-9a-f]{6}$/i, `${band.name} needs a hex`);
    assert.match(band.ledHex, /^#[0-9a-f]{6}$/i, `${band.name} needs its source LED hex`);
    if (idx > 0) {
      assert.ok(
        band.maxFrequency > CHANNEL_COLOR_BANDS[idx - 1].maxFrequency,
        "bands must ascend, or find() would pick the wrong one"
      );
    }
  });
});

// --- How it reaches a pilot ----------------------------------------------------------
test("a teamless pilot takes their channel colour; a team always wins", () => {
  const [teamless, teamed] = enrichPilots(
    [
      { id: "1", name: "Teamless", videoFrequency: 5917, color: null },
      { id: "2", name: "Teamed", videoFrequency: 5917, color: "#123456" },
    ],
    []
  );

  assert.strictEqual(teamless.color, colorForFrequency(5917), "channel colour fills in");
  assert.strictEqual(
    teamless.teamColor,
    null,
    "teamColor must stay null: nothing should render team identity for a pilot with no team"
  );
  assert.strictEqual(teamed.color, "#123456", "a team colour is never overridden by the channel");
  assert.strictEqual(teamed.teamColor, "#123456");
});

// The colour is resolved from the live frequency every tick, so a pilot reseated onto a
// different channel between heats simply changes colour -- there is no stored value to go
// stale, which is the whole reason this is derived rather than persisted.
test("moving a pilot to another channel changes their colour", () => {
  const onR1 = enrichPilots([{ id: "1", videoFrequency: 5658, color: null }], [])[0];
  const onR8 = enrichPilots([{ id: "1", videoFrequency: 5917, color: null }], [])[0];
  // The themed accents, not the raw LED primaries: what is drawn on a graphic is toned
  // for a dark navy overlay, and the palette lives in channelColor.js beside `ledHex`.
  // Written out rather than derived so that changing a palette value is a deliberate act
  // with a failing test attached, not something that slips through.
  assert.strictEqual(onR1.color, "#ccd6e4", "R1 is the WHITE band");
  assert.strictEqual(onR8.color, "#d55496", "R8 is the DEEP_PINK band");
  assert.notStrictEqual(onR1.color, onR8.color);
});

test("a pilot with no frequency and no team is left for the overlay to default", () => {
  const [pilot] = enrichPilots([{ id: "1", videoFrequency: null, color: null }], []);
  assert.strictEqual(pilot.color, null);
});
