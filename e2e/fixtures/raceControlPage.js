// A race as the Race control page gets it (server/services/timing/racePage.js) and its signal,
// made up here for the page's tests: `count` pilots on 35-second laps, the tone `racedMs` before
// `nowMs`, each lap a bump in its timer slot's signal and a crossing that counts. The page is fed
// it over intercepted routes (openRaceControl), never from a running race control.
const { expect } = require("@playwright/test");
const { signInAsAdmin } = require("./signInAsAdmin");
const { buildFeedFrame } = require("./buildFeedFrame");
const { controlStatus, timerStatus } = require("./raceBarStatus");
const { checksOf } = require("../../server/services/timing/raceChecks");
const { scoreSplits } = require("../../server/services/timing/scoreSplits");
const { customThresholdsOf } = require("../../server/services/timing/customThresholds");
const { lapSectorsOf } = require("../../server/services/timing/racePage");
const { FPVGATE_SHAPE, LAPRF_SHAPE, NAETIME_SHAPE, blankSetup, levelsOf } = require("../../server/services/timing/timerSetup");

const CHANNELS = [5658, 5695, 5732, 5769, 5806, 5843, 5880, 5917];
const CALLSIGNS = ["KPV", "Vortex", "Ghost", "Nimbus", "Dr Q", "Sparky", "KTo", "Nine_Lives"];
// The timers a made-up race runs on: each one's shape (timerSetup.js), a timer slot's background
// with nothing on, and how far a pass rises above it, in the timer's own units.
const TIMERS = {
  laprf: { name: "LapRF", shape: LAPRF_SHAPE, background: 900, rise: 1500 },
  fpvgate: { name: "FPVGate", shape: FPVGATE_SHAPE, background: 33, rise: 120 },
  naetime: { name: "NaeTime", shape: NAETIME_SHAPE, background: 4000, rise: 26_000 },
};
const initialOf = (timer) => TIMERS[timer].shape.timerSlotFields[0].initial;
const LAP_MS = 35_000;

// Each pilot's passes of the line before `untilMs`: a holeshot a few seconds after the tone,
// then a lap every 35 seconds or so, every second lap 0.9 s slower, so each pilot has one best.
function passesOf(seat, toneAtMs, untilMs) {
  const passes = [];
  for (let atMs = toneAtMs + 3500 + seat * 400; atMs < untilMs; atMs += LAP_MS + seat * 700 + (passes.length % 2 === 0 ? 900 : 0)) passes.push(atMs);
  return passes;
}

// Every timer slot's signal every 50 ms from `fromMs` to `untilMs`, [atMs, levels x 8], in whole
// numbers as a timer sends them: its `background`, and a bump at each of `bumps` ({ atMs, rise },
// by timer slot).
function readingsOf(bumps, fromMs, untilMs, background) {
  const readings = [];
  for (let atMs = fromMs; atMs <= untilMs; atMs += 50) {
    const levels = Array.from({ length: 8 }, (_, idx) => {
      const near = (bumps[idx] ?? []).find((bump) => Math.abs(bump.atMs - atMs) < 600);
      return Math.round(background + (near === undefined ? 0 : near.rise * Math.exp(-(((atMs - near.atMs) / 150) ** 2) / 2)));
    });
    readings.push([atMs, ...levels]);
  }
  return readings;
}

// A pilot's result as racePage.js gives it for a lap_only race, lap 1 from their first crossing:
// the time to their last, their best lap, and which lap it was.
function resultOf(seat, position, passes) {
  const lapSeconds = passes.slice(1).map((atMs, idx) => (atMs - passes[idx]) / 1000);
  const bestSeconds = lapSeconds.length ? Math.min(...lapSeconds) : null;
  return {
    pilotId: seat.pilotId,
    position,
    scoredLaps: lapSeconds.length,
    totalSeconds: lapSeconds.length ? Math.round(passes.at(-1) - passes[0]) / 1000 : null,
    bestSeconds,
    bestLap: bestSeconds === null ? null : lapSeconds.indexOf(bestSeconds) + 1,
    didNotStart: false,
  };
}

