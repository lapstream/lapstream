"use strict";

const { bracketOrder } = require("./deal");

// Elimination brackets, built into a node group (docs/design/format-graph.md).
//
// The FAI and MultiGP double elimination brackets are transcribed from their rule books, race
// for race, so a bracket built here is the published chart. A seat is a seed ("s16": 16th
// after qualifying) or a place in an earlier race ("2@7": 2nd in race 7), in the chart's
// order. Races run in the rule book's numbering, which is already an order where no race runs
// before the races that feed it. `places` lists the classification below the final, top
// first, as each rule book's table does: an entry of several seats is a knockout tier, placed
// by the group's rule.
//
// A bracket with `singleElimination` can also be run without its losers' side, built from its
// first round (singleElimination below). The heads-up brackets are not from a rule book; they
// are built (headsUp) from a size.

// W = winners' side, L = losers' side (FAI's "double elimination sequence").
const W = "W";
const L = "L";

// FAI Sporting Code Section 4, Volume F9 Drone Sports (2026, version 2), Annex C.3: 16 pilots.
const FAI16 = {
  name: "FAI, 16 pilots",
  source: "FAI Sporting Code Section 4, Volume F9 (2026 V2), Annex C.3",
  size: 16,
  perRace: 4,
  races: [
    [1, W, 1, ["s16", "s1", "s8", "s9"]],
    [2, W, 1, ["s13", "s4", "s5", "s12"]],
    [3, W, 1, ["s14", "s3", "s6", "s10"]],
    [4, W, 1, ["s15", "s2", "s7", "s11"]],
    [5, L, 1, ["4@1", "3@2", "3@3", "4@4"]],
    [6, L, 1, ["4@2", "3@1", "3@4", "4@3"]],
    [7, W, 2, ["2@1", "1@1", "1@2", "2@2"]],
    [8, W, 2, ["2@3", "1@3", "1@4", "2@4"]],
    [9, L, 2, ["4@8", "2@6", "1@5", "3@7"]],
    [10, L, 2, ["4@7", "2@5", "1@6", "3@8"]],
    [11, L, 3, ["2@9", "1@9", "1@10", "2@10"]],
    [12, W, 3, ["2@7", "1@7", "1@8", "2@8"]],
    [13, L, 4, ["4@12", "2@11", "1@11", "3@12"]],
  ],
  final: ["2@13", "2@12", "1@12", "1@13"],
  places: [["3@13"], ["4@13"], ["3@11"], ["4@11"], ["3@9", "4@9", "3@10", "4@10"], ["3@5", "4@5", "3@6", "4@6"]],
  rule: "seed",
  winNeedsDistance: false,
  singleElimination: { source: "FAI Sporting Code Section 4, Volume F9 (2026 V2), Annexes C.2 and C.4" },
};

