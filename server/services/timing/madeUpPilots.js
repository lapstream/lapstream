"use strict";

const { waitingOn } = require("../clock");
const { seededRandom } = require("../raceDraws");
const { DEFAULT_TIMER, PASS_HEIGHT, between, planRace, nearbyBumps } = require("./madeUpRace");

// The made-up pilots race control's virtual LapRF times (virtualLaprf.js): each one a video
// transmitter on a channel, sitting on the pads until the tone, then flying a made-up race past the
// timer. They are the world, not the timer: a staged race brings them onto its channels and the
// tone sends them flying, as the race director's screens and sounds do for real pilots, and the
// timer sees whichever transmitters its timer slots are tuned to. A LapRF is never told to start,
// and its driver tunes it again on every connection, so neither can stand for the pilots.

// How many laps each made-up pilot flies at least: about three and a half minutes at the mock's
// 35-second laps, past a two-minute race and its window, and past a race to a few laps with some
// to spare, as pilots fly on after the flag. A race to more laps is flown to them and one more.
const LAPS_EACH = 6;
// A transmitter on the start pads, above its timer slot's background: about a third of a pass's
// bump, as the mock-up drew it.
const PAD_HEIGHT = 480;
// When a pilot's transmitter comes on after their race is staged: within a few seconds, or for one
// pilot in six late enough that the race could start without them.
const POWER_ON_MS = [1000, 6000];
const LATE_POWER_ON_MS = [12000, 30000];
const LATE_SHARE = 1 / 6;
// A drone fades from its pad over this long as it takes off, and is back on the ground this long
// after its last pass.
const TAKE_OFF_MS = 1500;
const LAND_AFTER_MS = 5000;
// How long after a race is picked up again its pilots cross the line anew: longer than the LapRF
// driver takes to tune a timer it has just connected to.
const REJOIN_AFTER_MS = 12000;
// Now and then a race has a trouble to put right: a bleed onto another timer slot,
// a crossing missed over the top of the gate, or a double. Half the races have one, on a lap a
// three-lap race flies.
const TROUBLE_SHARE = 0.5;
const TROUBLE_KINDS = ["bleed", "over-the-top", "double"];
const TROUBLE_LAPS = 3;
// About one race in ten the timer's network drops for up to 10 seconds, some time in the race's
// first minute and a half, so the race bar's timer pill can be seen going amber
// and back. It is drawn with the race so that the races flown are the same with drops or without.
const DROP_SHARE = 0.1;
const DROP_MS = [4000, 10000];
const DROP_AFTER_MS = [10000, 90000];

// Part-way round the course, a pilot passes a split timer about its share of the way through the lap,
// give or take this much of it, and now and then too high over the gate for it to see.
const SPLIT_STRAY_SHARE = 0.03;
const SPLIT_MISSED_SHARE = 0.03;

const pick = (random, items) => items[Math.floor(random() * items.length)];

// The trouble a race flown by the pilots on `timerSlots` has, if any: on one pilot's lap, and for a
// bleed, onto another pilot's timer slot.
function troublesFor(timerSlots, random) {
  if (!timerSlots.length || random() >= TROUBLE_SHARE) return [];
  const kinds = timerSlots.length > 1 ? TROUBLE_KINDS : TROUBLE_KINDS.filter((kind) => kind !== "bleed");
  const kind = pick(random, kinds);
  const pilotId = pick(random, timerSlots);
  const lap = 1 + Math.floor(random() * TROUBLE_LAPS);
  if (kind !== "bleed") return [{ kind, pilotId, lap }];
  return [{ kind, pilotId, lap, onto: pick(random, timerSlots.filter((timerSlot) => timerSlot !== pilotId)) }];
}