// A split timer of the made-up race: its status before it is scored, the race's own record of it, and its signal.
function madeUpSplit({ timer, share, split, seats, pilots, fromMs, untilMs, skipped }) {
  const { name, shape, background, rise } = TIMERS[timer];
  let id = 0;
  const bumps = Array.from({ length: 8 }, () => []);
  const crossings = [];
  pilots.forEach(({ passes }, seat) =>
    passes.forEach(({ atMs }, idx) => {
      const crossedAtMs = Math.round(atMs + ((passes[idx + 1]?.atMs ?? atMs + LAP_MS) - atMs) * share);
      if (crossedAtMs > untilMs) return;
      const weak = skipped?.seat === seat && skipped.lap === idx + 1;
      bumps[seat].push({ atMs: crossedAtMs, rise: weak ? rise * 0.3 : rise });
      if (!weak) crossings.push({ id: (id += 1), timerSlot: seat + 1, crossedAtMs, peak: background + rise });
    })
  );
  const own = seats.map(({ pilotId }, idx) => ({ pilotId, timerSlot: idx + 1 }));
  const threshold = initialOf(timer);
  return {
    status: { split, seats: own, crossings, thresholds: Object.fromEntries(own.map(({ timerSlot }) => [timerSlot, [{ atMs: fromMs, value: threshold }]])), silences: [] },
    race: { split, name, levels: levelsOf(shape, blankSetup(shape)), backgrounds: Object.fromEntries(own.map(({ timerSlot }) => [timerSlot, background])) },
    readings: readingsOf(bumps, fromMs, untilMs, background),
  };
}