// The same, Annex B.3: 32 pilots.
const FAI32 = {
  name: "FAI, 32 pilots",
  source: "FAI Sporting Code Section 4, Volume F9 (2026 V2), Annex B.3",
  size: 32,
  perRace: 4,
  races: [
    [1, W, 1, ["s32", "s1", "s16", "s24"]],
    [2, W, 1, ["s25", "s8", "s9", "s17"]],
    [3, W, 1, ["s27", "s6", "s11", "s19"]],
    [4, W, 1, ["s29", "s4", "s13", "s21"]],
    [5, W, 1, ["s30", "s3", "s14", "s22"]],
    [6, W, 1, ["s28", "s5", "s12", "s20"]],
    [7, W, 1, ["s26", "s7", "s10", "s18"]],
    [8, W, 1, ["s31", "s2", "s15", "s23"]],
    [9, W, 2, ["2@1", "1@1", "1@2", "2@2"]],
    [10, W, 2, ["2@3", "1@3", "1@4", "2@4"]],
    [11, W, 2, ["2@5", "1@5", "1@6", "2@6"]],
    [12, W, 2, ["2@7", "1@7", "1@8", "2@8"]],
    [13, L, 1, ["4@1", "3@2", "3@3", "4@4"]],
    [14, L, 1, ["4@5", "3@6", "3@7", "4@8"]],
    [15, L, 1, ["4@2", "3@1", "3@4", "4@3"]],
    [16, L, 1, ["4@6", "3@5", "3@8", "4@7"]],
    [17, L, 2, ["3@9", "2@15", "1@16", "4@10"]],
    [18, L, 2, ["3@11", "2@13", "1@14", "4@12"]],
    [19, L, 2, ["3@10", "2@16", "1@15", "4@9"]],
    [20, L, 2, ["3@12", "2@14", "1@13", "4@11"]],
    [21, L, 3, ["2@19", "1@17", "1@18", "2@20"]],
    [22, L, 3, ["2@17", "1@19", "1@20", "2@18"]],
    [23, W, 3, ["2@9", "1@9", "1@10", "2@10"]],
    [24, W, 3, ["2@11", "1@11", "1@12", "2@12"]],
    [25, L, 4, ["3@23", "1@21", "2@22", "4@24"]],
    [26, L, 4, ["3@24", "1@22", "2@21", "4@23"]],
    [27, L, 5, ["2@25", "1@25", "1@26", "2@26"]],
    [28, W, 4, ["2@23", "1@23", "1@24", "2@24"]],
    [29, L, 6, ["3@28", "1@27", "2@27", "4@28"]],
  ],
  final: ["2@29", "2@28", "1@28", "1@29"],
  places: [
    ["3@29"],
    ["4@29"],
    ["3@27"],
    ["4@27"],
    ["3@25", "4@25", "3@26", "4@26"],
    ["3@21", "4@21", "3@22", "4@22"],
    ["3@17", "4@17", "3@18", "4@18", "3@19", "4@19", "3@20", "4@20"],
    ["3@13", "4@13", "3@14", "4@14", "3@15", "4@15", "3@16", "4@16"],
  ],
  rule: "seed",
  winNeedsDistance: false,
  singleElimination: { source: "FAI Sporting Code Section 4, Volume F9 (2026 V2), Annexes B.2 and B.4" },
};

// The winners' side of FAI's 64 is regular -- each race takes the top two of a pair of races
// -- so it is listed as the pairs; the first round and the losers' side are as the chart has
// them.
const pairOf = (a, b) => [`2@${a}`, `1@${a}`, `1@${b}`, `2@${b}`];

