"use strict";

// The FPVGate capture tool's guided steps with drones (services/fpvgate/guide.js has what they
// run with, and the steps with the timer alone): stage 1's steps 7 and 8, stage 2's step 5, and
// stages 3 and 4 of docs/timing-hardware-testing.md. They take the doc's two drones, on R1 and R4,
// timed on timer slots 1 and 4, and wait for Enter whenever a drone is to be moved, plugged in or
// unplugged, so a measurement starts once it is done.
//
// Whoever walks or flies a drone can't see the screen, so everything to do is said before they
// leave, and only their Enter once back ends the step. A count of passes can't end it: lifting a
// drone near the timer sets off passes too.

const { SETTLE_S, round, named, byTimerSlot, meansOf, windowsOf, isMessage } = require("./guide");

// Each drone, and the timer slot (0-based) the run checks is on its channel before it starts.
const R1 = { channel: "R1", frequencyMhz: 5658, slot: 0 };
const R4 = { channel: "R4", frequencyMhz: 5769, slot: 3 };
// How long a drone on the pads is measured, as stage 3 says.
const ON_PADS_S = 40;
// Two passes closer than this came from one walk past and back.
const CLOSE_S = 3;
// For the timer to say a replay is over, which on a working link comes at once.
const REPLAY_WAIT_S = 10;

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : word.endsWith("s") ? "es" : "s"}`;

// Why the run can't start on the timer whose info is `info`: a sentence naming the timer slots
// not on their drone's channel, or null when both are.
function channelsMissing(info) {
  const drones = [R1, R4];
  const wrong = drones.filter((drone) => info.slots[drone.slot].frequencyMhz !== drone.frequencyMhz);
  if (!wrong.length) return null;
  const needs = drones.map((drone) => `timer slot ${drone.slot + 1} on ${drone.channel} (${drone.frequencyMhz} MHz)`).join(" and ");
  const now = wrong.map((drone) => `timer slot ${drone.slot + 1} is on ${info.slots[drone.slot].frequencyMhz} MHz`).join(" and ");
  const typed = wrong.map((drone) => `slot ${drone.slot + 1} ${drone.frequencyMhz}`).join(" and ");
  return `The run with drones needs ${needs}, but ${now}. Set ${wrong.length > 1 ? "them" : "it"} on the timer's own page, or type ${typed}.`;
}

// Our clock less the timer's, in ms, from the quickest round trip in the last minute of `pongs`
// (one every 5 seconds) since the timer last started; null before any.
function offsetOf(pongs) {
  const boot = pongs.at(-1)?.data.bootId;
  const recent = pongs.slice(-12).filter((pong) => pong.data.bootId === boot && typeof pong.roundTripMs === "number");
  if (!recent.length) return null;
  const quickest = recent.reduce((best, pong) => (pong.roundTripMs < best.roundTripMs ? pong : best));
  return quickest.ms - quickest.roundTripMs / 2 - quickest.data.us / 1000;
}

// A pass as a finding: its number, timer slot and peak, how long it was inside a crossing, and how
// long after its peak it arrived, by `offsetMs` (offsetOf) when there is one.
function passText(pass, offsetMs) {
  const inside = typeof pass.enterUs === "number" && typeof pass.exitUs === "number" ? `, ${round((pass.exitUs - pass.enterUs) / 1e6)} s from enter to exit` : "";
  const after = offsetMs === null || typeof pass.peakUs !== "number" ? "" : `, arriving ${Math.round(pass.arrivedMs - (pass.peakUs / 1000 + offsetMs))} ms after its peak`;
  return `Pass ${pass.seq ?? "with no number"} on timer slot ${pass.slot + 1}: peak ${pass.peak}${pass.rawPeak === undefined ? "" : ` (raw ${pass.rawPeak})`}${inside}${after}.`;
}

// The `passes` on timer slot `slot` that look like a walk past the timer: those peaking at least
// half as far above `background` as the strongest does. The rest come from handling the drone, or
// from its signal wavering about the enter level further off.
function walkedPast(passes, slot, background) {
  const own = passes.filter((pass) => pass.slot === slot);
  const strongest = Math.max(...own.map((pass) => pass.peak));
  return own.filter((pass) => pass.peak - background >= (strongest - background) / 2);
}