// The race, and its readings every 50 ms from 15 seconds before the tone: [atMs, levels x 8]. A
// `state` of "staged" is before the tone, with nothing raced yet.
// `doubled` adds a second crossing for the first pilot a second after their first lap, which race
// control leaves out as too soon; `changes` are the race director's so far, `checks` what race
// control found to look at (raceChecks.js), and `rules` the race's. The timer slots past the
// pilots' are the race's spares (`spares` to give others). `moved` ({ seat, to }) has seat `seat`
// (from 0) on the spare `to`, as if the race director moved them there before the start. `upNext`
// is the race after this one (raceControlSource's upNextOf), none unless given. `timer` is the type of timer it ran
// on (TIMERS), a LapRF unless given, and every seat starts at its default threshold. `missed`
// ({ seat, lap, share }) is a pass the timer didn't report, its bump `share` of a usual one's
// height, and `byHand` puts it back as a lap timed by hand at the top of the bump. `falseLap`
// ({ seat, afterMs, share }) is a bump that counted as a pass, `afterMs` after the tone. For
// `splits` are its split timers, each { timer, share }: a type of TIMERS and how far into each lap its pass
// is; `skipped` ({ split, seat, lap }) is a pass of one it didn't detect, too weak to. For
// `checks`, "worked out" has them from raceChecks.js rather than made up. `customs` are the pilots' custom thresholds as
// the race is staged with them ({ seat, ofDefault, on }), put on every timer from the start.
function raceControlPage({
  count = 4,
  nowMs = Date.now(),
  racedMs = 80_000,
  state = "racing",
  heatId = 12,
  doubled = false,
  changes = [],
  checks = [],
  rules = { laps: 3, timeLimitMs: null, windowMs: 30_000, minLapMs: 3000 },
  spares = null,
  moved = null,
  upNext = null,
  timer = "laprf",
  missed = null,
  byHand = false,
  falseLap = null,
  splitGaps = [],
  splits = [],
  skipped = null,
  customs = [],
} = {}) {
  const { name: timerName, shape, background, rise } = TIMERS[timer];
  const threshold = initialOf(timer);
  const staged = state === "staged";
  const toneAtMs = staged ? nowMs : nowMs - racedMs;
  const timerSlotOf = (idx) => (moved?.seat === idx ? moved.to : idx + 1);
  const ended = state === "ended" ? { by: "end-race", atMs: nowMs } : null;
  const seats = Array.from({ length: count }, (_, idx) => ({
    pilotId: 100 + idx,
    timerSlot: timerSlotOf(idx),
    movedFrom: moved?.seat === idx ? idx + 1 : null,
    frequencyMhz: CHANNELS[idx],
    callsign: CALLSIGNS[idx],
    name: CALLSIGNS[idx],
    number: null,
    background,
  }));
  const passes = seats.map((seat, idx) => passesOf(idx, toneAtMs, nowMs));
  const missedAtMs = missed ? passes[missed.seat].splice(missed.lap, 1)[0] : null;
  const falseAtMs = falseLap ? toneAtMs + falseLap.afterMs : null;
  if (falseLap) passes[falseLap.seat] = [...passes[falseLap.seat], falseAtMs].sort((a, b) => a - b);
  const riseAt = (seat, atMs) => (falseLap?.seat === seat && atMs === falseAtMs ? rise * falseLap.share : rise);
  let id = 0;
  const crossings = passes.flatMap((times, idx) =>
    times.map((atMs) => ({ id: (id += 1), seat: idx, timerSlot: timerSlotOf(idx), crossedAtMs: atMs, peak: Math.round(background + riseAt(idx, atMs)) }))
  );
  const double = doubled ? { id: (id += 1), seat: 0, timerSlot: 1, crossedAtMs: passes[0][1] + 1000, peak: background + (rise * 2) / 3 } : null;
  const pilots = seats.map((seat, idx) => ({
    pilotId: seat.pilotId,
    finishedAtMs: null,
    passes: crossings.filter((c) => c.seat === idx).map((c) => ({ atMs: c.crossedAtMs, crossingId: c.id, how: "timer" })),
  }));
  if (byHand) pilots[missed.seat].passes.splice(missed.lap, 0, { atMs: missedAtMs, handLapId: "h1", how: "peak" });
  const results = seats.map((seat, idx) => resultOf(seat, idx + 1, pilots[idx].passes.map((pass) => pass.atMs)));
  const bumps = Array.from({ length: 8 }, (_, idx) => crossings.filter((c) => c.timerSlot === idx + 1).map((c) => ({ atMs: c.crossedAtMs, rise: c.peak - background })));
  if (missed) bumps[missed.seat].push({ atMs: missedAtMs, rise: rise * missed.share });
  const readings = readingsOf(bumps, toneAtMs - 15_000, nowMs, background);
  const timed = (double ? [...crossings, double] : crossings).map(({ seat, ...crossing }) => crossing);
  const score = {
    pilots,
    crossings: [
      ...crossings.map((c) => ({ id: c.id, pilotId: seats[c.seat].pilotId, status: "counted" })),
      ...(double ? [{ id: double.id, pilotId: seats[0].pilotId, status: "too-soon" }] : []),
    ],
    endsAtMs: ended?.atMs ?? null,
  };
  const workedOut = () => checksOf({ status: { state, score, crossings: timed, changes, seats }, race: { rules, lineup: seats } });
  const madeUp = splits.map((given, idx) => madeUpSplit({ ...given, split: idx + 1, seats, pilots, fromMs: toneAtMs - 15_000, untilMs: nowMs, skipped: skipped?.split === idx + 1 ? skipped : null }));
  const splitStatus = scoreSplits(madeUp.map(({ status }) => status), { score: staged ? null : score, toneAtMs, changes });
  const levels = levelsOf(shape, blankSetup(shape));
  const customThresholds = customThresholdsOf(
    {
      levels,
      lineup: seats.map((seat) => ({ ...seat, threshold })),
      splits: madeUp.map(({ race }) => ({ ...race, lineup: seats.map(({ pilotId }, idx) => ({ pilotId, threshold: initialOf(splits[race.split - 1].timer), background: race.backgrounds[idx + 1] })) })),
      customThresholds: customs.map(({ seat, ...custom }) => ({ pilotId: seats[seat].pilotId, ...custom })),
    },
    seats
  );
  const startsAt = (pilotId) => {
    const own = customThresholds.find((entry) => entry.split === 0 && entry.pilotId === pilotId);
    return own?.on ? own.custom : threshold;
  };
  const thresholds = Object.fromEntries(seats.map(({ timerSlot, pilotId }) => [timerSlot, [{ atMs: toneAtMs - 20_000, value: startsAt(pilotId) }]]));
  return {
    page: {
      state,
      raceId: "race",
      attempt: 1,
      toneAtMs: staged ? null : toneAtMs,
      endedAtMs: ended?.atMs ?? null,
      ended,
      finaliseFromMs: ended ? ended.atMs + 3000 : null,
      lapsMayBeMissing: false,
      timerStoppedTiming: false,
      crossings: timed,
      score: staged ? null : score,
      changes,
      thresholds,
      customThresholds,
      splits: splitStatus,
      heatId,
      race: {
        slotKey: "qualifying:2:2",
        name: "R2 H3",
        roundNumber: 2,
        rulesNode: { id: "qualifying", title: "Qualifying" },
        countdown: "random",
        startType: "lap_only",
        rules,
        levels,
        timerName,
        profile: "Sports hall",
        splits: madeUp.map(({ race }) => race),
        seats,
        spares: spares ?? Array.from({ length: 8 }, (_, idx) => idx + 1).filter((timerSlot) => !seats.some((seat) => seat.timerSlot === timerSlot)),
      },
      results,
      checks: checks === "worked out" ? workedOut() : checks,
      allSeen: null,
      splitGaps,
      sectors: staged ? [] : lapSectorsOf({ splits: splitStatus, score }),
      previous: null,
      problem: null,
      upNext,
    },
    readings,
    splitReadings: madeUp.map(({ race, readings: own }) => ({ split: race.split, readings: own })),
  };
}