// The bumps split timer `split` of `of` sees of a race's `passes` of the line, one in each lap flown:
// { atMs, height, timerSlot, what }, the timer slot the start/finish timer's, which names the pilot.
function splitBumps(passes, { split, of }, random) {
  return passes
    .flatMap((pass) => {
      const next = passes.find((later) => later.timerSlot === pass.timerSlot && later.pass === pass.pass + 1);
      const share = split / (of + 1) + between(random, [-SPLIT_STRAY_SHARE, SPLIT_STRAY_SHARE]);
      const missed = random() < SPLIT_MISSED_SHARE;
      if (!next || missed) return [];
      return [{ atMs: pass.atMs + share * (next.atMs - pass.atMs), height: between(random, PASS_HEIGHT), timerSlot: pass.timerSlot, what: "pass" }];
    })
    .sort((a, b) => a.atMs - b.atMs);
}

// The split timers' places round the course, for the pilots below. `atSplit(split, of)` is what the timer
// at split `split` of `of` sees of them: the start pads are out of its reach. `fly(passes, { seed,
// channelOf, flightTimers })` has each judge its bumps as they come, whichever timer is there by then, as
// it can be stopped and started again mid-race.
function createSplitPlaces() {
  const places = new Map();
  return {
    atSplit(split, of) {
      if (!places.has(split)) places.set(split, { split, of, timer: null, nearby: () => [] });
      const place = places.get(split);
      return {
        watchedBy(given) {
          place.timer = given;
        },
        bumpsNear: (atMs) => place.nearby(atMs),
        padOn: () => 0,
      };
    },
    fly(passes, { seed, channelOf, flightTimers }) {
      for (const place of places.values()) {
        const bumps = splitBumps(passes, place, seededRandom(seed + place.split)).map(({ timerSlot, ...bump }) => ({ ...bump, frequencyMhz: channelOf.get(timerSlot) }));
        place.nearby = nearbyBumps(bumps, DEFAULT_TIMER);
        bumps.forEach((bump) => flightTimers.at(bump.atMs, () => place.timer?.judge(bump)));
      }
    },
  };
}

// A transmitter's level above the background at `atMs`: off until it comes on, then on the pads,
// fading as the drone takes off and back once it has landed.
function padAt(pilot, atMs) {
  if (atMs < pilot.onAtMs) return 0;
  const flight = pilot.flight;
  if (!flight || atMs < flight.fromMs || atMs >= flight.untilMs) return PAD_HEIGHT;
  return PAD_HEIGHT * Math.max(0, 1 - (atMs - flight.fromMs) / TAKE_OFF_MS);
}