// The same, Annex A.3: 64 pilots.
const FAI64 = {
  name: "FAI, 64 pilots",
  source: "FAI Sporting Code Section 4, Volume F9 (2026 V2), Annex A.3",
  size: 64,
  perRace: 4,
  races: [
    [1, W, 1, ["s64", "s1", "s32", "s48"]],
    [2, W, 1, ["s49", "s16", "s17", "s33"]],
    [3, W, 1, ["s57", "s8", "s25", "s41"]],
    [4, W, 1, ["s51", "s14", "s19", "s35"]],
    [5, W, 1, ["s61", "s4", "s29", "s45"]],
    [6, W, 1, ["s53", "s12", "s21", "s37"]],
    [7, W, 1, ["s59", "s6", "s27", "s43"]],
    [8, W, 1, ["s55", "s10", "s23", "s39"]],
    [9, W, 1, ["s56", "s9", "s24", "s40"]],
    [10, W, 1, ["s60", "s5", "s28", "s44"]],
    [11, W, 1, ["s54", "s11", "s22", "s38"]],
    [12, W, 1, ["s62", "s3", "s30", "s46"]],
    [13, W, 1, ["s52", "s13", "s20", "s36"]],
    [14, W, 1, ["s58", "s7", "s26", "s42"]],
    [15, W, 1, ["s50", "s15", "s18", "s34"]],
    [16, W, 1, ["s63", "s2", "s31", "s47"]],
    ...[...Array(8).keys()].map((i) => [17 + i, W, 2, pairOf(2 * i + 1, 2 * i + 2)]),
    [25, L, 1, ["4@1", "3@2", "3@3", "4@4"]],
    [26, L, 1, ["4@5", "3@6", "3@7", "4@8"]],
    [27, L, 1, ["4@2", "3@1", "3@4", "4@3"]],
    [28, L, 1, ["4@6", "3@5", "3@8", "4@7"]],
    [29, L, 1, ["4@9", "3@10", "3@11", "4@12"]],
    [30, L, 1, ["4@13", "3@14", "3@15", "4@16"]],
    [31, L, 1, ["4@10", "3@9", "3@12", "4@11"]],
    [32, L, 1, ["4@14", "3@13", "3@16", "4@15"]],
    [33, L, 2, ["3@17", "2@31", "1@32", "4@18"]],
    [34, L, 2, ["3@19", "2@29", "1@30", "4@20"]],
    [35, L, 2, ["3@18", "2@32", "1@31", "4@17"]],
    [36, L, 2, ["3@20", "2@30", "1@29", "4@19"]],
    [37, L, 2, ["3@21", "2@26", "1@25", "4@22"]],
    [38, L, 2, ["3@23", "2@28", "1@27", "4@24"]],
    [39, L, 2, ["3@22", "2@25", "1@26", "4@21"]],
    [40, L, 2, ["3@24", "2@27", "1@28", "4@23"]],
    [41, L, 3, ["2@35", "1@33", "1@34", "2@36"]],
    [42, L, 3, ["2@33", "1@35", "1@36", "2@34"]],
    [43, L, 3, ["2@39", "1@37", "1@38", "2@40"]],
    [44, L, 3, ["2@37", "1@39", "1@40", "2@38"]],
    ...[...Array(4).keys()].map((i) => [45 + i, W, 3, pairOf(17 + 2 * i, 18 + 2 * i)]),
    [49, L, 4, ["3@45", "2@43", "1@44", "4@46"]],
    [50, L, 4, ["3@47", "2@41", "1@42", "4@48"]],
    [51, L, 4, ["3@46", "2@44", "1@43", "4@45"]],
    [52, L, 4, ["3@48", "2@42", "1@41", "4@47"]],
    [53, L, 5, ["2@51", "1@49", "1@50", "2@52"]],
    [54, L, 5, ["2@49", "1@51", "1@52", "2@50"]],
    [55, W, 4, pairOf(45, 46)],
    [56, W, 4, pairOf(47, 48)],
    [57, L, 6, ["3@55", "1@53", "2@54", "4@56"]],
    [58, L, 6, ["3@56", "1@54", "2@53", "4@55"]],
    [59, L, 7, ["2@57", "1@57", "1@58", "2@58"]],
    [60, W, 5, pairOf(55, 56)],
    [61, L, 8, ["3@60", "1@59", "2@59", "4@60"]],
  ],
  final: ["2@61", "2@60", "1@60", "1@61"],
  places: [
    ["3@61"],
    ["4@61"],
    ["3@59"],
    ["4@59"],
    ["3@57", "4@57", "3@58", "4@58"],
    ["3@53", "4@53", "3@54", "4@54"],
    [49, 50, 51, 52].flatMap((r) => [`3@${r}`, `4@${r}`]),
    [41, 42, 43, 44].flatMap((r) => [`3@${r}`, `4@${r}`]),
    [33, 34, 35, 36, 37, 38, 39, 40].flatMap((r) => [`3@${r}`, `4@${r}`]),
    [25, 26, 27, 28, 29, 30, 31, 32].flatMap((r) => [`3@${r}`, `4@${r}`]),
  ],
  rule: "seed",
  winNeedsDistance: false,
  singleElimination: { source: "FAI Sporting Code Section 4, Volume F9 (2026 V2), Annexes A.2 and A.4" },
};

