import { expect, it } from "vitest";
import { isNewer } from "@/lib/versions";

it.each([
  ["0.5.2", "0.5.1", true],
  ["0.10.0", "0.9.4", true],
  ["1.0.0", "0.9.4", true],
  ["0.5.1", "0.5.1", false],
  ["0.5.9", "0.6.0", false],
])("%s newer than %s: %s", (version, other, newer) => {
  expect(isNewer(version, other)).toBe(newer);
});
