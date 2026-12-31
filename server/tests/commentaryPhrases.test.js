const test = require("node:test");
const assert = require("node:assert");
const { createPhrasebook, shippedPhrasebook, parseLibrary } = require("../services/commentary/phrases");
const { KINDS } = require("../services/commentary/kinds");

// The phrase library (docs/design/race-commentary-log.md, "The phrase library"): checked
// against the kinds when it loads, filled in the language's formats, picked at random from a
// seed and never the same template twice running.

test("the shipped library loads, with words for every kind of moment", () => {
  assert.doesNotThrow(() => shippedPhrasebook("en"));
  const fs = require("fs");
  const path = require("path");
  const sections = parseLibrary(fs.readFileSync(path.join(__dirname, "../services/commentary/phrases/en.txt"), "utf8"));
  const missing = Object.keys(KINDS).filter((kind) => !(sections[kind] || []).length);
  assert.deepStrictEqual(missing, []);
});

test("a library that names what its kind does not supply is refused when it loads", () => {
  const problems = (text) => {
    try {
      parseLibrary(text);
      return [];
    } catch (error) {
      return error.message.split("\n").slice(1);
    }
  };
  assert.deepStrictEqual(problems("[lead-change]\n{pilot} takes the lead on lap {lap}"), []);
  assert.deepStrictEqual(problems("[lead-change]\n{pilot3} leads"), ["line 2: [lead-change] has no {pilot3}"]);
  assert.deepStrictEqual(problems("[lead-chnage]\n{pilot} leads"), ["line 1: [lead-chnage] is not a kind of moment"]);
  assert.deepStrictEqual(problems("{pilot} leads"), ["line 1: a template before any [section]"]);
  assert.deepStrictEqual(problems("[lead-change]\n{pilot leads"), ["line 2: a brace that is not part of a {placeholder}"]);
});


test("values are written in the language: lists, places, ranges and times", () => {
  const book = createPhrasebook(
    "[rundown-out]\n{pilots} finish {finishes}\n[stakes-through]\n{places} through to {race}\n[winner]\n{pilot} wins, {time}"
  );
  assert.strictEqual(book.render({ kind: "rundown-out", values: { pilots: ["Hawk", "Spark", "Ziggy"], finishes: { from: 13, to: 16 } } }, 1).text, "Hawk, Spark and Ziggy finish 13th to 16th");
  assert.strictEqual(book.render({ kind: "rundown-out", values: { pilots: ["Hawk"], finishes: { from: 5, to: 5 } } }, 1).text, "Hawk finish 5th");
  assert.strictEqual(book.render({ kind: "stakes-through", values: { places: [1, 2], race: "Race 12" } }, 1).text, "1st and 2nd through to Race 12");
  assert.strictEqual(book.render({ kind: "winner", values: { pilot: "Spark", time: 23481 } }, 1).text, "Spark wins, 23.5 seconds");
  assert.strictEqual(book.render({ kind: "winner", values: { pilot: "Spark", time: 91234 } }, 1).text, "Spark wins, 1:31.2");
  assert.strictEqual(book.render({ kind: "winner", values: { pilot: "Spark", time: 59960 } }, 1).text, "Spark wins, 1:00.0");
  assert.strictEqual(book.render({ kind: "winner", values: { pilot: "Spark", time: 66000 } }, 1).text, "Spark wins, 1:06.0");
  const speed = createPhrasebook("[top-speed]\n{pilot}: {speed}").render({ kind: "top-speed", values: { pilot: "Spark", speed: 112.46 } }, 1);
  assert.deepStrictEqual(speed, { text: "Spark: 112.5 kph", spoken: "Spark: 112 kilometres an hour" });
  const laps = createPhrasebook("[consec-record]\n{pilot}: {laps}");
  assert.deepStrictEqual([1, 3].map((n) => laps.render({ kind: "consec-record", values: { pilot: "Spark", laps: n } }, 1).text), ["Spark: 1 lap", "Spark: 3 laps"]);
});

