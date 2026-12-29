"use strict";

const { TYPE, encodeRecord } = require("../laprf/protocol");
const { seededRandom, drawLapMs, drawHoleshotMs } = require("../raceDraws");

// Made-up races (docs/design/race-log.md): pilots flown from a lap plan past the virtual
// LapRF, which sends what a real one would, as a capture. Playback plays it through the LapRF
// reader like any capture. With it comes the answer: every pass of the line, what each passing
// the timer reported was, and the laps flown, for race control's tests.
//
// The timer is our model of the LapRF from the home captures (docs/timers/laprf.md), not the
// LapRF. Each timer slot sits at its background with a little noise. A transmitter passing the
// line raises its timer slot's level in a bell-shaped bump, and a bump higher than the timer slot's
// threshold above its background is a passing, timed at its top. It is reported some time after
// the top, drawn from what the captures measured; why the timer takes that long isn't known (a
// higher threshold made it longer, which falling back below the threshold wouldn't), so nothing
// here works it out. Bumps on one timer slot are taken as separate passings, so a race keeps them
// apart. The timer's clock runs from its own power-on and drifts, and passing
// times go through a 32-bit float, as a V1's do. It drops no passings (race control's rules
// decide, so it has no minimum lap of its own).

const TIMER_SLOTS = 8;
const DEFAULT_TIMER = {
  // Each timer slot's level with nothing on, from the club V1 (block 2b).
  backgrounds: [843, 969, 908, 909, 859, 954, 1009, 947],
  // Uniform, so about 8 codes either way, as the quiet slots varied.
  noise: 14,
  thresholds: [800, 800, 800, 800, 800, 800, 800, 800],
  // The bump's spread (one standard deviation) at race pace; walking past took seconds.
  passWidthMs: 150,
  // From a passing's top to its arriving: block 2's range, walking past at threshold 800. Racing
  // speed may be quicker; the whoop flights will show.
  reportAfterMs: [70, 1400],
  statusEveryMs: 50,
  // How often the driver reads the timer's clock.
  clockEveryMs: 10000,
  // About what the club V1 drifted against our clock (block 2b).
  driftPpm: 23,
  poweredOnBeforeMs: 20 * 60000,
};
// A pass's bump above the background: the captures' own passes rose 980 to 1780.
const PASS_HEIGHT = [1000, 1700];
// Another channel's bleed that sets a timer slot off rises this far past its threshold.
const BLEED_PAST_THRESHOLD = [50, 450];
// A pass over the top of the gate rises to this share of the threshold.
const OVER_THE_TOP_SHARE = [0.5, 0.85];
const DOUBLE_GAP_MS = 700;
const TROUBLES = new Set(["bleed", "over-the-top", "dies", "double"]);
// The capture runs from this long before the first start, unless the race says otherwise, to this
// long after the last pass.
const LEAD_MS = 10000;
const TAIL_MS = 5000;
const DEFAULT_START_MS = Date.parse("2026-11-16T10:00:00Z");
// The club V1's decoder id, as its passings carry it.
const DECODER_ID = 4325435;

const between = (random, [low, high]) => low + random() * (high - low);

// Each start in the script to the stop after it, if any: the flights a race's pilots make. A
// false start, an abort and a restart are all starts and stops here; what they mean is race
// control's business.
function flightsOf(script) {
  const flights = [];
  for (const step of [...script].sort((a, b) => a.atMs - b.atMs)) {
    const last = flights[flights.length - 1];
    if (step.action === "start") flights.push({ startAtMs: step.atMs, stopAtMs: Infinity });
    else if (step.action !== "stop") throw new Error(`A made-up race's script only starts and stops, not "${step.action}"`);
    else if (last?.stopAtMs === Infinity) last.stopAtMs = step.atMs;
  }
  if (!flights.length) throw new Error("A made-up race's script needs a start");
  return flights;
}

