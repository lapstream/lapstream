// Identity colour for a pilot with no team, taken from their video channel.
//
// A pilot's colour is their team's when they have one. Without a team every overlay fell
// back to the same hardcoded accent, so a whole heat of unaffiliated pilots rendered
// identically — five purple tiles, five purple markers, nothing to tell them apart.
//
// The video channel is the natural substitute: it is always distinct within a heat (two
// pilots cannot share a frequency), the race director already thinks in it, and it is the
// one identifier that follows the pilot from heat to heat as they are reseated. Because
// it is resolved from the live frequency on every tick, a pilot moved to a different
// channel between heats simply changes colour — no stored state to go stale.
//
// The BANDS below are the standard LED colour ranges and the indices are Betaflight's
// LED_STRIP colour table, so a pilot's marker matches the colour their aircraft is lit up
// in. The HEX is not the LED value, though, and deliberately so.
//
// Nothing downstream of here drives an aircraft: these colours are only ever drawn on a
// broadcast graphic. The raw LED values are pure primaries (#FF0000, #00FF00, #0000FF)
// chosen to be unmistakable on a 5mm diode in daylight, and on a dark navy overlay they
// are garish and fight everything around them. What has to survive is the HUE, because
// that is what lets someone match the drone in the air to the row on the tower; a toned
// red still reads as the red drone.
//
// So each band carries a themed accent, and `ledHex` keeps the original for reference. This
// is the only list: overlays and admin pages draw the hex they are sent, the same in every
// overlay theme, since a channel colour identifies a quad (docs/overlays.md, "Styling").
//
// The set was chosen by search rather than by eye, against two tests: every accent clears
// 3:1 against the default overlay theme's surfaces, and no two are closer than dE 15.7
// under normal vision, protanopia, deuteranopia or tritanopia. That second test is why the
// accents vary in LIGHTNESS as well as hue -- with eight hues around the wheel, red/green
// vision deficiency collapses several of them together, and lightness is the only axis left
// that still separates a blue channel from a violet one.
//
// FREQUENCY IS THE KEY, NOT THE BAND LABEL. R7 and F8 are both 5880 MHz — the same
// channel under two names — so they must colour identically, and keying on the label
// would give two pilots on one frequency two different colours. Ranges are exclusive at
// the lower bound and inclusive at the upper, exactly as the LED table publishes them.
//
// Two consequences worth knowing:
//   - Raceband R4 (5769) lands in the YELLOW band alongside F2/F3. The published table
//     omits it from its "Channels" column, but the range is what governs.
//   - The whole of Lowband (5362–5621) is below 5672, so every L channel is WHITE. That
//     is correct per the table; it only matters if a heat is flown entirely on Lowband,
//     where the colours would stop distinguishing anyone.
const CHANNEL_COLOR_BANDS = [
  { maxFrequency: 5672, name: "WHITE", ledIndex: 1, hex: "#ccd6e4", ledHex: "#FFFFFF" },
  { maxFrequency: 5711, name: "RED", ledIndex: 2, hex: "#dd4f55", ledHex: "#FF0000" },
  { maxFrequency: 5750, name: "ORANGE", ledIndex: 3, hex: "#d4803b", ledHex: "#FF8000" },
  { maxFrequency: 5789, name: "YELLOW", ledIndex: 4, hex: "#f2b134", ledHex: "#FFFF00" },
  { maxFrequency: 5829, name: "GREEN", ledIndex: 6, hex: "#65c19f", ledHex: "#00FF00" },
  { maxFrequency: 5867, name: "BLUE", ledIndex: 10, hex: "#3987e5", ledHex: "#0000FF" },
  { maxFrequency: 5906, name: "DARK_VIOLET", ledIndex: 11, hex: "#b078c4", ledHex: "#7F00FF" },
  { maxFrequency: Infinity, name: "DEEP_PINK", ledIndex: 13, hex: "#d55496", ledHex: "#FF0080" },
];

// The band a frequency falls in, or null when there is no usable frequency. Returns the
// whole record so callers can reach the name/index for a legend without re-deriving it.
function channelColorBand(frequency) {
  const mhz = Number(frequency);
  if (!Number.isFinite(mhz) || mhz <= 0) return null;
  return CHANNEL_COLOR_BANDS.find((band) => mhz <= band.maxFrequency) || null;
}

// Just the hex, which is what the pilot records carry. Null for a pilot with no
// frequency, so callers can keep their own fallback rather than being handed a colour
// that means nothing.
function colorForFrequency(frequency) {
  return channelColorBand(frequency)?.hex || null;
}

module.exports = {
  CHANNEL_COLOR_BANDS,
  channelColorBand,
  colorForFrequency,
};