test("values are said for the ear: names and races without brackets or underscores, places as words, times in minutes", () => {
  const book = createPhrasebook(
    "[rundown-out]\n{pilots} finish {finishes}\n[stakes-through]\n{places} through to {race}\n[winner]\n{pilot} wins, {time}\n[ranking-complete]\n{ranking} is done"
  );
  const spoken = (kind, values) => book.render({ kind, values }, 1).spoken;
  assert.strictEqual(spoken("rundown-out", { pilots: ["Moxie_FPV", "(SpiralS)", "Ziggy"], finishes: { from: 13, to: 16 } }), "Moxie FPV, SpiralS and Ziggy finish thirteenth to sixteenth");
  assert.strictEqual(spoken("rundown-out", { pilots: ["Hawk"], finishes: { from: 30, to: 30 } }), "Hawk finish thirtieth");
  assert.strictEqual(spoken("stakes-through", { places: [1, 2, 21], race: "Bracket (Winners) 1-3" }), "first, second and twenty-first through to Bracket Winners 1-3");
  assert.strictEqual(spoken("stakes-through", { places: [100], race: "A Final" }), "100th through to A Final");
  assert.strictEqual(spoken("winner", { pilot: "Spark", time: 23481 }), "Spark wins, 23.5 seconds");
  assert.strictEqual(spoken("winner", { pilot: "Spark", time: 28000 }), "Spark wins, 28 seconds");
  assert.strictEqual(spoken("winner", { pilot: "Spark", time: 91234 }), "Spark wins, 1 minute 31.2");
  assert.strictEqual(spoken("winner", { pilot: "Spark", time: 66000 }), "Spark wins, 1 minute 6");
  assert.strictEqual(spoken("winner", { pilot: "Spark", time: 59960 }), "Spark wins, 1 minute");
  assert.strictEqual(spoken("winner", { pilot: "Spark", time: 120400 }), "Spark wins, 2 minutes 0.4");
  assert.strictEqual(spoken("ranking-complete", { ranking: "Qualifying (Open)" }), "Qualifying Open is done");
});

test("a pilot is said as their \"say it as\" spells them, in a name and in a list; written as ever", () => {
  const book = createPhrasebook("[lapped]\n{pilot} laps {lapped}\n[rundown-out]\n{pilots} finish {finishes}");
  const sayAs = new Map([["SuPeRNoVa", "Super Nova"]]);
  assert.deepStrictEqual(book.render({ kind: "lapped", values: { pilot: "SuPeRNoVa", lapped: "XO_XO" } }, 1, sayAs), {
    text: "SuPeRNoVa laps XO_XO",
    spoken: "Super Nova laps XO XO",
  });
  assert.strictEqual(book.render({ kind: "rundown-out", values: { pilots: ["Spark", "SuPeRNoVa"], finishes: { from: 3, to: 4 } } }, 1, sayAs).spoken, "Spark and Super Nova finish third to fourth");
});

test("a line is said with the template it is written with, its parts' too", () => {
  const book = createPhrasebook(
    "[result]\n{race} results: {pilots}\nThe results of {race}: {pilots}\nHere's {race}: {pilots}\n[heat-pilot]\n{pilot} with {laps} in {time}\n{pilot}, {laps}, {time}\n{pilot}: {time} for {laps}"
  );
  const moment = { kind: "result", values: { race: "Heat 1/6", pilots: ["P_1", "P_2"].map((pilot, i) => ({ kind: "heat-pilot", values: { pilot, laps: 3, time: 82612 + i * 13500 } })) } };
  const lines = [...Array(12).keys()].map((seed) => book.render(moment, seed));
  lines.forEach(({ text, spoken }) =>
    assert.strictEqual(spoken, text.replace("Heat 1/6", "Heat 1 of 6").replaceAll("P_", "P ").replace(/(\d):(\d\d\.\d)/g, "$1 minute $2"))
  );
  assert.ok(new Set(lines.map((line) => line.text)).size > 2, "the picks vary");
});

// A qualifying heat's result, its pilots worded part by part.
const heatResult = (...times) => ({
  kind: "result",
  values: {
    race: "Heat 1/6",
    pilots: times.map((time, i) => ({ kind: "heat-pilot", values: { pilot: `P${i + 1}`, laps: 3, time, board: null } })),
  },
});
const resultBook = () => createPhrasebook("[result]\n{race}: {winner} wins\n{race} results: {pilots}\n[heat-pilot]\n{pilot} with {laps} in {time}");

test("a line's times are said to tenths, or to as many places as tell them apart", () => {
  const book = resultBook();
  assert.strictEqual(book.render(heatResult(82612, 96140), 1).text, "Heat 1/6 results: P1 with 3 laps in 1:22.6; P2 with 3 laps in 1:36.1");
  assert.strictEqual(book.render(heatResult(82612, 82641), 1).text, "Heat 1/6 results: P1 with 3 laps in 1:22.61; P2 with 3 laps in 1:22.64");
  assert.strictEqual(book.render(heatResult(82612, 82614), 1).text, "Heat 1/6 results: P1 with 3 laps in 1:22.612; P2 with 3 laps in 1:22.614");
  assert.strictEqual(book.render(heatResult(82612, 82612), 1).text, "Heat 1/6 results: P1 with 3 laps in 1:22.6; P2 with 3 laps in 1:22.6", "a tie sounds like one");
});

test("parts are worded from their own sections, and one that can't be worded is left out", () => {
  const book = createPhrasebook("[result]\n{race}: {pilots}\n[heat-pilot]\n{pilot} in {time}, {board}\n{pilot} in {time}\n[board-up]\nup {gained} to {place}");
  const up = { kind: "board-up", values: { place: 2, gained: 3 } };
  const moment = heatResult(82612, 96140);
  moment.values.pilots[0].values.board = up;
  moment.values.pilots.push({ kind: "heat-pilot-none", values: { pilot: "P3", board: null } });
  assert.strictEqual(book.render(moment, 1).text, "Heat 1/6: P1 in 1:22.6, up 3 to 2nd; P2 in 1:36.1");
});