// What came back when `passes` were asked for again (`again`): how many, and whether each is as
// it first came, leaving aside when it arrived.
function replayVerdict(passes, again) {
  const differing = new Set();
  let missing = 0;
  for (const { arrivedMs, ...first } of passes) {
    const back = again.find((pass) => pass.seq === first.seq);
    if (!back) missing += 1;
    const keys = back ? new Set([...Object.keys(first), ...Object.keys(back)]) : [];
    for (const key of keys) if (JSON.stringify(first[key]) !== JSON.stringify(back[key])) differing.add(key);
  }
  const came = `${plural(again.length, "pass")} came back`;
  if (missing) return `${came}, and ${missing} of the ${passes.length} ${missing === 1 ? "wasn't" : "weren't"} among them`;
  return differing.size ? `${came}, differing from the first time in ${[...differing].join(", ")}` : `${came}, each as it came the first time`;
}

// Whether the timer seems to drop a pass that comes soon after another, from the `passes` on one
// timer slot over walks past and straight back, `walked` times past the timer in all. Weak passes
// count too, as one soon after another shows the same whatever made it. With none that close, a
// long crossing may hold both times past, as a pass comes only once the signal falls below exit.
function minimumLapVerdict(passes, walked) {
  if (!passes.length) return "No pass came.";
  const gaps = passes.slice(1).map((pass, idx) => round((pass.us - passes[idx].us) / 1e6));
  const shortest = Math.min(...gaps);
  const longest = round(Math.max(...passes.map((pass) => (pass.exitUs - pass.enterUs) / 1e6)));
  const said = `${plural(passes.length, "pass")} came for ${walked} times past the timer`;
  if (shortest < CLOSE_S) return `${said}, the closest two ${shortest} s apart, so the timer doesn't drop a pass that soon after another.`;
  if (longest >= CLOSE_S) return `${said}, none within ${CLOSE_S} s of another. That doesn't show a minimum lap: the signal stayed up for as long as ${longest} s at a time, long enough for the way out and the way back to be one pass.`;
  return `${said}, none within ${CLOSE_S} s of another, so the timer may be dropping a pass that comes that soon after one.`;
}

// How many `passes` there were, on which timer slots.
function passCounts(passes) {
  if (!passes.length) return "no passes";
  const bySlot = new Map();
  for (const pass of passes) bySlot.set(pass.slot, (bySlot.get(pass.slot) ?? 0) + 1);
  const where = [...bySlot].sort(([a], [b]) => a - b).map(([slot, count]) => `${count} on timer slot ${slot + 1}`);
  return `${plural(passes.length, "pass")}: ${where.join(", ")}`;
}

// Which timer slots were inside a crossing at the end of `frames`, as a sentence to follow a count
// of passes, or nothing when none was: their pass comes only once the signal falls.
function stillInside(frames) {
  const mask = frames.at(-1)?.inMask ?? 0;
  const inside = frames[0]?.rssi.map((_, slot) => slot).filter((slot) => (mask >> slot) & 1) ?? [];
  if (!inside.length) return "";
  return ` ${named(inside).replace("t", "T")} ${inside.length > 1 ? "were" : "was"} still inside a crossing, whose pass comes only once the signal falls.`;
}

// How drones on the pads showed over `frames`, against each timer slot's `background`: the lowest
// and highest 1-second average of each of their own timer slots (`own`, 0-based) above its
// background, and the timer slot of the rest whose 1-second average rose highest above its own.
function standing(frames, background, own) {
  const seconds = windowsOf(frames, 1).map(meansOf);
  const risesOf = (slot) => seconds.map((mean) => mean[slot] - background[slot]);
  const rises = own.map((slot) => ({ slot, lowest: round(Math.min(...risesOf(slot))), highest: round(Math.max(...risesOf(slot))) }));
  const others = background.map((_, slot) => slot).filter((slot) => !own.includes(slot));
  const bleed = others.map((slot) => ({ slot, rise: round(Math.max(...risesOf(slot))) })).reduce((most, other) => (other.rise > most.rise ? other : most));
  return { rises, bleed };
}