// One pilot's flight: their holeshot and laps, given or drawn, and each pass of the line (pass
// 0 the holeshot, pass n the end of lap n) up to the stop.
function flyFlight(pilot, flight, flightNumber, random) {
  if (pilot.didNotStart) return { plan: { didNotStart: true }, passes: [] };
  const holeshotMs = pilot.holeshotMs ?? drawHoleshotMs(random);
  const lapsMs = Array.isArray(pilot.laps) ? pilot.laps : Array.from({ length: pilot.laps }, () => drawLapMs(random, pilot.nominalLapMs));
  const passes = [];
  let atMs = flight.startAtMs + holeshotMs;
  for (let pass = 0; pass <= lapsMs.length && atMs < flight.stopAtMs; pass += 1) {
    passes.push({ pilotId: pilot.pilotId, timerSlot: pilot.timerSlot, flight: flightNumber, pass, atMs });
    atMs += lapsMs[pass] ?? Infinity;
  }
  return { plan: { holeshotMs, lapsMs: lapsMs.slice(0, Math.max(0, passes.length - 1)) }, passes };
}

// The troubles that apply to a pass: those for its pilot, flight (1 unless given) and lap (any,
// for a bleed given none).
const troublesAt = (troubles, pass) =>
  troubles.filter((t) => t.pilotId === pass.pilotId && (t.flight ?? 1) === pass.flight && (t.lap === undefined || t.lap === pass.pass));

// Whether the pilot's transmitter has died by this pass.
const deadBy = (troubles, pass) =>
  troubles.some((t) => t.kind === "dies" && t.pilotId === pass.pilotId && (t.flight ?? 1) === pass.flight && pass.pass >= t.lap);

// The bumps each pass makes on the timer's timer slots: its own, lower when it went over the top of
// the gate, a second for a double crossing, and another channel's bleed. A dead transmitter makes
// none.
function bumpsOf(passes, troubles, timer, random) {
  const bumps = [];
  for (const pass of passes) {
    if (deadBy(troubles, pass)) continue;
    const at = troublesAt(troubles, pass);
    const source = { pilotId: pass.pilotId, flight: pass.flight, pass: pass.pass };
    const own = timer.thresholds[pass.timerSlot - 1];
    const over = at.some((t) => t.kind === "over-the-top");
    const height = over ? own * between(random, OVER_THE_TOP_SHARE) : between(random, PASS_HEIGHT);
    bumps.push({ ...source, timerSlot: pass.timerSlot, atMs: pass.atMs, height, what: "pass" });
    for (const trouble of at) {
      if (trouble.kind === "double") {
        const gapMs = trouble.gapMs ?? DOUBLE_GAP_MS;
        if (gapMs < 4 * timer.passWidthMs) throw new Error(`A double crossing ${gapMs} ms apart would be one bump`);
        bumps.push({ ...source, timerSlot: pass.timerSlot, atMs: pass.atMs + gapMs, height: between(random, PASS_HEIGHT), what: "double" });
      }
      if (trouble.kind === "bleed") {
        const height = timer.thresholds[trouble.onto - 1] + between(random, BLEED_PAST_THRESHOLD);
        bumps.push({ ...source, timerSlot: trouble.onto, atMs: pass.atMs + between(random, [-100, 100]), height, what: "bleed" });
      }
    }
  }
  return bumps.sort((a, b) => a.atMs - b.atMs);
}

// The passings the timer reports: each bump that rises past its timer slot's threshold, numbered
// in the order they are reported.
function passingsOf(bumps, timer, random) {
  return bumps
    .filter((bump) => bump.height > timer.thresholds[bump.timerSlot - 1])
    .map((bump) => ({ ...bump, reportAtMs: bump.atMs + between(random, timer.reportAfterMs) }))
    .sort((a, b) => a.reportAtMs - b.reportAtMs)
    .map((passing, idx) => ({ ...passing, number: idx + 1 }));
}

// What a bump adds to its timer slot's level at `atMs`: a bell, `height` at its top.
function bumpLevelAt(bump, atMs, timer) {
  const sigmas = (atMs - bump.atMs) / timer.passWidthMs;
  return bump.height * Math.exp(-(sigmas * sigmas) / 2);
}

// Each timer slot's background with a little noise, timer slot 1 first, drawn in that order.
const noisyBackgrounds = (timer, random) => timer.backgrounds.map((background) => background + (random() - 0.5) * 2 * timer.noise);

// Each timer slot's level at `atMs`: its background, noise, and the bumps near enough to count.
// `nearby` hands back the bumps within reach, so a long race isn't summed bump by bump.
function levelsAt(atMs, timer, nearby, random) {
  const levels = noisyBackgrounds(timer, random);
  for (const bump of nearby(atMs)) levels[bump.timerSlot - 1] += bumpLevelAt(bump, atMs, timer);
  return levels.map(Math.round);
}

