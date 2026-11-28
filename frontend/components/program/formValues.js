// Loose form input as a number, or undefined so it is left out of the request rather than
// sent as NaN.
export function numericOrUndefined(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}