// A flight of laps on timer slot `slot` (0-based), whose background is `background`: the strong
// passes there (walkedPast) among `passes` (every timer slot's, as they came), the laps between
// them, the weakest of them and the longest crossing. Beside them, the `weaker` passes there, the
// highest reading on another timer slot from the first strong pass to the last (`frames`, by the
// timer's `us`), and `settles`, the highest of the lowest readings in each lap, which an exit
// level has to be above for every lap to end the crossing before it. `doubles` and `missed` are the
// laps that look like a pass seen twice or none at all, by their median, and `enter` a level
// halfway between the weakest strong pass and the highest of what it has to ignore. Null with
// under two strong passes.
function flightOf({ passes, frames, slot, background }) {
  const own = walkedPast(passes, slot, background);
  if (own.length < 2) return null;
  const laps = own.slice(1).map((pass, idx) => (pass.us - own[idx].us) / 1e6);
  const median = [...laps].sort((a, b) => a - b)[Math.floor(laps.length / 2)];
  const between = (from, to) => frames.filter((frame) => frame.us >= from.us && frame.us <= to.us);
  let bleed = null;
  for (const frame of between(own[0], own.at(-1))) {
    frame.rssi.forEach((level, idx) => {
      if (idx !== slot && (!bleed || level > bleed.level)) bleed = { slot: idx, level };
    });
  }
  const lows = own.slice(1).map((pass, idx) => between(own[idx], pass).map((frame) => frame.rssi[slot])).filter((levels) => levels.length).map((levels) => Math.min(...levels));
  const weaker = passes.filter((pass) => pass.slot === slot && !own.includes(pass));
  const weakest = Math.min(...own.map((pass) => pass.peak));
  const ignored = bleed && Math.max(bleed.level, ...weaker.map((pass) => pass.peak));
  return {
    passes: own.length,
    laps: laps.map(round),
    weakest,
    weaker,
    longest: round(Math.max(...own.map((pass) => (pass.exitUs - pass.enterUs) / 1e6))),
    settles: lows.length ? Math.max(...lows) : null,
    bleed,
    doubles: laps.filter((lap) => lap < median / 2).length,
    missed: laps.filter((lap) => lap > median * 1.5).length,
    elsewhere: passes.filter((pass) => pass.slot !== slot),
    enter: bleed && ignored < weakest ? Math.round((ignored + weakest) / 2) : null,
  };
}

// Stage 3's steps 1 and 2 at `metres`: the R1 drone on the pads alone, then the R4 drone, then
// both, each for ON_PADS_S, with the rise on every timer slot against the backgrounds before.
function onThePads(metres) {
  const turns = [
    { who: "The R1 drone alone", own: [R1], plug: "Plug in the R1 drone." },
    { who: "The R4 drone alone", own: [R4], plug: "Unplug the R1 drone and plug in the R4 drone." },
    { who: "Both drones", own: [R1, R4], plug: "Plug in the R1 drone as well." },
  ];
  return {
    stage: 3,
    step: "1 and 2",
    title: `On the pads at ${metres} metres`,
    before: [
      `With both drones on the pads ${metres} metres from the timer, the R1 drone is plugged in alone,`,
      `then the R4 drone, then both, for ${ON_PADS_S} seconds each. It measures how far each drone's timer`,
      "slot rises above its background, and how far the other timer slots rise with it.",
    ],
    async run({ frames, collect, ready, say, found }) {
      await ready(`Put both drones on the pads ${metres} metres from the timer, unplugged.`);
      const background = meansOf(await frames(5));
      for (const { who, own, plug } of turns) {
        await ready(plug);
        const passes = collect("pass");
        const measured = await frames(ON_PADS_S);
        const { rises, bleed } = standing(measured, background, own.map((drone) => drone.slot));
        const rose = rises.map(({ slot, lowest, highest }) => `timer slot ${slot + 1} rose ${lowest} to ${highest}`).join(" and ");
        found(`${who}: ${rose} above ${rises.length > 1 ? "their backgrounds" : "its background"}; of the others, timer slot ${bleed.slot + 1} rose most, by up to ${bleed.rise}; ${passCounts(passes())}.${stillInside(measured)}`);
      }
      say("Unplug both drones.");
    },
  };
}