// The bumps within five spreads of a time, for times asked in order.
function nearbyBumps(bumps, timer) {
  const reach = 5 * timer.passWidthMs;
  let from = 0;
  return (atMs) => {
    while (from < bumps.length && bumps[from].atMs + reach < atMs) from += 1;
    const near = [];
    for (let idx = from; idx < bumps.length && bumps[idx].atMs - reach <= atMs; idx += 1) {
      if (Math.abs(bumps[idx].atMs - atMs) <= reach) near.push(bumps[idx]);
    }
    return near;
  };
}

// A status record, as a V1 sends one: each timer slot's level, timer slot 1 first, and how many
// passings it has reported since it was switched on.
function statusRecord(levels, reported) {
  const pairs = levels.flatMap((level, idx) => [
    [0x01, "u8", idx + 1],
    [0x22, "f32", level],
  ]);
  return encodeRecord(TYPE.status, [[0x21, "u16", 11792], [0x23, "u8", 1], [0x24, "u32", reported], ...pairs, [0x03, "u16", 4]]);
}

// A time record: the timer's clock, `timerMs` since its power-on.
function timeRecord(timerMs) {
  const us = timerMs * 1000;
  return encodeRecord(TYPE.time, [[0x02, "u64", us], [0x20, "u64", us]]);
}

// The flags of a passing sent again because it was asked for, as a V1 sends them (block 2b).
const RESENT_FLAGS = 255;

// A passing record for a bump the timer took as a passing: its timer slot, its number, the time of
// its top on the timer's clock (through a 32-bit float, as a V1's are) and the level it peaked at,
// flagged when it is sent again.
function passingRecord({ timerSlot, number, timerMs, peak, resent = false }) {
  return encodeRecord(TYPE.passing, [
    [0x20, "u32", DECODER_ID],
    [0x01, "u8", timerSlot],
    [0x21, "u32", number],
    [0x02, "u64", Math.fround(timerMs * 1000)],
    [0x22, "u16", Math.round(peak)],
    [0x23, "u16", resent ? RESENT_FLAGS : 0],
  ]);
}

// The timer's records, each with the time it is sent on our clock: its status every
// statusEveryMs, its clock every clockEveryMs, and each passing as it is reported. `timerMs`
// turns our time into the timer's whole milliseconds.
function recordsOf({ startMs, endMs, passings, bumps, timer, timerMs, random }) {
  const records = [];
  const nearby = nearbyBumps(bumps, timer);
  let reported = 0;
  for (let atMs = startMs; atMs <= endMs; atMs += timer.statusEveryMs) {
    // Strictly before: a passing sent at the same instant goes after the status record.
    while (reported < passings.length && passings[reported].reportAtMs < atMs) reported += 1;
    records.push({ atMs, bytes: statusRecord(levelsAt(atMs, timer, nearby, random), reported) });
  }
  for (let atMs = startMs; atMs <= endMs; atMs += timer.clockEveryMs) records.push({ atMs, bytes: timeRecord(timerMs(atMs)) });
  for (const passing of passings) {
    const peak = timer.backgrounds[passing.timerSlot - 1] + passing.height;
    records.push({ atMs: passing.reportAtMs, bytes: passingRecord({ timerSlot: passing.timerSlot, number: passing.number, timerMs: timerMs(passing.atMs), peak }) });
  }
  return records.sort((a, b) => a.atMs - b.atMs);
}

// The records as a capture, as the capture tool writes one, starting at `startMs`.
function captureOf(records, { startMs, endMs, seed }) {
  const line = (atMs, fields) => ({ at: new Date(Math.round(atMs)).toISOString(), ms: atMs - startMs, ...fields });
  return [
    line(startMs, { kind: "started", mode: "made-up", seed }),
    line(startMs, { kind: "connected", to: "timer" }),
    ...records.map(({ atMs, bytes }) => line(atMs, { kind: "bytes", from: "timer", hex: bytes.toString("hex") })),
    line(endMs, { kind: "stopped" }),
  ];
}