// The made-up pilots on `clock`, timed at the start/finish line by the timer `watchedBy(timer)` names, and
// at a split by the one `atSplit(split, of).watchedBy(timer)` does. The start/finish timer
// gives `tuning()`, its timer slots as [{ timerSlot, enabled, frequencyMhz, threshold }], and
// takes `judge(bump)` at each bump's top and, with each flight, `dropNetwork({ fromMs, untilMs })`
// for the `dropShare` of races whose network drops, or `dropNetwork(null)`. A bump is { atMs,
// height, frequencyMhz, what }.
function createMadeUpPilots({ clock, random = Math.random, dropShare = DROP_SHARE }) {
  // Each channel's pilot: { onAtMs, flight: { fromMs, untilMs } | null }.
  const pilots = new Map();
  let lapsEach = LAPS_EACH;
  const flightTimers = waitingOn(clock);
  let timer = null;
  let nearby = () => [];
  const splits = createSplitPlaces();

  // Each pilot of `channels` (timer slots by channel) whose transmitter is on now flies, and the
  // timer judges their bumps, which are planned on the timer slots tuned to them now: a bleed onto
  // another pilot's timer slot is that timer slot's channel. Draws as the virtual LapRF always has,
  // so a seed flies the same races.
  function flyFrom(startAtMs, timerSlotOf, thresholds) {
    const flying = [...pilots]
      .filter(([mhz, pilot]) => pilot.onAtMs <= startAtMs && timerSlotOf.has(mhz))
      .map(([mhz]) => timerSlotOf.get(mhz))
      .sort((a, b) => a - b);
    const troubles = troublesFor(flying, random);
    const seed = Math.floor(random() * 2 ** 31);
    const { passes, bumps } = planRace({
      pilots: flying.map((timerSlot) => ({ pilotId: timerSlot, timerSlot, laps: lapsEach })),
      script: [{ atMs: startAtMs, action: "start" }],
      troubles,
      timer: { ...DEFAULT_TIMER, thresholds },
      random: seededRandom(seed),
    });
    const network = seededRandom(seed + 1);
    const fromMs = startAtMs + between(network, DROP_AFTER_MS);
    timer.dropNetwork(network() < dropShare ? { fromMs, untilMs: fromMs + between(network, DROP_MS) } : null);
    const channelOf = new Map([...timerSlotOf].map(([mhz, timerSlot]) => [timerSlot, mhz]));
    for (const timerSlot of flying) {
      const lastMs = Math.max(...passes.filter((pass) => pass.timerSlot === timerSlot).map((pass) => pass.atMs));
      pilots.get(channelOf.get(timerSlot)).flight = { fromMs: startAtMs, untilMs: lastMs + LAND_AFTER_MS };
    }
    splits.fly(passes, { seed: seed + 1, channelOf, flightTimers });
    return bumps.map(({ atMs, height, timerSlot, what }) => ({ atMs, height, frequencyMhz: channelOf.get(timerSlot), what }));
  }

  // A staged race's pilots, one on each of `channelsMhz`: each transmitter comes on a little
  // later. A pilot already on one of the channels is the last race's, and makes way; those on
  // other channels leave. `laps` is the race's, as pilots are told at the briefing.
  function stage(channelsMhz, laps = null) {
    pilots.clear();
    lapsEach = Math.max(LAPS_EACH, (laps ?? 0) + 1);
    for (const mhz of channelsMhz) {
      const late = random() < LATE_SHARE;
      pilots.set(mhz, { onAtMs: clock.now() + between(random, late ? LATE_POWER_ON_MS : POWER_ON_MS), flight: null });
    }
  }

  // The tone: every pilot whose transmitter is on flies from now, and one not on yet misses the
  // start, as at a real race. Flying again (a re-run) ends the last flight.
  function fly() {
    flightTimers.cancelAll();
    const slots = timer.tuning();
    const timerSlotOf = new Map();
    slots.filter((slot) => slot.enabled).forEach((slot) => timerSlotOf.has(slot.frequencyMhz) || timerSlotOf.set(slot.frequencyMhz, slot.timerSlot));
    const bumps = flyFrom(clock.now(), timerSlotOf, slots.map((slot) => slot.threshold));
    nearby = nearbyBumps(bumps, DEFAULT_TIMER);
    bumps.forEach((bump) => flightTimers.at(bump.atMs, () => timer.judge(bump)));
  }

  return {
    watchedBy(given) {
      timer = given;
    },
    atSplit: splits.atSplit,
    stage,
    fly,
    // The pilots of a race picked up while it was being flown: they went with the server, so they
    // are on `channelsMhz` at once, and fly on once the timer is tuned to them.
    rejoin(channelsMhz, laps = null) {
      stage(channelsMhz, laps);
      pilots.forEach((pilot) => (pilot.onAtMs = clock.now()));
      flightTimers.at(clock.now() + REJOIN_AFTER_MS, fly);
    },
    // The bumps near `atMs`, for times asked in order.
    bumpsNear: (atMs) => nearby(atMs),
    // The level the pilot on `frequencyMhz` raises its timer slot by from the pads, if any.
    padOn(frequencyMhz, atMs) {
      const pilot = pilots.get(frequencyMhz);
      return pilot ? padAt(pilot, atMs) : 0;
    },
    close() {
      flightTimers.cancelAll();
    },
  };
}

module.exports = { createMadeUpPilots };
