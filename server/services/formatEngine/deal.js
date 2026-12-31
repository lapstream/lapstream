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

// Deals `order` across the line-ups and back, a seat at a time, skipping full ones.
function dealAcross(order, capacities) {
  const count = capacities.length;
  const outs = capacities.map(() => []);
  const target = Math.min(order.length, capacities.reduce((sum, cap) => sum + cap, 0));
  let placed = 0;
  for (let pass = 0; placed < target; pass++) {
    for (let pos = 0; pos < count && placed < target; pos++) {
      const lineup = pass % 2 === 0 ? pos : count - 1 - pos;
      if (outs[lineup].length < capacities[lineup]) outs[lineup].push(order[placed++]);
    }
  }
  return outs;
}

// Deals seeds into a bracket's first races, snaked across them, so every one must hold the same count.
function dealBracket(n, capacities) {
  const count = capacities.length;
  const tops = bracketTops(count);
  return capacities.map((cap, race) => {
    const seeds = [...Array(capacities[0] || 0).keys()].map((row) => (row % 2 === 0 ? row * count + tops[race] : (row + 1) * count + 1 - tops[race]));
    return seeds.filter((seed) => seed <= n).map((seed) => seed - 1);
  });
}

// How many of `n` pilots each line-up takes to come out as equal as it can: 5, 4 and 4 for 13. Each
// goes to the line-up with fewest, counting those `held` there by hand, the first of them if level.
function evenSizes(n, capacities, held) {
  const sizes = capacities.map(() => 0);
  for (let k = 0; k < n; k++) {
    const open = [...sizes.keys()].filter((i) => sizes[i] < capacities[i]);
    if (!open.length) break;
    const fewest = Math.min(...open.map((i) => sizes[i] + (held[i] || 0)));
    sizes[open.find((i) => sizes[i] + (held[i] || 0) === fewest)] += 1;
  }
  return sizes;
}

// Fills each line-up in turn with `sizes` of them.
function dealInTurn(order, sizes) {
  let start = 0;
  return sizes.map((size) => order.slice(start, (start += size)));
}

// Deals `n` ranked positions (0-based) into line-ups with the given capacities.
// Returns the positions per line-up and the ones that did not fit, the latter in ranking order.
// `fill` is "top" or "even", for ranking order and a random draw alone; unset, ranking order fills
// from the top and a random draw evenly. `held` is how many each line-up already has by hand.
function deal(seeding, n, capacities, rng, { fill = null, held = [] } = {}) {
  const order = [...Array(n).keys()];
  if (seeding === "random") {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
  }
  let outs;
  if (seeding === "bracket") outs = dealBracket(n, capacities);
  else if (seeding === "snake" || (seeding === "random" && fill !== "top")) outs = dealAcross(order, capacities);
  else outs = dealInTurn(order, fill === "even" ? evenSizes(n, capacities, held) : capacities);
  const used = new Set(outs.flat());
  return { outs, rest: [...Array(n).keys()].filter((i) => !used.has(i)) };
}

// The order a draw, with these changes made by hand (handChanges.js), deals its pilots in: the index in `input` of each, or null for a seat kept empty. Those placed or
// withdrawn by hand aren't dealt, and one changed since the deal was settled (`sinceDealt`, lateEntries.js) keeps the
// place in it they had, whoever else has gone.
function dealOrder({ pins, withdrawn, sinceDealt }, input) {
  const out = new Set(withdrawn);
  const dealt = (p) => !p || !(p in pins || out.has(p));
  const order = [...input.keys()].filter((idx) => dealt(input[idx].p) && !(input[idx].p in sinceDealt));
  Object.entries(sinceDealt)
    .filter(([, { seat }]) => Number.isInteger(seat))
    .sort(([, a], [, b]) => a.seat - b.seat)
    .forEach(([p, { seat }]) => {
      const idx = input.findIndex((it) => it.p === p);
      order.splice(seat, 0, idx >= 0 && dealt(p) ? idx : null);
    });
  return order;
}

module.exports = { deal, dealOrder, bracketOrder, mulberry32, hashString };
