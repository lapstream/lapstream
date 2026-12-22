const BANDS = [
  { id: "R", label: "Raceband", freqs: [5658, 5695, 5732, 5769, 5806, 5843, 5880, 5917] },
  { id: "F", label: "Fatshark", freqs: [5740, 5760, 5780, 5800, 5820, 5840, 5860, 5880] },
  { id: "L", label: "Lowband", freqs: [5362, 5399, 5436, 5473, 5510, 5547, 5584, 5621] },
];

const frequencyLabelMap = new Map();
const defaultOrder = [];
const orderSet = new Set();

BANDS.forEach(({ id, freqs }) => {
  freqs.forEach((frequency, idx) => {
    const label = `${id}${idx + 1}`;
    const existing = frequencyLabelMap.get(frequency);
    if (existing) {
      existing.push(label);
    } else {
      frequencyLabelMap.set(frequency, [label]);
    }
    if (!orderSet.has(frequency)) {
      orderSet.add(frequency);
      defaultOrder.push(frequency);
    }
  });
});

export const DEFAULT_FREQUENCY_ORDER = defaultOrder;

// Normalize input into a numeric frequency; returns null for invalid values.
function normalizeFrequency(value) {
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

// Return all catalog labels for a frequency (shared channels return multiple).
function getFrequencyLabels(value) {
  const freq = normalizeFrequency(value);
  if (!Number.isFinite(freq)) return [];
  return frequencyLabelMap.get(freq) || [];
}

export const FREQUENCY_PLACEHOLDER = "-";

// Format the label text for a frequency, or a placeholder for unknown values.
export function formatFrequencyLabel(value) {
  const labels = getFrequencyLabels(value);
  return labels.length ? labels.join("/") : FREQUENCY_PLACEHOLDER;
}

// Format a combined label + frequency number string for UI display.
export function formatFrequencyDisplay(value) {
  const freq = normalizeFrequency(value);
  if (!Number.isFinite(freq)) return FREQUENCY_PLACEHOLDER;
  return `${formatFrequencyLabel(freq)} (${freq})`;
}

// A list of channels as their names, "R1 R2 F2 F4 R7 R8". A channel with two names goes by its
// first, as sets like IMD6 are written.
export function channelListText(frequencies) {
  return (frequencies || []).map((frequency) => getFrequencyLabels(frequency)[0] ?? String(frequency)).join(" ");
}

// The channels races can be given, in frequency order, as a toggle's [value, label] pairs:
// Raceband, with IMD6's F2 and F4. Every standard set (raceRules.js on the server) is drawn from
// these.
export const RACE_CHANNEL_OPTIONS = [5658, 5695, 5732, 5760, 5769, 5800, 5806, 5843, 5880, 5917].map((mhz) => [mhz, channelListText([mhz])]);
