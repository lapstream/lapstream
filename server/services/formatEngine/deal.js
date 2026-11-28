"use strict";

// Seeded PRNG, so a random draw comes out the same every time for a given seed.
function mulberry32(seed) {
  let a = seed | 0;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// FNV-1a, to turn a seed plus a node id into a PRNG seed.
function hashString(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// Standard bracket order for `size` seeds (1 v size, then 4 v 5...), so seeds 1 and 2 can only
// meet in the last race. `size` must be a power of two.
function bracketOrder(size) {
  let order = [1];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((seed) => [seed, n + 1 - seed]);
  }
  return order;
}

// The top seed of each of `k` first-round races, in bracket order.
function bracketTops(k) {
  const order = bracketOrder(2 * k);
  const tops = [];
  for (let i = 0; i < order.length; i += 2) tops.push(Math.min(order[i], order[i + 1]));
  return tops;
}

// Deals `n` ranked positions (0-based) into line-ups with the given capacities.
// Returns the positions per line-up and the ones that did not fit, the latter in ranking order.
// `bracket` snakes seeds across the races, so it expects every line-up to hold the same count.
function deal(seeding, n, capacities, rng) {
  const count = capacities.length;
  const outs = capacities.map(() => []);
  const total = capacities.reduce((sum, cap) => sum + cap, 0);
  const order = [...Array(n).keys()];
  if (seeding === "random") {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
  }
  if (seeding === "bracket") {
    const perRace = capacities[0] || 0;
    const tops = bracketTops(count);
    for (let race = 0; race < count; race++) {
      for (let row = 0; row < perRace; row++) {
        const seed = row % 2 === 0 ? row * count + tops[race] : (row + 1) * count + 1 - tops[race];
        if (seed <= n) outs[race].push(seed - 1);
      }
    }
  } else if (seeding === "snake" || seeding === "random") {
    // Across the line-ups and back, a seat at a time, skipping full ones. A random draw is
    // spread the same way: filled in turn, spare seats would leave its last heats short or
    // empty, and an empty heat holds up the running order.
    const target = Math.min(n, total);
    let placed = 0;
    for (let pass = 0; placed < target; pass++) {
      for (let pos = 0; pos < count && placed < target; pos++) {
        const lineup = pass % 2 === 0 ? pos : count - 1 - pos;
        if (outs[lineup].length < capacities[lineup]) outs[lineup].push(order[placed++]);
      }
    }
  } else {
    let lineup = 0;
    for (let k = 0; k < Math.min(n, total); k++) {
      while (lineup < count && outs[lineup].length >= capacities[lineup]) lineup++;
      if (lineup >= count) break;
      outs[lineup].push(order[k]);
    }
  }
  const used = new Set(outs.flat());
  return { outs, rest: [...Array(n).keys()].filter((i) => !used.has(i)) };
}

module.exports = { deal, bracketOrder, mulberry32, hashString };