// MultiGP 2026 Rule Book, 7.9.1: 16 pilots. Its final (race 14) is Chase the Ace, 7.9.2.
const MULTIGP16 = {
  name: "MultiGP, 16 pilots",
  source: "MultiGP Rule Book (2026), 7.9.1 and 7.9.2",
  size: 16,
  perRace: 4,
  races: [
    [1, W, 1, ["s3", "s6", "s11", "s14"]],
    [2, W, 1, ["s2", "s7", "s10", "s15"]],
    [3, W, 1, ["s4", "s5", "s12", "s13"]],
    [4, W, 1, ["s1", "s8", "s9", "s16"]],
    [5, L, 1, ["3@1", "4@1", "3@2", "4@2"]],
    [6, W, 2, ["1@1", "2@1", "1@2", "2@2"]],
    [7, L, 1, ["3@3", "4@3", "3@4", "4@4"]],
    [8, W, 2, ["1@3", "2@3", "1@4", "2@4"]],
    [9, L, 2, ["1@5", "2@5", "3@6", "4@6"]],
    [10, L, 2, ["1@7", "2@7", "3@8", "4@8"]],
    [11, W, 3, ["1@6", "2@6", "1@8", "2@8"]],
    [12, L, 3, ["1@9", "2@9", "1@10", "2@10"]],
    [13, L, 4, ["1@12", "2@12", "3@11", "4@11"]],
  ],
  final: ["1@11", "2@11", "1@13", "2@13"],
  finalNumber: 14,
  places: [["3@13"], ["4@13"], ["3@12"], ["4@12"], ["3@9", "3@10"], ["4@9", "4@10"], ["3@5", "3@7"], ["4@5", "4@7"]],
  rule: "seed",
  // An Ace is winning AND completing the last lap.
  winNeedsDistance: true,
  defaultFinal: "untilWon",
  // 7.9.2's optional Ironman clause; see ironmanOf in evaluate.js.
  ironman: true,
};

const BRACKETS = { fai16: FAI16, fai32: FAI32, fai64: FAI64, multigp16: MULTIGP16 };
// The brackets whose rule book has an Ironman clause, for a node group's settings.
const IRONMAN_BRACKETS = Object.keys(BRACKETS).filter((key) => BRACKETS[key].ironman);
const HEADS_UP = { headsUp8: 8, headsUp16: 16 };
const BRACKET_NAMES = {
  ...Object.fromEntries(Object.entries(BRACKETS).map(([key, b]) => [key, b.name])),
  headsUp8: "Heads-up, 8 pilots",
  headsUp16: "Heads-up, 16 pilots",
};

// A heads-up double elimination (2 per race, the winner goes through) for 8 or 16 pilots, in
// the same shape as a rule-book bracket. Seeded so seeds 1 and 2 can only meet in the winners'
// final. Losers drop in against the losers' side crossed, so a first-round pair can't meet
// again straight away. Places below the grand final come off the losers' side, a round at a
// time. With `reset`, a second grand final runs if the losers'-side pilot wins the first.
function headsUp(size) {
  const races = [];
  let n = 0;
  const add = (lane, round, seats) => {
    n += 1;
    races.push([n, lane, round, seats]);
    return n;
  };
  const order = bracketOrder(size);
  const winners = [];
  let round = [];
  for (let i = 0; i < size; i += 2) round.push(add(W, 1, [`s${order[i]}`, `s${order[i + 1]}`]));
  winners.push(round);
  const rounds = Math.log2(size);
  // The winners' side, so later rounds can be fed from it.
  for (let t = 2; t <= rounds; t++) {
    const prev = winners[winners.length - 1];
    round = [];
    for (let j = 0; j < prev.length; j += 2) round.push(add(W, t, [`1@${prev[j]}`, `1@${prev[j + 1]}`]));
    winners.push(round);
  }
  const losers = [];
  let lb = [];
  for (let j = 0; j < winners[0].length; j += 2) lb.push(add(L, 1, [`2@${winners[0][j]}`, `2@${winners[0][j + 1]}`]));
  losers.push(lb);
  let lbRound = 1;
  for (let t = 2; t <= rounds; t++) {
    const dropping = winners[t - 1];
    lbRound += 1;
    const prev = lb;
    lb = prev.map((race, j) => add(L, lbRound, [`1@${race}`, `2@${dropping[dropping.length - 1 - j]}`]));
    losers.push(lb);
    if (lb.length > 1) {
      lbRound += 1;
      const before = lb;
      lb = [];
      for (let j = 0; j < before.length; j += 2) lb.push(add(L, lbRound, [`1@${before[j]}`, `1@${before[j + 1]}`]));
      losers.push(lb);
    }
  }
  const winnersFinal = winners[winners.length - 1][0];
  const losersFinal = lb[0];
  return {
    name: BRACKET_NAMES[`headsUp${size}`],
    source: null,
    size,
    perRace: 2,
    races,
    final: [`1@${winnersFinal}`, `1@${losersFinal}`],
    losersFinal,
    places: losers
      .slice()
      .reverse()
      .map((roundRaces) => roundRaces.map((race) => `2@${race}`)),
    rule: "tie",
    winNeedsDistance: false,
    headsUp: true,
    singleElimination: { source: null },
  };
}