// A made-up race's plan, before the timer sees it: `pilots` (as makeUpRace takes them) flown
// through `script` with `troubles`, past `timer`. Each flight with every pilot's plan, every pass
// of the line in time order, and the bumps the passes make on the timer slots. Throws on a race
// that can't be flown.
function planRace({ pilots, script, troubles, timer, random }) {
  if (timer.backgrounds.length !== TIMER_SLOTS || timer.thresholds.length !== TIMER_SLOTS) throw new Error(`The timer has ${TIMER_SLOTS} timer slots`);
  const unknown = troubles.find((t) => !TROUBLES.has(t.kind));
  if (unknown) throw new Error(`There's no trouble called "${unknown.kind}"`);
  const unflyable = pilots.find((p) => !(p.timerSlot >= 1 && p.timerSlot <= TIMER_SLOTS) || (!p.didNotStart && p.laps === undefined));
  if (unflyable) throw new Error(`Pilot ${unflyable.pilotId} needs a timer slot from 1 to ${TIMER_SLOTS} and laps to fly`);
  const flights = flightsOf(script).map((flight, idx) => {
    const flown = pilots.map((pilot) => flyFlight(pilot, flight, idx + 1, random));
    return { ...flight, plans: Object.fromEntries(pilots.map((p, i) => [p.pilotId, flown[i].plan])), passes: flown.flatMap((f) => f.passes) };
  });
  const passes = flights.flatMap((f) => f.passes).sort((a, b) => a.atMs - b.atMs);
  return { flights, passes, bumps: bumpsOf(passes, troubles, timer, random) };
}

// A made-up race: `pilots` ({ pilotId, timerSlot, laps: a count or each lap's ms, holeshotMs,
// didNotStart, nominalLapMs }) flown through `script` ({ atMs, action: "start" | "stop" }), with
// `troubles` ({ kind: "bleed" | "over-the-top" | "dies" | "double", pilotId, lap, flight, onto,
// gapMs }) on purpose. The capture starts `leadMs` before the first start: a race made up as it
// is flown, as the virtual LapRF's are, starts at it. Returns the capture, and the answer: each
// flight's plan for every pilot, every pass of the line, and every passing the timer reported, by
// number.
function makeUpRace({ seed = 1, pilots, script = [{ atMs: DEFAULT_START_MS, action: "start" }], troubles = [], timer: given = {}, leadMs = LEAD_MS }) {
  const timer = { ...DEFAULT_TIMER, ...given };
  const random = seededRandom(seed);
  const { flights, passes, bumps } = planRace({ pilots, script, troubles, timer, random });
  const passings = passingsOf(bumps, timer, random);
  const startMs = Math.round(flights[0].startAtMs - leadMs);
  const lastMs = Math.max(flights[flights.length - 1].startAtMs, ...passes.map((p) => p.atMs), ...passings.map((p) => p.reportAtMs));
  const endMs = lastMs + TAIL_MS;
  const bootAtMs = flights[0].startAtMs - timer.poweredOnBeforeMs;
  const timerMs = (atMs) => Math.round((atMs - bootAtMs) * (1 + timer.driftPpm / 1e6));
  const records = recordsOf({ startMs, endMs, passings, bumps, timer, timerMs, random });
  const seen = new Set(passings.filter((p) => p.what === "pass").map((p) => `${p.pilotId}/${p.flight}/${p.pass}`));
  return {
    capture: captureOf(records, { startMs, endMs, seed }),
    truth: {
      flights: flights.map(({ startAtMs, stopAtMs, plans }) => ({ startAtMs, stopAtMs: Number.isFinite(stopAtMs) ? stopAtMs : null, plans })),
      passes: passes.map((p) => ({ ...p, seen: seen.has(`${p.pilotId}/${p.flight}/${p.pass}`) })),
      passings: passings.map(({ number, timerSlot, atMs, pilotId, flight, pass, what }) => ({ number, timerSlot, atMs, pilotId, flight, pass, what })),
    },
  };
}

module.exports = {
  makeUpRace,
  // The timer model, for the made-up pilots and the virtual LapRF, which fly and time their races
  // as they happen.
  DEFAULT_TIMER,
  PASS_HEIGHT,
  between,
  planRace,
  nearbyBumps,
  bumpLevelAt,
  noisyBackgrounds,
  statusRecord,
  timeRecord,
  passingRecord,
};