test("of the templates the values can fill, those that say the most are used", () => {
  const book = createPhrasebook("[result]\n{race}: {winner} wins from {second}\n{race}: {winner} wins\n{winner} wins");
  const lines = [1, 2, 3, 4].map((seed) => book.render({ kind: "result", values: { race: "Heat 1", winner: "Hawk", second: "Spark" } }, seed).text);
  assert.deepStrictEqual(new Set(lines), new Set(["Heat 1: Hawk wins from Spark"]));
});

test("a race is written as it is named and said with / as of, without brackets", () => {
  const book = createPhrasebook("[result-stands]\n{race}: {winner}");
  const line = (race) => book.render({ kind: "result-stands", values: { race, winner: "Hawk" } }, 1);
  assert.deepStrictEqual(line("Heat 3/6"), { text: "Heat 3/6: Hawk", spoken: "Heat 3 of 6: Hawk" }, "as the pit board shows it, and not said as a fraction");
  assert.deepStrictEqual(line("Round 1, Heat 3 of 6"), { text: "Round 1, Heat 3 of 6: Hawk", spoken: "Round 1, Heat 3 of 6: Hawk" });
  assert.deepStrictEqual(line("Bracket (Winners) 1-1"), { text: "Bracket (Winners) 1-1: Hawk", spoken: "Bracket Winners 1-1: Hawk" });
});

test("only templates the values can fill are used, and none at all says nothing", () => {
  const book = createPhrasebook("[result]\n{race}: {winner} wins from {second}\n{race}: {winner} wins");
  const alone = { kind: "result", values: { race: "Heat 1", winner: "Hawk", second: null } };
  assert.strictEqual(book.render(alone, 1).text, "Heat 1: Hawk wins");
  assert.strictEqual(book.render(alone, 2).text, "Heat 1: Hawk wins", "the only one it can fill, even if used last");
  assert.strictEqual(book.render({ kind: "result", values: { race: null, winner: "Hawk" } }, 3), null);
  assert.strictEqual(book.render({ kind: "lead-change", values: { pilot: "Hawk", lap: 2 } }, 4), null, "no section");
});

test("never one of the last two templates while that leaves a choice, and the same seeds pick the same lines", () => {
  const library = "[lead-change]\n{pilot} leads\n{pilot} takes the lead\n{pilot} is in front\n{pilot} goes first";
  const run = (text = library) => {
    const book = createPhrasebook(text);
    return [...Array(30).keys()].map((seed) => book.render({ kind: "lead-change", values: { pilot: "Hawk" } }, `10:${seed}`).text);
  };
  const lines = run();
  lines.slice(2).forEach((line, i) => assert.ok(![lines[i], lines[i + 1]].includes(line), `line ${i + 2} repeats one of the two before`));
  assert.strictEqual(new Set(lines).size, 4, "every template gets used");
  assert.deepStrictEqual(run(), lines, "a replay writes the same log");

  const two = run("[lead-change]\n{pilot} leads\n{pilot} takes the lead");
  two.slice(1).forEach((line, i) => assert.notStrictEqual(line, two[i], "of two, they take turns"));
});

test("a welcome says only what the event has", () => {
  const book = shippedPhrasebook("en");
  const word = (written, spoken = null) => ({ written, spoken });
  const say = (location, organiser) => book.render({ kind: "welcome", values: { event: word("Champs", "Champz"), location, organiser } }, "seed");
  assert.match(say(word("Leeds"), word("BDRA", "B D R A")).text, /This is Champs, .*from Leeds, hosted by BDRA$/);
  assert.match(say(word("Leeds"), word("BDRA", "B D R A")).spoken, /This is Champz, .*from Leeds, hosted by B D R A$/);
  assert.match(say(word("Leeds"), null).text, /This is Champs, .*from Leeds$/);
  assert.match(say(null, word("BDRA")).text, /This is Champs, hosted by BDRA$/);
  assert.match(say(null, null).text, /This is Champs$/);
});

test("a result of its own is named where the event has several, and the event where it has one", () => {
  const book = shippedPhrasebook("en");
  const values = { pilot: "Spark", second: "Hawk", third: "Ziggy", final: "A Final" };
  for (let seed = 0; seed < 12; seed += 1) {
    assert.match(book.render({ kind: "event-won", values: { ...values, result: "Pro" } }, seed).text, /\bPro\b/);
    assert.match(book.render({ kind: "event-won", values: { ...values, result: null } }, seed).text, /\bthe event\b/);
    assert.match(book.render({ kind: "bracket-out", values: { pilot: "Spark", place: 3, finishes: { from: 9, to: 12 }, result: "Pro" } }, seed).text, /9th to 12th in Pro$/);
  }
  assert.strictEqual(book.render({ kind: "rundown-out", values: { pilots: ["Hawk"], finishes: null, result: null } }, 1).text, "That is the end of the event for Hawk");
});