// The event's format as the page's strip reads it (GET /api/events/:id/format): a qualifying of
// `rounds` rounds of three heats, the race (`race`, raceControlPage's) R2 H3, those before it raced
// by its pilots, and it raced too once `finalised`; any after it are still to run. `resultsLocked` is
// the session's lock.
function formatView(race, { finalised, rounds, resultsLocked }) {
  const pilotIds = race.race.seats.map((seat) => seat.pilotId);
  const keys = Array.from({ length: rounds }, (_, idx) => idx + 1).flatMap((round) => [0, 1, 2].map((li) => `qualifying:${round}:${li}`));
  const raced = keys.slice(0, finalised ? 6 : 5);
  const slot = (key) => {
    const [, round, li] = key.split(":").map(Number);
    const state = raced.includes(key) ? "done" : key === race.race.slotKey ? "next" : "ready";
    return { id: key, frame: "qualifying", group: "qualifying", lineup: li, code: `H${li + 1}`, round, label: `R${round}`, name: `R${round} H${li + 1}`, fullName: `Round ${round}, Heat ${li + 1}`, state, runnable: true, heatId: null, checks: [] };
  };
  const heatOf = (key) => (key === race.race.slotKey ? race.heatId : 7 + keys.indexOf(key));
  const seats = pilotIds.map((pilotId, idx) => ({ pilotId, state: "final", frequencyMhz: race.race.seats[idx].frequencyMhz }));
  return {
    eventId: 1,
    version: 1,
    ownTiming: true,
    graph: { nodes: { qualifying: { id: "qualifying", type: "rankingGroup", title: "Qualifying", lineups: [0, 1, 2].map((li) => ({ key: `H${li + 1}`, label: `Heat ${li + 1}` })) } }, frames: [{ id: "qualifying", nodes: ["qualifying"] }] },
    sessions: [{ frame: "qualifying", sessionId: 1, name: "Qualifying", active: true, resultsLocked }],
    slotRaces: Object.fromEntries(raced.map((key) => [key, [{ heatId: heatOf(key), name: key === race.race.slotKey ? "R2 H3" : `Race ${heatOf(key)}`, typedIn: false, counts: true, countsByHand: false, winner: pilotIds[0] }]])),
    leftovers: [],
    notRaces: [],
    evaluation: {
      checks: [],
      nodes: { qualifying: { channelsMhz: [5658, 5695, 5732, 5769, 5806, 5843, 5880, 5917], lineups: [0, 1, 2].map(() => ({ seats, locked: true, runnable: true, waitingOn: [] })) } },
      runningOrder: { slots: keys.map(slot), next: finalised ? null : race.race.slotKey, repeats: [] },
    },
  };
}