const DRONE_STEPS = [
  {
    stage: 1,
    step: 7,
    title: "Passings",
    before: [
      "With the drone unplugged, it measures the backgrounds for 5 seconds. Then carry the R1 drone",
      "well away and plug it in there. Walk it past the timer three times, from well away to well",
      "away, about 10 seconds apart, and unplug it before you come back. Take as long as you like: it",
      "waits for Enter, then reads each pass and asks the timer to send them again by number.",
    ],
    async run({ passesDuring, frames, pongs, collect, send, waitFor, ready, found }) {
      const background = meansOf(await frames(5))[R1.slot];
      const passes = await passesDuring(() => ready("Walk the R1 drone past three times, unplug it and come back."));
      if (!passes.length) return found("No pass came.");
      const offsetMs = offsetOf(pongs);
      for (const pass of passes) found(passText(pass, offsetMs));
      const strong = walkedPast(passes, R1.slot, background).length;
      found(`${plural(strong, "strong pass")} on timer slot 1 for 3 walks, and ${plural(passes.length - strong, "other")}, weaker or on another timer slot.`);
      if (typeof passes[0].seq !== "number") return found("The passes aren't numbered, so they can't be asked for again.");
      const since = passes[0].seq - 1;
      const again = collect("pass");
      send(`replay since ${since}`, { op: "replay", since });
      const end = await waitFor(REPLAY_WAIT_S, (line) => isMessage(line, "replayEnd"));
      return found(`Asked for the passes after number ${since} again: ${replayVerdict(passes, again())}. ${end ? "Then it said the replay had ended." : `It didn't say the replay had ended within ${REPLAY_WAIT_S} seconds.`}`);
    },
  },
  {
    stage: 1,
    step: 8,
    title: "The minimum lap",
    before: [
      "Does the timer ignore a pass that comes very soon after another? To find out, you carry the R1",
      "drone past the timer, turn round at once, and carry it back past, so that it goes by twice",
      "about 2 seconds apart. Do that three times, about 10 seconds apart: 6 times past in all.",
      "Plug the drone in well away from the timer, and unplug it before you come back to the screen.",
      "It waits for Enter, however long you take.",
    ],
    async run({ passesDuring, ready, found }) {
      const passes = await passesDuring(() => ready("Carry the R1 drone past the timer and straight back past it, three times (6 times past in all), then unplug it and return here."));
      return found(minimumLapVerdict(passes.filter((pass) => pass.slot === R1.slot), 6));
    },
  },
  {
    stage: 2,
    step: 5,
    title: "Gain, with a drone",
    before: [
      "Sets the gain to its current value, then its lowest, then one in the middle. At each, it",
      "measures the backgrounds with the drone unplugged, then waits while you plug the R1 drone in well",
      "away, walk it past once, unplug it, and come back to press Enter. The highest gain is left out,",
      "as it swamps the receiver even with nothing on.",
    ],
    changes: true,
    async run({ start, write, frames, wait, passesDuring, ready, found }) {
      const { value, min, max } = start.radio.gain;
      for (const gain of new Set([value, min, Math.round((min + max) / 2)])) {
        await write(`gain ${gain}`, { slots: [{ slot: 0 }], gain });
        await wait(SETTLE_S);
        const background = meansOf(await frames(5));
        const passes = await passesDuring(() => ready(`At gain ${gain}, walk the R1 drone past once, unplug it and come back.`));
        const own = passes.filter((pass) => pass.slot === R1.slot);
        const strongest = Math.max(...own.map((pass) => pass.peak));
        const peak = own.length ? `the strongest pass on timer slot 1 peaked at ${strongest}, ${round(strongest - background[R1.slot])} above its background` : "no pass came on timer slot 1";
        found(`Gain ${gain}: backgrounds by timer slot ${byTimerSlot(background)}; ${peak}.`);
      }
    },
  },
  onThePads(2),
  onThePads(5),
  onThePads(10),
  {
    stage: 3,
    step: 3,
    title: "Switching on and handling",
    before: ["Plugs a drone in right beside the timer, then unplugs one on the pads, to see whether either", "sets off passes."],
    async run({ collect, frames, wait, ready, found }) {
      await ready("Hold the R1 drone, unplugged, right beside the timer.");
      let passes = collect("pass");
      await ready("Plug it in.");
      const beside = await frames(SETTLE_S);
      found(`Plugging it in beside the timer set off ${passCounts(passes())}.${stillInside(beside)}`);
      await ready("Unplug it, put it on the pads 2 metres from the timer, and plug it in again.");
      const onPads = await frames(SETTLE_S);
      passes = collect("pass");
      await ready("Unplug it on the pads, the way a pilot would.");
      await wait(SETTLE_S);
      const inside = stillInside(onPads);
      found(`Unplugging it on the pads set off ${passCounts(passes())}.${inside && ` Before it was unplugged,${inside.replace(" T", " t").replace(" still", "")}`}`);
    },
  },
  {
    stage: 4,
    step: "1 to 3",
    title: "Flown at race pace",
    before: [
      "Only if there's room to fly. Start with the drone unplugged, as the step first measures the",
      "backgrounds for 5 seconds. Then plug the R1 drone in where it takes off, well away from the",
      "timer, and press Enter. Fly it past the timer for the holeshot and ten laps at race pace, and",
      "unplug it where it lands, as carrying it back past the timer would count as a lap. The step",
      "ends only when you press Enter again.",
    ],
    changes: true,
    async run({ start, subscribe, frames, collect, passesDuring, ready, found }) {
      subscribe(start.radio.maxRssiHz);
      const background = meansOf(await frames(5));
      await ready("Plug in the R1 drone where it takes off.");
      const signal = collect("rssi");
      const passes = await passesDuring(() => ready("Fly the holeshot and ten laps, land, and unplug the drone where it lands."));
      const flight = flightOf({ passes, frames: signal(), slot: R1.slot, background: background[R1.slot] });
      if (!flight) return found(`Under two strong passes came on timer slot 1, so there are no laps: ${passCounts(passes)}.`);
      const { laps, weakest, weaker, longest, settles, bleed, doubles, missed, elsewhere, enter } = flight;
      found(`${flight.passes} strong passes on timer slot 1: the holeshot, then laps of ${laps.join(", ")} s. The longest was ${longest} s from enter to exit.`);
      found(weaker.length ? `Besides them, ${plural(weaker.length, "weaker pass")} there, peaking at ${weaker.map((pass) => pass.peak).join(", ")}, less than half as far above the background as the strongest.` : "No weaker pass came there.");
      const wereSo = (count, how) => (count === 1 ? `1 lap was so ${how} it looks` : `${count} laps were so ${how} they look`);
      const twice = doubles ? `${wereSo(doubles, "short")} like one pass seen twice` : "No lap was short enough to be one pass seen twice";
      const none = missed ? `${wereSo(missed, "long")} like a missed pass` : "no lap was long enough to hide a missed pass";
      found(`${twice}; ${none}; on the other timer slots, ${passCounts(elsewhere)}.`);
      found(`The weakest strong pass on timer slot 1 peaked at ${weakest}, against its background of ${background[R1.slot]}. ${bleed ? `The highest reading on another timer slot while it flew was ${bleed.level}, on timer slot ${bleed.slot + 1}.` : "No signal came while it flew."}`);
      if (settles !== null) found(`In every lap its signal fell to ${settles} or lower, so an exit level has to be above that. Timer slot 1's is ${start.slots[R1.slot].exit} now.`);
      if (enter === null) return found(bleed ? "No enter level separates the strong passes from that reading and the weaker passes." : "With no signal, there's no enter level to suggest.");
      return found(`An enter level halfway between the weakest strong pass and the highest of the rest would be ${enter}. Timer slot 1's is ${start.slots[R1.slot].enter} now.`);
    },
  },
];

module.exports = { DRONE_STEPS, channelsMissing, walkedPast, replayVerdict, minimumLapVerdict, stillInside, standing, flightOf };
