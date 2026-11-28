"use strict";

// The random draws a simulated race is flown from, shared by the mock (a simulated race system)
// and the made-up races (a simulated timer), so the two fly the same kind of race. Each draws
// from the random source it is given, in a fixed order: the mock's seeded races, which its tests
// and the replay tool's mock run compare, depend on that order.

// A repeatable random source for `seed`: a linear congruential generator, numbers in [0, 1).
function seededRandom(seed) {
  let value = seed;
  return () => {
    value = (value * 1664525 + 1013904223) % 4294967296;
    return value / 4294967296;
  };
}

// The centre of a lap's time on the mock's track, a 5-inch club track.
const NOMINAL_LAP_MS = 35000;

// One lap's time in ms, spread around `nominalMs` as the mock's laps always have been. Written
// so that the default gives exactly the mock's numbers (12000 and 22000 ms).
function drawLapMs(random, nominalMs = NOMINAL_LAP_MS) {
  const centred = Math.max((nominalMs * 22) / 35, nominalMs + ((nominalMs * 12) / 35) * (random() - 0.5));
  return centred * (0.92 + random() * 0.15);
}

// A pilot's holeshot: ms from the start to first reaching the timing line. The captures ranged
// from 1.8 to 16.7 s, the long tail being pilots holding back or in trouble; 1.5 to 8 s is the
// normal spread without every race looking like a shambles.
function drawHoleshotMs(random) {
  return 1500 + random() * 6500;
}

module.exports = { seededRandom, drawLapMs, drawHoleshotMs };