// `def` without its losers' side: its first round, then the top half of each pair of races
// into one race, down to two semi-finals and the final. FAI's charts without the double
// elimination sequence are exactly this, so they are built rather than transcribed. With
// `smallFinal`, the semi-finals' other places race for the places below the final; without,
// they are the first knockout tier, which FAI leaves unsaid (F9U.6.5.1: it "may" be run).
function singleElimination(def, smallFinal) {
  const through = def.perRace / 2;
  const pair = (a, b) => (def.perRace === 4 ? pairOf(a, b) : [`1@${a}`, `1@${b}`]);
  const outOf = (race) => [...Array(def.perRace - through).keys()].map((i) => `${through + i + 1}@${race}`);
  const races = def.races.filter(([, , , seats]) => seats.every((s) => s.startsWith("s")));
  const rounds = [races.map(([number]) => number)];
  let number = Math.max(...rounds[0]);
  while (rounds[rounds.length - 1].length > 2) {
    const prev = rounds[rounds.length - 1];
    const round = [];
    for (let j = 0; j < prev.length; j += 2) {
      number += 1;
      races.push([number, W, rounds.length + 1, pair(prev[j], prev[j + 1])]);
      round.push(number);
    }
    rounds.push(round);
  }
  const [semi1, semi2] = rounds[rounds.length - 1];
  const below = rounds.slice(0, -1).reverse().map((round) => round.flatMap(outOf));
  return {
    name: def.name,
    source: def.singleElimination.source,
    size: def.size,
    perRace: def.perRace,
    races,
    // FAI's chart names the semi-finals rather than numbering them.
    names: { [semi1]: { title: "Semi 1", code: "S1" }, [semi2]: { title: "Semi 2", code: "S2" } },
    final: pair(semi1, semi2),
    // In FAI's order: 4th, 3rd of semi 1, then 3rd, 4th of semi 2.
    smallFinal: smallFinal ? [...outOf(semi1).reverse(), ...outOf(semi2)] : null,
    places: smallFinal ? below : [[...outOf(semi1), ...outOf(semi2)], ...below],
    rule: def.rule,
    winNeedsDistance: def.winNeedsDistance,
    headsUp: Boolean(def.headsUp),
  };
}

// The definition of a bracket by its key, as double elimination or, where the bracket has
// one, single elimination with or without a small final. Null for a key or a single
// elimination that doesn't exist.
function bracketDefinition(key, { doubleElimination = true, smallFinal = false } = {}) {
  const def = BRACKETS[key] || (HEADS_UP[key] ? headsUp(HEADS_UP[key]) : null);
  if (!def || doubleElimination) return def;
  return def.singleElimination ? singleElimination(def, smallFinal) : null;
}

// The brackets that can be run as single elimination, for a node group's settings.
const SINGLE_BRACKETS = Object.keys(BRACKET_NAMES).filter((key) => bracketDefinition(key).singleElimination);

module.exports = { bracketDefinition, BRACKET_NAMES, IRONMAN_BRACKETS, SINGLE_BRACKETS };
