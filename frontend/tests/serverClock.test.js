import { expect, test } from "vitest";
import { nextClockOffset } from "../lib/serverClock";

// The server's clock seen from the overlay PC, from the feed's `sentAtMs` (lib/serverClock.js).

// Feeds messages sent at `sentAt` and arriving `transit` ms later on a clock `behindMs` behind
// the server's; returns the estimate after each.
function estimates(messages, behindMs) {
  let state = null;
  return messages.map(({ sentAt, transit }) => {
    state = nextClockOffset(state, sentAt, sentAt - behindMs + transit);
    return state.offsetMs;
  });
}

test("the offset is the server's clock less this PC's, closest from the quickest message", () => {
  const offsets = estimates(
    [
      { sentAt: 10_000, transit: 40 },
      { sentAt: 11_000, transit: 5 },
      { sentAt: 12_000, transit: 60 },
    ],
    1500
  );
  expect(offsets).toEqual([1460, 1495, 1495]);
});

test("with no messages, or ones without a send time, the offset is 0 and holds", () => {
  expect(nextClockOffset(null, undefined, 5000)).toEqual({ samples: [], offsetMs: 0 });
  const state = nextClockOffset(null, 10_000, 9000);
  expect(nextClockOffset(state, null, 9500)).toBe(state);
});

test("a clock that drifts is followed once its old messages leave the window", () => {
  const quick = Array.from({ length: 20 }, (_, i) => ({ sentAt: i * 1000, transit: 0 }));
  let state = null;
  quick.forEach(({ sentAt }) => (state = nextClockOffset(state, sentAt, sentAt - 2000)));
  expect(state.offsetMs).toBe(2000);
  // The PC's clock is corrected by a second; twenty messages later the estimate has followed.
  for (let i = 20; i < 40; i++) state = nextClockOffset(state, i * 1000, i * 1000 - 1000);
  expect(state.offsetMs).toBe(1000);
});