// The Race control page opened on a made-up race (raceControlPage's `options`, with `size` and
// `heat`): race control as the source on the feed, for the race bar; the race on the page's
// stream (or, with `heat`, read back as finalised, race control having moved on from it); its
// signal from the race's log; its result, for one read back (`ranked`), its order on track unless given; the event, its format and its pilots for the strip; and every
// command and change answered with the race as it was, and kept in `sent`; and a channel given by
// hand answered as a swap when another pilot has it, and kept in `given`.
async function openRaceControl(page, { size = { width: 1280, height: 720 }, heat = false, rounds = 2, resultsLocked = null, ranked = null, ...options } = {}) {
  await page.setViewportSize(size);
  await signInAsAdmin(page);
  const race = raceControlPage({ count: 5, ...options });
  const readBack = { ...race.page, finalised: true, ranked: ranked ?? race.page.results };
  const frame = buildFeedFrame();
  frame.normalized.source = { id: "race-control", type: "race-control" };
  const { state, attempt, toneAtMs, ended, finaliseFromMs, heatId, checks } = race.page;
  const waiting = checks.filter((check) => !check.fine).map(({ key, level, kind, pilotId, split }) => ({ key, level, kind, pilotId, split }));
  frame.normalized.raceControl = controlStatus({ state, attempt, toneAtMs, ended, finaliseFromMs, heatId: heat ? null : heatId, race: race.page.race, checks: waiting, timer: timerStatus() });
  await page.routeWebSocket(/^ws:\/\//, (ws) => ws.send(JSON.stringify(frame)));
  const reply = (data) => (route) => route.fulfill({ json: { data, error: null } });
  await page.route("**/api/events/active", reply({ id: 1, name: "Test Event" }));
  const view = formatView(race.page, { finalised: heat, rounds, resultsLocked });
  await page.route("**/api/events/1/format", reply(view));
  const given = [];
  await page.route("**/api/events/1/format/nodes/*/lineups/*/channels", (route) => {
    const body = route.request().postDataJSON();
    given.push({ path: new URL(route.request().url()).pathname, body });
    const other = race.page.race.seats.find((seat) => seat.frequencyMhz === body.frequencyMhz);
    return reply({ ...view, channelResult: { swappedWith: other?.pilotId ?? null } })(route);
  });
  await page.route("**/api/pilots", reply(race.page.race.seats.map((seat) => ({ id: seat.pilotId, name: seat.name, nickname: seat.callsign }))));
  await page.route(`**/api/heats/${heatId}/results`, reply({ heat: { id: heatId, name: race.page.race.name, source: "feed", ranOnRaceControl: 1 }, results: [], history: [] }));
  await page.route("**/api/race-control/stream", (route) =>
    route.fulfill({ status: 200, headers: { "Content-Type": "text/event-stream" }, body: `event: race\ndata: ${JSON.stringify(race.page)}\n\n` })
  );
  await page.route("**/api/race-control/races/12/signal", (route) => route.fulfill({ json: { data: { readings: race.readings, splits: race.splitReadings }, error: null } }));
  await page.route("**/api/race-control/races/12", (route) => route.fulfill({ json: { data: readBack, error: null } }));
  // The race would come out the same with its group's settings now, unless a test says otherwise.
  await page.route(`**/api/events/1/scoring-again/${heatId}`, reply(null));
  const sent = [];
  const answer = (route) => {
    sent.push(route.request().postDataJSON());
    route.fulfill({ json: { data: heat ? readBack : race.page, error: null } });
  };
  await page.route("**/api/race-control/commands", answer);
  await page.route("**/api/race-control/races/12/changes", answer);
  await page.goto(heat ? "/race-control?heat=12" : "/race-control");
  await expect(page.locator("[data-lane]")).toHaveCount(race.page.race.seats.length, { timeout: 15_000 });
  return { race, sent, given };
}

module.exports = { openRaceControl, raceControlPage };
