// Whether `version` comes after `other`, both as "1.2.3".
export function isNewer(version, other) {
  const [a, b] = [version, other].map((each) => each.split(".").map(Number));
  const at = a.findIndex((part, idx) => part !== b[idx]);
  return at >= 0 && a[at] > b[at];
}
