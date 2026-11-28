const POSITION_PLACEHOLDER = "-";

export function displayPosition(position, hasProgress, placeholder = POSITION_PLACEHOLDER) {
  return hasProgress && Number.isFinite(position) ? position : placeholder;
}

// Return ordinal suffix for a position (null for invalid input).
export function ordinalSuffix(value) {
  if (!Number.isFinite(value)) return null;
  const v = Math.abs(Math.floor(value));
  const mod100 = v % 100;
  if (mod100 >= 11 && mod100 <= 13) return "th";
  const mod10 = v % 10;
  if (mod10 === 1) return "st";
  if (mod10 === 2) return "nd";
  if (mod10 === 3) return "rd";
  return "th";
}
